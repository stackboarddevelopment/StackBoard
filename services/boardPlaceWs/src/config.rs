use redis::{ConnectionAddr, ConnectionInfo, RedisConnectionInfo};
use std::env;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub allowed_ws_origins: Vec<String>,
    pub broadcast_interval_ms: u64,
    pub db_host: String,
    pub db_max_connections: u32,
    pub db_name: String,
    pub db_password: String,
    pub db_port: u16,
    pub db_user: String,
    pub flush_interval_ms: u64,
    pub host: String,
    pub max_connections: usize,
    pub metrics_auth_token: Option<String>,
    pub node_id: String,
    pub port: u16,
    pub redis_host: String,
    pub redis_password: String,
    pub redis_port: u16,
    pub session_secret: String,
}

fn normalize_origin(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_ascii_lowercase()
}

fn parse_allowed_origins() -> Vec<String> {
    let raw = env::var("ALLOWED_WS_ORIGINS")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .or_else(|| env::var("SPRITEBOARD_APP_URL").ok().filter(|v| !v.trim().is_empty()))
        .or_else(|| env::var("APP_URL_SPRITEBOARD").ok().filter(|v| !v.trim().is_empty()))
        .unwrap_or_default();

    raw.split(',')
        .map(normalize_origin)
        .filter(|v| !v.is_empty())
        .collect()
}

impl AppConfig {
    pub fn from_env() -> Self {
        let port = env::var("PLACE_WS_PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .filter(|&p| p > 0)
            .unwrap_or(3003);

        let host = env::var("HOST")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "0.0.0.0".to_string());

        let node_id = env::var("NODE_ID")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| {
                let host_label = env::var("HOSTNAME")
                    .ok()
                    .map(|v| v.trim().to_string())
                    .filter(|v| !v.is_empty())
                    .unwrap_or_else(|| "node".to_string());
                let ts = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_nanos())
                    .unwrap_or(0);
                format!("{host_label}-{}-{ts}", std::process::id())
            });

        let db_host = env::var("DB_HOST").unwrap_or_default();
        let db_port = env::var("DB_PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(3306);
        let db_user = env::var("DB_USER").unwrap_or_default();
        let db_password = env::var("DB_PASSWORD").unwrap_or_default();
        let db_name = env::var("APP_DB_NAME")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .or_else(|| env::var("SPRITEBOARD_DB_NAME").ok().filter(|v| !v.trim().is_empty()))
            .unwrap_or_default();
        let db_max_connections = env::var("DB_MAX_CONNECTIONS")
            .ok()
            .and_then(|v| v.parse::<u32>().ok())
            .filter(|&n| n >= 4)
            .unwrap_or(32);

        let flush_interval_ms = env::var("PLACE_FLUSH_INTERVAL_MS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&ms| ms >= 50)
            .unwrap_or(250);

        let broadcast_interval_ms = env::var("PLACE_BROADCAST_INTERVAL_MS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&ms| ms >= 16)
            .unwrap_or(50);

        let max_connections = env::var("PLACE_WS_MAX_CONNECTIONS")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&n| n >= 100)
            .unwrap_or(50_000);

        let metrics_auth_token = env::var("METRICS_AUTH_TOKEN")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());

        let redis_host = env::var("REDIS_HOST").unwrap_or_default();
        let redis_port = env::var("REDIS_PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(6379);
        let redis_password = env::var("REDIS_PASSWORD").unwrap_or_default();
        let session_secret = env::var("SESSION_SECRET").unwrap_or_default();
        assert!(
            session_secret.len() >= 32,
            "SESSION_SECRET must be configured with at least 32 characters."
        );

        let allowed_ws_origins = parse_allowed_origins();

        Self {
            allowed_ws_origins,
            broadcast_interval_ms,
            db_host,
            db_max_connections,
            db_name,
            db_password,
            db_port,
            db_user,
            flush_interval_ms,
            host,
            max_connections,
            metrics_auth_token,
            node_id,
            port,
            redis_host,
            redis_password,
            redis_port,
            session_secret,
        }
    }

    pub fn redis_connection_info(&self) -> ConnectionInfo {
        let password = if self.redis_password.trim().is_empty() {
            None
        } else {
            Some(self.redis_password.clone())
        };

        ConnectionInfo {
            addr: ConnectionAddr::Tcp(self.redis_host.clone(), self.redis_port),
            redis: RedisConnectionInfo {
                db: 0,
                username: None,
                password,
                protocol: Default::default(),
            },
        }
    }
}
