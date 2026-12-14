mod auth;
mod board;
mod chat;
mod config;
mod overlays;
mod s3;

use crate::auth::{authenticate_ws_user, validate_origin, verify_internal_signature, AuthUser};
use crate::board::{
    apply_stamp_to_board, encode_chunk, encode_viewport_chunks,
    get_user_quota, load_active_board, place_pixels, AppRuntimeState, InternalStampRequest,
    PlacePixelsRequest, CHUNK_SIZE,
};
use crate::chat::ChatManager;
use crate::config::AppConfig;
use crate::overlays::{CreateOverlayRoomRequest, OverlayManager, UpdateOverlayRoomRequest};
use crate::s3::TimelapseArchive;
use axum::body::Bytes;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json};
use axum::routing::{get, post};
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::json;
use sqlx::mysql::MySqlPoolOptions;
use std::collections::VecDeque;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{broadcast, mpsc, RwLock};

static NEXT_CONN_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum ClientWsMessage {
    #[serde(rename_all = "camelCase")]
    ChatDelete {
        message_id: String,
    },
    #[serde(rename_all = "camelCase")]
    ChatHistory {
        channel: String,
    },
    #[serde(rename_all = "camelCase")]
    ChatSend {
        channel: String,
        content: String,
    },
    #[serde(rename_all = "camelCase")]
    OverlayCloseRoom {
        room_id: String,
    },
    OverlayCreateRoom(CreateOverlayRoomRequest),
    #[serde(rename_all = "camelCase")]
    OverlayJoinRoom {
        room_id: String,
    },
    #[serde(rename_all = "camelCase")]
    OverlayLeaveRoom {
        room_id: String,
    },
    OverlayListRooms,
    OverlayUpdateRoom(UpdateOverlayRoomRequest),
    Ping,
    PlacePixels(PlacePixelsRequest),
    RequestChunks {
        chunks: Vec<ChunkCoord>,
    },
    #[serde(rename_all = "camelCase")]
    RequestViewport {
        max_cx: i32,
        max_cy: i32,
        min_cx: i32,
        min_cy: i32,
    },
}

#[derive(Deserialize)]
struct ChunkCoord {
    cx: i32,
    cy: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InternalSyncRequest {
    actor_user_id: Option<i32>,
    canvas_id: i32,
    data: Option<serde_json::Value>,
    event: String,
    user_id: Option<i32>,
}

async fn health_handler() -> impl IntoResponse {
    Json(json!({
        "app": "SpriteboardWS",
        "ok": true,
        "status": "ok"
    }))
}

async fn ws_upgrade_handler(
    ws: WebSocketUpgrade,
    headers: HeaderMap,
    State(state): State<Arc<AppRuntimeState>>,
) -> impl IntoResponse {
    if !validate_origin(&headers, &state.config.allowed_origins) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Invalid WebSocket origin.", "ok": false })),
        )
            .into_response();
    }

    let auth_user = authenticate_ws_user(
        &headers,
        &state.config,
        &state.central_pool,
        &state.redis_client,
    )
    .await;

    ws.max_message_size(64 * 1024)
        .max_frame_size(64 * 1024)
        .on_upgrade(move |socket| handle_ws_client(socket, state, auth_user))
        .into_response()
}

fn check_rate_limit(window: &mut VecDeque<Instant>, limit: usize, span: Duration) -> bool {
    let now = Instant::now();
    while let Some(front) = window.front() {
        if now.duration_since(*front) > span {
            window.pop_front();
        } else {
            break;
        }
    }
    if window.len() >= limit {
        return false;
    }
    window.push_back(now);
    true
}

async fn handle_ws_client(
    socket: WebSocket,
    state: Arc<AppRuntimeState>,
    auth_user: Option<AuthUser>,
) {
    let (mut ws_sender, mut ws_receiver) = socket.split();
    let (out_tx, mut out_rx) = mpsc::channel::<String>(256);
    let mut broadcast_rx = state.broadcast_tx.subscribe();
    let conn_id = NEXT_CONN_ID.fetch_add(1, Ordering::Relaxed);
    state.overlays.register_connection(conn_id, out_tx.clone()).await;
    if let Some(user) = auth_user.as_ref() {
        state.chat.register_connection(conn_id, user.id, out_tx.clone()).await;
    }

    let sender_task = tokio::spawn(async move {
        loop {
            tokio::select! {
                Some(msg) = out_rx.recv() => {
                    if ws_sender.send(Message::Text(msg)).await.is_err() {
                        break;
                    }
                }
                res = broadcast_rx.recv() => {
                    match res {
                        Ok(msg) => {
                            if ws_sender.send(Message::Text(msg)).await.is_err() {
                                break;
                            }
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(broadcast::error::RecvError::Closed) => break,
                    }
                }
            }
        }
    });

    {
        let (meta_opt, revision) = {
            let guard = state.board.read().await;
            match guard.as_ref() {
                Some(b) => (Some(b.meta.clone()), b.revision),
                None => (None, 0),
            }
        };

        let quota = match (&auth_user, &meta_opt) {
            (Some(user), Some(meta)) => get_user_quota(&state.app_pool, meta, user.id).await.ok(),
            _ => None,
        };

        let welcome = json!({
            "type": "welcome",
            "canvas": meta_opt,
            "chunkSize": CHUNK_SIZE,
            "revision": revision,
            "authenticated": auth_user.is_some(),
            "user": auth_user,
            "quota": quota,
        })
        .to_string();

        let _ = out_tx.send(welcome).await;

        if let (Some(user), Some(meta)) = (&auth_user, &meta_opt) {
            if let Some(resumed_room) = state
                .overlays
                .on_user_connected(conn_id, user.id, meta.id)
                .await
            {
                let resumed_msg = json!({
                    "type": "overlay_room_joined",
                    "isHost": true,
                    "room": resumed_room,
                })
                .to_string();
                let _ = out_tx.send(resumed_msg).await;
            }
        }
    }

    let mut chunk_window: VecDeque<Instant> = VecDeque::new();
    let mut place_window: VecDeque<Instant> = VecDeque::new();
    let mut overlay_update_window: VecDeque<Instant> = VecDeque::new();
    let mut chat_cooldown_window: VecDeque<Instant> = VecDeque::new();
    let mut chat_burst_window: VecDeque<Instant> = VecDeque::new();
    let mut chat_history_window: VecDeque<Instant> = VecDeque::new();
    let mut chat_delete_window: VecDeque<Instant> = VecDeque::new();

    while let Some(Ok(msg)) = ws_receiver.next().await {
        match msg {
            Message::Text(text) => {
                if text.len() > 64 * 1024 {
                    continue;
                }
                let Ok(parsed) = serde_json::from_str::<ClientWsMessage>(&text) else {
                    let err_msg = json!({
                        "type": "error",
                        "code": "INVALID_MESSAGE",
                        "message": "Invalid WebSocket payload."
                    })
                    .to_string();
                    let _ = out_tx.send(err_msg).await;
                    continue;
                };

                match parsed {
                    ClientWsMessage::ChatHistory { channel } => {
                        let Some(user) = auth_user.as_ref() else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_error",
                                        "code": "UNAUTHORIZED",
                                        "message": "Authentication is required to read chat."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        if !check_rate_limit(&mut chat_history_window, 20, Duration::from_secs(10)) {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_error",
                                        "code": "RATE_LIMITED",
                                        "message": "Too many chat history requests."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        }
                        let active_canvas_id = {
                            let guard = state.board.read().await;
                            guard.as_ref().map(|b| b.meta.id)
                        };
                        let Some(canvas_id) = active_canvas_id else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_history",
                                        "channel": channel,
                                        "allianceUuid": serde_json::Value::Null,
                                        "allianceName": serde_json::Value::Null,
                                        "myRole": serde_json::Value::Null,
                                        "messages": [],
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        match state
                            .chat
                            .fetch_history(&state.app_pool, canvas_id, user.id, &channel)
                            .await
                        {
                            Ok(history) => {
                                let _ = out_tx
                                    .send(
                                        json!({
                                            "type": "chat_history",
                                            "channel": history.channel,
                                            "allianceUuid": history.alliance_uuid,
                                            "allianceName": history.alliance_name,
                                            "myRole": history.my_role,
                                            "messages": history.messages,
                                        })
                                        .to_string(),
                                    )
                                    .await;
                            }
                            Err(err) => {
                                let _ = out_tx
                                    .send(
                                        json!({
                                            "type": "chat_error",
                                            "code": err.code,
                                            "message": err.message,
                                        })
                                        .to_string(),
                                    )
                                    .await;
                            }
                        }
                    }
                    ClientWsMessage::ChatSend { channel, content } => {
                        let Some(user) = auth_user.as_ref() else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_error",
                                        "code": "UNAUTHORIZED",
                                        "message": "Authentication is required to send messages."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        if !check_rate_limit(&mut chat_cooldown_window, 1, Duration::from_secs(2))
                            || !check_rate_limit(&mut chat_burst_window, 8, Duration::from_secs(30))
                        {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_error",
                                        "code": "RATE_LIMITED",
                                        "message": "You are sending messages too fast."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        }
                        let active_canvas_id = {
                            let guard = state.board.read().await;
                            guard.as_ref().map(|b| b.meta.id)
                        };
                        let Some(canvas_id) = active_canvas_id else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_error",
                                        "code": "NO_ACTIVE_CANVAS",
                                        "message": "There is no active canvas."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        if let Err(err) = state
                            .chat
                            .send_message(&state.app_pool, canvas_id, user, &channel, &content)
                            .await
                        {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_error",
                                        "code": err.code,
                                        "message": err.message,
                                    })
                                    .to_string(),
                                )
                                .await;
                        }
                    }
                    ClientWsMessage::ChatDelete { message_id } => {
                        let Some(user) = auth_user.as_ref() else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_error",
                                        "code": "UNAUTHORIZED",
                                        "message": "Authentication is required to delete messages."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        if !check_rate_limit(&mut chat_delete_window, 10, Duration::from_secs(10)) {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_error",
                                        "code": "RATE_LIMITED",
                                        "message": "Too many delete requests."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        }
                        let active_canvas_id = {
                            let guard = state.board.read().await;
                            guard.as_ref().map(|b| b.meta.id)
                        };
                        let Some(canvas_id) = active_canvas_id else {
                            continue;
                        };
                        if let Err(err) = state
                            .chat
                            .delete_message(&state.app_pool, canvas_id, user, &message_id)
                            .await
                        {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "chat_error",
                                        "code": err.code,
                                        "message": err.message,
                                    })
                                    .to_string(),
                                )
                                .await;
                        }
                    }
                    ClientWsMessage::OverlayListRooms => {
                        let Some(user) = auth_user.as_ref() else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_error",
                                        "code": "UNAUTHORIZED",
                                        "message": "Authentication is required for broadcast rooms."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        let active_canvas_id = {
                            let guard = state.board.read().await;
                            guard.as_ref().map(|b| b.meta.id)
                        };
                        let Some(canvas_id) = active_canvas_id else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_rooms_list",
                                        "allianceUuid": serde_json::Value::Null,
                                        "rooms": [],
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        match state
                            .overlays
                            .list_rooms_for_user(&state.app_pool, canvas_id, user.id)
                            .await
                        {
                            Ok((alliance_uuid, rooms)) => {
                                let _ = out_tx
                                    .send(
                                        json!({
                                            "type": "overlay_rooms_list",
                                            "allianceUuid": alliance_uuid,
                                            "rooms": rooms,
                                        })
                                        .to_string(),
                                    )
                                    .await;
                            }
                            Err(err) => {
                                let _ = out_tx
                                    .send(
                                        json!({
                                            "type": "overlay_error",
                                            "code": err.code,
                                            "message": err.message,
                                        })
                                        .to_string(),
                                    )
                                    .await;
                            }
                        }
                    }
                    ClientWsMessage::OverlayCreateRoom(req) => {
                        let Some(user) = auth_user.as_ref() else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_error",
                                        "code": "UNAUTHORIZED",
                                        "message": "Authentication is required to create a broadcast room."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        let active_canvas_id = {
                            let guard = state.board.read().await;
                            guard.as_ref().map(|b| b.meta.id)
                        };
                        let Some(canvas_id) = active_canvas_id else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_error",
                                        "code": "NO_ACTIVE_CANVAS",
                                        "message": "No active canvas is configured."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        match state
                            .overlays
                            .create_room(&state.app_pool, &state.config, conn_id, user, canvas_id, req)
                            .await
                        {
                            Ok(room) => {
                                let _ = out_tx
                                    .send(
                                        json!({
                                            "type": "overlay_room_joined",
                                            "isHost": true,
                                            "room": room,
                                        })
                                        .to_string(),
                                    )
                                    .await;
                            }
                            Err(err) => {
                                let _ = out_tx
                                    .send(
                                        json!({
                                            "type": "overlay_error",
                                            "code": err.code,
                                            "message": err.message,
                                        })
                                        .to_string(),
                                    )
                                    .await;
                            }
                        }
                    }
                    ClientWsMessage::OverlayJoinRoom { room_id } => {
                        let Some(user) = auth_user.as_ref() else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_error",
                                        "code": "UNAUTHORIZED",
                                        "message": "Authentication is required to join a broadcast room."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        let active_canvas_id = {
                            let guard = state.board.read().await;
                            guard.as_ref().map(|b| b.meta.id)
                        };
                        let Some(canvas_id) = active_canvas_id else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_error",
                                        "code": "NO_ACTIVE_CANVAS",
                                        "message": "No active canvas is configured."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        match state
                            .overlays
                            .join_room(&state.app_pool, conn_id, user, canvas_id, &room_id)
                            .await
                        {
                            Ok((room, is_host)) => {
                                let _ = out_tx
                                    .send(
                                        json!({
                                            "type": "overlay_room_joined",
                                            "isHost": is_host,
                                            "room": room,
                                        })
                                        .to_string(),
                                    )
                                    .await;
                            }
                            Err(err) => {
                                let _ = out_tx
                                    .send(
                                        json!({
                                            "type": "overlay_error",
                                            "code": err.code,
                                            "message": err.message,
                                        })
                                        .to_string(),
                                    )
                                    .await;
                            }
                        }
                    }
                    ClientWsMessage::OverlayLeaveRoom { room_id } => {
                        let Some(user) = auth_user.as_ref() else {
                            continue;
                        };
                        if let Err(err) = state.overlays.leave_room(conn_id, user.id, &room_id).await {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_error",
                                        "code": err.code,
                                        "message": err.message,
                                    })
                                    .to_string(),
                                )
                                .await;
                        }
                    }
                    ClientWsMessage::OverlayUpdateRoom(req) => {
                        let Some(user) = auth_user.as_ref() else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_error",
                                        "code": "UNAUTHORIZED",
                                        "message": "Authentication is required to update an overlay."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };
                        if !check_rate_limit(&mut overlay_update_window, 120, Duration::from_secs(2)) {
                            continue;
                        }
                        if let Err(err) = state
                            .overlays
                            .update_room(&state.config, &state.archive, user.id, req)
                            .await
                        {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_error",
                                        "code": err.code,
                                        "message": err.message,
                                    })
                                    .to_string(),
                                )
                                .await;
                        }
                    }
                    ClientWsMessage::OverlayCloseRoom { room_id } => {
                        let Some(user) = auth_user.as_ref() else {
                            continue;
                        };
                        if let Err(err) = state
                            .overlays
                            .close_room(&state.archive, user.id, &room_id)
                            .await
                        {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "overlay_error",
                                        "code": err.code,
                                        "message": err.message,
                                    })
                                    .to_string(),
                                )
                                .await;
                        }
                    }
                    ClientWsMessage::Ping => {
                        let _ = out_tx.send(json!({ "type": "pong" }).to_string()).await;
                    }
                    ClientWsMessage::RequestChunks { chunks } => {
                        if !check_rate_limit(&mut chunk_window, 40, Duration::from_secs(5)) {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "error",
                                        "code": "RATE_LIMITED",
                                        "message": "Too many chunk requests."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        }
                        let guard = state.board.read().await;
                        if let Some(board) = guard.as_ref() {
                            for coord in chunks.into_iter().take(32) {
                                if let Some(chunk) = encode_chunk(board, coord.cx, coord.cy) {
                                    let msg = json!({
                                        "type": "chunk_data",
                                        "canvasId": chunk.canvas_id,
                                        "revision": chunk.revision,
                                        "cx": chunk.cx,
                                        "cy": chunk.cy,
                                        "x0": chunk.x0,
                                        "y0": chunk.y0,
                                        "width": chunk.width,
                                        "height": chunk.height,
                                        "data": chunk.data,
                                    })
                                    .to_string();
                                    if out_tx.send(msg).await.is_err() {
                                        break;
                                    }
                                }
                            }
                        }
                    }
                    ClientWsMessage::RequestViewport {
                        max_cx,
                        max_cy,
                        min_cx,
                        min_cy,
                    } => {
                        if !check_rate_limit(&mut chunk_window, 40, Duration::from_secs(5)) {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "error",
                                        "code": "RATE_LIMITED",
                                        "message": "Too many chunk requests."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        }
                        let guard = state.board.read().await;
                        if let Some(board) = guard.as_ref() {
                            let (chunks, truncated) =
                                encode_viewport_chunks(board, min_cx, max_cx, min_cy, max_cy, 256);
                            for chunk in chunks {
                                let msg = json!({
                                    "type": "chunk_data",
                                    "canvasId": chunk.canvas_id,
                                    "revision": chunk.revision,
                                    "cx": chunk.cx,
                                    "cy": chunk.cy,
                                    "x0": chunk.x0,
                                    "y0": chunk.y0,
                                    "width": chunk.width,
                                    "height": chunk.height,
                                    "data": chunk.data,
                                })
                                .to_string();
                                if out_tx.send(msg).await.is_err() {
                                    break;
                                }
                            }
                            let synced_msg = json!({
                                "type": "viewport_synced",
                                "canvasId": board.meta.id,
                                "revision": board.revision,
                                "minCx": min_cx.min(max_cx),
                                "maxCx": min_cx.max(max_cx),
                                "minCy": min_cy.min(max_cy),
                                "maxCy": min_cy.max(max_cy),
                                "truncated": truncated,
                            })
                            .to_string();
                            let _ = out_tx.send(synced_msg).await;
                        }
                    }
                    ClientWsMessage::PlacePixels(req) => {
                        let Some(user) = auth_user.as_ref() else {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "error",
                                        "code": "UNAUTHORIZED",
                                        "message": "Authentication is required to place pixels."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        };

                        if !check_rate_limit(&mut place_window, 10, Duration::from_secs(5)) {
                            let _ = out_tx
                                .send(
                                    json!({
                                        "type": "error",
                                        "code": "RATE_LIMITED",
                                        "message": "Too many pixel placement requests."
                                    })
                                    .to_string(),
                                )
                                .await;
                            continue;
                        }

                        match place_pixels(&state, user, req).await {
                            Ok(outcome) => {
                                let ack = json!({
                                    "type": "placement_ack",
                                    "ok": true,
                                    "revision": outcome.revision,
                                    "quota": outcome.quota,
                                })
                                .to_string();
                                let _ = out_tx.send(ack).await;
                                let _ = state.broadcast_tx.send(outcome.broadcast_json);
                            }
                            Err(err) => {
                                let refreshed_quota = {
                                    let guard = state.board.read().await;
                                    match guard.as_ref() {
                                        Some(b) => {
                                            get_user_quota(&state.app_pool, &b.meta, user.id)
                                                .await
                                                .ok()
                                        }
                                        None => None,
                                    }
                                };
                                let err_msg = json!({
                                    "type": "error",
                                    "code": err.code,
                                    "message": err.message,
                                    "quota": refreshed_quota,
                                })
                                .to_string();
                                let _ = out_tx.send(err_msg).await;
                            }
                        }
                    }
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    state.overlays.unregister_connection(conn_id).await;
    state.chat.unregister_connection(conn_id).await;
    sender_task.abort();
}

async fn internal_sync_handler(
    headers: HeaderMap,
    State(state): State<Arc<AppRuntimeState>>,
    body: Bytes,
) -> impl IntoResponse {
    if !verify_internal_signature(&headers, &body, &state.config.session_secret) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Invalid internal signature.", "ok": false })),
        );
    }

    let Ok(req) = serde_json::from_slice::<InternalSyncRequest>(&body) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Invalid sync payload.", "ok": false })),
        );
    };

    let prev_info = {
        let guard = state.board.read().await;
        guard.as_ref().map(|b| (b.meta.id, b.revision))
    };

    if let Some((prev_id, _)) = prev_info {
        state
            .archive
            .record_admin_event(
                req.canvas_id.max(prev_id),
                &req.event,
                req.actor_user_id,
                req.data.clone().unwrap_or_else(|| json!({})),
            )
            .await;
    } else {
        state
            .archive
            .record_admin_event(
                req.canvas_id,
                &req.event,
                req.actor_user_id,
                req.data.clone().unwrap_or_else(|| json!({})),
            )
            .await;
    }

    if req.event == "participant_updated" {
        let broadcast_payload = json!({
            "type": "participant_updated",
            "canvasId": req.canvas_id,
            "userId": req.user_id,
            "data": req.data,
        })
        .to_string();
        let _ = state.broadcast_tx.send(broadcast_payload);
        return (
            StatusCode::OK,
            Json(json!({ "ok": true, "revision": prev_info.map(|p| p.1).unwrap_or(0) })),
        );
    }

    let next_board_res = load_active_board(&state.app_pool).await;
    let Ok(mut next_board) = next_board_res else {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to reload active board.", "ok": false })),
        );
    };

    let next_revision = prev_info.map(|p| p.1.saturating_add(1)).unwrap_or(1);
    if let Some(ref mut board) = next_board {
        board.revision = next_revision;
    }

    let meta_opt = next_board.as_ref().map(|b| b.meta.clone());
    {
        let mut guard = state.board.write().await;
        *guard = next_board;
    }

    if req.event == "canvas_switched" {
        if let Some((prev_id, _)) = prev_info {
            state.overlays.close_rooms_for_canvas(&state.archive, prev_id).await;
        }
    }

    let event_type = match req.event.as_str() {
        "canvas_switched" => "canvas_switched",
        _ => "canvas_updated",
    };

    let broadcast_payload = json!({
        "type": event_type,
        "canvas": meta_opt,
        "chunkSize": CHUNK_SIZE,
        "revision": next_revision,
    })
    .to_string();
    let _ = state.broadcast_tx.send(broadcast_payload);

    (
        StatusCode::OK,
        Json(json!({ "ok": true, "revision": next_revision })),
    )
}

async fn internal_stamp_handler(
    headers: HeaderMap,
    State(state): State<Arc<AppRuntimeState>>,
    body: Bytes,
) -> impl IntoResponse {
    if !verify_internal_signature(&headers, &body, &state.config.session_secret) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Invalid internal signature.", "ok": false })),
        );
    }

    let Ok(req) = serde_json::from_slice::<InternalStampRequest>(&body) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Invalid stamp sync payload.", "ok": false })),
        );
    };

    match apply_stamp_to_board(&state, req).await {
        Ok(revision) => (StatusCode::OK, Json(json!({ "ok": true, "revision": revision }))),
        Err(message) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": message, "ok": false })),
        ),
    }
}

fn build_mysql_url(config: &AppConfig, db_name: &str) -> String {
    if config.db_password.is_empty() {
        format!(
            "mysql://{}@{}:{}/{}",
            config.db_user, config.db_host, config.db_port, db_name
        )
    } else {
        format!(
            "mysql://{}:{}@{}:{}/{}",
            config.db_user, config.db_password, config.db_host, config.db_port, db_name
        )
    }
}

fn build_redis_url(config: &AppConfig) -> String {
    if config.redis_password.is_empty() {
        format!("redis://{}:{}/", config.redis_host, config.redis_port)
    } else {
        format!(
            "redis://:{}@{}:{}/",
            config.redis_password, config.redis_host, config.redis_port
        )
    }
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
        _ = ctrl_c => {}
        _ = terminate => {}
    }
}

#[tokio::main]
async fn main() {
    let config = match AppConfig::from_env() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("[SpriteboardWS] Configuration error: {}", err);
            std::process::exit(1);
        }
    };

    let central_url = build_mysql_url(&config, &config.central_db_name);
    let app_url = build_mysql_url(&config, &config.app_db_name);

    let central_pool = MySqlPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(10))
        .connect(&central_url)
        .await
        .expect("Failed to connect to central MySQL pool");

    let app_pool = MySqlPoolOptions::new()
        .max_connections(20)
        .acquire_timeout(Duration::from_secs(10))
        .connect(&app_url)
        .await
        .expect("Failed to connect to Spriteboard MySQL pool");

    let redis_url = build_redis_url(&config);
    let redis_client =
        redis::Client::open(redis_url).expect("Failed to create Redis client");

    let initial_board = load_active_board(&app_pool)
        .await
        .expect("Failed to load initial active canvas");

    let (broadcast_tx, _) = broadcast::channel::<String>(2048);
    let archive = TimelapseArchive::new(config.clone());
    let chat = Arc::new(ChatManager::new());
    let overlays = OverlayManager::new(broadcast_tx.clone());

    let state = Arc::new(AppRuntimeState {
        app_pool,
        archive: archive.clone(),
        board: RwLock::new(initial_board),
        broadcast_tx,
        central_pool,
        chat,
        config: config.clone(),
        overlays,
        redis_client,
    });

    let flush_secs = config.jsonl_flush_seconds;
    let flush_state = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(flush_secs));
        loop {
            interval.tick().await;
            flush_state.archive.flush_all().await;
        }
    });

    let expire_state = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(5));
        loop {
            interval.tick().await;
            expire_state.overlays.sweep_expired_rooms(&expire_state.archive).await;
        }
    });

    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/ws", get(ws_upgrade_handler))
        .route("/internal/sync", post(internal_sync_handler))
        .route("/internal/stamp", post(internal_stamp_handler))
        .with_state(state.clone());

    let addr: SocketAddr = format!("{}:{}", config.host, config.port)
        .parse()
        .expect("Invalid bind address");

    println!("[SpriteboardWS] Listening on http://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("Server error");

    state.archive.flush_all().await;
    println!("[SpriteboardWS] Graceful shutdown completed.");
}
