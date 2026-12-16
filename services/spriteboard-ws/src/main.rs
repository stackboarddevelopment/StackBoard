use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        State,
    },
    http::StatusCode,
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use futures_util::{SinkExt, StreamExt};
use redis::{Client, ConnectionAddr, ConnectionInfo, RedisConnectionInfo};
use serde::{Deserialize, Serialize};
use std::{
    env,
    net::SocketAddr,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{net::TcpListener, sync::broadcast};
use tracing::{error, info, warn};
use tracing_subscriber::EnvFilter;

#[derive(Clone)]
struct AppConfig {
    events_channel: String,
    redis_host: String,
    redis_password: Option<String>,
    redis_port: u16,
    ws_host: String,
    ws_port: u16,
}

#[derive(Clone)]
struct AppState {
    broadcast_tx: broadcast::Sender<String>,
    config: AppConfig,
    connected_clients: Arc<AtomicUsize>,
    redis_connected: Arc<AtomicBool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    connected_clients: usize,
    ok: bool,
    service: &'static str,
    status: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadyResponse {
    connected_clients: usize,
    ok: bool,
    redis_connected: bool,
    service: &'static str,
    status: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WelcomePayload {
    connected_clients: usize,
    event: &'static str,
    timestamp: u128,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PongPayload {
    event: &'static str,
    timestamp: u128,
}

#[derive(Deserialize)]
struct ClientControlMessage {
    #[serde(rename = "type")]
    msg_type: Option<String>,
}

struct ClientCountGuard {
    counter: Arc<AtomicUsize>,
}

impl ClientCountGuard {
    fn new(counter: Arc<AtomicUsize>) -> (Self, usize) {
        let count = counter.fetch_add(1, Ordering::SeqCst) + 1;
        (Self { counter }, count)
    }
}

impl Drop for ClientCountGuard {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::SeqCst);
    }
}

fn current_epoch_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn load_config() -> AppConfig {
    let ws_host = env::var("WS_HOST")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "0.0.0.0".to_string());

    let ws_port = env::var("WS_PORT")
        .ok()
        .and_then(|v| v.trim().parse::<u16>().ok())
        .unwrap_or(3003);

    let redis_host = env::var("REDIS_HOST")
        .ok()
        .map(|v| v.trim().to_string())
        .unwrap_or_default();

    let redis_port = env::var("REDIS_PORT")
        .ok()
        .and_then(|v| v.trim().parse::<u16>().ok())
        .unwrap_or(6379);

    let redis_password = env::var("REDIS_PASSWORD")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());

    let events_channel = env::var("SPRITEBOARD_EVENTS_CHANNEL")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "spriteboard:events".to_string());

    AppConfig {
        events_channel,
        redis_host,
        redis_password,
        redis_port,
        ws_host,
        ws_port,
    }
}

fn build_redis_connection_info(config: &AppConfig) -> Result<ConnectionInfo, String> {
    if config.redis_host.is_empty() {
        return Err("REDIS_HOST environment variable is not configured.".to_string());
    }

    Ok(ConnectionInfo {
        addr: ConnectionAddr::Tcp(config.redis_host.clone(), config.redis_port),
        redis: RedisConnectionInfo {
            password: config.redis_password.clone(),
            ..Default::default()
        },
    })
}

fn build_welcome_payload(connected_clients: usize) -> String {
    let payload = WelcomePayload {
        connected_clients,
        event: "ws:connected",
        timestamp: current_epoch_ms(),
    };
    serde_json::to_string(&payload).unwrap_or_else(|_| "{\"event\":\"ws:connected\"}".to_string())
}

fn handle_client_text(raw: &str) -> Option<String> {
    let parsed: ClientControlMessage = serde_json::from_str(raw).ok()?;
    if parsed.msg_type.as_deref() == Some("ping") {
        let pong = PongPayload {
            event: "pong",
            timestamp: current_epoch_ms(),
        };
        return serde_json::to_string(&pong).ok();
    }
    None
}

async fn run_redis_subscriber(state: AppState) {
    let mut backoff_secs = 1u64;

    loop {
        let conn_info = match build_redis_connection_info(&state.config) {
            Ok(info) => info,
            Err(err) => {
                state.redis_connected.store(false, Ordering::SeqCst);
                error!("[SpriteBoardWS] Redis configuration error: {}", err);
                tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
                backoff_secs = (backoff_secs * 2).min(10);
                continue;
            }
        };

        let client = match Client::open(conn_info) {
            Ok(c) => c,
            Err(err) => {
                state.redis_connected.store(false, Ordering::SeqCst);
                warn!("[SpriteBoardWS] Failed to create Redis client: {}", err);
                tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
                backoff_secs = (backoff_secs * 2).min(10);
                continue;
            }
        };

        let mut pubsub = match client.get_async_pubsub().await {
            Ok(ps) => ps,
            Err(err) => {
                state.redis_connected.store(false, Ordering::SeqCst);
                warn!("[SpriteBoardWS] Failed to connect Redis PubSub: {}", err);
                tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
                backoff_secs = (backoff_secs * 2).min(10);
                continue;
            }
        };

        if let Err(err) = pubsub.subscribe(&state.config.events_channel).await {
            state.redis_connected.store(false, Ordering::SeqCst);
            warn!(
                "[SpriteBoardWS] Failed to subscribe to Redis channel {}: {}",
                state.config.events_channel, err
            );
            tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
            backoff_secs = (backoff_secs * 2).min(10);
            continue;
        }

        state.redis_connected.store(true, Ordering::SeqCst);
        backoff_secs = 1;
        info!(
            "[SpriteBoardWS] Subscribed to Redis channel {}",
            state.config.events_channel
        );

        let mut msg_stream = pubsub.on_message();
        while let Some(msg) = msg_stream.next().await {
            match msg.get_payload::<String>() {
                Ok(payload) => {
                    let _ = state.broadcast_tx.send(payload);
                }
                Err(err) => {
                    warn!("[SpriteBoardWS] Failed to decode Redis PubSub payload: {}", err);
                }
            }
        }

        state.redis_connected.store(false, Ordering::SeqCst);
        warn!("[SpriteBoardWS] Redis PubSub stream disconnected; reconnecting...");
        tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
    }
}

async fn health_handler(State(state): State<AppState>) -> impl IntoResponse {
    let connected_clients = state.connected_clients.load(Ordering::SeqCst);
    Json(HealthResponse {
        connected_clients,
        ok: true,
        service: "spriteboard-ws",
        status: "ok",
    })
}

async fn ready_handler(State(state): State<AppState>) -> impl IntoResponse {
    let connected_clients = state.connected_clients.load(Ordering::SeqCst);
    let redis_connected = state.redis_connected.load(Ordering::SeqCst);
    let status_code = if redis_connected {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    (
        status_code,
        Json(ReadyResponse {
            connected_clients,
            ok: redis_connected,
            redis_connected,
            service: "spriteboard-ws",
            status: if redis_connected { "ready" } else { "degraded" },
        }),
    )
}

async fn ws_handler(ws: WebSocketUpgrade, State(state): State<AppState>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, state))
}

async fn handle_socket(socket: WebSocket, state: AppState) {
    let (_guard, client_count) = ClientCountGuard::new(state.connected_clients.clone());
    let (mut ws_sender, mut ws_receiver) = socket.split();
    let mut broadcast_rx = state.broadcast_tx.subscribe();

    let welcome = build_welcome_payload(client_count);
    if ws_sender.send(Message::Text(welcome.into())).await.is_err() {
        return;
    }

    let mut heartbeat = tokio::time::interval(Duration::from_secs(30));
    heartbeat.tick().await;

    loop {
        tokio::select! {
            recv = broadcast_rx.recv() => {
                match recv {
                    Ok(payload) => {
                        if ws_sender.send(Message::Text(payload.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(skipped)) => {
                        warn!("[SpriteBoardWS] Client lagged by {} messages", skipped);
                    }
                    Err(broadcast::error::RecvError::Closed) => {
                        break;
                    }
                }
            }
            _ = heartbeat.tick() => {
                if ws_sender.send(Message::Ping(Vec::new().into())).await.is_err() {
                    break;
                }
            }
            incoming = ws_receiver.next() => {
                match incoming {
                    Some(Ok(Message::Text(text))) => {
                        if let Some(reply) = handle_client_text(text.as_str()) {
                            if ws_sender.send(Message::Text(reply.into())).await.is_err() {
                                break;
                            }
                        }
                    }
                    Some(Ok(Message::Ping(data))) => {
                        if ws_sender.send(Message::Pong(data)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => {
                        break;
                    }
                    Some(Ok(_)) => {}
                }
            }
        }
    }
}

#[tokio::main]
async fn main() {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    tracing_subscriber::fmt().with_env_filter(filter).init();

    let config = load_config();
    let addr_str = format!("{}:{}", config.ws_host, config.ws_port);
    let addr: SocketAddr = addr_str.parse().expect("Invalid WS_HOST or WS_PORT address.");

    let (broadcast_tx, _) = broadcast::channel::<String>(256);
    let state = AppState {
        broadcast_tx,
        config: config.clone(),
        connected_clients: Arc::new(AtomicUsize::new(0)),
        redis_connected: Arc::new(AtomicBool::new(false)),
    };

    tokio::spawn(run_redis_subscriber(state.clone()));

    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/ready", get(ready_handler))
        .route("/ws", get(ws_handler))
        .with_state(state);

    let listener = TcpListener::bind(addr)
        .await
        .expect("Failed to bind WebSocket listener.");
    info!("[SpriteBoardWS] Listening on ws://{}", addr);

    axum::serve(listener, app)
        .await
        .expect("WebSocket server exited unexpectedly.");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_welcome_payload_with_client_count() {
        let json = build_welcome_payload(4);
        let parsed: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed["event"], "ws:connected");
        assert_eq!(parsed["connectedClients"], 4);
    }

    #[test]
    fn handles_ping_text_message() {
        let reply = handle_client_text("{\"type\":\"ping\"}").unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(parsed["event"], "pong");
        assert!(handle_client_text("{\"type\":\"unknown\"}").is_none());
    }

    #[test]
    fn rejects_empty_redis_host() {
        let cfg = AppConfig {
            events_channel: "spriteboard:events".to_string(),
            redis_host: String::new(),
            redis_password: None,
            redis_port: 6379,
            ws_host: "0.0.0.0".to_string(),
            ws_port: 3003,
        };
        assert!(build_redis_connection_info(&cfg).is_err());
    }
}
