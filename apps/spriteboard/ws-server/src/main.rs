mod auth;
mod room;
mod storage;

use crate::auth::{authenticate_from_headers, AuthenticatedUser};
use crate::room::{
    current_epoch_ms, load_canvas_meta, mark_canvas_archived_in_db, CanvasLifecycle, CanvasMeta,
    CanvasRoom, IncomingPixel, RechargeSnapshot,
};
use crate::storage::{encode_snapshot_frame, load_canvas_buffer};
use axum::{
    extract::{
        ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade},
        Path, Query, State,
    },
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use sqlx::{
    mysql::{MySqlConnectOptions, MySqlPoolOptions},
    MySqlPool,
};
use std::{collections::HashMap, env, net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;

struct AppState {
    app_pool: MySqlPool,
    central_pool: MySqlPool,
    cookie_name: String,
    data_dir: PathBuf,
    recharge_interval_ms: u64,
    rooms: RwLock<HashMap<String, Arc<CanvasRoom>>>,
    session_secret: String,
}

#[derive(Deserialize)]
struct WsQueryParams {
    user: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum ClientWsMessage {
    PlacePixels { pixels: Vec<IncomingPixel> },
}

#[derive(Serialize)]
struct HealthResponse {
    active_connections: usize,
    active_rooms: usize,
    ok: bool,
    service: &'static str,
    status: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RoomJoinedPayload {
    authenticated: bool,
    connection_id: String,
    connections: usize,
    recharge: Option<RechargeSnapshot>,
    room: String,
    #[serde(rename = "type")]
    event_type: &'static str,
    user: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PlacementAcceptedPayload {
    placed_count: usize,
    recharge: RechargeSnapshot,
    #[serde(rename = "type")]
    event_type: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WsErrorPayload {
    code: &'static str,
    message: String,
    #[serde(rename = "type")]
    event_type: &'static str,
}

fn sanitize_user_label(raw: Option<String>) -> String {
    let trimmed = raw.unwrap_or_default().trim().to_string();
    if trimmed.is_empty() {
        return "guest".to_string();
    }
    trimmed.chars().take(64).collect()
}

async fn health_handler(State(state): State<Arc<AppState>>) -> Json<HealthResponse> {
    let rooms_snapshot: Vec<Arc<CanvasRoom>> = {
        let guard = state.rooms.read().await;
        guard.values().cloned().collect()
    };

    let active_rooms = rooms_snapshot.len();
    let mut active_connections = 0usize;
    for room in rooms_snapshot {
        active_connections += room.connection_count().await;
    }

    Json(HealthResponse {
        active_connections,
        active_rooms,
        ok: true,
        service: "spriteboard-ws",
        status: "ok",
    })
}

async fn get_or_load_room_with_meta(
    state: &Arc<AppState>,
    meta: CanvasMeta,
) -> Arc<CanvasRoom> {
    let room_uuid = meta.uuid.clone();
    {
        let guard = state.rooms.read().await;
        if let Some(existing) = guard.get(&room_uuid) {
            if !existing.is_closed()
                && existing.meta.width == meta.width
                && existing.meta.height == meta.height
            {
                existing.update_live_meta(meta).await;
                return existing.clone();
            }
        }
    }

    let mut rooms = state.rooms.write().await;
    if let Some(existing) = rooms.get(&room_uuid) {
        if !existing.is_closed()
            && existing.meta.width == meta.width
            && existing.meta.height == meta.height
        {
            existing.update_live_meta(meta).await;
            return existing.clone();
        }
    }

    let created = Arc::new(CanvasRoom::new(
        meta,
        state.data_dir.clone(),
        state.recharge_interval_ms,
    ));
    rooms.insert(room_uuid, created.clone());
    created
}

async fn close_and_remove_room(state: &Arc<AppState>, room_uuid: &str, reason: &'static str) {
    let existing = {
        let mut rooms = state.rooms.write().await;
        rooms.remove(room_uuid)
    };
    if let Some(room) = existing {
        room.broadcast_and_close(reason);
        println!(
            "[SpriteboardWS] ROOM_CLOSED_LIFECYCLE | room={} | reason={}",
            room_uuid, reason
        );
    }
}

async fn ws_room_handler(
    ws: WebSocketUpgrade,
    Path(raw_uuid): Path<String>,
    Query(query): Query<WsQueryParams>,
    headers: HeaderMap,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    let parsed_uuid = match Uuid::parse_str(raw_uuid.trim()) {
        Ok(valid) => valid.to_string(),
        Err(_) => return (StatusCode::BAD_REQUEST, "Invalid canvas UUID").into_response(),
    };

    let meta = match load_canvas_meta(&state.app_pool, &parsed_uuid).await {
        Ok(Some(m)) => m,
        Ok(None) => return (StatusCode::NOT_FOUND, "Canvas not found").into_response(),
        Err(err) => {
            eprintln!("[SpriteboardWS] Failed loading canvas {}: {}", parsed_uuid, err);
            return (StatusCode::INTERNAL_SERVER_ERROR, "Failed to load canvas").into_response();
        }
    };

    let now_ms = current_epoch_ms();
    if !meta.is_active || meta.visibility_mode == "HIDDEN" {
        close_and_remove_room(&state, &parsed_uuid, "UNAVAILABLE").await;
        println!("[SpriteboardWS] REJECTED_WS_HIDDEN | room={}", parsed_uuid);
        return (StatusCode::NOT_FOUND, "Canvas not found").into_response();
    }

    match meta.compute_lifecycle(now_ms) {
        CanvasLifecycle::Scheduled => {
            close_and_remove_room(&state, &parsed_uuid, "SCHEDULED").await;
            println!(
                "[SpriteboardWS] REJECTED_WS_SCHEDULED | room={} | visibility={}",
                parsed_uuid, meta.visibility_mode
            );
            if meta.visibility_mode == "VISIBLE_ON_START" {
                return (StatusCode::NOT_FOUND, "Canvas not found").into_response();
            }
            return (StatusCode::FORBIDDEN, "Canvas is scheduled and not active yet").into_response();
        }
        CanvasLifecycle::Archived => {
            mark_canvas_archived_in_db(&state.app_pool, &parsed_uuid).await;
            close_and_remove_room(&state, &parsed_uuid, "ARCHIVED").await;
            println!("[SpriteboardWS] REJECTED_WS_ARCHIVED | room={}", parsed_uuid);
            return (StatusCode::LOCKED, "Canvas is archived and read-only").into_response();
        }
        CanvasLifecycle::Active => {}
    }

    let auth_user = authenticate_from_headers(
        &headers,
        &state.session_secret,
        &state.cookie_name,
        &state.central_pool,
    )
    .await;

    let room = get_or_load_room_with_meta(&state, meta).await;

    let fallback_label = sanitize_user_label(query.user);
    let user_label = auth_user
        .as_ref()
        .map(|u| u.username.clone())
        .unwrap_or(fallback_label);

    ws.on_upgrade(move |socket| handle_socket(socket, state, room, auth_user, user_label))
        .into_response()
}

async fn snapshot_handler(
    Path(raw_param): Path<String>,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    let trimmed = raw_param.trim();
    let uuid_part = trimmed.strip_suffix(".bin").unwrap_or(trimmed);
    let parsed_uuid = match Uuid::parse_str(uuid_part) {
        Ok(valid) => valid.to_string(),
        Err(_) => return (StatusCode::BAD_REQUEST, "Invalid canvas UUID").into_response(),
    };

    let meta = match load_canvas_meta(&state.app_pool, &parsed_uuid).await {
        Ok(Some(m)) => m,
        Ok(None) => return (StatusCode::NOT_FOUND, "Canvas not found").into_response(),
        Err(err) => {
            eprintln!("[SpriteboardWS] Failed loading snapshot meta {}: {}", parsed_uuid, err);
            return (StatusCode::INTERNAL_SERVER_ERROR, "Failed to load canvas").into_response();
        }
    };

    let now_ms = current_epoch_ms();
    if !meta.is_publicly_visible(now_ms) {
        return (StatusCode::NOT_FOUND, "Canvas not found").into_response();
    }

    let lifecycle = meta.compute_lifecycle(now_ms);
    if lifecycle == CanvasLifecycle::Scheduled {
        return (StatusCode::FORBIDDEN, "Canvas has not started yet").into_response();
    }
    if lifecycle == CanvasLifecycle::Archived {
        mark_canvas_archived_in_db(&state.app_pool, &parsed_uuid).await;
    }

    let existing_room = { state.rooms.read().await.get(&parsed_uuid).cloned() };
    let snapshot_result = if let Some(room) = existing_room {
        room.snapshot_frame().await
    } else {
        let data_dir = state.data_dir.clone();
        let uuid_clone = parsed_uuid.clone();
        let width = meta.width;
        let height = meta.height;
        match tokio::task::spawn_blocking(move || {
            let buffer = load_canvas_buffer(&data_dir, &uuid_clone, width, height);
            encode_snapshot_frame(width, height, &buffer)
        })
        .await
        {
            Ok(res) => res,
            Err(join_err) => Err(std::io::Error::new(std::io::ErrorKind::Other, join_err)),
        }
    };

    match snapshot_result {
        Ok(bytes) => (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "application/octet-stream")],
            bytes,
        )
            .into_response(),
        Err(err) => {
            eprintln!("[SpriteboardWS] Failed encoding snapshot {}: {}", parsed_uuid, err);
            (StatusCode::INTERNAL_SERVER_ERROR, "Failed generating snapshot").into_response()
        }
    }
}

fn send_ws_json<T: Serialize>(tx: &mpsc::UnboundedSender<Message>, payload: &T) {
    if let Ok(serialized) = serde_json::to_string(payload) {
        let _ = tx.send(Message::Text(serialized.into()));
    }
}

async fn handle_socket(
    socket: WebSocket,
    state: Arc<AppState>,
    room: Arc<CanvasRoom>,
    auth_user: Option<AuthenticatedUser>,
    user_label: String,
) {
    let room_uuid = room.meta.uuid.clone();
    let connection_id = Uuid::new_v4().to_string();
    let is_authenticated = auth_user.is_some();

    let room_connections = room
        .register_connection(connection_id.clone(), user_label.clone())
        .await;

    println!(
        "[SpriteboardWS] CONNECTED | room={} | conn={} | user={} | auth={} | room_connections={}",
        room_uuid, connection_id, user_label, is_authenticated, room_connections
    );

    let initial_recharge = match &auth_user {
        Some(user) => Some(room.get_recharge_snapshot(user.id).await),
        None => None,
    };

    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();

    let joined_payload = RoomJoinedPayload {
        authenticated: is_authenticated,
        connection_id: connection_id.clone(),
        connections: room_connections,
        recharge: initial_recharge,
        room: room_uuid.clone(),
        event_type: "room_joined",
        user: user_label.clone(),
    };
    send_ws_json(&tx, &joined_payload);

    match room.snapshot_frame().await {
        Ok(snapshot) => {
            let _ = tx.send(Message::Binary(snapshot.into()));
        }
        Err(err) => {
            eprintln!("[SpriteboardWS] Failed encoding snapshot for {}: {}", room_uuid, err);
        }
    }

    let mut broadcast_rx = room.broadcaster.subscribe();
    let mut writer_closed_rx = room.subscribe_closed();
    let mut reader_closed_rx = room.subscribe_closed();

    let writer_task = tokio::spawn(async move {
        loop {
            tokio::select! {
                Some(direct_msg) = rx.recv() => {
                    if sender.send(direct_msg).await.is_err() {
                        break;
                    }
                }
                broadcast_res = broadcast_rx.recv() => {
                    match broadcast_res {
                        Ok(text) => {
                            if sender.send(Message::Text(text.into())).await.is_err() {
                                break;
                            }
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    }
                }
                changed = writer_closed_rx.changed() => {
                    if changed.is_ok() && *writer_closed_rx.borrow() {
                        while let Ok(text) = broadcast_rx.try_recv() {
                            if sender.send(Message::Text(text.into())).await.is_err() {
                                break;
                            }
                        }
                        let _ = sender
                            .send(Message::Close(Some(CloseFrame {
                                code: 4001,
                                reason: "Canvas lifecycle closed".into(),
                            })))
                            .await;
                        break;
                    }
                }
                else => break,
            }
        }
    });

    loop {
        tokio::select! {
            changed = reader_closed_rx.changed() => {
                if changed.is_ok() && *reader_closed_rx.borrow() {
                    break;
                }
            }
            next_msg = receiver.next() => {
                let Some(incoming) = next_msg else {
                    break;
                };
                match incoming {
                    Ok(Message::Text(text)) => {
                        let parsed = serde_json::from_str::<ClientWsMessage>(text.as_str());
                        match parsed {
                            Ok(ClientWsMessage::PlacePixels { pixels }) => {
                                let Some(user) = &auth_user else {
                                    println!(
                                        "[SpriteboardWS] REJECTED_GUEST_WRITE | room={} | conn={}",
                                        room_uuid, connection_id
                                    );
                                    send_ws_json(
                                        &tx,
                                        &WsErrorPayload {
                                            code: "AUTH_REQUIRED",
                                            message: "Authentication required to place pixels.".to_string(),
                                            event_type: "error",
                                        },
                                    );
                                    continue;
                                };

                                match room.place_pixels(user.id, pixels).await {
                                    Ok((placed, recharge)) => {
                                        send_ws_json(
                                            &tx,
                                            &PlacementAcceptedPayload {
                                                placed_count: placed.len(),
                                                recharge,
                                                event_type: "placement_accepted",
                                            },
                                        );
                                    }
                                    Err((code, message)) => {
                                        send_ws_json(
                                            &tx,
                                            &WsErrorPayload {
                                                code,
                                                message,
                                                event_type: "error",
                                            },
                                        );
                                    }
                                }
                            }
                            Err(_) => {
                                send_ws_json(
                                    &tx,
                                    &WsErrorPayload {
                                        code: "INVALID_MESSAGE",
                                        message: "Invalid WebSocket message format.".to_string(),
                                        event_type: "error",
                                    },
                                );
                            }
                        }
                    }
                    Ok(Message::Ping(payload)) => {
                        let _ = tx.send(Message::Pong(payload));
                    }
                    Ok(Message::Close(_)) => break,
                    Ok(_) => {}
                    Err(_) => break,
                }
            }
        }
    }

    drop(tx);
    let _ = writer_task.await;

    let remaining = room.unregister_connection(&connection_id).await;
    if remaining == 0 {
        let mut rooms = state.rooms.write().await;
        if let Some(current_room) = rooms.get(&room_uuid) {
            if current_room.connection_count().await == 0 {
                rooms.remove(&room_uuid);
            }
        }
    }

    println!(
        "[SpriteboardWS] DISCONNECTED | room={} | conn={} | user={} | auth={} | room_connections={}",
        room_uuid, connection_id, user_label, is_authenticated, remaining
    );
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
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

async fn build_mysql_pool(
    host: &str,
    port: u16,
    user: &str,
    password: &str,
    database: &str,
) -> MySqlPool {
    let options = MySqlConnectOptions::new()
        .host(host)
        .port(port)
        .username(user)
        .password(password)
        .database(database);

    MySqlPoolOptions::new()
        .max_connections(10)
        .connect_with(options)
        .await
        .unwrap_or_else(|err| {
            panic!("Failed to connect to MySQL database ({}): {}", database, err);
        })
}

#[tokio::main]
async fn main() {
    let host = env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
    let port: u16 = env::var("PORT")
        .ok()
        .and_then(|val| val.parse().ok())
        .unwrap_or(3003);

    let db_host = env::var("DB_HOST").unwrap_or_default();
    let db_port: u16 = env::var("DB_PORT")
        .ok()
        .and_then(|val| val.parse().ok())
        .unwrap_or(3306);
    let db_user = env::var("DB_USER").unwrap_or_default();
    let db_password = env::var("DB_PASSWORD").unwrap_or_default();
    let central_db_name = env::var("CENTRAL_DB_NAME")
        .or_else(|_| env::var("DB_NAME"))
        .unwrap_or_default();
    let app_db_name = env::var("APP_DB_NAME")
        .or_else(|_| env::var("SPRITEBOARD_DB_NAME"))
        .unwrap_or_default();

    let session_secret = env::var("SESSION_SECRET").unwrap_or_default();
    let cookie_name = env::var("SESSION_COOKIE_NAME")
        .or_else(|_| env::var("SESSION_COOKIE_NAME_SPRITEBOARD"))
        .unwrap_or_default();

    let data_dir = PathBuf::from(
        env::var("SPRITEBOARD_DATA_DIR").unwrap_or_else(|_| "/app/data".to_string()),
    );
    let recharge_seconds: u64 = env::var("SPRITEBOARD_PIXEL_RECHARGE_SECONDS")
        .ok()
        .and_then(|val| val.parse().ok())
        .unwrap_or(10)
        .max(1);

    let central_pool = build_mysql_pool(&db_host, db_port, &db_user, &db_password, &central_db_name).await;
    let app_pool = build_mysql_pool(&db_host, db_port, &db_user, &db_password, &app_db_name).await;

    let addr: SocketAddr = format!("{}:{}", host, port)
        .parse()
        .expect("Invalid bind address for Spriteboard WebSocket server");

    let state = Arc::new(AppState {
        app_pool,
        central_pool,
        cookie_name,
        data_dir,
        recharge_interval_ms: recharge_seconds * 1000,
        rooms: RwLock::new(HashMap::new()),
        session_secret,
    });

    let watcher_state = state.clone();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(3));
        loop {
            ticker.tick().await;
            let entries: Vec<(String, Arc<CanvasRoom>)> = {
                let guard = watcher_state.rooms.read().await;
                guard.iter().map(|(k, v)| (k.clone(), v.clone())).collect()
            };

            let now_ms = current_epoch_ms();
            for (room_uuid, room) in entries {
                match load_canvas_meta(&watcher_state.app_pool, &room_uuid).await {
                    Ok(Some(latest_meta)) => {
                        let lifecycle = latest_meta.compute_lifecycle(now_ms);
                        let is_allowed = latest_meta.is_ws_allowed(now_ms);
                        room.update_live_meta(latest_meta).await;
                        if !is_allowed {
                            if lifecycle == CanvasLifecycle::Archived {
                                mark_canvas_archived_in_db(&watcher_state.app_pool, &room_uuid).await;
                                close_and_remove_room(&watcher_state, &room_uuid, "ARCHIVED").await;
                            } else {
                                close_and_remove_room(&watcher_state, &room_uuid, "UNAVAILABLE").await;
                            }
                        }
                    }
                    Ok(None) => {
                        close_and_remove_room(&watcher_state, &room_uuid, "UNAVAILABLE").await;
                    }
                    Err(err) => {
                        eprintln!("[SpriteboardWS] Lifecycle check query failed for {}: {}", room_uuid, err);
                    }
                }
            }
        }
    });

    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/snapshots/{uuid}", get(snapshot_handler))
        .route("/ws/c/{uuid}", get(ws_room_handler))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind Spriteboard WebSocket listener");

    println!("[SpriteboardWS] Server listening on ws://{}", addr);

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("Spriteboard WebSocket server exited with error");
}
