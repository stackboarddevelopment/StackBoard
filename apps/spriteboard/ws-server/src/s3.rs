use crate::config::AppConfig;
use chrono::Utc;
use hmac::{Hmac, Mac};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

#[derive(Clone, Debug)]
pub struct PixelArchiveEvent {
    pub color_index: u8,
    pub hex_color: String,
    pub placed_at: String,
    pub user_id: i32,
    pub username: String,
    pub x: i32,
    pub y: i32,
}

pub struct TimelapseArchive {
    buffers: Mutex<HashMap<i32, Vec<String>>>,
    client: reqwest::Client,
    config: AppConfig,
}

fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC key error");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

fn derive_signing_key(secret: &str, date_stamp: &str, region: &str, service: &str) -> Vec<u8> {
    let k_date = hmac_sha256(format!("AWS4{}", secret).as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, region.as_bytes());
    let k_service = hmac_sha256(&k_region, service.as_bytes());
    hmac_sha256(&k_service, b"aws4_request")
}

impl TimelapseArchive {
    pub fn new(config: AppConfig) -> Arc<Self> {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Arc::new(Self {
            buffers: Mutex::new(HashMap::new()),
            client,
            config,
        })
    }

    pub async fn record_pixel_events(
        &self,
        canvas_id: i32,
        events: Vec<PixelArchiveEvent>,
    ) {
        if events.is_empty() {
            return;
        }
        let mut lines = Vec::with_capacity(events.len());
        for ev in events {
            let line = json!({
                "type": "pixel",
                "canvasId": canvas_id,
                "x": ev.x,
                "y": ev.y,
                "colorIndex": ev.color_index,
                "hexColor": ev.hex_color,
                "userId": ev.user_id,
                "username": ev.username,
                "ts": ev.placed_at,
            })
            .to_string();
            lines.push(line);
        }

        let should_flush = {
            let mut guard = self.buffers.lock().await;
            let entry = guard.entry(canvas_id).or_default();
            entry.extend(lines);
            entry.len() >= 200
        };

        if should_flush {
            self.flush_key(canvas_id).await;
        }
    }

    pub async fn record_admin_event(
        &self,
        canvas_id: i32,
        event_type: &str,
        actor_user_id: Option<i32>,
        details: serde_json::Value,
    ) {
        let line = json!({
            "type": "admin_event",
            "event": event_type,
            "canvasId": canvas_id,
            "actorUserId": actor_user_id,
            "details": details,
            "ts": Utc::now().to_rfc3339(),
        })
        .to_string();

        {
            let mut guard = self.buffers.lock().await;
            guard.entry(canvas_id).or_default().push(line);
        }

        self.flush_key(canvas_id).await;
    }

    pub async fn flush_key(&self, canvas_id: i32) {
        let lines = {
            let mut guard = self.buffers.lock().await;
            guard.remove(&canvas_id).unwrap_or_default()
        };
        if lines.is_empty() {
            return;
        }

        if let Err(err) = self.upload_jsonl(canvas_id, &lines).await {
            eprintln!(
                "[SpriteboardWS] Failed to flush JSONL to S3 for canvas={}: {}",
                canvas_id, err
            );
            let mut guard = self.buffers.lock().await;
            let entry = guard.entry(canvas_id).or_default();
            let mut restored = lines;
            restored.append(entry);
            *entry = restored;
        }
    }

    pub async fn flush_all(&self) {
        let keys: Vec<i32> = {
            let guard = self.buffers.lock().await;
            guard.keys().copied().collect()
        };
        for canvas_id in keys {
            self.flush_key(canvas_id).await;
        }
    }

    async fn send_signed_request(
        &self,
        method: reqwest::Method,
        key: &str,
        content_type: Option<&str>,
        body_bytes: Vec<u8>,
    ) -> Result<(), String> {
        if self.config.aws_s3_bucket.is_empty()
            || self.config.aws_s3_access_key_id.is_empty()
            || self.config.aws_s3_secret_access_key.is_empty()
        {
            return Err("AWS S3 credentials or bucket are not configured.".to_string());
        }

        let now = Utc::now();
        let region = if self.config.aws_s3_region.is_empty() {
            "us-east-1"
        } else {
            self.config.aws_s3_region.as_str()
        };
        let bucket = &self.config.aws_s3_bucket;

        let (url, host, canonical_uri) = if !self.config.aws_s3_endpoint.is_empty() {
            let endpoint = self.config.aws_s3_endpoint.trim_end_matches('/');
            let after_scheme = endpoint
                .split_once("://")
                .map(|(_, r)| r)
                .unwrap_or(endpoint);
            let endpoint_host = after_scheme.split('/').next().unwrap_or(after_scheme);
            if self.config.aws_s3_force_path_style {
                (
                    format!("{}/{}/{}", endpoint, bucket, key),
                    endpoint_host.to_string(),
                    format!("/{}/{}", bucket, key),
                )
            } else {
                let scheme = endpoint
                    .split_once("://")
                    .map(|(s, _)| s)
                    .unwrap_or("https");
                let vh_host = format!("{}.{}", bucket, endpoint_host);
                (
                    format!("{}://{}/{}", scheme, vh_host, key),
                    vh_host,
                    format!("/{}", key),
                )
            }
        } else {
            let s3_host = format!("{}.s3.{}.amazonaws.com", bucket, region);
            (
                format!("https://{}/{}", s3_host, key),
                s3_host,
                format!("/{}", key),
            )
        };

        let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
        let date_stamp = now.format("%Y%m%d").to_string();
        let payload_hash = sha256_hex(&body_bytes);

        let (canonical_headers, signed_headers) = match content_type {
            Some(ct) => (
                format!(
                    "content-type:{}\nhost:{}\nx-amz-content-sha256:{}\nx-amz-date:{}\n",
                    ct, host, payload_hash, amz_date
                ),
                "content-type;host;x-amz-content-sha256;x-amz-date",
            ),
            None => (
                format!(
                    "host:{}\nx-amz-content-sha256:{}\nx-amz-date:{}\n",
                    host, payload_hash, amz_date
                ),
                "host;x-amz-content-sha256;x-amz-date",
            ),
        };

        let canonical_request = format!(
            "{}\n{}\n\n{}\n{}\n{}",
            method.as_str(),
            canonical_uri,
            canonical_headers,
            signed_headers,
            payload_hash
        );

        let scope = format!("{}/{}/s3/aws4_request", date_stamp, region);
        let string_to_sign = format!(
            "AWS4-HMAC-SHA256\n{}\n{}\n{}",
            amz_date,
            scope,
            sha256_hex(canonical_request.as_bytes())
        );

        let signing_key =
            derive_signing_key(&self.config.aws_s3_secret_access_key, &date_stamp, region, "s3");
        let signature = hex::encode(hmac_sha256(&signing_key, string_to_sign.as_bytes()));

        let authorization = format!(
            "AWS4-HMAC-SHA256 Credential={}/{}, SignedHeaders={}, Signature={}",
            self.config.aws_s3_access_key_id, scope, signed_headers, signature
        );

        let mut req_builder = self
            .client
            .request(method, &url)
            .header("Host", &host)
            .header("x-amz-content-sha256", &payload_hash)
            .header("x-amz-date", &amz_date)
            .header("Authorization", authorization);

        if let Some(ct) = content_type {
            req_builder = req_builder.header("Content-Type", ct);
        }

        let resp = req_builder
            .body(body_bytes)
            .send()
            .await
            .map_err(|e| format!("HTTP request failed: {}", e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("S3 returned {}: {}", status, text));
        }

        Ok(())
    }

    pub async fn delete_object(&self, key: &str) -> Result<(), String> {
        let trimmed = key.trim().trim_start_matches('/');
        if !trimmed.starts_with("overlays/") || trimmed.contains("..") {
            return Err("Invalid overlay S3 object key.".to_string());
        }
        self.send_signed_request(reqwest::Method::DELETE, trimmed, None, Vec::new())
            .await
    }

    async fn upload_jsonl(
        &self,
        canvas_id: i32,
        lines: &[String],
    ) -> Result<(), String> {
        let now = Utc::now();
        let date_folder = now.format("%Y-%m-%d").to_string();
        let short_id = &Uuid::new_v4().simple().to_string()[..12];
        let key = format!(
            "timelapses/canvas-{}/{}/{}-{}.jsonl",
            canvas_id,
            date_folder,
            now.timestamp_millis(),
            short_id
        );

        let mut body = lines.join("\n");
        body.push('\n');
        let body_bytes = body.into_bytes();

        self.send_signed_request(
            reqwest::Method::PUT,
            &key,
            Some("application/x-ndjson"),
            body_bytes,
        )
        .await?;

        println!(
            "[SpriteboardWS] Uploaded timelapse JSONL ({} events) -> {}",
            lines.len(),
            key
        );
        Ok(())
    }
}
