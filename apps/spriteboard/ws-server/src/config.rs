use std::collections::HashSet;
use std::env;

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub allowed_origins: HashSet<String>,
    pub app_db_name: String,
    pub aws_s3_access_key_id: String,
    pub aws_s3_bucket: String,
    pub aws_s3_endpoint: String,
    pub aws_s3_force_path_style: bool,
    pub aws_s3_public_url: String,
    pub aws_s3_region: String,
    pub aws_s3_secret_access_key: String,
    pub central_db_name: String,
    pub db_host: String,
    pub db_password: String,
    pub db_port: u16,
    pub db_user: String,
    pub host: String,
    pub jsonl_flush_seconds: u64,
    pub port: u16,
    pub redis_host: String,
    pub redis_password: String,
    pub redis_port: u16,
    pub session_cookie_name: String,
    pub session_secret: String,
}

fn env_or_empty(key: &str) -> String {
    env::var(key).unwrap_or_default().trim().to_string()
}

fn extract_origin(raw_url: &str) -> Option<String> {
    let trimmed = raw_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let scheme_end = trimmed.find("://")?;
    let rest = &trimmed[scheme_end + 3..];
    let authority_end = rest.find('/').unwrap_or(rest.len());
    let origin = &trimmed[..scheme_end + 3 + authority_end];
    Some(origin.to_lowercase())
}

impl AppConfig {
    pub fn from_env() -> Result<Self, String> {
        let session_secret = env_or_empty("SESSION_SECRET");
        if session_secret.len() < 32 {
            return Err("SESSION_SECRET must be configured with at least 32 characters.".to_string());
        }

        let host = {
            let v = env_or_empty("HOST");
            if v.is_empty() { "0.0.0.0".to_string() } else { v }
        };

        let port = env_or_empty("PORT")
            .parse::<u16>()
            .ok()
            .filter(|p| *p > 0)
            .unwrap_or(3003);

        let db_port = env_or_empty("DB_PORT")
            .parse::<u16>()
            .ok()
            .filter(|p| *p > 0)
            .unwrap_or(3306);

        let redis_port = env_or_empty("REDIS_PORT")
            .parse::<u16>()
            .ok()
            .filter(|p| *p > 0)
            .unwrap_or(6379);

        let jsonl_flush_seconds = env_or_empty("SPRITEBOARD_JSONL_FLUSH_SECONDS")
            .parse::<u64>()
            .ok()
            .filter(|s| *s > 0)
            .unwrap_or(10);

        let session_cookie_name = {
            let v = env_or_empty("SESSION_COOKIE_NAME");
            if v.is_empty() { "spriteboard_session".to_string() } else { v }
        };

        let app_url = env_or_empty("APP_URL");
        let mut allowed_origins = HashSet::new();
        if let Some(origin) = extract_origin(&app_url) {
            let is_local = origin.contains("://localhost") || origin.contains("://127.0.0.1");
            allowed_origins.insert(origin);
            if is_local {
                allowed_origins.insert("http://localhost:3002".to_string());
                allowed_origins.insert("http://127.0.0.1:3002".to_string());
                allowed_origins.insert("http://localhost:5175".to_string());
                allowed_origins.insert("http://127.0.0.1:5175".to_string());
            }
        }

        let central_db_name = env_or_empty("CENTRAL_DB_NAME");
        let app_db_name = env_or_empty("APP_DB_NAME");
        if central_db_name.is_empty() || app_db_name.is_empty() {
            return Err("CENTRAL_DB_NAME and APP_DB_NAME must be configured.".to_string());
        }

        Ok(Self {
            allowed_origins,
            app_db_name,
            aws_s3_access_key_id: env_or_empty("AWS_S3_ACCESS_KEY_ID"),
            aws_s3_bucket: env_or_empty("AWS_S3_BUCKET"),
            aws_s3_endpoint: env_or_empty("AWS_S3_ENDPOINT"),
            aws_s3_force_path_style: env_or_empty("AWS_S3_FORCE_PATH_STYLE") == "true",
            aws_s3_public_url: env_or_empty("AWS_S3_PUBLIC_URL"),
            aws_s3_region: env_or_empty("AWS_S3_REGION"),
            aws_s3_secret_access_key: env_or_empty("AWS_S3_SECRET_ACCESS_KEY"),
            central_db_name,
            db_host: env_or_empty("DB_HOST"),
            db_password: env_or_empty("DB_PASSWORD"),
            db_port,
            db_user: env_or_empty("DB_USER"),
            host,
            jsonl_flush_seconds,
            port,
            redis_host: env_or_empty("REDIS_HOST"),
            redis_password: env_or_empty("REDIS_PASSWORD"),
            redis_port,
            session_cookie_name,
            session_secret,
        })
    }
}
