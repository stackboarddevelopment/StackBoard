use crate::storage::{
    encode_snapshot_frame, load_canvas_buffer, normalize_hex_color, parse_hex_rgb, persist_batch,
    PixelEventRecord,
};
use serde::{Deserialize, Serialize};
use sqlx::{types::Json, MySqlPool};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};
use tokio::sync::{broadcast, watch, RwLock};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CanvasLifecycle {
    Scheduled,
    Active,
    Archived,
}

#[derive(Clone)]
pub struct CanvasMeta {
    pub uuid: String,
    pub width: u32,
    pub height: u32,
    pub pixel_batch_limit: u32,
    pub palette: HashSet<String>,
    pub visibility_mode: String,
    pub is_active: bool,
    pub is_visible: bool,
    pub start_date_ms: Option<u64>,
    pub end_date_ms: Option<u64>,
}

impl CanvasMeta {
    pub fn compute_lifecycle(&self, now_ms: u64) -> CanvasLifecycle {
        if let Some(end_ms) = self.end_date_ms {
            if now_ms >= end_ms {
                return CanvasLifecycle::Archived;
            }
        }
        if let Some(start_ms) = self.start_date_ms {
            if now_ms < start_ms {
                return CanvasLifecycle::Scheduled;
            }
        }
        CanvasLifecycle::Active
    }

    pub fn is_publicly_visible(&self, now_ms: u64) -> bool {
        if !self.is_active || self.visibility_mode == "HIDDEN" {
            return false;
        }
        if self.visibility_mode == "VISIBLE_ON_START" {
            return self.compute_lifecycle(now_ms) != CanvasLifecycle::Scheduled;
        }
        true
    }

    pub fn is_ws_allowed(&self, now_ms: u64) -> bool {
        self.is_active
            && self.visibility_mode != "HIDDEN"
            && self.compute_lifecycle(now_ms) == CanvasLifecycle::Active
    }
}

#[derive(Clone, Deserialize)]
pub struct IncomingPixel {
    pub x: u32,
    pub y: u32,
    pub color: String,
}

#[derive(Clone, Serialize)]
pub struct PlacedPixel {
    pub x: u32,
    pub y: u32,
    pub color: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RechargeSnapshot {
    pub available: u32,
    pub max: u32,
    pub next_recharge_at_ms: Option<u64>,
    pub recharge_interval_ms: u64,
    pub server_now_ms: u64,
}

#[derive(Clone)]
struct UserRechargeBucket {
    available: u32,
    last_refill_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PixelsPlacedBroadcast<'a> {
    #[serde(rename = "type")]
    event_type: &'static str,
    room: &'a str,
    pixels: &'a [PlacedPixel],
    user_id: u64,
    timestamp: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CanvasArchivedBroadcast<'a> {
    #[serde(rename = "type")]
    event_type: &'static str,
    uuid: &'a str,
    lifecycle: &'static str,
}

pub struct CanvasRoom {
    pub meta: CanvasMeta,
    live_meta: RwLock<CanvasMeta>,
    buffer: RwLock<Vec<u8>>,
    connections: RwLock<HashMap<String, String>>,
    recharges: RwLock<HashMap<u64, UserRechargeBucket>>,
    pub broadcaster: broadcast::Sender<String>,
    closed_tx: watch::Sender<bool>,
    closed_rx: watch::Receiver<bool>,
    data_dir: PathBuf,
    recharge_interval_ms: u64,
}

pub fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub async fn load_canvas_meta(app_pool: &MySqlPool, uuid: &str) -> Result<Option<CanvasMeta>, sqlx::Error> {
    let row = sqlx::query_as::<
        _,
        (
            String,
            u32,
            u32,
            u32,
            Json<serde_json::Value>,
            String,
            bool,
            bool,
            Option<i64>,
            Option<i64>,
        ),
    >(
        "SELECT uuid, width, height, pixel_batch_limit, palette, visibility_mode, is_active, is_visible,
                CAST(UNIX_TIMESTAMP(start_date) AS SIGNED), CAST(UNIX_TIMESTAMP(end_date) AS SIGNED)
         FROM canvases
         WHERE uuid = ?
         LIMIT 1",
    )
    .bind(uuid)
    .fetch_optional(app_pool)
    .await?;

    let Some((
        row_uuid,
        width,
        height,
        pixel_batch_limit,
        palette_json,
        visibility_mode,
        is_active,
        is_visible,
        start_sec,
        end_sec,
    )) = row
    else {
        return Ok(None);
    };

    let mut palette = HashSet::new();
    if let serde_json::Value::Array(items) = palette_json.0 {
        for item in items {
            if let Some(raw_color) = item.as_str() {
                if let Some(norm) = normalize_hex_color(raw_color) {
                    palette.insert(norm);
                }
            }
        }
    }

    Ok(Some(CanvasMeta {
        uuid: row_uuid,
        width: width.max(1),
        height: height.max(1),
        pixel_batch_limit: pixel_batch_limit.max(1),
        palette,
        visibility_mode,
        is_active,
        is_visible,
        start_date_ms: start_sec.filter(|v| *v >= 0).map(|v| (v as u64) * 1000),
        end_date_ms: end_sec.filter(|v| *v >= 0).map(|v| (v as u64) * 1000),
    }))
}

pub async fn mark_canvas_archived_in_db(app_pool: &MySqlPool, uuid: &str) {
    let res = sqlx::query("UPDATE canvases SET status = 'archived' WHERE uuid = ? AND status != 'archived'")
        .bind(uuid)
        .execute(app_pool)
        .await;

    if let Err(err) = res {
        eprintln!("[SpriteboardWS] Failed updating archived status for {}: {}", uuid, err);
    }
}

impl CanvasRoom {
    pub fn new(meta: CanvasMeta, data_dir: PathBuf, recharge_interval_ms: u64) -> Self {
        let initial_buffer = load_canvas_buffer(&data_dir, &meta.uuid, meta.width, meta.height);
        let (broadcaster, _) = broadcast::channel(512);
        let (closed_tx, closed_rx) = watch::channel(false);
        Self {
            live_meta: RwLock::new(meta.clone()),
            meta,
            buffer: RwLock::new(initial_buffer),
            connections: RwLock::new(HashMap::new()),
            recharges: RwLock::new(HashMap::new()),
            broadcaster,
            closed_tx,
            closed_rx,
            data_dir,
            recharge_interval_ms: recharge_interval_ms.max(1000),
        }
    }

    pub fn subscribe_closed(&self) -> watch::Receiver<bool> {
        self.closed_rx.clone()
    }

    pub fn is_closed(&self) -> bool {
        *self.closed_rx.borrow()
    }

    pub async fn update_live_meta(&self, next: CanvasMeta) {
        let mut guard = self.live_meta.write().await;
        *guard = next;
    }

    pub async fn current_meta(&self) -> CanvasMeta {
        self.live_meta.read().await.clone()
    }

    pub fn broadcast_and_close(&self, lifecycle_label: &'static str) {
        if *self.closed_rx.borrow() {
            return;
        }
        let payload = CanvasArchivedBroadcast {
            event_type: "canvas_archived",
            uuid: &self.meta.uuid,
            lifecycle: lifecycle_label,
        };
        if let Ok(serialized) = serde_json::to_string(&payload) {
            let _ = self.broadcaster.send(serialized);
        }
        let _ = self.closed_tx.send(true);
    }

    pub async fn register_connection(&self, connection_id: String, user_label: String) -> usize {
        let mut conns = self.connections.write().await;
        conns.insert(connection_id, user_label);
        conns.len()
    }

    pub async fn unregister_connection(&self, connection_id: &str) -> usize {
        let mut conns = self.connections.write().await;
        conns.remove(connection_id);
        conns.len()
    }

    pub async fn connection_count(&self) -> usize {
        self.connections.read().await.len()
    }

    pub async fn snapshot_frame(&self) -> std::io::Result<Vec<u8>> {
        let guard = self.buffer.read().await;
        encode_snapshot_frame(self.meta.width, self.meta.height, &guard)
    }

    fn compute_refilled_bucket(&self, bucket: &mut UserRechargeBucket, now_ms: u64, max_limit: u32) {
        if bucket.available >= max_limit {
            bucket.available = max_limit;
            bucket.last_refill_ms = now_ms;
            return;
        }

        let elapsed = now_ms.saturating_sub(bucket.last_refill_ms);
        let gained = (elapsed / self.recharge_interval_ms) as u32;
        if gained > 0 {
            let next_available = bucket.available.saturating_add(gained);
            if next_available >= max_limit {
                bucket.available = max_limit;
                bucket.last_refill_ms = now_ms;
            } else {
                bucket.available = next_available;
                bucket.last_refill_ms = bucket
                    .last_refill_ms
                    .saturating_add((gained as u64) * self.recharge_interval_ms);
            }
        }
    }

    fn build_recharge_snapshot(
        &self,
        bucket: &UserRechargeBucket,
        now_ms: u64,
        max_limit: u32,
    ) -> RechargeSnapshot {
        let next_recharge_at_ms = if bucket.available < max_limit {
            Some(bucket.last_refill_ms.saturating_add(self.recharge_interval_ms))
        } else {
            None
        };

        RechargeSnapshot {
            available: bucket.available,
            max: max_limit,
            next_recharge_at_ms,
            recharge_interval_ms: self.recharge_interval_ms,
            server_now_ms: now_ms,
        }
    }

    pub async fn get_recharge_snapshot(&self, user_id: u64) -> RechargeSnapshot {
        let now_ms = current_epoch_ms();
        let max_limit = self.live_meta.read().await.pixel_batch_limit;
        let mut map = self.recharges.write().await;
        let bucket = map.entry(user_id).or_insert(UserRechargeBucket {
            available: max_limit,
            last_refill_ms: now_ms,
        });
        self.compute_refilled_bucket(bucket, now_ms, max_limit);
        self.build_recharge_snapshot(bucket, now_ms, max_limit)
    }

    pub async fn place_pixels(
        &self,
        user_id: u64,
        raw_pixels: Vec<IncomingPixel>,
    ) -> Result<(Vec<PlacedPixel>, RechargeSnapshot), (&'static str, String)> {
        let now_ms = current_epoch_ms();
        let live = self.live_meta.read().await.clone();

        if self.is_closed() || !live.is_ws_allowed(now_ms) {
            let lifecycle = live.compute_lifecycle(now_ms);
            if lifecycle == CanvasLifecycle::Archived {
                return Err((
                    "CANVAS_ARCHIVED",
                    "Canvas has ended and is now archived in read-only mode.".to_string(),
                ));
            }
            return Err((
                "CANVAS_UNAVAILABLE",
                "Canvas is not currently accepting pixel placements.".to_string(),
            ));
        }

        if raw_pixels.is_empty() {
            return Err(("EMPTY_BATCH", "No pixels provided in placement batch.".to_string()));
        }

        if raw_pixels.len() > live.pixel_batch_limit as usize {
            return Err((
                "BATCH_LIMIT_EXCEEDED",
                format!("Pixel batch exceeds limit of {}.", live.pixel_batch_limit),
            ));
        }

        let mut deduped_order: Vec<(u32, u32)> = Vec::with_capacity(raw_pixels.len());
        let mut deduped_map: HashMap<(u32, u32), (String, [u8; 3])> =
            HashMap::with_capacity(raw_pixels.len());

        for px in raw_pixels {
            if px.x >= self.meta.width || px.y >= self.meta.height {
                return Err(("OUT_OF_BOUNDS", "Pixel coordinates are outside canvas bounds.".to_string()));
            }
            let Some(norm_color) = normalize_hex_color(&px.color) else {
                return Err(("INVALID_COLOR", "Invalid pixel hex color.".to_string()));
            };
            if !live.palette.contains(&norm_color) {
                return Err(("INVALID_COLOR", "Color is not allowed in canvas palette.".to_string()));
            }
            let Some(rgb) = parse_hex_rgb(&norm_color) else {
                return Err(("INVALID_COLOR", "Failed to parse pixel color.".to_string()));
            };

            let key = (px.x, px.y);
            if !deduped_map.contains_key(&key) {
                deduped_order.push(key);
            }
            deduped_map.insert(key, (norm_color, rgb));
        }

        let needed = deduped_order.len() as u32;
        let max_limit = live.pixel_batch_limit;

        let recharge_snapshot = {
            let mut map = self.recharges.write().await;
            let bucket = map.entry(user_id).or_insert(UserRechargeBucket {
                available: max_limit,
                last_refill_ms: now_ms,
            });
            self.compute_refilled_bucket(bucket, now_ms, max_limit);

            if needed > bucket.available {
                return Err((
                    "INSUFFICIENT_PIXELS",
                    format!(
                        "Not enough recharged pixels available ({} available, {} requested).",
                        bucket.available, needed
                    ),
                ));
            }

            let was_full = bucket.available >= max_limit;
            bucket.available -= needed;
            if was_full {
                bucket.last_refill_ms = now_ms;
            }
            self.build_recharge_snapshot(bucket, now_ms, max_limit)
        };

        let mut placed = Vec::with_capacity(deduped_order.len());
        let mut events = Vec::with_capacity(deduped_order.len());

        let buffer_snapshot = {
            let mut buf = self.buffer.write().await;
            let width_usize = self.meta.width as usize;
            for (x, y) in deduped_order {
                if let Some((color, rgb)) = deduped_map.remove(&(x, y)) {
                    let offset = ((y as usize) * width_usize + (x as usize)) * 3;
                    buf[offset] = rgb[0];
                    buf[offset + 1] = rgb[1];
                    buf[offset + 2] = rgb[2];
                    placed.push(PlacedPixel {
                        x,
                        y,
                        color: color.clone(),
                    });
                    events.push(PixelEventRecord {
                        x,
                        y,
                        color,
                        user_id,
                        timestamp: now_ms,
                    });
                }
            }
            buf.clone()
        };

        let data_dir = self.data_dir.clone();
        let uuid = self.meta.uuid.clone();
        let width = self.meta.width;
        let height = self.meta.height;
        let persist_events = events;

        let persist_result = tokio::task::spawn_blocking(move || {
            persist_batch(&data_dir, &uuid, width, height, &buffer_snapshot, &persist_events)
        })
        .await;

        if let Err(err) = persist_result {
            eprintln!("[SpriteboardWS] Failed joining persistence task for {}: {}", self.meta.uuid, err);
        } else if let Ok(Err(io_err)) = persist_result {
            eprintln!("[SpriteboardWS] Failed persisting pixel batch for {}: {}", self.meta.uuid, io_err);
        }

        let broadcast_payload = PixelsPlacedBroadcast {
            event_type: "pixels_placed",
            room: &self.meta.uuid,
            pixels: &placed,
            user_id,
            timestamp: now_ms,
        };

        if let Ok(serialized) = serde_json::to_string(&broadcast_payload) {
            let _ = self.broadcaster.send(serialized);
        }

        Ok((placed, recharge_snapshot))
    }
}
