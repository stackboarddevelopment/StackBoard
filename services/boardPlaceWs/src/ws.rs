use crate::auth::{current_epoch_seconds, verify_place_token, AuthenticatedSession};
use crate::cluster::publish_cluster_frame;
use crate::config::AppConfig;
use crate::palette::{
    build_palette_set, parse_palette_json, validate_color_in_palette,
};
use crate::persistence::{PendingPixelWrite, PersistenceHandle};
use crate::quota::{
    consume_charges_redis, get_quota_redis, FREE_MAX_CHARGES, FREE_RECHARGE_MS, QuotaSnapshot,
};
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{Path, Query, State, WebSocketUpgrade};
use axum::http::header::ORIGIN;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use futures_util::{SinkExt, StreamExt};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sqlx::mysql::MySqlPool;
use sqlx::Row;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{broadcast, mpsc, Mutex, RwLock};

const CANVAS_META_TTL_SECS: u64 = 60;
const CANVAS_PALETTE_CACHE_PREFIX: &str = "canvas:palette:v1:";
const CANVAS_PALETTE_TTL_SECS: u64 = 604800;
const MAX_WS_FRAME_BYTES: usize = 16 * 1024;
const MAX_WS_MSGS_PER_SEC: u32 = 25;
const ONLINE_HEARTBEAT_SECS: u64 = 5;
const ONLINE_KEY_TTL_SECS: u64 = 15;
const PING_INTERVAL_SECS: u64 = 30;
const READ_IDLE_TIMEOUT_SECS: u64 = 60;
const WRITE_TIMEOUT_SECS: u64 = 10;

#[derive(Clone)]
pub struct AppState {
    pub active_connections: Arc<AtomicUsize>,
    pub canvas_meta_cache: Arc<RwLock<HashMap<String, CachedCanvasMeta>>>,
    pub config: AppConfig,
    pub db: MySqlPool,
    pub persistence: PersistenceHandle,
    pub redis: redis::aio::ConnectionManager,
    pub revoked_user_tx: broadcast::Sender<u64>,
    pub rooms: Arc<RwLock<HashMap<String, Arc<RoomState>>>>,
    pub seq_fallback: Arc<AtomicU64>,
    pub total_frames_broadcast: Arc<AtomicU64>,
}

pub struct RoomPendingState {
    pub broadcaster_running: bool,
    pub last_seq: HashMap<(u32, u32), u64>,
    pub pixels: Vec<IncomingPixel>,
}

pub struct RoomState {
    pub online: AtomicUsize,
    pub state: Mutex<RoomPendingState>,
    pub tx: broadcast::Sender<Arc<String>>,
}

#[derive(Clone)]
pub struct CachedCanvasMeta {
    pub fetched_at: Instant,
    pub meta: Option<CanvasMeta>,
}

#[derive(Deserialize)]
pub struct WsQuery {
    pub token: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum ClientWsMessage {
    Ping,
    SyncQuota,
    PlaceBatch { pixels: Vec<IncomingPixel> },
}

#[derive(Clone, Deserialize, Serialize)]
pub struct IncomingPixel {
    pub color: String,
    #[serde(default)]
    pub seq: u64,
    pub x: u32,
    pub y: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InitMessage {
    authenticated: bool,
    canvas_uuid: String,
    is_closed: bool,
    online_count: usize,
    palette: Vec<String>,
    quota: QuotaSnapshot,
    #[serde(rename = "type")]
    msg_type: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteUpdateBroadcast {
    pub canvas_uuid: String,
    pub palette: Vec<String>,
    #[serde(rename = "type")]
    pub msg_type: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasStatusBroadcast {
    pub canvas_uuid: String,
    pub is_closed: bool,
    #[serde(rename = "type")]
    pub msg_type: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineCountBroadcast {
    pub count: usize,
    #[serde(rename = "type")]
    pub msg_type: &'static str,
}

#[derive(Serialize)]
struct ErrorMessage {
    code: &'static str,
    message: String,
    #[serde(rename = "type")]
    msg_type: &'static str,
}

#[derive(Serialize)]
struct PlaceAckMessage {
    count: usize,
    #[serde(rename = "type")]
    msg_type: &'static str,
}

#[derive(Serialize)]
struct QuotaMessage {
    #[serde(flatten)]
    quota: QuotaSnapshot,
    #[serde(rename = "type")]
    msg_type: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PixelBatchBroadcast {
    canvas_uuid: String,
    pixels: Vec<IncomingPixel>,
    #[serde(rename = "type")]
    msg_type: &'static str,
}

#[derive(Clone)]
pub struct CanvasMeta {
    pub height: u32,
    pub id: i32,
    pub is_closed: bool,
    pub palette: Arc<Vec<String>>,
    pub palette_set: Arc<HashSet<String>>,
    pub width: u32,
}

pub fn is_valid_uuid(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    for (idx, &b) in bytes.iter().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            if b != b'-' {
                return false;
            }
        } else if !b.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}

fn normalize_origin_header(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_ascii_lowercase()
}

fn online_redis_key(canvas_uuid: &str, node_id: &str) -> String {
    format!("place:online:v1:{canvas_uuid}:{node_id}")
}

pub async fn update_node_online_key(
    redis: &redis::aio::ConnectionManager,
    node_id: &str,
    canvas_uuid: &str,
    local_count: usize,
) {
    let mut conn = redis.clone();
    let key = online_redis_key(canvas_uuid, node_id);
    if local_count == 0 {
        let _: Result<(), redis::RedisError> = conn.del(key).await;
    } else {
        let _: Result<(), redis::RedisError> = conn
            .set_ex(key, local_count.to_string(), ONLINE_KEY_TTL_SECS)
            .await;
    }
}

pub async fn get_cluster_online_count(
    redis: &redis::aio::ConnectionManager,
    canvas_uuid: &str,
    fallback_local: usize,
) -> usize {
    let mut conn = redis.clone();
    let pattern = format!("place:online:v1:{canvas_uuid}:*");
    let mut cursor: u64 = 0;
    let mut keys: Vec<String> = Vec::new();

    loop {
        let scan_res: Result<(u64, Vec<String>), redis::RedisError> = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(&pattern)
            .arg("COUNT")
            .arg(100)
            .query_async(&mut conn)
            .await;

        match scan_res {
            Ok((next_cursor, batch)) => {
                keys.extend(batch);
                cursor = next_cursor;
                if cursor == 0 {
                    break;
                }
            }
            Err(_) => return fallback_local,
        }
    }

    if keys.is_empty() {
        return fallback_local;
    }

    let values_res: Result<Vec<Option<String>>, redis::RedisError> =
        redis::cmd("MGET").arg(&keys).query_async(&mut conn).await;

    match values_res {
        Ok(values) => {
            let sum: usize = values
                .into_iter()
                .filter_map(|v| v.and_then(|s| s.parse::<usize>().ok()))
                .sum();
            sum.max(fallback_local)
        }
        Err(_) => fallback_local,
    }
}

pub async fn broadcast_online_count(
    redis: &redis::aio::ConnectionManager,
    canvas_uuid: &str,
    room: &Arc<RoomState>,
) {
    let local = room.online.load(Ordering::Relaxed);
    let total = get_cluster_online_count(redis, canvas_uuid, local).await;
    if let Ok(json_str) = serde_json::to_string(&OnlineCountBroadcast {
        count: total,
        msg_type: "online_count",
    }) {
        let _ = room.tx.send(Arc::new(json_str));
    }
}

pub async fn apply_remote_pixels(
    room: &Arc<RoomState>,
    pixels: Vec<IncomingPixel>,
) -> Vec<IncomingPixel> {
    let mut guard = room.state.lock().await;
    let mut accepted: Vec<IncomingPixel> = Vec::with_capacity(pixels.len());
    for px in pixels {
        let key = (px.x, px.y);
        let prev_seq = guard.last_seq.get(&key).copied().unwrap_or(0);
        if px.seq == 0 || px.seq >= prev_seq {
            if px.seq > prev_seq {
                guard.last_seq.insert(key, px.seq);
            }
            accepted.push(px);
        }
    }
    if guard.last_seq.len() > 200_000 {
        guard.last_seq.clear();
    }
    accepted
}

pub async fn fetch_place_canvas_cached(
    state: &AppState,
    uuid: &str,
) -> Result<Option<CanvasMeta>, sqlx::Error> {
    {
        let cache = state.canvas_meta_cache.read().await;
        if let Some(entry) = cache.get(uuid) {
            if entry.fetched_at.elapsed().as_secs() < CANVAS_META_TTL_SECS {
                return Ok(entry.meta.clone());
            }
        }
    }

    let row = sqlx::query(
        "SELECT id, canvas_type, width, height, is_active, is_public, is_closed, CAST(place_palette_json AS CHAR) AS place_palette_json FROM canvases WHERE uuid = ? LIMIT 1",
    )
    .bind(uuid)
    .fetch_optional(&state.db)
    .await?;

    let resolved_meta = match row {
        Some(row) => {
            let canvas_type: String = row.try_get("canvas_type").unwrap_or_default();
            let is_active: i8 = row.try_get("is_active").unwrap_or(0);
            let is_public: i8 = row.try_get("is_public").unwrap_or(0);
            if !canvas_type.eq_ignore_ascii_case("place") || is_active == 0 || is_public == 0 {
                None
            } else {
                let db_palette_raw: Option<String> = row
                    .try_get::<Option<String>, _>("place_palette_json")
                    .ok()
                    .flatten();
                let palette_vec = parse_palette_json(db_palette_raw.as_deref());
                let palette_cache_key = format!("{CANVAS_PALETTE_CACHE_PREFIX}{uuid}");
                let mut redis_conn = state.redis.clone();
                if let Ok(serialized) = serde_json::to_string(&palette_vec) {
                    let _: redis::RedisResult<()> = redis_conn
                        .set_ex(&palette_cache_key, serialized, CANVAS_PALETTE_TTL_SECS)
                        .await;
                }

                let palette_set = build_palette_set(&palette_vec);
                Some(CanvasMeta {
                    height: row.try_get("height")?,
                    id: row.try_get("id")?,
                    is_closed: row.try_get::<i8, _>("is_closed").unwrap_or(0) != 0,
                    palette: Arc::new(palette_vec),
                    palette_set: Arc::new(palette_set),
                    width: row.try_get("width")?,
                })
            }
        }
        None => None,
    };

    {
        let mut cache = state.canvas_meta_cache.write().await;
        cache.insert(
            uuid.to_string(),
            CachedCanvasMeta {
                fetched_at: Instant::now(),
                meta: resolved_meta.clone(),
            },
        );
    }

    Ok(resolved_meta)
}

async fn get_or_create_room(state: &AppState, canvas_uuid: &str) -> Arc<RoomState> {
    {
        let guard = state.rooms.read().await;
        if let Some(room) = guard.get(canvas_uuid) {
            let cloned = Arc::clone(room);
            drop(guard);
            ensure_room_broadcaster(state, canvas_uuid.to_string(), Arc::clone(&cloned)).await;
            return cloned;
        }
    }

    let mut guard = state.rooms.write().await;
    if let Some(room) = guard.get(canvas_uuid) {
        let cloned = Arc::clone(room);
        drop(guard);
        ensure_room_broadcaster(state, canvas_uuid.to_string(), Arc::clone(&cloned)).await;
        return cloned;
    }
    let (tx, _rx) = broadcast::channel(1024);
    let room = Arc::new(RoomState {
        online: AtomicUsize::new(0),
        state: Mutex::new(RoomPendingState {
            broadcaster_running: false,
            last_seq: HashMap::new(),
            pixels: Vec::new(),
        }),
        tx,
    });
    guard.insert(canvas_uuid.to_string(), Arc::clone(&room));
    drop(guard);
    ensure_room_broadcaster(state, canvas_uuid.to_string(), Arc::clone(&room)).await;
    room
}

async fn ensure_room_broadcaster(state: &AppState, canvas_uuid: String, room: Arc<RoomState>) {
    {
        let mut guard = room.state.lock().await;
        if guard.broadcaster_running {
            return;
        }
        guard.broadcaster_running = true;
    }

    let interval_ms = state.config.broadcast_interval_ms;
    let redis_conn = state.redis.clone();
    let origin_node = state.config.node_id.clone();
    let frames_counter = Arc::clone(&state.total_frames_broadcast);
    let rooms = Arc::clone(&state.rooms);

    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_millis(interval_ms));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        ticker.tick().await;
        let mut last_online_sync = Instant::now();
        let mut last_broadcast_online: usize = 0;

        loop {
            ticker.tick().await;

            let batch = {
                let mut guard = room.state.lock().await;
                if guard.pixels.is_empty() {
                    if room.online.load(Ordering::SeqCst) == 0 {
                        guard.broadcaster_running = false;
                        drop(guard);
                        update_node_online_key(&redis_conn, &origin_node, &canvas_uuid, 0).await;
                        cleanup_empty_room(&rooms, &canvas_uuid, &room).await;
                        break;
                    }
                    Vec::new()
                } else {
                    std::mem::take(&mut guard.pixels)
                }
            };

            if !batch.is_empty() {
                let mut dedup: HashMap<(u32, u32), (u64, String)> =
                    HashMap::with_capacity(batch.len());
                let mut order: Vec<(u32, u32)> = Vec::with_capacity(batch.len());
                for px in batch {
                    let key = (px.x, px.y);
                    match dedup.get(&key) {
                        Some((existing_seq, _)) if *existing_seq > px.seq => {}
                        Some(_) => {
                            dedup.insert(key, (px.seq, px.color));
                        }
                        None => {
                            order.push(key);
                            dedup.insert(key, (px.seq, px.color));
                        }
                    }
                }

                let coalesced: Vec<IncomingPixel> = order
                    .into_iter()
                    .filter_map(|(x, y)| {
                        dedup
                            .remove(&(x, y))
                            .map(|(seq, color)| IncomingPixel { color, seq, x, y })
                    })
                    .collect();

                if !coalesced.is_empty() {
                    if let Ok(json_str) = serde_json::to_string(&PixelBatchBroadcast {
                        canvas_uuid: canvas_uuid.clone(),
                        msg_type: "pixel_batch",
                        pixels: coalesced.clone(),
                    }) {
                        let _ = room.tx.send(Arc::new(json_str));
                        frames_counter.fetch_add(1, Ordering::Relaxed);
                    }

                    publish_cluster_frame(&redis_conn, &canvas_uuid, &origin_node, &coalesced)
                        .await;
                }
            }

            if last_online_sync.elapsed() >= Duration::from_secs(ONLINE_HEARTBEAT_SECS) {
                last_online_sync = Instant::now();
                let local_online = room.online.load(Ordering::Relaxed);
                update_node_online_key(&redis_conn, &origin_node, &canvas_uuid, local_online).await;
                if local_online > 0 {
                    let cluster_online =
                        get_cluster_online_count(&redis_conn, &canvas_uuid, local_online).await;
                    if cluster_online != last_broadcast_online {
                        last_broadcast_online = cluster_online;
                        if let Ok(json_str) = serde_json::to_string(&OnlineCountBroadcast {
                            count: cluster_online,
                            msg_type: "online_count",
                        }) {
                            let _ = room.tx.send(Arc::new(json_str));
                        }
                    }
                }
            }
        }
    });
}

async fn cleanup_empty_room(
    rooms: &Arc<RwLock<HashMap<String, Arc<RoomState>>>>,
    canvas_uuid: &str,
    room: &Arc<RoomState>,
) {
    if room.online.load(Ordering::SeqCst) == 0 {
        let has_pending = {
            let guard = room.state.lock().await;
            !guard.pixels.is_empty() || guard.broadcaster_running
        };
        if !has_pending {
            let mut guard = rooms.write().await;
            if let Some(current) = guard.get(canvas_uuid) {
                if Arc::ptr_eq(current, room) && current.online.load(Ordering::SeqCst) == 0 {
                    guard.remove(canvas_uuid);
                }
            }
        }
    }
}

async fn is_session_revoked_redis(
    redis: &redis::aio::ConnectionManager,
    auth: &AuthenticatedSession,
) -> bool {
    let mut conn = redis.clone();
    let user_key = format!("user:session_revoked:{}", auth.user_id);
    let revoked_at_res: Result<Option<String>, redis::RedisError> = conn.get(&user_key).await;
    match revoked_at_res {
        Ok(Some(raw)) => {
            if let Ok(revoked_ts) = raw.parse::<u64>() {
                if let Some(iat) = auth.iat {
                    let iat_ms = if iat < 10_000_000_000 { iat * 1000 } else { iat };
                    if iat_ms < revoked_ts {
                        return true;
                    }
                } else {
                    return true;
                }
            }
        }
        Ok(None) => {}
        Err(_) => return true,
    }

    if let Some(ref sid) = auth.sid {
        let sid_key = format!("session:revoked:{}:{sid}", auth.user_id);
        let sid_res: Result<Option<String>, redis::RedisError> = conn.get(&sid_key).await;
        match sid_res {
            Ok(Some(_)) => return true,
            Ok(None) => {}
            Err(_) => return true,
        }
    }

    false
}

async fn allocate_canvas_seq(
    state: &AppState,
    canvas_uuid: &str,
    count: u64,
) -> u64 {
    let mut conn = state.redis.clone();
    let key = format!("place:seq:v1:{canvas_uuid}");
    let res: Result<u64, redis::RedisError> = redis::cmd("INCRBY")
        .arg(&key)
        .arg(count)
        .query_async(&mut conn)
        .await;
    match res {
        Ok(end_seq) => end_seq,
        Err(_) => {
            let step = state.seq_fallback.fetch_add(count, Ordering::SeqCst);
            let now_base = current_epoch_seconds().saturating_mul(1_000_000);
            now_base.saturating_add(step).saturating_add(count)
        }
    }
}

pub async fn ws_handler(
    headers: HeaderMap,
    Path(canvas_uuid): Path<String>,
    Query(query): Query<WsQuery>,
    State(state): State<AppState>,
    ws: WebSocketUpgrade,
) -> Response {
    if !state.config.allowed_ws_origins.is_empty() {
        if let Some(raw_origin) = headers.get(ORIGIN).and_then(|v| v.to_str().ok()) {
            let norm = normalize_origin_header(raw_origin);
            if !state
                .config
                .allowed_ws_origins
                .iter()
                .any(|allowed| allowed == &norm)
            {
                return (StatusCode::FORBIDDEN, "Origin not allowed.").into_response();
            }
        }
    }

    if state.active_connections.load(Ordering::Relaxed) >= state.config.max_connections {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "WebSocket connection limit reached.",
        )
            .into_response();
    }

    let clean_uuid = canvas_uuid.trim().to_lowercase();
    if !is_valid_uuid(&clean_uuid) {
        return (StatusCode::BAD_REQUEST, "Invalid canvas UUID.").into_response();
    }

    let canvas_meta = match fetch_place_canvas_cached(&state, &clean_uuid).await {
        Ok(Some(meta)) => meta,
        Ok(None) => return (StatusCode::NOT_FOUND, "Place canvas not found.").into_response(),
        Err(err) => {
            tracing::error!("Failed querying place canvas metadata: {err}");
            return (StatusCode::INTERNAL_SERVER_ERROR, "Database query error.").into_response();
        }
    };

    let session: Option<AuthenticatedSession> = match query
        .token
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    {
        Some(raw_token) => match verify_place_token(
            raw_token,
            &clean_uuid,
            &state.config.session_secret,
            current_epoch_seconds(),
        ) {
            Ok(auth) => {
                if is_session_revoked_redis(&state.redis, &auth).await {
                    return (
                        StatusCode::UNAUTHORIZED,
                        "Session has expired or been revoked.",
                    )
                        .into_response();
                }
                Some(auth)
            }
            Err(reason) => {
                tracing::warn!("Rejected place WebSocket token for {clean_uuid}: {reason}");
                None
            }
        },
        None => None,
    };

    ws.max_message_size(MAX_WS_FRAME_BYTES)
        .max_frame_size(MAX_WS_FRAME_BYTES)
        .on_upgrade(move |socket| handle_socket(socket, state, clean_uuid, canvas_meta, session))
}

async fn build_quota_for_session(
    state: &AppState,
    canvas_uuid: &str,
    session: Option<&AuthenticatedSession>,
) -> QuotaSnapshot {
    let Some(auth) = session else {
        return QuotaSnapshot {
            available: FREE_MAX_CHARGES,
            max: FREE_MAX_CHARGES,
            next_recharge_ms: 0,
            recharge_seconds: FREE_RECHARGE_MS / 1000,
        };
    };

    let mut conn = state.redis.clone();
    match get_quota_redis(&mut conn, canvas_uuid, auth.user_id, auth.is_pro).await {
        Ok(snapshot) => snapshot,
        Err(err) => {
            tracing::warn!("Redis unavailable while reading quota: {err}");
            QuotaSnapshot {
                available: if auth.is_pro { 15 } else { 5 },
                max: if auth.is_pro { 15 } else { 5 },
                next_recharge_ms: 0,
                recharge_seconds: if auth.is_pro { 15 } else { 45 },
            }
        }
    }
}

async fn handle_socket(
    socket: WebSocket,
    state: AppState,
    canvas_uuid: String,
    canvas_meta: CanvasMeta,
    session: Option<AuthenticatedSession>,
) {
    let room = get_or_create_room(&state, &canvas_uuid).await;
    let local_online = room.online.fetch_add(1, Ordering::SeqCst) + 1;
    state.active_connections.fetch_add(1, Ordering::Relaxed);
    update_node_online_key(&state.redis, &state.config.node_id, &canvas_uuid, local_online).await;
    let cluster_online =
        get_cluster_online_count(&state.redis, &canvas_uuid, local_online).await;

    let mut broadcast_rx = room.tx.subscribe();
    let mut revoked_user_rx = state.revoked_user_tx.subscribe();
    let (mut ws_sender, mut ws_receiver) = socket.split();
    let (direct_tx, mut direct_rx) = mpsc::channel::<String>(64);

    let initial_quota = build_quota_for_session(&state, &canvas_uuid, session.as_ref()).await;
    let init_payload = serde_json::to_string(&InitMessage {
        authenticated: session.is_some(),
        canvas_uuid: canvas_uuid.clone(),
        is_closed: canvas_meta.is_closed,
        msg_type: "init",
        online_count: cluster_online,
        palette: (*canvas_meta.palette).clone(),
        quota: initial_quota,
    })
    .unwrap_or_default();

    let init_send = tokio::time::timeout(
        Duration::from_secs(WRITE_TIMEOUT_SECS),
        ws_sender.send(Message::Text(init_payload)),
    )
    .await;

    if !matches!(init_send, Ok(Ok(()))) {
        let remaining = room.online.fetch_sub(1, Ordering::SeqCst).saturating_sub(1);
        state.active_connections.fetch_sub(1, Ordering::Relaxed);
        update_node_online_key(&state.redis, &state.config.node_id, &canvas_uuid, remaining).await;
        cleanup_empty_room(&state.rooms, &canvas_uuid, &room).await;
        return;
    }

    if let Ok(online_msg) = serde_json::to_string(&OnlineCountBroadcast {
        count: cluster_online,
        msg_type: "online_count",
    }) {
        let _ = room.tx.send(Arc::new(online_msg));
    }

    let mut send_task = tokio::spawn(async move {
        let mut ping_ticker = tokio::time::interval(Duration::from_secs(PING_INTERVAL_SECS));
        ping_ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        ping_ticker.tick().await;

        loop {
            tokio::select! {
                Some(direct_msg) = direct_rx.recv() => {
                    let res = tokio::time::timeout(
                        Duration::from_secs(WRITE_TIMEOUT_SECS),
                        ws_sender.send(Message::Text(direct_msg)),
                    ).await;
                    if !matches!(res, Ok(Ok(()))) {
                        break;
                    }
                }
                room_res = broadcast_rx.recv() => {
                    match room_res {
                        Ok(room_msg) => {
                            let res = tokio::time::timeout(
                                Duration::from_secs(WRITE_TIMEOUT_SECS),
                                ws_sender.send(Message::Text((*room_msg).clone())),
                            ).await;
                            if !matches!(res, Ok(Ok(()))) {
                                break;
                            }
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => {
                            let res = tokio::time::timeout(
                                Duration::from_secs(WRITE_TIMEOUT_SECS),
                                ws_sender.send(Message::Text("{\"type\":\"resync_required\"}".to_string())),
                            ).await;
                            if !matches!(res, Ok(Ok(()))) {
                                break;
                            }
                        }
                        Err(broadcast::error::RecvError::Closed) => break,
                    }
                }
                _ = ping_ticker.tick() => {
                    let res = tokio::time::timeout(
                        Duration::from_secs(WRITE_TIMEOUT_SECS),
                        ws_sender.send(Message::Ping(Vec::new())),
                    ).await;
                    if !matches!(res, Ok(Ok(()))) {
                        break;
                    }
                }
            }
        }
    });

    let mut msg_window_start = Instant::now();
    let mut msg_window_count: u32 = 0;

    loop {
        let next_frame = tokio::select! {
            _ = &mut send_task => {
                break;
            }
            revoked_res = revoked_user_rx.recv() => {
                if let (Ok(revoked_uid), Some(ref auth)) = (revoked_res, &session) {
                    if revoked_uid == auth.user_id {
                        let err_json = serde_json::to_string(&ErrorMessage {
                            code: "SESSION_REVOKED",
                            message: "Session revoked or suspended.".to_string(),
                            msg_type: "error",
                        })
                        .unwrap_or_default();
                        let _ = direct_tx.send(err_json).await;
                        break;
                    }
                }
                continue;
            }
            frame_res = tokio::time::timeout(
                Duration::from_secs(READ_IDLE_TIMEOUT_SECS),
                ws_receiver.next(),
            ) => {
                match frame_res {
                    Ok(Some(Ok(frame))) => frame,
                    _ => break,
                }
            }
        };

        match next_frame {
            Message::Text(raw_text) => {
                if msg_window_start.elapsed() >= Duration::from_secs(1) {
                    msg_window_start = Instant::now();
                    msg_window_count = 0;
                }
                msg_window_count += 1;
                if msg_window_count > MAX_WS_MSGS_PER_SEC {
                    let err_json = serde_json::to_string(&ErrorMessage {
                        code: "RATE_LIMITED",
                        message: "Too many messages sent over WebSocket.".to_string(),
                        msg_type: "error",
                    })
                    .unwrap_or_default();
                    let _ = direct_tx.send(err_json).await;
                    continue;
                }

                let parsed = match serde_json::from_str::<ClientWsMessage>(&raw_text) {
                    Ok(msg) => msg,
                    Err(_) => {
                        let err_json = serde_json::to_string(&ErrorMessage {
                            code: "INVALID_MESSAGE",
                            message: "Malformed WebSocket message payload.".to_string(),
                            msg_type: "error",
                        })
                        .unwrap_or_default();
                        let _ = direct_tx.send(err_json).await;
                        continue;
                    }
                };

                match parsed {
                    ClientWsMessage::Ping => {
                        let _ = direct_tx.send("{\"type\":\"pong\"}".to_string()).await;
                    }
                    ClientWsMessage::SyncQuota => {
                        let quota =
                            build_quota_for_session(&state, &canvas_uuid, session.as_ref()).await;
                        let quota_json = serde_json::to_string(&QuotaMessage {
                            msg_type: "quota",
                            quota,
                        })
                        .unwrap_or_default();
                        let _ = direct_tx.send(quota_json).await;
                    }
                    ClientWsMessage::PlaceBatch { pixels } => {
                        let Some(ref auth) = session else {
                            let err_json = serde_json::to_string(&ErrorMessage {
                                code: "AUTH_REQUIRED",
                                message: "Authentication required to place pixels.".to_string(),
                                msg_type: "error",
                            })
                            .unwrap_or_default();
                            let _ = direct_tx.send(err_json).await;
                            continue;
                        };

                        if current_epoch_seconds() >= auth.exp {
                            let err_json = serde_json::to_string(&ErrorMessage {
                                code: "SESSION_EXPIRED",
                                message: "Place session token has expired.".to_string(),
                                msg_type: "error",
                            })
                            .unwrap_or_default();
                            let _ = direct_tx.send(err_json).await;
                            break;
                        }

                        let max_allowed = if auth.is_pro { 15 } else { 5 };
                        if pixels.len() > max_allowed * 4 {
                            let err_json = serde_json::to_string(&ErrorMessage {
                                code: "BATCH_TOO_LARGE",
                                message: format!("Maximum batch size is {max_allowed} pixels."),
                                msg_type: "error",
                            })
                            .unwrap_or_default();
                            let _ = direct_tx.send(err_json).await;
                            continue;
                        }

                        let latest_meta = match fetch_place_canvas_cached(&state, &canvas_uuid).await {
                            Ok(Some(meta)) => meta,
                            _ => {
                                let err_json = serde_json::to_string(&ErrorMessage {
                                    code: "CANVAS_UNAVAILABLE",
                                    message: "Canvas is unavailable.".to_string(),
                                    msg_type: "error",
                                })
                                .unwrap_or_default();
                                let _ = direct_tx.send(err_json).await;
                                continue;
                            }
                        };

                        if latest_meta.is_closed {
                            let err_json = serde_json::to_string(&ErrorMessage {
                                code: "CANVAS_CLOSED",
                                message: "This canvas has been finalized.".to_string(),
                                msg_type: "error",
                            })
                            .unwrap_or_default();
                            let _ = direct_tx.send(err_json).await;
                            continue;
                        }

                        let mut deduped_map: HashMap<(u32, u32), String> = HashMap::new();
                        let mut deduped_order: Vec<(u32, u32)> = Vec::new();
                        let mut validation_error: Option<(&'static str, &'static str)> = None;

                        for px in pixels {
                            if px.x >= latest_meta.width || px.y >= latest_meta.height {
                                validation_error = Some((
                                    "OUT_OF_BOUNDS",
                                    "Pixel coordinates are outside canvas bounds.",
                                ));
                                break;
                            }
                            let Some(norm_color) =
                                validate_color_in_palette(&px.color, &latest_meta.palette_set)
                            else {
                                validation_error = Some((
                                    "INVALID_COLOR",
                                    "Pixel color is not allowed in this canvas palette.",
                                ));
                                break;
                            };
                            let key = (px.x, px.y);
                            if !deduped_map.contains_key(&key) {
                                deduped_order.push(key);
                            }
                            deduped_map.insert(key, norm_color);
                        }

                        if let Some((code, msg)) = validation_error {
                            let err_json = serde_json::to_string(&ErrorMessage {
                                code,
                                message: msg.to_string(),
                                msg_type: "error",
                            })
                            .unwrap_or_default();
                            let _ = direct_tx.send(err_json).await;
                            continue;
                        }

                        if deduped_order.is_empty() {
                            let err_json = serde_json::to_string(&ErrorMessage {
                                code: "EMPTY_BATCH",
                                message: "At least one pixel is required.".to_string(),
                                msg_type: "error",
                            })
                            .unwrap_or_default();
                            let _ = direct_tx.send(err_json).await;
                            continue;
                        }

                        if deduped_order.len() > max_allowed {
                            let err_json = serde_json::to_string(&ErrorMessage {
                                code: "BATCH_TOO_LARGE",
                                message: format!("Maximum batch size is {max_allowed} pixels."),
                                msg_type: "error",
                            })
                            .unwrap_or_default();
                            let _ = direct_tx.send(err_json).await;
                            continue;
                        }

                        let count = deduped_order.len() as u32;
                        let mut redis_conn = state.redis.clone();

                        let next_quota = match consume_charges_redis(
                            &mut redis_conn,
                            &canvas_uuid,
                            auth.user_id,
                            count,
                            auth.is_pro,
                        )
                        .await
                        {
                            Ok(Ok(quota)) => quota,
                            Ok(Err(current_quota)) => {
                                let quota_json = serde_json::to_string(&QuotaMessage {
                                    msg_type: "quota",
                                    quota: current_quota,
                                })
                                .unwrap_or_default();
                                let _ = direct_tx.send(quota_json).await;
                                let err_json = serde_json::to_string(&ErrorMessage {
                                    code: "INSUFFICIENT_CHARGES",
                                    message: "Not enough available pixel charges yet.".to_string(),
                                    msg_type: "error",
                                })
                                .unwrap_or_default();
                                let _ = direct_tx.send(err_json).await;
                                continue;
                            }
                            Err(err) => {
                                tracing::error!("Redis Lua quota script failed: {err}");
                                let err_json = serde_json::to_string(&ErrorMessage {
                                    code: "SERVICE_UNAVAILABLE",
                                    message: "Rate limiter storage is temporarily unavailable."
                                        .to_string(),
                                    msg_type: "error",
                                })
                                .unwrap_or_default();
                                let _ = direct_tx.send(err_json).await;
                                continue;
                            }
                        };

                        let end_seq = allocate_canvas_seq(&state, &canvas_uuid, count as u64).await;
                        let start_seq = end_seq.saturating_sub(count as u64).saturating_add(1);

                        let sequenced_pixels: Vec<IncomingPixel> = deduped_order
                            .into_iter()
                            .enumerate()
                            .filter_map(|(idx, (x, y))| {
                                deduped_map.remove(&(x, y)).map(|color| IncomingPixel {
                                    color,
                                    seq: start_seq.saturating_add(idx as u64),
                                    x,
                                    y,
                                })
                            })
                            .collect();

                        let pending_db_rows: Vec<PendingPixelWrite> = sequenced_pixels
                            .iter()
                            .map(|px| PendingPixelWrite {
                                canvas_id: latest_meta.id,
                                canvas_uuid: canvas_uuid.clone(),
                                color: px.color.clone(),
                                seq: px.seq,
                                user_id: auth.user_id,
                                x: px.x,
                                y: px.y,
                            })
                            .collect();

                        if let Err(err) = state.persistence.enqueue_pixels(pending_db_rows).await {
                            tracing::error!("Persistence queue saturation: {err}");
                            let err_json = serde_json::to_string(&ErrorMessage {
                                code: "SERVICE_UNAVAILABLE",
                                message: "Server write queue is saturated; please retry."
                                    .to_string(),
                                msg_type: "error",
                            })
                            .unwrap_or_default();
                            let _ = direct_tx.send(err_json).await;
                            continue;
                        }

                        ensure_room_broadcaster(&state, canvas_uuid.clone(), Arc::clone(&room)).await;
                        {
                            let mut guard = room.state.lock().await;
                            for px in &sequenced_pixels {
                                let key = (px.x, px.y);
                                let prev = guard.last_seq.get(&key).copied().unwrap_or(0);
                                if px.seq > prev {
                                    guard.last_seq.insert(key, px.seq);
                                }
                            }
                            if guard.last_seq.len() > 200_000 {
                                guard.last_seq.clear();
                            }
                            guard.pixels.extend(sequenced_pixels.iter().cloned());
                        }

                        let ack_json = serde_json::to_string(&PlaceAckMessage {
                            count: sequenced_pixels.len(),
                            msg_type: "place_ack",
                        })
                        .unwrap_or_default();
                        let _ = direct_tx.send(ack_json).await;

                        let quota_json = serde_json::to_string(&QuotaMessage {
                            msg_type: "quota",
                            quota: next_quota,
                        })
                        .unwrap_or_default();
                        let _ = direct_tx.send(quota_json).await;
                    }
                }
            }
            Message::Pong(_) => {}
            Message::Close(_) => break,
            _ => {}
        }
    }

    send_task.abort();
    let remaining = room.online.fetch_sub(1, Ordering::SeqCst).saturating_sub(1);
    state.active_connections.fetch_sub(1, Ordering::Relaxed);
    update_node_online_key(&state.redis, &state.config.node_id, &canvas_uuid, remaining).await;
    broadcast_online_count(&state.redis, &canvas_uuid, &room).await;
    cleanup_empty_room(&state.rooms, &canvas_uuid, &room).await;
}
