use crate::config::AppConfig;
use axum::http::{header, HeaderMap};
use base64::engine::general_purpose::{STANDARD, URL_SAFE, URL_SAFE_NO_PAD};
use base64::Engine;
use chrono::Utc;
use hmac::{Hmac, Mac};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use sqlx::{MySqlPool, Row};
use std::collections::HashSet;

type HmacSha256 = Hmac<Sha256>;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthUser {
    pub id: i32,
    pub username: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionAccount {
    id: i32,
    username: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MultiAccountSessionPayload {
    accounts: Vec<SessionAccount>,
    active_id: i32,
    exp: Option<i64>,
    iat: Option<i64>,
}

#[derive(Debug)]
pub struct VerifiedSession {
    pub iat: Option<i64>,
    pub user_id: i32,
}

pub fn validate_origin(headers: &HeaderMap, allowed_origins: &HashSet<String>) -> bool {
    if allowed_origins.is_empty() {
        return false;
    }
    let Some(origin_val) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    let normalized = origin_val.trim().trim_end_matches('/').to_lowercase();
    allowed_origins.contains(&normalized)
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn extract_cookie_value(cookie_header: &str, cookie_name: &str) -> Option<String> {
    let host_name = format!("__Host-{}", cookie_name);
    for pair in cookie_header.split(';') {
        let trimmed = pair.trim();
        let Some((name, value)) = trimmed.split_once('=') else {
            continue;
        };
        let key = name.trim();
        if key == host_name || key == cookie_name {
            return Some(percent_decode(value.trim()));
        }
    }
    None
}

fn decode_base64_flexible(input: &str) -> Option<Vec<u8>> {
    URL_SAFE_NO_PAD
        .decode(input)
        .or_else(|_| URL_SAFE.decode(input))
        .or_else(|_| STANDARD.decode(input))
        .ok()
}

pub fn verify_session_cookie(
    cookie_header: &str,
    cookie_name: &str,
    session_secret: &str,
) -> Option<VerifiedSession> {
    let token = extract_cookie_value(cookie_header, cookie_name)?;
    let (payload_b64, sig_b64) = token.split_once('.')?;
    let sig_bytes = decode_base64_flexible(sig_b64)?;

    let mut mac = HmacSha256::new_from_slice(session_secret.as_bytes()).ok()?;
    mac.update(payload_b64.as_bytes());
    mac.verify_slice(&sig_bytes).ok()?;

    let payload_bytes = decode_base64_flexible(payload_b64)?;
    let payload: MultiAccountSessionPayload = serde_json::from_slice(&payload_bytes).ok()?;

    let now_ms = Utc::now().timestamp_millis();
    if let Some(exp) = payload.exp {
        if now_ms > exp {
            return None;
        }
    }

    let account = payload
        .accounts
        .iter()
        .find(|a| a.id == payload.active_id)
        .or_else(|| payload.accounts.first())?;

    if account.id <= 0 || account.username.trim().is_empty() {
        return None;
    }

    Some(VerifiedSession {
        iat: payload.iat,
        user_id: account.id,
    })
}

pub async fn authenticate_ws_user(
    headers: &HeaderMap,
    config: &AppConfig,
    central_pool: &MySqlPool,
    redis_client: &redis::Client,
) -> Option<AuthUser> {
    let cookie_header = headers.get(header::COOKIE)?.to_str().ok()?;
    let verified = verify_session_cookie(
        cookie_header,
        &config.session_cookie_name,
        &config.session_secret,
    )?;

    if let Some(iat) = verified.iat {
        let mut conn = redis_client.get_multiplexed_async_connection().await.ok()?;
        let revoked_raw: Option<String> = conn
            .get(format!("user:session_revoked:{}", verified.user_id))
            .await
            .ok()?;
        if let Some(revoked_str) = revoked_raw {
            if let Ok(revoked_at) = revoked_str.parse::<i64>() {
                if iat < revoked_at {
                    return None;
                }
            }
        }
    }

    let row = sqlx::query("SELECT id, username, status FROM users WHERE id = ? LIMIT 1")
        .bind(verified.user_id)
        .fetch_optional(central_pool)
        .await
        .ok()??;

    let status: String = row.try_get("status").ok()?;
    if status != "active" {
        return None;
    }

    let id: i32 = row.try_get("id").ok()?;
    let username: String = row.try_get("username").ok()?;

    Some(AuthUser { id, username })
}

pub fn verify_internal_signature(
    headers: &HeaderMap,
    body_bytes: &[u8],
    session_secret: &str,
) -> bool {
    let Some(ts_header) = headers
        .get("x-internal-timestamp")
        .and_then(|v| v.to_str().ok())
    else {
        return false;
    };
    let Some(sig_header) = headers
        .get("x-internal-signature")
        .and_then(|v| v.to_str().ok())
    else {
        return false;
    };

    let Ok(ts_secs) = ts_header.trim().parse::<i64>() else {
        return false;
    };
    let now_secs = Utc::now().timestamp();
    if (now_secs - ts_secs).abs() > 60 {
        return false;
    }

    let Ok(sig_bytes) = hex::decode(sig_header.trim()) else {
        return false;
    };

    let Ok(mut mac) = HmacSha256::new_from_slice(session_secret.as_bytes()) else {
        return false;
    };
    mac.update(ts_header.trim().as_bytes());
    mac.update(b".");
    mac.update(body_bytes);
    mac.verify_slice(&sig_bytes).is_ok()
}
