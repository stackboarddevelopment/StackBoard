use crate::auth::AuthUser;
use crate::s3::{PixelArchiveEvent, TimelapseArchive};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{MySqlPool, Row};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use tokio::sync::{broadcast, RwLock};

pub const CHUNK_SIZE: u32 = 64;
pub const UNPAINTED_SENTINEL: u8 = 255;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteColor {
    pub color_index: u8,
    pub hex_color: String,
    pub is_enabled: bool,
    pub name: Option<String>,
    pub sort_order: u16,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledActionSummary {
    pub action_type: String,
    pub id: i64,
    pub scheduled_at: String,
    pub target_height: Option<u32>,
    pub target_width: Option<u32>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasMeta {
    pub background_color: String,
    pub description: Option<String>,
    pub ends_at: Option<String>,
    pub generation: u32,
    pub height: u32,
    pub id: i32,
    pub is_read_only: bool,
    pub name: String,
    pub palette: Vec<PaletteColor>,
    pub pixel_batch_limit: u32,
    pub pixel_recharge_seconds: u32,
    pub scheduled_actions: Vec<ScheduledActionSummary>,
    pub slug: String,
    pub starts_at: Option<String>,
    pub status: String,
    pub uuid: String,
    pub width: u32,
}

#[derive(Clone, Debug)]
pub struct BoardState {
    pub grid: Vec<u8>,
    pub meta: CanvasMeta,
    pub palette_map: HashMap<u8, PaletteColor>,
    pub revision: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChunkPayload {
    pub canvas_id: i32,
    pub cx: u32,
    pub cy: u32,
    pub data: String,
    pub generation: u32,
    pub height: u32,
    pub revision: u64,
    pub width: u32,
    pub x0: u32,
    pub y0: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaInfo {
    pub available: u32,
    pub blocked_until: Option<String>,
    pub is_blocked: bool,
    pub max_batch: u32,
    pub next_recharge_seconds: u32,
    pub recharge_seconds: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PixelInput {
    pub color_index: u8,
    pub x: u32,
    pub y: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacePixelsRequest {
    pub canvas_id: i32,
    pub generation: u32,
    pub pixels: Vec<PixelInput>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacedPixelOutput {
    pub color_index: u8,
    pub hex_color: String,
    pub x: u32,
    pub y: u32,
}

#[derive(Clone, Debug)]
pub struct PlacementOutcome {
    pub broadcast_json: String,
    pub quota: QuotaInfo,
    pub revision: u64,
}

#[derive(Debug)]
pub struct PlacementError {
    pub code: &'static str,
    pub message: String,
}

pub struct AppRuntimeState {
    pub app_pool: MySqlPool,
    pub archive: Arc<TimelapseArchive>,
    pub board: RwLock<Option<BoardState>>,
    pub broadcast_tx: broadcast::Sender<String>,
    pub central_pool: MySqlPool,
    pub config: crate::config::AppConfig,
    pub redis_client: redis::Client,
}

pub async fn load_active_board(app_pool: &MySqlPool) -> Result<Option<BoardState>, String> {
    let canvas_row = sqlx::query(
        "SELECT id, uuid, slug, name, description, width, height, background_color,
                pixel_batch_limit, pixel_recharge_seconds, status, is_read_only, generation,
                DATE_FORMAT(starts_at, '%Y-%m-%dT%H:%i:%sZ') AS starts_at_iso,
                DATE_FORMAT(ends_at, '%Y-%m-%dT%H:%i:%sZ') AS ends_at_iso
         FROM canvases
         WHERE status = 'active'
         LIMIT 1",
    )
    .fetch_optional(app_pool)
    .await
    .map_err(|e| format!("Failed to query active canvas: {}", e))?;

    let Some(row) = canvas_row else {
        return Ok(None);
    };

    let id: i32 = row.try_get("id").map_err(|e| e.to_string())?;
    let width: u32 = row.try_get("width").map_err(|e| e.to_string())?;
    let height: u32 = row.try_get("height").map_err(|e| e.to_string())?;

    let palette_rows = sqlx::query(
        "SELECT color_index, hex_color, name, sort_order, is_enabled
         FROM canvas_palette_colors
         WHERE canvas_id = ?
         ORDER BY sort_order ASC, color_index ASC",
    )
    .bind(id)
    .fetch_all(app_pool)
    .await
    .map_err(|e| format!("Failed to load palette colors: {}", e))?;

    let mut palette = Vec::with_capacity(palette_rows.len());
    let mut palette_map = HashMap::with_capacity(palette_rows.len());
    for prow in palette_rows {
        let color = PaletteColor {
            color_index: prow.try_get("color_index").map_err(|e| e.to_string())?,
            hex_color: prow.try_get("hex_color").map_err(|e| e.to_string())?,
            is_enabled: prow.try_get::<bool, _>("is_enabled").map_err(|e| e.to_string())?,
            name: prow.try_get("name").map_err(|e| e.to_string())?,
            sort_order: prow.try_get("sort_order").map_err(|e| e.to_string())?,
        };
        palette_map.insert(color.color_index, color.clone());
        palette.push(color);
    }

    let total_cells = (width as usize).saturating_mul(height as usize);
    let mut grid = vec![UNPAINTED_SENTINEL; total_cells];

    let pixel_rows = sqlx::query("SELECT x, y, color_index FROM canvas_pixels WHERE canvas_id = ?")
        .bind(id)
        .fetch_all(app_pool)
        .await
        .map_err(|e| format!("Failed to load canvas pixels: {}", e))?;

    for px_row in pixel_rows {
        let x: u32 = px_row.try_get("x").map_err(|e| e.to_string())?;
        let y: u32 = px_row.try_get("y").map_err(|e| e.to_string())?;
        let color_index: u8 = px_row.try_get("color_index").map_err(|e| e.to_string())?;
        if x < width && y < height {
            let idx = (y as usize) * (width as usize) + (x as usize);
            grid[idx] = color_index;
        }
    }

    let scheduled_rows = sqlx::query(
        "SELECT CAST(id AS SIGNED) AS id_val,
                CAST(action_type AS CHAR) AS action_type_str,
                DATE_FORMAT(scheduled_at, '%Y-%m-%dT%H:%i:%sZ') AS scheduled_at_iso,
                CAST(target_width AS SIGNED) AS target_width_val,
                CAST(target_height AS SIGNED) AS target_height_val
         FROM canvas_scheduled_actions
         WHERE canvas_id = ? AND status = 'pending'
         ORDER BY scheduled_at ASC, id ASC",
    )
    .bind(id)
    .fetch_all(app_pool)
    .await
    .map_err(|e| format!("Failed to load scheduled actions: {}", e))?;

    let mut scheduled_actions = Vec::with_capacity(scheduled_rows.len());
    for srow in scheduled_rows {
        scheduled_actions.push(ScheduledActionSummary {
            action_type: srow.try_get("action_type_str").map_err(|e| e.to_string())?,
            id: srow.try_get("id_val").map_err(|e| e.to_string())?,
            scheduled_at: srow.try_get("scheduled_at_iso").map_err(|e| e.to_string())?,
            target_height: srow
                .try_get::<Option<i64>, _>("target_height_val")
                .map_err(|e| e.to_string())?
                .map(|v| v as u32),
            target_width: srow
                .try_get::<Option<i64>, _>("target_width_val")
                .map_err(|e| e.to_string())?
                .map(|v| v as u32),
        });
    }

    let meta = CanvasMeta {
        background_color: row.try_get("background_color").map_err(|e| e.to_string())?,
        description: row.try_get("description").map_err(|e| e.to_string())?,
        ends_at: row.try_get("ends_at_iso").map_err(|e| e.to_string())?,
        generation: row.try_get("generation").map_err(|e| e.to_string())?,
        height,
        id,
        is_read_only: row.try_get::<bool, _>("is_read_only").map_err(|e| e.to_string())?,
        name: row.try_get("name").map_err(|e| e.to_string())?,
        palette,
        pixel_batch_limit: row.try_get("pixel_batch_limit").map_err(|e| e.to_string())?,
        pixel_recharge_seconds: row.try_get("pixel_recharge_seconds").map_err(|e| e.to_string())?,
        scheduled_actions,
        slug: row.try_get("slug").map_err(|e| e.to_string())?,
        starts_at: row.try_get("starts_at_iso").map_err(|e| e.to_string())?,
        status: row.try_get("status").map_err(|e| e.to_string())?,
        uuid: row.try_get("uuid").map_err(|e| e.to_string())?,
        width,
    };

    Ok(Some(BoardState {
        grid,
        meta,
        palette_map,
        revision: 1,
    }))
}

pub fn encode_chunk(board: &BoardState, cx: u32, cy: u32) -> Option<ChunkPayload> {
    let x0 = cx.saturating_mul(CHUNK_SIZE);
    let y0 = cy.saturating_mul(CHUNK_SIZE);
    if x0 >= board.meta.width || y0 >= board.meta.height {
        return None;
    }

    let cw = (board.meta.width - x0).min(CHUNK_SIZE);
    let ch = (board.meta.height - y0).min(CHUNK_SIZE);
    let mut raw = Vec::with_capacity((cw as usize) * (ch as usize));

    for row_offset in 0..ch {
        let y = (y0 + row_offset) as usize;
        let start = y * (board.meta.width as usize) + (x0 as usize);
        let end = start + (cw as usize);
        raw.extend_from_slice(&board.grid[start..end]);
    }

    Some(ChunkPayload {
        canvas_id: board.meta.id,
        cx,
        cy,
        data: STANDARD.encode(&raw),
        generation: board.meta.generation,
        height: ch,
        revision: board.revision,
        width: cw,
        x0,
        y0,
    })
}

fn compute_recharged_quota(
    stored_available: u32,
    elapsed_secs: Option<i64>,
    max_batch: u32,
    recharge_seconds: u32,
) -> (u32, u32) {
    if stored_available >= max_batch {
        return (max_batch, 0);
    }
    if recharge_seconds == 0 {
        return (max_batch, 0);
    }

    let elapsed = elapsed_secs.unwrap_or(0).max(0) as u64;
    let step = recharge_seconds as u64;
    let gained = (elapsed / step) as u32;
    let total = stored_available.saturating_add(gained).min(max_batch);
    if total >= max_batch {
        (max_batch, 0)
    } else {
        let remainder = elapsed % step;
        let next = (step - remainder) as u32;
        (total, next)
    }
}

pub async fn get_user_quota(
    app_pool: &MySqlPool,
    meta: &CanvasMeta,
    user_id: i32,
) -> Result<QuotaInfo, String> {
    let row = sqlx::query(
        "SELECT available_pixels,
                TIMESTAMPDIFF(SECOND, last_recharge_at, CURRENT_TIMESTAMP(3)) AS elapsed_secs,
                (is_blocked = TRUE AND (blocked_until IS NULL OR blocked_until > CURRENT_TIMESTAMP)) AS effectively_blocked,
                DATE_FORMAT(blocked_until, '%Y-%m-%dT%H:%i:%sZ') AS blocked_until_iso
         FROM canvas_participants
         WHERE canvas_id = ? AND user_id = ?
         LIMIT 1",
    )
    .bind(meta.id)
    .bind(user_id)
    .fetch_optional(app_pool)
    .await
    .map_err(|e| format!("Failed to fetch user quota: {}", e))?;

    let Some(r) = row else {
        return Ok(QuotaInfo {
            available: meta.pixel_batch_limit,
            blocked_until: None,
            is_blocked: false,
            max_batch: meta.pixel_batch_limit,
            next_recharge_seconds: 0,
            recharge_seconds: meta.pixel_recharge_seconds,
        });
    };

    let stored_available: u32 = r.try_get("available_pixels").map_err(|e| e.to_string())?;
    let elapsed_secs: Option<i64> = r.try_get("elapsed_secs").map_err(|e| e.to_string())?;
    let effectively_blocked: i64 = r.try_get("effectively_blocked").map_err(|e| e.to_string())?;
    let blocked_until: Option<String> = r.try_get("blocked_until_iso").map_err(|e| e.to_string())?;

    let (available, next_recharge_seconds) = compute_recharged_quota(
        stored_available,
        elapsed_secs,
        meta.pixel_batch_limit,
        meta.pixel_recharge_seconds,
    );

    Ok(QuotaInfo {
        available,
        blocked_until,
        is_blocked: effectively_blocked != 0,
        max_batch: meta.pixel_batch_limit,
        next_recharge_seconds,
        recharge_seconds: meta.pixel_recharge_seconds,
    })
}

pub async fn place_pixels(
    state: &Arc<AppRuntimeState>,
    auth_user: &AuthUser,
    req: PlacePixelsRequest,
) -> Result<PlacementOutcome, PlacementError> {
    if req.pixels.is_empty() {
        return Err(PlacementError {
            code: "EMPTY_BATCH",
            message: "At least one pixel is required.".to_string(),
        });
    }

    let mut deduped = Vec::with_capacity(req.pixels.len());
    let mut seen_coords = HashSet::with_capacity(req.pixels.len());
    for item in req.pixels.into_iter().rev() {
        if seen_coords.insert((item.x, item.y)) {
            deduped.push(item);
        }
    }
    deduped.reverse();

    let (meta, resolved_colors) = {
        let guard = state.board.read().await;
        let Some(board) = guard.as_ref() else {
            return Err(PlacementError {
                code: "NO_ACTIVE_CANVAS",
                message: "There is no active canvas.".to_string(),
            });
        };

        if board.meta.id != req.canvas_id || board.meta.generation != req.generation {
            return Err(PlacementError {
                code: "STALE_CANVAS_STATE",
                message: "Canvas state has changed. Refreshing board.".to_string(),
            });
        }
        if board.meta.status != "active" {
            return Err(PlacementError {
                code: "CANVAS_INACTIVE",
                message: "The active canvas is no longer accepting pixels.".to_string(),
            });
        }
        if board.meta.is_read_only {
            return Err(PlacementError {
                code: "CANVAS_READ_ONLY",
                message: "Canvas is currently in read-only mode.".to_string(),
            });
        }

        let max_allowed = board.meta.pixel_batch_limit.min(100) as usize;
        if deduped.len() > max_allowed {
            return Err(PlacementError {
                code: "BATCH_TOO_LARGE",
                message: "Pixel batch exceeds the allowed limit.".to_string(),
            });
        }

        let mut resolved = Vec::with_capacity(deduped.len());
        for p in &deduped {
            if p.x >= board.meta.width || p.y >= board.meta.height {
                return Err(PlacementError {
                    code: "OUT_OF_BOUNDS",
                    message: "Pixel coordinates are outside the canvas bounds.".to_string(),
                });
            }
            let Some(color) = board.palette_map.get(&p.color_index) else {
                return Err(PlacementError {
                    code: "INVALID_COLOR",
                    message: "Selected color does not exist in this canvas palette.".to_string(),
                });
            };
            if !color.is_enabled {
                return Err(PlacementError {
                    code: "DISABLED_COLOR",
                    message: "Selected color is currently disabled.".to_string(),
                });
            }
            resolved.push(color.hex_color.clone());
        }

        (board.meta.clone(), resolved)
    };

    let mut tx = state
        .app_pool
        .begin()
        .await
        .map_err(|e| PlacementError {
            code: "DB_ERROR",
            message: format!("Database transaction error: {}", e),
        })?;

    let canvas_check = sqlx::query(
        "SELECT status, is_read_only, generation, width, height, pixel_batch_limit, pixel_recharge_seconds,
                (starts_at IS NOT NULL AND starts_at > CURRENT_TIMESTAMP) AS not_started,
                (ends_at IS NOT NULL AND ends_at <= CURRENT_TIMESTAMP) AS is_expired
         FROM canvases
         WHERE id = ?
         LIMIT 1",
    )
    .bind(meta.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| PlacementError {
        code: "DB_ERROR",
        message: format!("Failed to validate canvas state: {}", e),
    })?;

    let Some(c_row) = canvas_check else {
        return Err(PlacementError {
            code: "NO_ACTIVE_CANVAS",
            message: "Canvas no longer exists.".to_string(),
        });
    };

    let db_status: String = c_row.try_get("status").unwrap_or_default();
    let db_read_only: bool = c_row.try_get("is_read_only").unwrap_or(true);
    let db_gen: u32 = c_row.try_get("generation").unwrap_or(0);
    let not_started: i64 = c_row.try_get("not_started").unwrap_or(0);
    let is_expired: i64 = c_row.try_get("is_expired").unwrap_or(0);

    if db_status != "active" || db_gen != meta.generation {
        return Err(PlacementError {
            code: "STALE_CANVAS_STATE",
            message: "Canvas state changed while placing pixels.".to_string(),
        });
    }
    if db_read_only {
        return Err(PlacementError {
            code: "CANVAS_READ_ONLY",
            message: "Canvas is currently in read-only mode.".to_string(),
        });
    }
    if not_started != 0 {
        return Err(PlacementError {
            code: "CANVAS_NOT_STARTED",
            message: "Canvas placement has not started yet.".to_string(),
        });
    }
    if is_expired != 0 {
        return Err(PlacementError {
            code: "CANVAS_ENDED",
            message: "Canvas placement period has ended.".to_string(),
        });
    }

    sqlx::query(
        "INSERT IGNORE INTO canvas_participants (canvas_id, user_id, available_pixels, last_recharge_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP(3))",
    )
    .bind(meta.id)
    .bind(auth_user.id)
    .bind(meta.pixel_batch_limit)
    .execute(&mut *tx)
    .await
    .map_err(|e| PlacementError {
        code: "DB_ERROR",
        message: format!("Failed to initialize participant state: {}", e),
    })?;

    let part_row = sqlx::query(
        "SELECT available_pixels,
                TIMESTAMPDIFF(SECOND, last_recharge_at, CURRENT_TIMESTAMP(3)) AS elapsed_secs,
                (is_blocked = TRUE AND (blocked_until IS NULL OR blocked_until > CURRENT_TIMESTAMP)) AS effectively_blocked,
                DATE_FORMAT(blocked_until, '%Y-%m-%dT%H:%i:%sZ') AS blocked_until_iso
         FROM canvas_participants
         WHERE canvas_id = ? AND user_id = ?
         FOR UPDATE",
    )
    .bind(meta.id)
    .bind(auth_user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| PlacementError {
        code: "DB_ERROR",
        message: format!("Failed to lock participant quota: {}", e),
    })?;

    let effectively_blocked: i64 = part_row.try_get("effectively_blocked").unwrap_or(0);
    if effectively_blocked != 0 {
        return Err(PlacementError {
            code: "USER_BLOCKED",
            message: "Your account is blocked from placing pixels on this canvas.".to_string(),
        });
    }

    let stored_available: u32 = part_row.try_get("available_pixels").unwrap_or(0);
    let elapsed_secs: Option<i64> = part_row.try_get("elapsed_secs").unwrap_or(None);
    let blocked_until: Option<String> = part_row.try_get("blocked_until_iso").unwrap_or(None);

    let (current_available, _) = compute_recharged_quota(
        stored_available,
        elapsed_secs,
        meta.pixel_batch_limit,
        meta.pixel_recharge_seconds,
    );

    let needed = deduped.len() as u32;
    if current_available < needed {
        return Err(PlacementError {
            code: "QUOTA_EXCEEDED",
            message: "Not enough available pixels in your batch.".to_string(),
        });
    }

    let remaining = current_available - needed;
    let next_recharge_seconds = if remaining < meta.pixel_batch_limit && meta.pixel_recharge_seconds > 0 {
        meta.pixel_recharge_seconds
    } else {
        0
    };

    for pixel in &deduped {
        sqlx::query(
            "INSERT INTO canvas_pixels (canvas_id, x, y, color_index, updated_by)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               color_index = VALUES(color_index),
               updated_by = VALUES(updated_by),
               updated_at = CURRENT_TIMESTAMP(3)",
        )
        .bind(meta.id)
        .bind(pixel.x)
        .bind(pixel.y)
        .bind(pixel.color_index)
        .bind(auth_user.id)
        .execute(&mut *tx)
        .await
        .map_err(|e| PlacementError {
            code: "DB_ERROR",
            message: format!("Failed to save pixel: {}", e),
        })?;

        sqlx::query(
            "INSERT INTO canvas_pixel_history (canvas_id, generation, x, y, color_index, user_id)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(meta.id)
        .bind(meta.generation)
        .bind(pixel.x)
        .bind(pixel.y)
        .bind(pixel.color_index)
        .bind(auth_user.id)
        .execute(&mut *tx)
        .await
        .map_err(|e| PlacementError {
            code: "DB_ERROR",
            message: format!("Failed to record pixel history: {}", e),
        })?;
    }

    sqlx::query(
        "UPDATE canvas_participants
         SET available_pixels = ?,
             last_recharge_at = CURRENT_TIMESTAMP(3),
             pixels_placed_count = pixels_placed_count + ?,
             first_placed_at = COALESCE(first_placed_at, CURRENT_TIMESTAMP),
             last_placed_at = CURRENT_TIMESTAMP
         WHERE canvas_id = ? AND user_id = ?",
    )
    .bind(remaining)
    .bind(needed as u64)
    .bind(meta.id)
    .bind(auth_user.id)
    .execute(&mut *tx)
    .await
    .map_err(|e| PlacementError {
        code: "DB_ERROR",
        message: format!("Failed to update participant quota: {}", e),
    })?;

    tx.commit().await.map_err(|e| PlacementError {
        code: "DB_ERROR",
        message: format!("Failed to commit pixel transaction: {}", e),
    })?;

    let mut new_revision = 1u64;
    let mut placed_outputs = Vec::with_capacity(deduped.len());
    let mut archive_events = Vec::with_capacity(deduped.len());
    let placed_at = Utc::now().to_rfc3339();

    {
        let mut guard = state.board.write().await;
        if let Some(board) = guard.as_mut() {
            if board.meta.id == meta.id && board.meta.generation == meta.generation {
                board.revision = board.revision.saturating_add(1);
                new_revision = board.revision;
                for (i, p) in deduped.iter().enumerate() {
                    if p.x < board.meta.width && p.y < board.meta.height {
                        let idx = (p.y as usize) * (board.meta.width as usize) + (p.x as usize);
                        board.grid[idx] = p.color_index;
                    }
                    let hex_color = resolved_colors[i].clone();
                    placed_outputs.push(PlacedPixelOutput {
                        color_index: p.color_index,
                        hex_color: hex_color.clone(),
                        x: p.x,
                        y: p.y,
                    });
                    archive_events.push(PixelArchiveEvent {
                        color_index: p.color_index,
                        hex_color,
                        placed_at: placed_at.clone(),
                        user_id: auth_user.id,
                        username: auth_user.username.clone(),
                        x: p.x,
                        y: p.y,
                    });
                }
            }
        }
    }

    state
        .archive
        .record_pixel_events(meta.id, meta.generation, archive_events)
        .await;

    let broadcast_json = json!({
        "type": "pixels_placed",
        "canvasId": meta.id,
        "generation": meta.generation,
        "revision": new_revision,
        "userId": auth_user.id,
        "username": auth_user.username,
        "pixels": placed_outputs,
    })
    .to_string();

    Ok(PlacementOutcome {
        broadcast_json,
        quota: QuotaInfo {
            available: remaining,
            blocked_until,
            is_blocked: false,
            max_batch: meta.pixel_batch_limit,
            next_recharge_seconds,
            recharge_seconds: meta.pixel_recharge_seconds,
        },
        revision: new_revision,
    })
}

pub async fn check_and_expire_ended_canvas(state: &Arc<AppRuntimeState>) {
    let active_info = {
        let guard = state.board.read().await;
        guard.as_ref().map(|b| (b.meta.id, b.meta.generation))
    };

    let Some((canvas_id, generation)) = active_info else {
        return;
    };

    let expired_row = sqlx::query(
        "SELECT id FROM canvases WHERE id = ? AND status = 'active' AND ends_at IS NOT NULL AND ends_at <= CURRENT_TIMESTAMP LIMIT 1",
    )
    .bind(canvas_id)
    .fetch_optional(&state.app_pool)
    .await;

    let Ok(Some(_)) = expired_row else {
        return;
    };

    let update_res = sqlx::query(
        "UPDATE canvases SET status = 'ended', ended_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'active'",
    )
    .bind(canvas_id)
    .execute(&state.app_pool)
    .await;

    if update_res.is_ok() {
        let _ = sqlx::query(
            "INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, reason) VALUES (?, NULL, 'ended', 'Scheduled end time reached')",
        )
        .bind(canvas_id)
        .execute(&state.app_pool)
        .await;

        state
            .archive
            .record_admin_event(
                canvas_id,
                generation,
                "ended",
                None,
                json!({ "reason": "Scheduled end time reached" }),
            )
            .await;

        if let Ok(next_board) = load_active_board(&state.app_pool).await {
            let mut guard = state.board.write().await;
            *guard = next_board;
            let meta_payload = guard.as_ref().map(|b| b.meta.clone());
            let payload = json!({
                "type": "canvas_switched",
                "canvas": meta_payload,
                "chunkSize": CHUNK_SIZE,
                "revision": guard.as_ref().map(|b| b.revision).unwrap_or(0),
            })
            .to_string();
            let _ = state.broadcast_tx.send(payload);
        }
    }
}
