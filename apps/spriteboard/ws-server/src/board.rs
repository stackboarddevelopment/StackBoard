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

pub const CHUNK_SIZE: i32 = 64;
pub const CHUNK_CELLS: usize = (CHUNK_SIZE as usize) * (CHUNK_SIZE as usize);
pub const CUSTOM_COLOR_INDEX: u8 = 254;
pub const CUSTOM_COLOR_PACK_ID: &str = "palette_expanded_16";
pub const MAX_BONUS_PIXEL_BATCH: u32 = 200;
pub const MAX_COORD: i32 = 1_000_000;
pub const STAMP_MAX_DIMENSION: u32 = 256;
pub const STAMP_MIN_DIMENSION: u32 = 4;
pub const UNPAINTED_SENTINEL: u8 = 255;

fn parse_hex_rgb(raw: &str) -> Option<(String, [u8; 3])> {
    let trimmed = raw.trim();
    let bytes = trimmed.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' || !bytes[1..].iter().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let r = u8::from_str_radix(&trimmed[1..3], 16).ok()?;
    let g = u8::from_str_radix(&trimmed[3..5], 16).ok()?;
    let b = u8::from_str_radix(&trimmed[5..7], 16).ok()?;
    Some((format!("#{:02X}{:02X}{:02X}", r, g, b), [r, g, b]))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InternalStampRequest {
    pub canvas_id: i32,
    pub height: u32,
    pub pixels_base64: String,
    pub user_id: i32,
    pub username: String,
    pub width: u32,
    pub x: i32,
    pub y: i32,
}

pub fn pixel_to_chunk(x: i32, y: i32) -> (i32, i32, usize) {
    let cx = x.div_euclid(CHUNK_SIZE);
    let cy = y.div_euclid(CHUNK_SIZE);
    let lx = x.rem_euclid(CHUNK_SIZE) as usize;
    let ly = y.rem_euclid(CHUNK_SIZE) as usize;
    (cx, cy, ly * (CHUNK_SIZE as usize) + lx)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteColor {
    pub color_index: u8,
    pub hex_color: String,
    pub is_enabled: bool,
    pub name: Option<String>,
    pub pack_id: Option<String>,
    pub sort_order: u16,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasMeta {
    pub id: i32,
    pub is_read_only: bool,
    pub name: String,
    pub palette: Vec<PaletteColor>,
    pub pixel_batch_limit: u32,
    pub pixel_recharge_seconds: u32,
    pub slug: String,
    pub starts_at: Option<String>,
    pub status: String,
    pub uuid: String,
}

#[derive(Clone, Debug)]
pub struct BoardState {
    pub chunks: HashMap<(i32, i32), Vec<u8>>,
    pub custom_chunks: HashMap<(i32, i32), HashMap<u16, [u8; 3]>>,
    pub meta: CanvasMeta,
    pub palette_map: HashMap<u8, PaletteColor>,
    pub revision: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChunkPayload {
    pub canvas_id: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_data: Option<String>,
    pub cx: i32,
    pub cy: i32,
    pub data: String,
    pub height: u32,
    pub revision: u64,
    pub width: u32,
    pub x0: i32,
    pub y0: i32,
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
    #[serde(default)]
    pub custom_hex: Option<String>,
    pub x: i32,
    pub y: i32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacePixelsRequest {
    pub canvas_id: i32,
    pub pixels: Vec<PixelInput>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacedPixelOutput {
    pub color_index: u8,
    pub hex_color: String,
    pub x: i32,
    pub y: i32,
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
    pub chat: Arc<crate::chat::ChatManager>,
    pub config: crate::config::AppConfig,
    pub overlays: Arc<crate::overlays::OverlayManager>,
    pub redis_client: redis::Client,
    pub shields: RwLock<Vec<crate::gadgets::ActiveShield>>,
}

pub async fn load_active_board(app_pool: &MySqlPool) -> Result<Option<BoardState>, String> {
    let canvas_row = sqlx::query(
        "SELECT id, uuid, slug, name,
                pixel_batch_limit, pixel_recharge_seconds, status, is_read_only,
                DATE_FORMAT(starts_at, '%Y-%m-%dT%H:%i:%sZ') AS starts_at_iso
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

    let palette_rows = sqlx::query(
        "SELECT color_index, hex_color, name, sort_order, is_enabled, pack_id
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
            pack_id: prow.try_get("pack_id").unwrap_or(None),
            sort_order: prow.try_get("sort_order").map_err(|e| e.to_string())?,
        };
        palette_map.insert(color.color_index, color.clone());
        palette.push(color);
    }

    let mut chunks: HashMap<(i32, i32), Vec<u8>> = HashMap::new();
    let mut custom_chunks: HashMap<(i32, i32), HashMap<u16, [u8; 3]>> = HashMap::new();

    let pixel_rows =
        sqlx::query("SELECT x, y, color_index, custom_hex FROM canvas_pixels WHERE canvas_id = ?")
            .bind(id)
            .fetch_all(app_pool)
            .await
            .map_err(|e| format!("Failed to load canvas pixels: {}", e))?;

    for px_row in pixel_rows {
        let x: i32 = px_row.try_get("x").map_err(|e| e.to_string())?;
        let y: i32 = px_row.try_get("y").map_err(|e| e.to_string())?;
        let color_index: u8 = px_row.try_get("color_index").map_err(|e| e.to_string())?;
        let custom_hex: Option<String> = px_row.try_get("custom_hex").unwrap_or(None);
        if x.abs() <= MAX_COORD && y.abs() <= MAX_COORD {
            let (cx, cy, idx) = pixel_to_chunk(x, y);
            if color_index == CUSTOM_COLOR_INDEX {
                if let Some((_, rgb)) = custom_hex.as_deref().and_then(parse_hex_rgb) {
                    let chunk = chunks
                        .entry((cx, cy))
                        .or_insert_with(|| vec![UNPAINTED_SENTINEL; CHUNK_CELLS]);
                    chunk[idx] = CUSTOM_COLOR_INDEX;
                    custom_chunks
                        .entry((cx, cy))
                        .or_default()
                        .insert(idx as u16, rgb);
                }
            } else {
                let chunk = chunks
                    .entry((cx, cy))
                    .or_insert_with(|| vec![UNPAINTED_SENTINEL; CHUNK_CELLS]);
                chunk[idx] = color_index;
            }
        }
    }

    let meta = CanvasMeta {
        id,
        is_read_only: row.try_get::<bool, _>("is_read_only").map_err(|e| e.to_string())?,
        name: row.try_get("name").map_err(|e| e.to_string())?,
        palette,
        pixel_batch_limit: row.try_get("pixel_batch_limit").map_err(|e| e.to_string())?,
        pixel_recharge_seconds: row.try_get("pixel_recharge_seconds").map_err(|e| e.to_string())?,
        slug: row.try_get("slug").map_err(|e| e.to_string())?,
        starts_at: row.try_get("starts_at_iso").map_err(|e| e.to_string())?,
        status: row.try_get("status").map_err(|e| e.to_string())?,
        uuid: row.try_get("uuid").map_err(|e| e.to_string())?,
    };

    Ok(Some(BoardState {
        chunks,
        custom_chunks,
        meta,
        palette_map,
        revision: 1,
    }))
}

pub fn encode_chunk(board: &BoardState, cx: i32, cy: i32) -> Option<ChunkPayload> {
    let chunk = board.chunks.get(&(cx, cy))?;
    let custom_data = board.custom_chunks.get(&(cx, cy)).and_then(|map| {
        if map.is_empty() {
            return None;
        }
        let mut entries: Vec<(u16, [u8; 3])> = map.iter().map(|(&idx, &rgb)| (idx, rgb)).collect();
        entries.sort_unstable_by_key(|&(idx, _)| idx);
        let mut buf = Vec::with_capacity(entries.len() * 5);
        for (idx, rgb) in entries {
            let idx_bytes = idx.to_le_bytes();
            buf.push(idx_bytes[0]);
            buf.push(idx_bytes[1]);
            buf.push(rgb[0]);
            buf.push(rgb[1]);
            buf.push(rgb[2]);
        }
        Some(STANDARD.encode(buf))
    });
    Some(ChunkPayload {
        canvas_id: board.meta.id,
        custom_data,
        cx,
        cy,
        data: STANDARD.encode(chunk),
        height: CHUNK_SIZE as u32,
        revision: board.revision,
        width: CHUNK_SIZE as u32,
        x0: cx.saturating_mul(CHUNK_SIZE),
        y0: cy.saturating_mul(CHUNK_SIZE),
    })
}

pub fn encode_viewport_chunks(
    board: &BoardState,
    min_cx: i32,
    max_cx: i32,
    min_cy: i32,
    max_cy: i32,
    max_results: usize,
) -> (Vec<ChunkPayload>, bool) {
    let (lo_cx, hi_cx) = if min_cx <= max_cx {
        (min_cx, max_cx)
    } else {
        (max_cx, min_cx)
    };
    let (lo_cy, hi_cy) = if min_cy <= max_cy {
        (min_cy, max_cy)
    } else {
        (max_cy, min_cy)
    };

    let span_x = (hi_cx as i64 - lo_cx as i64).saturating_add(1);
    let span_y = (hi_cy as i64 - lo_cy as i64).saturating_add(1);
    let area = span_x.saturating_mul(span_y);

    let mut matched: Vec<(i32, i32)> = Vec::new();
    if area > 0 && area <= 4096 && (area as usize) <= board.chunks.len() {
        for cy in lo_cy..=hi_cy {
            for cx in lo_cx..=hi_cx {
                if board.chunks.contains_key(&(cx, cy)) {
                    matched.push((cx, cy));
                }
            }
        }
    } else {
        for &(cx, cy) in board.chunks.keys() {
            if cx >= lo_cx && cx <= hi_cx && cy >= lo_cy && cy <= hi_cy {
                matched.push((cx, cy));
            }
        }
    }

    let truncated = matched.len() > max_results;
    if truncated {
        let center_cx = (lo_cx as i64 + hi_cx as i64) / 2;
        let center_cy = (lo_cy as i64 + hi_cy as i64) / 2;
        matched.sort_unstable_by_key(|&(cx, cy)| {
            let dx = (cx as i64) - center_cx;
            let dy = (cy as i64) - center_cy;
            dx.saturating_mul(dx).saturating_add(dy.saturating_mul(dy))
        });
        matched.truncate(max_results);
    }

    let mut out = Vec::with_capacity(matched.len());
    for (cx, cy) in matched {
        if let Some(payload) = encode_chunk(board, cx, cy) {
            out.push(payload);
        }
    }
    (out, truncated)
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

fn compute_effective_recharge_seconds(base_seconds: u32, is_pro: bool) -> u32 {
    if is_pro && base_seconds > 0 {
        (base_seconds / 2).max(1)
    } else {
        base_seconds
    }
}

async fn get_user_profile_perks(app_pool: &MySqlPool, user_id: i32) -> Result<(u32, bool), String> {
    let row = sqlx::query(
        "SELECT bonus_pixel_batch,
                (subscription_tier = 'pro'
                 AND subscription_status = 'active'
                 AND (subscription_period_end IS NULL OR subscription_period_end > CURRENT_TIMESTAMP)) AS is_active_pro
         FROM user_app_profiles
         WHERE user_id = ?
         LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(app_pool)
    .await
    .map_err(|e| format!("Failed to fetch user profile perks: {}", e))?;

    let Some(r) = row else {
        return Ok((0, false));
    };

    let bonus: u32 = r.try_get("bonus_pixel_batch").unwrap_or(0);
    let is_active_pro: i64 = r.try_get("is_active_pro").unwrap_or(0);
    Ok((bonus.min(MAX_BONUS_PIXEL_BATCH), is_active_pro != 0))
}

pub async fn get_user_quota(
    app_pool: &MySqlPool,
    meta: &CanvasMeta,
    user_id: i32,
) -> Result<QuotaInfo, String> {
    let (bonus_batch, is_active_pro) = get_user_profile_perks(app_pool, user_id).await?;
    let effective_max_batch = meta.pixel_batch_limit.saturating_add(bonus_batch);
    let effective_recharge_seconds =
        compute_effective_recharge_seconds(meta.pixel_recharge_seconds, is_active_pro);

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
            available: effective_max_batch,
            blocked_until: None,
            is_blocked: false,
            max_batch: effective_max_batch,
            next_recharge_seconds: 0,
            recharge_seconds: effective_recharge_seconds,
        });
    };

    let stored_available: u32 = r.try_get("available_pixels").map_err(|e| e.to_string())?;
    let elapsed_secs: Option<i64> = r.try_get("elapsed_secs").map_err(|e| e.to_string())?;
    let effectively_blocked: i64 = r.try_get("effectively_blocked").map_err(|e| e.to_string())?;
    let blocked_until: Option<String> = r.try_get("blocked_until_iso").map_err(|e| e.to_string())?;

    let (available, next_recharge_seconds) = compute_recharged_quota(
        stored_available,
        elapsed_secs,
        effective_max_batch,
        effective_recharge_seconds,
    );

    Ok(QuotaInfo {
        available,
        blocked_until,
        is_blocked: effectively_blocked != 0,
        max_batch: effective_max_batch,
        next_recharge_seconds,
        recharge_seconds: effective_recharge_seconds,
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

    let (meta, resolved_colors, required_packs) = {
        let guard = state.board.read().await;
        let Some(board) = guard.as_ref() else {
            return Err(PlacementError {
                code: "NO_ACTIVE_CANVAS",
                message: "There is no active canvas.".to_string(),
            });
        };

        if board.meta.id != req.canvas_id {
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

        let max_allowed = board
            .meta
            .pixel_batch_limit
            .saturating_add(MAX_BONUS_PIXEL_BATCH) as usize;
        if deduped.len() > max_allowed {
            return Err(PlacementError {
                code: "BATCH_TOO_LARGE",
                message: "Pixel batch exceeds the allowed limit.".to_string(),
            });
        }

        let mut resolved: Vec<(u8, String, Option<[u8; 3]>)> = Vec::with_capacity(deduped.len());
        let mut req_packs = HashSet::new();
        for p in &deduped {
            if p.x.abs() > MAX_COORD || p.y.abs() > MAX_COORD {
                return Err(PlacementError {
                    code: "OUT_OF_BOUNDS",
                    message: "Pixel coordinates exceed the allowed coordinate range.".to_string(),
                });
            }
            if p.custom_hex.is_some() || p.color_index == CUSTOM_COLOR_INDEX {
                let Some(raw_hex) = p.custom_hex.as_deref() else {
                    return Err(PlacementError {
                        code: "INVALID_COLOR",
                        message: "Invalid custom hex color format.".to_string(),
                    });
                };
                let Some((norm_hex, rgb)) = parse_hex_rgb(raw_hex) else {
                    return Err(PlacementError {
                        code: "INVALID_COLOR",
                        message: "Invalid custom hex color format.".to_string(),
                    });
                };
                req_packs.insert(CUSTOM_COLOR_PACK_ID.to_string());
                resolved.push((CUSTOM_COLOR_INDEX, norm_hex, Some(rgb)));
            } else {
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
                if let Some(pid) = &color.pack_id {
                    req_packs.insert(pid.clone());
                }
                resolved.push((p.color_index, color.hex_color.clone(), None));
            }
        }

        (board.meta.clone(), resolved, req_packs)
    };

    let mut tx = state
        .app_pool
        .begin()
        .await
        .map_err(|e| PlacementError {
            code: "DB_ERROR",
            message: format!("Database transaction error: {}", e),
        })?;

    if !required_packs.is_empty() {
        let unlocked_rows = sqlx::query("SELECT item_id FROM user_unlocked_items WHERE user_id = ?")
            .bind(auth_user.id)
            .fetch_all(&mut *tx)
            .await
            .map_err(|e| PlacementError {
                code: "DB_ERROR",
                message: format!("Failed to check unlocked color packs: {}", e),
            })?;
        let unlocked_set: HashSet<String> = unlocked_rows
            .into_iter()
            .filter_map(|r| r.try_get::<String, _>("item_id").ok())
            .collect();
        for req_pack in &required_packs {
            if !unlocked_set.contains(req_pack) {
                return Err(PlacementError {
                    code: "LOCKED_COLOR",
                    message: "You need to unlock this color pack in the shop first.".to_string(),
                });
            }
        }
    }

    let canvas_check = sqlx::query(
        "SELECT status, is_read_only, pixel_batch_limit, pixel_recharge_seconds,
                (starts_at IS NOT NULL AND starts_at > CURRENT_TIMESTAMP) AS not_started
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
    let db_recharge_seconds: u32 = c_row
        .try_get("pixel_recharge_seconds")
        .unwrap_or(meta.pixel_recharge_seconds);
    let not_started: i64 = c_row.try_get("not_started").unwrap_or(0);

    if db_status != "active" {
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

    let bonus_row = sqlx::query(
        "SELECT bonus_pixel_batch,
                (subscription_tier = 'pro'
                 AND subscription_status = 'active'
                 AND (subscription_period_end IS NULL OR subscription_period_end > CURRENT_TIMESTAMP)) AS is_active_pro
         FROM user_app_profiles
         WHERE user_id = ?
         LIMIT 1",
    )
    .bind(auth_user.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| PlacementError {
        code: "DB_ERROR",
        message: format!("Failed to fetch user bonus limit: {}", e),
    })?;

    let (bonus_batch, is_active_pro) = match bonus_row {
        Some(r) => {
            let bonus = r.try_get::<u32, _>("bonus_pixel_batch").unwrap_or(0);
            let pro_flag = r.try_get::<i64, _>("is_active_pro").unwrap_or(0);
            (bonus.min(MAX_BONUS_PIXEL_BATCH), pro_flag != 0)
        }
        None => (0, false),
    };
    let effective_max_batch = meta.pixel_batch_limit.saturating_add(bonus_batch);
    let effective_recharge_seconds =
        compute_effective_recharge_seconds(db_recharge_seconds, is_active_pro);

    if deduped.len() > effective_max_batch as usize {
        return Err(PlacementError {
            code: "BATCH_TOO_LARGE",
            message: "Pixel batch exceeds your allowed limit.".to_string(),
        });
    }

    sqlx::query(
        "INSERT IGNORE INTO canvas_participants (canvas_id, user_id, available_pixels, last_recharge_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP(3))",
    )
    .bind(meta.id)
    .bind(auth_user.id)
    .bind(effective_max_batch)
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
        effective_max_batch,
        effective_recharge_seconds,
    );

    let needed = deduped.len() as u32;
    if current_available < needed {
        return Err(PlacementError {
            code: "QUOTA_EXCEEDED",
            message: "Not enough available pixels in your batch.".to_string(),
        });
    }

    let remaining = current_available - needed;
    let next_recharge_seconds = if remaining < effective_max_batch && effective_recharge_seconds > 0 {
        effective_recharge_seconds
    } else {
        0
    };

    for (i, pixel) in deduped.iter().enumerate() {
        let (eff_idx, ref hex_str, custom_rgb) = resolved_colors[i];
        let custom_hex_db: Option<&str> = if custom_rgb.is_some() {
            Some(hex_str.as_str())
        } else {
            None
        };

        sqlx::query(
            "INSERT INTO canvas_pixels (canvas_id, x, y, color_index, custom_hex, updated_by)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               color_index = VALUES(color_index),
               custom_hex = VALUES(custom_hex),
               updated_by = VALUES(updated_by),
               updated_at = CURRENT_TIMESTAMP(3)",
        )
        .bind(meta.id)
        .bind(pixel.x)
        .bind(pixel.y)
        .bind(eff_idx)
        .bind(custom_hex_db)
        .bind(auth_user.id)
        .execute(&mut *tx)
        .await
        .map_err(|e| PlacementError {
            code: "DB_ERROR",
            message: format!("Failed to save pixel: {}", e),
        })?;

        sqlx::query(
            "INSERT INTO canvas_pixel_history (canvas_id, x, y, color_index, custom_hex, user_id)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(meta.id)
        .bind(pixel.x)
        .bind(pixel.y)
        .bind(eff_idx)
        .bind(custom_hex_db)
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

    let alliance_row = sqlx::query(
        "SELECT alliance_id FROM alliance_members WHERE canvas_id = ? AND user_id = ? LIMIT 1",
    )
    .bind(meta.id)
    .bind(auth_user.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| PlacementError {
        code: "DB_ERROR",
        message: format!("Failed to inspect user alliance: {}", e),
    })?;

    if let Some(row) = alliance_row {
        let alliance_id: i32 = row.try_get("alliance_id").map_err(|e| PlacementError {
            code: "DB_ERROR",
            message: format!("Failed to read alliance id: {}", e),
        })?;

        sqlx::query(
            "UPDATE alliance_members
             SET pixels_placed_count = pixels_placed_count + ?
             WHERE alliance_id = ? AND canvas_id = ? AND user_id = ?",
        )
        .bind(needed as u64)
        .bind(alliance_id)
        .bind(meta.id)
        .bind(auth_user.id)
        .execute(&mut *tx)
        .await
        .map_err(|e| PlacementError {
            code: "DB_ERROR",
            message: format!("Failed to update alliance member stats: {}", e),
        })?;

        sqlx::query(
            "UPDATE alliances
             SET total_pixels_placed = total_pixels_placed + ?
             WHERE id = ? AND canvas_id = ?",
        )
        .bind(needed as u64)
        .bind(alliance_id)
        .bind(meta.id)
        .execute(&mut *tx)
        .await
        .map_err(|e| PlacementError {
            code: "DB_ERROR",
            message: format!("Failed to update alliance stats: {}", e),
        })?;
    }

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
            if board.meta.id == meta.id {
                board.revision = board.revision.saturating_add(1);
                new_revision = board.revision;
                for (i, p) in deduped.iter().enumerate() {
                    let (eff_idx, ref hex_str, custom_rgb) = resolved_colors[i];
                    let (cx, cy, idx) = pixel_to_chunk(p.x, p.y);
                    let chunk = board
                        .chunks
                        .entry((cx, cy))
                        .or_insert_with(|| vec![UNPAINTED_SENTINEL; CHUNK_CELLS]);
                    chunk[idx] = eff_idx;
                    if let Some(rgb) = custom_rgb {
                        board
                            .custom_chunks
                            .entry((cx, cy))
                            .or_default()
                            .insert(idx as u16, rgb);
                    } else if let Some(chunk_custom) = board.custom_chunks.get_mut(&(cx, cy)) {
                        chunk_custom.remove(&(idx as u16));
                        if chunk_custom.is_empty() {
                            board.custom_chunks.remove(&(cx, cy));
                        }
                    }
                    let hex_color = hex_str.clone();
                    placed_outputs.push(PlacedPixelOutput {
                        color_index: eff_idx,
                        hex_color: hex_color.clone(),
                        x: p.x,
                        y: p.y,
                    });
                    archive_events.push(PixelArchiveEvent {
                        color_index: eff_idx,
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
        .record_pixel_events(meta.id, archive_events)
        .await;

    let broadcast_json = json!({
        "type": "pixels_placed",
        "canvasId": meta.id,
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
            max_batch: effective_max_batch,
            next_recharge_seconds,
            recharge_seconds: effective_recharge_seconds,
        },
        revision: new_revision,
    })
}

pub async fn apply_stamp_to_board(
    state: &Arc<AppRuntimeState>,
    req: InternalStampRequest,
) -> Result<u64, String> {
    if req.width < STAMP_MIN_DIMENSION
        || req.width > STAMP_MAX_DIMENSION
        || req.height < STAMP_MIN_DIMENSION
        || req.height > STAMP_MAX_DIMENSION
    {
        return Err("Invalid stamp dimensions.".to_string());
    }

    let max_x = req.x.saturating_add(req.width as i32 - 1);
    let max_y = req.y.saturating_add(req.height as i32 - 1);
    if req.x.abs() > MAX_COORD
        || req.y.abs() > MAX_COORD
        || max_x.abs() > MAX_COORD
        || max_y.abs() > MAX_COORD
    {
        return Err("Stamp coordinates exceed allowed range.".to_string());
    }

    let decoded = STANDARD
        .decode(req.pixels_base64.trim())
        .map_err(|_| "Invalid pixels base64 payload.".to_string())?;
    let expected_len = (req.width as usize).saturating_mul(req.height as usize);
    if decoded.len() != expected_len {
        return Err("Pixel payload length does not match dimensions.".to_string());
    }

    let placed_at = Utc::now().to_rfc3339();
    let mut new_revision = 1u64;
    let mut archive_events = Vec::new();

    {
        let mut guard = state.board.write().await;
        let Some(board) = guard.as_mut() else {
            return Err("No active board loaded.".to_string());
        };
        if board.meta.id != req.canvas_id {
            return Err("Canvas ID mismatch with active board.".to_string());
        }

        board.revision = board.revision.saturating_add(1);
        new_revision = board.revision;

        for dy in 0..req.height {
            for dx in 0..req.width {
                let idx = (dy as usize) * (req.width as usize) + (dx as usize);
                let color_index = decoded[idx];
                if color_index == UNPAINTED_SENTINEL {
                    continue;
                }
                let Some(color) = board.palette_map.get(&color_index) else {
                    continue;
                };
                let px = req.x + dx as i32;
                let py = req.y + dy as i32;
                let (cx, cy, cell_idx) = pixel_to_chunk(px, py);
                let chunk = board
                    .chunks
                    .entry((cx, cy))
                    .or_insert_with(|| vec![UNPAINTED_SENTINEL; CHUNK_CELLS]);
                chunk[cell_idx] = color_index;
                if let Some(chunk_custom) = board.custom_chunks.get_mut(&(cx, cy)) {
                    chunk_custom.remove(&(cell_idx as u16));
                    if chunk_custom.is_empty() {
                        board.custom_chunks.remove(&(cx, cy));
                    }
                }
                archive_events.push(PixelArchiveEvent {
                    color_index,
                    hex_color: color.hex_color.clone(),
                    placed_at: placed_at.clone(),
                    user_id: req.user_id,
                    username: req.username.clone(),
                    x: px,
                    y: py,
                });
            }
        }
    }

    if !archive_events.is_empty() {
        state
            .archive
            .record_pixel_events(req.canvas_id, archive_events)
            .await;
    }

    let broadcast_payload = json!({
        "type": "stamp_applied",
        "canvasId": req.canvas_id,
        "revision": new_revision,
        "userId": req.user_id,
        "username": req.username,
        "x": req.x,
        "y": req.y,
        "width": req.width,
        "height": req.height,
        "data": req.pixels_base64,
    })
    .to_string();
    let _ = state.broadcast_tx.send(broadcast_payload);

    Ok(new_revision)
}

pub async fn get_user_unlocked_items(
    app_pool: &MySqlPool,
    user_id: i32,
) -> Result<Vec<String>, String> {
    let rows = sqlx::query(
        "SELECT item_id
         FROM user_unlocked_items
         WHERE user_id = ?
         ORDER BY item_id ASC",
    )
    .bind(user_id)
    .fetch_all(app_pool)
    .await
    .map_err(|e| format!("Failed to load unlocked items: {}", e))?;

    Ok(rows
        .into_iter()
        .filter_map(|r| r.try_get::<String, _>("item_id").ok())
        .collect())
}
