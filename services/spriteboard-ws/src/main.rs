use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path, State,
    },
    http::StatusCode,
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    env,
    net::SocketAddr,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    time::Duration,
};
use tokio::sync::{broadcast, RwLock};

const MAX_ROOM_CHANNEL_CAPACITY: usize = 512;
const HEARTBEAT_INTERVAL_SECS: u64 = 25;
const REDIS_EVENTS_CHANNEL: &str = "spriteboard:canvas:events";

#[derive(Clone)]
struct AppState {
    active_connections: Arc<AtomicUsize>,
    rooms: Arc<RwLock<HashMap<String, broadcast::Sender<String>>>>,
}

#[derive(Deserialize)]
struct RedisCanvasEnvelope {
    canvas_uuid: String,
    payload: serde_json::Value,
}

#[derive(Serialize)]
struct HealthResponse {
    app: &'static str,
    connections: usize,
    ok: bool,
    status: &'static str,
}

fn is_valid_uuid(input: &str) -> bool {
    if input.len() != 36 {
        return false;
    }
    let bytes = input.as_bytes();
    for (idx, b) in bytes.iter().enumerate() {
        if idx == 8 || idx == 13 || idx == 18 || idx == 23 {
            if *b != b'-' {
                return false;
            }
        } else if !b.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}

fn build_redis_url() -> String {
    let host = env::var("REDIS_HOST").unwrap_or_default();
    let port = env::var("REDIS_PORT").unwrap_or_else(|_| "6379".to_string());
    let password = env::var("REDIS_PASSWORD").unwrap_or_default();

    if password.is_empty() {
        format!("redis://{}:{}/", host, port)
    } else {
        format!("redis://:{}@{}:{}/", password, host, port)
    }
}

async fn get_or_create_room(state: &AppState, canvas_uuid: &str) -> broadcast::Sender<String> {
    {
        let read_guard = state.rooms.read().await;
        if let Some(tx) = read_guard.get(canvas_uuid) {
            return tx.clone();
        }
    }

    let mut write_guard = state.rooms.write().await;
    if let Some(tx) = write_guard.get(canvas_uuid) {
        return tx.clone();
    }

    let (tx, _rx) = broadcast::channel(MAX_ROOM_CHANNEL_CAPACITY);
    write_guard.insert(canvas_uuid.to_string(), tx.clone());
    tx
}

async fn cleanup_room_if_empty(state: &AppState, canvas_uuid: &str) {
    let mut write_guard = state.rooms.write().await;
    if let Some(tx) = write_guard.get(canvas_uuid) {
        if tx.receiver_count() == 0 {
            write_guard.remove(canvas_uuid);
        }
    }
}

async fn health_handler(State(state): State<AppState>) -> impl IntoResponse {
    let connections = state.active_connections.load(Ordering::Relaxed);
    (
        StatusCode::OK,
        Json(HealthResponse {
            app: "SpriteBoardWS",
            connections,
            ok: true,
            status: "ok",
        }),
    )
}

async fn ws_canvas_handler(
    ws: WebSocketUpgrade,
    Path(canvas_uuid): Path<String>,
    State(state): State<AppState>,
) -> impl IntoResponse {
    let normalized = canvas_uuid.trim().to_lowercase();
    if !is_valid_uuid(&normalized) {
        return (StatusCode::BAD_REQUEST, "Invalid canvas UUID").into_response();
    }

    ws.max_message_size(4096)
        .max_frame_size(4096)
        .on_upgrade(move |socket| handle_canvas_socket(socket, normalized, state))
}

async fn handle_canvas_socket(socket: WebSocket, canvas_uuid: String, state: AppState) {
    state.active_connections.fetch_add(1, Ordering::Relaxed);
    let room_tx = get_or_create_room(&state, &canvas_uuid).await;
    let mut room_rx = room_tx.subscribe();

    let (mut ws_sender, mut ws_receiver) = socket.split();

    let welcome = serde_json::json!({
        "type": "connected",
        "canvas_uuid": canvas_uuid,
    })
    .to_string();

    if ws_sender.send(Message::Text(welcome)).await.is_err() {
        state.active_connections.fetch_sub(1, Ordering::Relaxed);
        cleanup_room_if_empty(&state, &canvas_uuid).await;
        return;
    }

    let mut heartbeat = tokio::time::interval(Duration::from_secs(HEARTBEAT_INTERVAL_SECS));

    loop {
        tokio::select! {
            _ = heartbeat.tick() => {
                if ws_sender.send(Message::Ping(Vec::new())).await.is_err() {
                    break;
                }
            }
            broadcast_msg = room_rx.recv() => {
                match broadcast_msg {
                    Ok(payload) => {
                        if ws_sender.send(Message::Text(payload)).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        let resync = serde_json::json!({
                            "type": "resync_required",
                            "canvas_uuid": canvas_uuid,
                        }).to_string();
                        if ws_sender.send(Message::Text(resync)).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
            incoming = ws_receiver.next() => {
                match incoming {
                    Some(Ok(Message::Ping(data))) => {
                        if ws_sender.send(Message::Pong(data)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(Message::Pong(_))) => {}
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(Message::Text(_))) | Some(Ok(Message::Binary(_))) => {}
                    Some(Err(_)) => break,
                }
            }
        }
    }

    drop(room_rx);
    state.active_connections.fetch_sub(1, Ordering::Relaxed);
    cleanup_room_if_empty(&state, &canvas_uuid).await;
}

async fn run_redis_subscriber(state: AppState) {
    let redis_url = build_redis_url();
    loop {
        match redis::Client::open(redis_url.as_str()) {
            Ok(client) => match client.get_async_pubsub().await {
                Ok(mut pubsub) => {
                    if let Err(err) = pubsub.subscribe(REDIS_EVENTS_CHANNEL).await {
                        eprintln!("[SpriteBoardWS] Redis subscribe error: {}", err);
                        tokio::time::sleep(Duration::from_secs(2)).await;
                        continue;
                    }
                    println!("[SpriteBoardWS] Subscribed to Redis channel {}", REDIS_EVENTS_CHANNEL);
                    let mut msg_stream = pubsub.on_message();
                    while let Some(msg) = msg_stream.next().await {
                        let raw: Result<String, _> = msg.get_payload();
                        if let Ok(text) = raw {
                            if let Ok(envelope) = serde_json::from_str::<RedisCanvasEnvelope>(&text) {
                                let target_uuid = envelope.canvas_uuid.trim().to_lowercase();
                                let serialized = envelope.payload.to_string();
                                if target_uuid == "*" {
                                    let read_guard = state.rooms.read().await;
                                    for tx in read_guard.values() {
                                        let _ = tx.send(serialized.clone());
                                    }
                                } else {
                                    let read_guard = state.rooms.read().await;
                                    if let Some(tx) = read_guard.get(&target_uuid) {
                                        let _ = tx.send(serialized);
                                    }
                                }
                            }
                        }
                    }
                    eprintln!("[SpriteBoardWS] Redis PubSub stream ended, reconnecting...");
                }
                Err(err) => {
                    eprintln!("[SpriteBoardWS] Redis PubSub connection error: {}", err);
                }
            },
            Err(err) => {
                eprintln!("[SpriteBoardWS] Invalid Redis configuration: {}", err);
            }
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

#[tokio::main]
async fn main() {
    let port: u16 = env::var("WS_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3003);

    let state = AppState {
        active_connections: Arc::new(AtomicUsize::new(0)),
        rooms: Arc::new(RwLock::new(HashMap::new())),
    };

    let subscriber_state = state.clone();
    tokio::spawn(async move {
        run_redis_subscriber(subscriber_state).await;
    });

    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/ws/canvas/:canvas_uuid", get(ws_canvas_handler))
        .with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    println!("[SpriteBoardWS] Listening on ws://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind WebSocket listener");

    axum::serve(listener, app)
        .await
        .expect("WebSocket server exited with error");
}
