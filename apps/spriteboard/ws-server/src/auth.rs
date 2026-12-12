use axum::http::{header, HeaderMap};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use hmac::{Hmac, Mac};
use serde::Deserialize;
use sha2::Sha256;
use sqlx::MySqlPool;
use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha256 = Hmac<Sha256>;

#[derive(Clone, Debug)]
pub struct AuthenticatedUser {
    pub id: u64,
    pub username: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionAccount {
    id: u64,
    username: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MultiAccountSession {
    accounts: Vec<SessionAccount>,
    active_id: u64,
    exp: Option<u64>,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn extract_cookie_value(headers: &HeaderMap, base_cookie_name: &str) -> Option<String> {
    if base_cookie_name.is_empty() {
        return None;
    }
    let host_prefixed = format!("__Host-{}", base_cookie_name);

    for value in headers.get_all(header::COOKIE).iter() {
        let raw_header = match value.to_str() {
            Ok(s) => s,
            Err(_) => continue,
        };

        for part in raw_header.split(';') {
            let trimmed = part.trim();
            let Some((k, v)) = trimmed.split_once('=') else {
                continue;
            };
            let key = k.trim();
            if key == base_cookie_name || key == host_prefixed {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

fn decode_verified_session(token: &str, session_secret: &str) -> Option<MultiAccountSession> {
    if session_secret.is_empty() {
        return None;
    }

    let (payload_b64, sig_b64) = token.split_once('.')?;
    if payload_b64.is_empty() || sig_b64.is_empty() {
        return None;
    }

    let sig_bytes = URL_SAFE_NO_PAD.decode(sig_b64.as_bytes()).ok()?;
    let mut mac = HmacSha256::new_from_slice(session_secret.as_bytes()).ok()?;
    mac.update(payload_b64.as_bytes());
    if mac.verify_slice(&sig_bytes).is_err() {
        return None;
    }

    let payload_bytes = URL_SAFE_NO_PAD.decode(payload_b64.as_bytes()).ok()?;
    let parsed: MultiAccountSession = serde_json::from_slice(&payload_bytes).ok()?;

    if let Some(exp) = parsed.exp {
        if current_epoch_ms() > exp {
            return None;
        }
    }

    if parsed.accounts.is_empty() {
        return None;
    }

    Some(parsed)
}

pub async fn authenticate_from_headers(
    headers: &HeaderMap,
    session_secret: &str,
    cookie_name: &str,
    central_pool: &MySqlPool,
) -> Option<AuthenticatedUser> {
    let raw_cookie = extract_cookie_value(headers, cookie_name)?;
    let session = decode_verified_session(&raw_cookie, session_secret)?;

    let account = session
        .accounts
        .iter()
        .find(|a| a.id == session.active_id)
        .or_else(|| session.accounts.first())?;

    let status_result: Result<Option<String>, sqlx::Error> =
        sqlx::query_scalar("SELECT CAST(status AS CHAR) FROM users WHERE id = ? LIMIT 1")
            .bind(account.id)
            .fetch_optional(central_pool)
            .await;

    match status_result {
        Ok(Some(status)) if status == "active" => Some(AuthenticatedUser {
            id: account.id,
            username: account.username.clone(),
        }),
        _ => None,
    }
}
