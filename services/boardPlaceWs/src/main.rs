mod auth;
mod cluster;
mod config;
mod palette;
mod persistence;
mod quota;
mod ws;

use crate::cluster::{spawn_cache_invalidation_subscriber, spawn_cluster_subscriber};
use crate::config::AppConfig;
use crate::persistence::PersistenceHandle;
use crate::ws::{update_node_online_key, ws_handler, AppState};
use axum::extract::State;
use axum::http::header::AUTHORIZATION;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json};
use axum::routing::get;
use axum::Router;
use serde_json::json;
use sqlx::mysql::{MySqlConnectOptions, MySqlPool, MySqlPoolOptions, MySqlSslMode};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{broadcast, RwLock};
use tracing_subscriber::EnvFilter;

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

async fn health_handler(State(state): State<AppState>) -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(json!({
            "nodeId": state.config.node_id,
            "ok": true,
            "service": "board-place-ws",
            "status": "ok"
        })),
    )
}

async fn ready_handler(State(state): State<AppState>) -> impl IntoResponse {
    let db_ok = sqlx::query("SELECT 1").execute(&state.db).await.is_ok();
    let mut redis_conn = state.redis.clone();
    let redis_ok = redis::cmd("PING")
        .query_async::<String>(&mut redis_conn)
        .await
        .map(|res| res.eq_ignore_ascii_case("PONG"))
        .unwrap_or(false);

    let all_ok = db_ok && redis_ok;
    let status = if all_ok {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };

    (
        status,
        Json(json!({
            "checks": {
                "database": db_ok,
                "redis": redis_ok
            },
            "nodeId": state.config.node_id,
            "ok": all_ok,
            "service": "board-place-ws",
            "status": if all_ok { "ready" } else { "degraded" }
        })),
    )
}

async fn metrics_handler(headers: HeaderMap, State(state): State<AppState>) -> impl IntoResponse {
    if let Some(ref expected) = state.config.metrics_auth_token {
        let provided = headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|raw| raw.strip_prefix("Bearer "))
            .map(str::trim)
            .unwrap_or("");
        if !constant_time_eq(provided.as_bytes(), expected.as_bytes()) {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({
                    "error": "Unauthorized metrics access.",
                    "ok": false
                })),
            );
        }
    }

    let active_rooms = state.rooms.read().await.len();
    (
        StatusCode::OK,
        Json(json!({
            "activeConnections": state.active_connections.load(Ordering::Relaxed),
            "activeRooms": active_rooms,
            "nodeId": state.config.node_id,
            "ok": true,
            "pendingDbPixels": state.persistence.pending_pixels(),
            "totalFramesBroadcast": state.total_frames_broadcast.load(Ordering::Relaxed),
            "totalPixelsAccepted": state.persistence.total_pixels_accepted(),
            "totalPixelsFlushed": state.persistence.total_pixels_flushed()
        })),
    )
}

async fn connect_mysql_with_retry(
    connect_options: MySqlConnectOptions,
    max_connections: u32,
) -> MySqlPool {
    let mut attempt = 0u32;
    loop {
        attempt += 1;
        match MySqlPoolOptions::new()
            .max_connections(max_connections)
            .connect_with(connect_options.clone())
            .await
        {
            Ok(pool) => return pool,
            Err(err) => {
                if attempt >= 30 {
                    panic!("Failed to connect to MySQL database after {attempt} attempts: {err}");
                }
                let backoff_ms = (250u64.saturating_mul(1 << attempt.min(5))).min(5000);
                tracing::warn!("Waiting for MySQL (attempt {attempt}/30): {err}");
                tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
            }
        }
    }
}

async fn connect_redis_with_retry(
    conn_info: redis::ConnectionInfo,
) -> (redis::Client, redis::aio::ConnectionManager) {
    let redis_client =
        redis::Client::open(conn_info).expect("Failed to initialize Redis client.");
    let mut attempt = 0u32;
    loop {
        attempt += 1;
        match redis::aio::ConnectionManager::new(redis_client.clone()).await {
            Ok(manager) => return (redis_client, manager),
            Err(err) => {
                if attempt >= 30 {
                    panic!("Failed to establish Redis ConnectionManager after {attempt} attempts: {err}");
                }
                let backoff_ms = (250u64.saturating_mul(1 << attempt.min(5))).min(5000);
                tracing::warn!("Waiting for Redis (attempt {attempt}/30): {err}");
                tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
            }
        }
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let cfg = AppConfig::from_env();
    let connect_options = MySqlConnectOptions::new()
        .host(&cfg.db_host)
        .port(cfg.db_port)
        .username(&cfg.db_user)
        .password(&cfg.db_password)
        .database(&cfg.db_name)
        .ssl_mode(MySqlSslMode::Preferred);

    let db_pool = connect_mysql_with_retry(connect_options, cfg.db_max_connections).await;
    let (redis_client, redis_manager) = connect_redis_with_retry(cfg.redis_connection_info()).await;

    let persistence = PersistenceHandle::spawn(
        db_pool.clone(),
        redis_manager.clone(),
        cfg.flush_interval_ms,
    );

    let rooms = Arc::new(RwLock::new(HashMap::new()));
    spawn_cluster_subscriber(
        redis_client.clone(),
        cfg.node_id.clone(),
        Arc::clone(&rooms),
        redis_manager.clone(),
    );

    let addr_str = format!("{}:{}", cfg.host, cfg.port);
    let addr: SocketAddr = addr_str
        .parse()
        .expect("Invalid bind address configured for Place WebSocket server.");

    let node_label = cfg.node_id.clone();
    let shutdown_persistence = persistence.clone();
    let shutdown_rooms = Arc::clone(&rooms);
    let shutdown_redis = redis_manager.clone();
    let (revoked_user_tx, _) = broadcast::channel::<u64>(256);

    let state = AppState {
        active_connections: Arc::new(AtomicUsize::new(0)),
        canvas_meta_cache: Arc::new(RwLock::new(HashMap::new())),
        config: cfg,
        db: db_pool,
        persistence,
        redis: redis_manager,
        revoked_user_tx: revoked_user_tx.clone(),
        rooms,
        seq_fallback: Arc::new(AtomicU64::new(0)),
        total_frames_broadcast: Arc::new(AtomicU64::new(0)),
    };

    spawn_cache_invalidation_subscriber(redis_client, state.clone(), revoked_user_tx);

    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/ready", get(ready_handler))
        .route("/metrics", get(metrics_handler))
        .route("/ws/:canvas_uuid", get(ws_handler))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener for Place WebSocket server.");

    tracing::info!("BoardStack Place WebSocket node {node_label} listening on {addr}");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("Place WebSocket server terminated unexpectedly.");

    let room_uuids: Vec<String> = {
        let guard = shutdown_rooms.read().await;
        guard.keys().cloned().collect()
    };
    for uuid in room_uuids {
        update_node_online_key(&shutdown_redis, &node_label, &uuid, 0).await;
    }

    shutdown_persistence.shutdown().await;
    tracing::info!(
        "BoardStack Place WebSocket node {node_label} flushed pending writes and shut down cleanly."
    );
}
