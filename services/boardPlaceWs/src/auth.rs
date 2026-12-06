use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha256 = Hmac<Sha256>;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct PlaceTokenPayload {
    pub canvas_uuid: String,
    pub exp: u64,
    #[serde(default)]
    pub iat: Option<u64>,
    #[serde(default)]
    pub sid: Option<String>,
    pub tier: String,
    pub uid: u64,
}

#[derive(Clone, Debug)]
pub struct AuthenticatedSession {
    pub exp: u64,
    pub iat: Option<u64>,
    pub is_pro: bool,
    pub sid: Option<String>,
    pub user_id: u64,
}

pub fn current_epoch_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn verify_place_token(
    token: &str,
    expected_canvas_uuid: &str,
    secret: &str,
    now_secs: u64,
) -> Result<AuthenticatedSession, &'static str> {
    if secret.trim().is_empty() {
        return Err("Session verification secret is not configured.");
    }

    let mut parts = token.trim().split('.');
    let payload_b64 = parts.next().ok_or("Invalid session token format.")?;
    let sig_b64 = parts.next().ok_or("Invalid session token format.")?;
    if parts.next().is_some() || payload_b64.is_empty() || sig_b64.is_empty() {
        return Err("Invalid session token format.");
    }

    let sig_bytes = URL_SAFE_NO_PAD
        .decode(sig_b64.as_bytes())
        .map_err(|_| "Invalid session token signature encoding.")?;

    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| "Failed to initialize token verifier.")?;
    mac.update(payload_b64.as_bytes());
    mac.verify_slice(&sig_bytes)
        .map_err(|_| "Invalid session token signature.")?;

    let payload_bytes = URL_SAFE_NO_PAD
        .decode(payload_b64.as_bytes())
        .map_err(|_| "Invalid session token payload encoding.")?;
    let payload: PlaceTokenPayload = serde_json::from_slice(&payload_bytes)
        .map_err(|_| "Invalid session token payload JSON.")?;

    if !payload.canvas_uuid.eq_ignore_ascii_case(expected_canvas_uuid) {
        return Err("Session token does not match requested canvas.");
    }

    if payload.exp == 0 || payload.exp <= now_secs {
        return Err("Session token has expired.");
    }

    if payload.uid == 0 {
        return Err("Invalid authenticated user identifier.");
    }

    let is_pro = payload.tier.eq_ignore_ascii_case("pro");
    Ok(AuthenticatedSession {
        exp: payload.exp,
        iat: payload.iat,
        is_pro,
        sid: payload.sid.filter(|s| !s.trim().is_empty()),
        user_id: payload.uid,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sign_test_token(payload: &PlaceTokenPayload, secret: &str) -> String {
        let json = serde_json::to_vec(payload).unwrap();
        let payload_b64 = URL_SAFE_NO_PAD.encode(json);
        let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).unwrap();
        mac.update(payload_b64.as_bytes());
        let sig_b64 = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
        format!("{payload_b64}.{sig_b64}")
    }

    #[test]
    fn verifies_valid_pro_token() {
        let secret = "test_secret_key_for_hmac_verification";
        let uuid = "550e8400-e29b-41d4-a716-446655440006";
        let payload = PlaceTokenPayload {
            canvas_uuid: uuid.to_string(),
            exp: 2000,
            iat: Some(1500),
            sid: Some("sid-123".to_string()),
            tier: "pro".to_string(),
            uid: 42,
        };
        let token = sign_test_token(&payload, secret);
        let res = verify_place_token(&token, uuid, secret, 1000).unwrap();
        assert_eq!(res.user_id, 42);
        assert_eq!(res.exp, 2000);
        assert!(res.is_pro);
    }

    #[test]
    fn rejects_expired_or_tampered_or_wrong_canvas() {
        let secret = "test_secret_key_for_hmac_verification";
        let uuid = "550e8400-e29b-41d4-a716-446655440006";
        let payload = PlaceTokenPayload {
            canvas_uuid: uuid.to_string(),
            exp: 1000,
            iat: None,
            sid: None,
            tier: "free".to_string(),
            uid: 7,
        };
        let token = sign_test_token(&payload, secret);
        assert!(verify_place_token(&token, uuid, secret, 1000).is_err());
        assert!(verify_place_token(&token, "other-uuid", secret, 500).is_err());
        assert!(verify_place_token(&format!("{token}x"), uuid, secret, 500).is_err());
        assert!(verify_place_token(&token, uuid, "wrong_secret", 500).is_err());
    }
}
