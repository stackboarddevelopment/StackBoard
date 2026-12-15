use crate::auth::AuthUser;
use crate::board::{
    pixel_to_chunk, AppRuntimeState, MAX_COORD, UNPAINTED_SENTINEL,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{MySqlPool, QueryBuilder, Row};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;
use tokio::time::sleep;
use uuid::Uuid;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveShield {
    pub alliance_id: i32,
    pub alliance_name: String,
    pub alliance_uuid: String,
    pub canvas_id: i32,
    pub expires_at: String,
    pub expires_at_ms: i64,
    pub hq_height: i32,
    pub hq_width: i32,
    pub hq_x: i32,
    pub hq_y: i32,
    pub id: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GadgetSubTarget {
    pub delay_ms: u64,
    pub x: i32,
    pub y: i32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UseGadgetRequest {
    pub canvas_id: i32,
    pub gadget_id: String,
    #[serde(default)]
    pub orientation: Option<String>,
    pub x: i32,
    pub y: i32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GadgetLaunchAck {
    pub cooldown_seconds: u32,
    pub fuse_ms: u64,
    pub gadget_id: String,
    pub launch_id: String,
    pub remaining_quantity: u32,
    pub sub_targets: Vec<GadgetSubTarget>,
}

#[derive(Debug)]
pub struct GadgetError {
    pub code: &'static str,
    pub message: String,
    pub retry_after_seconds: Option<u32>,
}

#[derive(Clone, Copy)]
struct GadgetSpec {
    cooldown_secs: u32,
    fuse_ms: u64,
    id: &'static str,
}

fn get_gadget_spec(gadget_id: &str) -> Option<GadgetSpec> {
    match gadget_id {
        "grenade" => Some(GadgetSpec {
            cooldown_secs: 45,
            fuse_ms: 800,
            id: "grenade",
        }),
        "tactical_missile" => Some(GadgetSpec {
            cooldown_secs: 120,
            fuse_ms: 3000,
            id: "tactical_missile",
        }),
        "missile_barrage" => Some(GadgetSpec {
            cooldown_secs: 240,
            fuse_ms: 2500,
            id: "missile_barrage",
        }),
        "orbital_laser" => Some(GadgetSpec {
            cooldown_secs: 300,
            fuse_ms: 2500,
            id: "orbital_laser",
        }),
        "nuclear_bomb" => Some(GadgetSpec {
            cooldown_secs: 900,
            fuse_ms: 5000,
            id: "nuclear_bomb",
        }),
        _ => None,
    }
}

fn cell_hash(seed: u64, x: i32, y: i32) -> u64 {
    let mut z = seed
        ^ ((x as i64 as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15))
        ^ ((y as i64 as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9));
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

fn generate_barrage_targets(seed: u64, center_x: i32, center_y: i32) -> Vec<GadgetSubTarget> {
    let mut targets = Vec::with_capacity(6);
    for idx in 0..6u64 {
        let base_angle = (idx as f64) * std::f64::consts::TAU / 6.0;
        let h1 = cell_hash(seed.wrapping_add(idx), center_x, center_y);
        let h2 = cell_hash(seed.wrapping_add(idx * 17 + 5), center_y, center_x);
        let angle_jitter = (((h1 % 100) as f64) / 100.0 - 0.5) * 0.55;
        let radius = if idx == 0 {
            (h2 % 4) as f64
        } else {
            8.0 + ((h2 % 9) as f64)
        };
        let tx = center_x.saturating_add((angle_jitter + base_angle).cos().mul_add(radius, 0.0).round() as i32);
        let ty = center_y.saturating_add((angle_jitter + base_angle).sin().mul_add(radius, 0.0).round() as i32);
        targets.push(GadgetSubTarget {
            delay_ms: idx * 400,
            x: tx.clamp(-MAX_COORD, MAX_COORD),
            y: ty.clamp(-MAX_COORD, MAX_COORD),
        });
    }
    targets
}

fn generate_mask(
    gadget_id: &str,
    x: i32,
    y: i32,
    orientation: &str,
    seed: u64,
) -> Vec<(i32, i32)> {
    let mut cells = Vec::new();
    match gadget_id {
        "grenade" => {
            for dy in -4..=4 {
                for dx in -4..=4 {
                    let px = x + dx;
                    let py = y + dy;
                    if px.abs() > MAX_COORD || py.abs() > MAX_COORD {
                        continue;
                    }
                    let d2 = dx * dx + dy * dy;
                    if d2 <= 9 || (d2 <= 18 && cell_hash(seed, px, py) % 100 < 58) {
                        cells.push((px, py));
                    }
                }
            }
        }
        "tactical_missile" => {
            for dy in -6..=6 {
                for dx in -6..=6 {
                    let px = x + dx;
                    let py = y + dy;
                    if px.abs() > MAX_COORD || py.abs() > MAX_COORD {
                        continue;
                    }
                    let adx = dx.abs();
                    let ady = dy.abs();
                    if adx + ady <= 6 || (adx <= 1 && ady <= 6) || (ady <= 1 && adx <= 6) {
                        cells.push((px, py));
                    }
                }
            }
        }
        "missile_barrage" => {
            for dy in -3..=3 {
                for dx in -3..=3 {
                    let px = x + dx;
                    let py = y + dy;
                    if px.abs() > MAX_COORD || py.abs() > MAX_COORD {
                        continue;
                    }
                    if dx * dx + dy * dy <= 9 {
                        cells.push((px, py));
                    }
                }
            }
        }
        "orbital_laser" => {
            let vertical = orientation == "vertical";
            let (rx, ry) = if vertical { (3, 22) } else { (22, 3) };
            for dy in -ry..=ry {
                for dx in -rx..=rx {
                    let px = x + dx;
                    let py = y + dy;
                    if px.abs() > MAX_COORD || py.abs() > MAX_COORD {
                        continue;
                    }
                    let perp = if vertical { dx.abs() } else { dy.abs() };
                    if perp <= 2 || (perp == 3 && cell_hash(seed, px, py) % 100 < 60) {
                        cells.push((px, py));
                    }
                }
            }
        }
        "nuclear_bomb" => {
            for dy in -18..=18 {
                for dx in -18..=18 {
                    let px = x + dx;
                    let py = y + dy;
                    if px.abs() > MAX_COORD || py.abs() > MAX_COORD {
                        continue;
                    }
                    let d2 = dx * dx + dy * dy;
                    if d2 <= 196 || (d2 <= 324 && cell_hash(seed, px, py) % 100 < 55) {
                        cells.push((px, py));
                    }
                }
            }
        }
        _ => {}
    }
    cells
}

fn find_covering_shield(x: i32, y: i32, shields: &[ActiveShield], now_ms: i64) -> Option<String> {
    for s in shields {
        if s.expires_at_ms > now_ms
            && x >= s.hq_x
            && x < s.hq_x.saturating_add(s.hq_width)
            && y >= s.hq_y
            && y < s.hq_y.saturating_add(s.hq_height)
        {
            return Some(s.alliance_uuid.clone());
        }
    }
    None
}

async fn apply_destructive_impact(
    state: &Arc<AppRuntimeState>,
    canvas_id: i32,
    user_id: i32,
    event_id: u64,
    launch_id: &str,
    gadget_id: &str,
    x: i32,
    y: i32,
    orientation: &str,
    cells: Vec<(i32, i32)>,
    is_final: bool,
) -> (usize, usize) {
    let shields_snapshot = {
        let guard = state.shields.read().await;
        guard.clone()
    };
    let now_ms = Utc::now().timestamp_millis();

    let mut unshielded_cells = Vec::with_capacity(cells.len());
    let mut blocked_cells = Vec::new();
    let mut blocked_shield_uuids = HashSet::new();

    for (px, py) in cells {
        if let Some(shield_uuid) = find_covering_shield(px, py, &shields_snapshot, now_ms) {
            blocked_shield_uuids.insert(shield_uuid);
            blocked_cells.push((px, py));
        } else {
            unshielded_cells.push((px, py));
        }
    }

    let mut erased_coords: Vec<[i32; 2]> = Vec::new();
    let mut blocked_painted_count = 0usize;
    let mut new_revision = 0u64;

    {
        let mut guard = state.board.write().await;
        if let Some(board) = guard.as_mut() {
            if board.meta.id == canvas_id {
                for &(px, py) in &unshielded_cells {
                    let (cx, cy, idx) = pixel_to_chunk(px, py);
                    let mut was_painted = false;
                    if let Some(chunk) = board.chunks.get_mut(&(cx, cy)) {
                        if chunk[idx] != UNPAINTED_SENTINEL {
                            chunk[idx] = UNPAINTED_SENTINEL;
                            was_painted = true;
                        }
                    }
                    if let Some(custom_map) = board.custom_chunks.get_mut(&(cx, cy)) {
                        if custom_map.remove(&(idx as u16)).is_some() {
                            was_painted = true;
                        }
                        if custom_map.is_empty() {
                            board.custom_chunks.remove(&(cx, cy));
                        }
                    }
                    if was_painted {
                        erased_coords.push([px, py]);
                    }
                }

                for &(px, py) in &blocked_cells {
                    let (cx, cy, idx) = pixel_to_chunk(px, py);
                    if let Some(chunk) = board.chunks.get(&(cx, cy)) {
                        if chunk[idx] != UNPAINTED_SENTINEL {
                            blocked_painted_count += 1;
                        }
                    }
                }

                if !erased_coords.is_empty() {
                    board.revision = board.revision.saturating_add(1);
                }
                new_revision = board.revision;
            }
        }
    }

    for slice in erased_coords.chunks(400) {
        let mut qb = QueryBuilder::new("DELETE FROM canvas_pixels WHERE canvas_id = ");
        qb.push_bind(canvas_id);
        qb.push(" AND (x, y) IN ");
        qb.push_tuples(slice, |mut b, &[px, py]| {
            b.push_bind(px).push_bind(py);
        });
        let _ = qb.build().execute(&state.app_pool).await;
    }

    let destroyed_count = erased_coords.len();
    let blocked_count = if blocked_painted_count > 0 {
        blocked_painted_count
    } else if !blocked_shield_uuids.is_empty() {
        blocked_cells.len()
    } else {
        0
    };

    if destroyed_count > 0 || blocked_count > 0 {
        let _ = sqlx::query(
            "UPDATE gadget_events
             SET destroyed_pixels = destroyed_pixels + ?,
                 blocked_pixels = blocked_pixels + ?
             WHERE id = ?",
        )
        .bind(destroyed_count as u32)
        .bind(blocked_count as u32)
        .bind(event_id)
        .execute(&state.app_pool)
        .await;
    }

    let shield_uuids_vec: Vec<String> = blocked_shield_uuids.into_iter().collect();

    state
        .archive
        .record_admin_event(
            canvas_id,
            "gadget_impact",
            Some(user_id),
            json!({
                "launchId": launch_id,
                "gadgetId": gadget_id,
                "x": x,
                "y": y,
                "orientation": orientation,
                "destroyedCount": destroyed_count,
                "blockedCount": blocked_count,
            }),
        )
        .await;

    let broadcast_payload = json!({
        "type": "gadget_impact",
        "canvasId": canvas_id,
        "launchId": launch_id,
        "gadgetId": gadget_id,
        "revision": new_revision,
        "x": x,
        "y": y,
        "orientation": orientation,
        "erased": erased_coords,
        "blockedCount": blocked_count,
        "blockedShieldUuids": shield_uuids_vec,
        "isFinal": is_final,
    })
    .to_string();
    let _ = state.broadcast_tx.send(broadcast_payload);

    (destroyed_count, blocked_count)
}

pub async fn load_active_shields(
    app_pool: &MySqlPool,
    canvas_id: i32,
) -> Result<Vec<ActiveShield>, String> {
    let rows = sqlx::query(
        "SELECT s.id, s.canvas_id, s.alliance_id,
                DATE_FORMAT(s.expires_at, '%Y-%m-%dT%H:%i:%sZ') AS expires_at_iso,
                CAST(UNIX_TIMESTAMP(s.expires_at) * 1000 AS SIGNED) AS expires_at_ms,
                a.uuid AS alliance_uuid, a.name AS alliance_name,
                a.hq_x, a.hq_y, a.hq_width, a.hq_height
         FROM alliance_hq_shields s
         INNER JOIN alliances a ON a.id = s.alliance_id
         WHERE s.canvas_id = ?
           AND s.expires_at > CURRENT_TIMESTAMP
           AND a.hq_x IS NOT NULL
           AND a.hq_y IS NOT NULL
         ORDER BY s.expires_at DESC",
    )
    .bind(canvas_id)
    .fetch_all(app_pool)
    .await
    .map_err(|e| format!("Failed to load active shields: {}", e))?;

    let mut out = Vec::with_capacity(rows.len());
    for r in rows {
        let hq_x: Option<i32> = r.try_get("hq_x").unwrap_or(None);
        let hq_y: Option<i32> = r.try_get("hq_y").unwrap_or(None);
        let (Some(hx), Some(hy)) = (hq_x, hq_y) else {
            continue;
        };
        let id = r
            .try_get::<u64, _>("id")
            .or_else(|_| r.try_get::<i64, _>("id").map(|v| v.max(0) as u64))
            .unwrap_or(0);
        out.push(ActiveShield {
            alliance_id: r.try_get("alliance_id").unwrap_or(0),
            alliance_name: r.try_get("alliance_name").unwrap_or_default(),
            alliance_uuid: r.try_get("alliance_uuid").unwrap_or_default(),
            canvas_id: r.try_get("canvas_id").unwrap_or(canvas_id),
            expires_at: r.try_get("expires_at_iso").unwrap_or_default(),
            expires_at_ms: r.try_get::<i64, _>("expires_at_ms").unwrap_or(0),
            hq_height: r.try_get("hq_height").unwrap_or(2000),
            hq_width: r.try_get("hq_width").unwrap_or(2000),
            hq_x: hx,
            hq_y: hy,
            id,
        });
    }
    Ok(out)
}

pub async fn get_user_gadgets_and_cooldowns(
    app_pool: &MySqlPool,
    user_id: i32,
) -> Result<(HashMap<String, u32>, HashMap<String, u32>), String> {
    let inv_rows = sqlx::query(
        "SELECT gadget_id, quantity FROM user_gadgets WHERE user_id = ? AND quantity > 0",
    )
    .bind(user_id)
    .fetch_all(app_pool)
    .await
    .map_err(|e| format!("Failed to load user gadgets: {}", e))?;

    let mut gadgets = HashMap::new();
    for r in inv_rows {
        let gid: String = r.try_get("gadget_id").unwrap_or_default();
        let qty: u32 = r
            .try_get::<u32, _>("quantity")
            .or_else(|_| r.try_get::<i64, _>("quantity").map(|v| v.max(0) as u32))
            .unwrap_or(0);
        if !gid.is_empty() && qty > 0 {
            gadgets.insert(gid, qty);
        }
    }

    let cd_rows = sqlx::query(
        "SELECT gadget_id,
                TIMESTAMPDIFF(SECOND, MAX(created_at), CURRENT_TIMESTAMP(3)) AS elapsed_secs
         FROM gadget_events
         WHERE user_id = ?
           AND created_at > DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 1800 SECOND)
         GROUP BY gadget_id",
    )
    .bind(user_id)
    .fetch_all(app_pool)
    .await
    .map_err(|e| format!("Failed to load gadget cooldowns: {}", e))?;

    let mut cooldowns = HashMap::new();
    for r in cd_rows {
        let gid: String = r.try_get("gadget_id").unwrap_or_default();
        let elapsed: i64 = r.try_get("elapsed_secs").unwrap_or(0).max(0);
        if let Some(spec) = get_gadget_spec(&gid) {
            if elapsed < spec.cooldown_secs as i64 {
                let rem = (spec.cooldown_secs as i64 - elapsed) as u32;
                cooldowns.insert(gid, rem);
            }
        }
    }

    Ok((gadgets, cooldowns))
}

pub async fn launch_gadget(
    state: &Arc<AppRuntimeState>,
    auth_user: &AuthUser,
    req: UseGadgetRequest,
) -> Result<GadgetLaunchAck, GadgetError> {
    let Some(spec) = get_gadget_spec(req.gadget_id.trim()) else {
        return Err(GadgetError {
            code: "INVALID_GADGET",
            message: "Invalid gadget selected.".to_string(),
            retry_after_seconds: None,
        });
    };

    if req.x.abs() > MAX_COORD || req.y.abs() > MAX_COORD {
        return Err(GadgetError {
            code: "OUT_OF_BOUNDS",
            message: "Coordinates exceed allowed canvas bounds.".to_string(),
            retry_after_seconds: None,
        });
    }

    let orientation = match req.orientation.as_deref() {
        Some("vertical") => "vertical".to_string(),
        _ => "horizontal".to_string(),
    };

    let active_canvas_id = {
        let guard = state.board.read().await;
        let Some(board) = guard.as_ref() else {
            return Err(GadgetError {
                code: "NO_ACTIVE_CANVAS",
                message: "There is no active canvas.".to_string(),
                retry_after_seconds: None,
            });
        };
        if board.meta.id != req.canvas_id {
            return Err(GadgetError {
                code: "STALE_CANVAS_STATE",
                message: "Canvas state has changed. Refreshing board.".to_string(),
                retry_after_seconds: None,
            });
        }
        if board.meta.status != "active" {
            return Err(GadgetError {
                code: "CANVAS_INACTIVE",
                message: "Active canvas is no longer writable.".to_string(),
                retry_after_seconds: None,
            });
        }
        if board.meta.is_read_only {
            return Err(GadgetError {
                code: "CANVAS_READ_ONLY",
                message: "Canvas is currently in read-only mode.".to_string(),
                retry_after_seconds: None,
            });
        }
        board.meta.id
    };

    let mut tx = state
        .app_pool
        .begin()
        .await
        .map_err(|e| GadgetError {
            code: "DB_ERROR",
            message: format!("Database transaction error: {}", e),
            retry_after_seconds: None,
        })?;

    let part_row = sqlx::query(
        "SELECT (is_blocked = TRUE AND (blocked_until IS NULL OR blocked_until > CURRENT_TIMESTAMP)) AS effectively_blocked
         FROM canvas_participants
         WHERE canvas_id = ? AND user_id = ?
         LIMIT 1",
    )
    .bind(active_canvas_id)
    .bind(auth_user.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| GadgetError {
        code: "DB_ERROR",
        message: format!("Failed to validate participant state: {}", e),
        retry_after_seconds: None,
    })?;

    if let Some(row) = part_row {
        let blocked: i64 = row.try_get("effectively_blocked").unwrap_or(0);
        if blocked != 0 {
            return Err(GadgetError {
                code: "USER_BLOCKED",
                message: "Your account is blocked from using gadgets on this canvas.".to_string(),
                retry_after_seconds: None,
            });
        }
    }

    let inv_row = sqlx::query(
        "SELECT quantity FROM user_gadgets WHERE user_id = ? AND gadget_id = ? LIMIT 1 FOR UPDATE",
    )
    .bind(auth_user.id)
    .bind(spec.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| GadgetError {
        code: "DB_ERROR",
        message: format!("Failed to lock gadget inventory: {}", e),
        retry_after_seconds: None,
    })?;

    let current_qty = inv_row
        .and_then(|r| {
            r.try_get::<u32, _>("quantity")
                .or_else(|_| r.try_get::<i64, _>("quantity").map(|v| v.max(0) as u32))
                .ok()
        })
        .unwrap_or(0);

    if current_qty == 0 {
        return Err(GadgetError {
            code: "NO_GADGET_STOCK",
            message: "You do not have charges remaining for this gadget.".to_string(),
            retry_after_seconds: None,
        });
    }

    let cd_row = sqlx::query(
        "SELECT TIMESTAMPDIFF(SECOND, created_at, CURRENT_TIMESTAMP(3)) AS elapsed_secs
         FROM gadget_events
         WHERE user_id = ? AND gadget_id = ?
         ORDER BY created_at DESC
         LIMIT 1",
    )
    .bind(auth_user.id)
    .bind(spec.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| GadgetError {
        code: "DB_ERROR",
        message: format!("Failed to check gadget cooldown: {}", e),
        retry_after_seconds: None,
    })?;

    if let Some(row) = cd_row {
        let elapsed = row.try_get::<i64, _>("elapsed_secs").unwrap_or(0).max(0);
        if elapsed < spec.cooldown_secs as i64 {
            let rem = (spec.cooldown_secs as i64 - elapsed) as u32;
            return Err(GadgetError {
                code: "GADGET_COOLDOWN",
                message: format!("Please wait {} seconds before using this gadget again.", rem),
                retry_after_seconds: Some(rem),
            });
        }
    }

    let remaining_qty = current_qty - 1;
    sqlx::query("UPDATE user_gadgets SET quantity = ? WHERE user_id = ? AND gadget_id = ?")
        .bind(remaining_qty)
        .bind(auth_user.id)
        .bind(spec.id)
        .execute(&mut *tx)
        .await
        .map_err(|e| GadgetError {
            code: "DB_ERROR",
            message: format!("Failed to consume gadget charge: {}", e),
            retry_after_seconds: None,
        })?;

    let insert_res = sqlx::query(
        "INSERT INTO gadget_events (canvas_id, user_id, gadget_id, x, y, orientation)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(active_canvas_id)
    .bind(auth_user.id)
    .bind(spec.id)
    .bind(req.x)
    .bind(req.y)
    .bind(if spec.id == "orbital_laser" {
        Some(orientation.as_str())
    } else {
        None
    })
    .execute(&mut *tx)
    .await
    .map_err(|e| GadgetError {
        code: "DB_ERROR",
        message: format!("Failed to record gadget event: {}", e),
        retry_after_seconds: None,
    })?;

    let event_id = insert_res.last_insert_id();
    tx.commit().await.map_err(|e| GadgetError {
        code: "DB_ERROR",
        message: format!("Failed to commit gadget launch: {}", e),
        retry_after_seconds: None,
    })?;

    let launch_id = Uuid::new_v4().to_string();
    let seed = event_id ^ ((req.x as i64 as u64).rotate_left(17)) ^ (req.y as i64 as u64);
    let sub_targets = if spec.id == "missile_barrage" {
        generate_barrage_targets(seed, req.x, req.y)
    } else {
        Vec::new()
    };

    let launched_msg = json!({
        "type": "gadget_launched",
        "canvasId": active_canvas_id,
        "launchId": launch_id,
        "gadgetId": spec.id,
        "userId": auth_user.id,
        "username": auth_user.username,
        "x": req.x,
        "y": req.y,
        "orientation": orientation,
        "fuseMs": spec.fuse_ms,
        "subTargets": sub_targets,
    })
    .to_string();
    let _ = state.broadcast_tx.send(launched_msg);

    if spec.id == "nuclear_bomb" {
        state
            .chat
            .send_nuclear_alert(&state.app_pool, active_canvas_id, auth_user, req.x, req.y)
            .await;
    }

    let spawn_state = state.clone();
    let spawn_launch_id = launch_id.clone();
    let spawn_orientation = orientation.clone();
    let spawn_sub_targets = sub_targets.clone();
    let spawn_user_id = auth_user.id;
    let spawn_x = req.x;
    let spawn_y = req.y;

    tokio::spawn(async move {
        if spec.id == "missile_barrage" {
            let mut prev_delay = 0u64;
            let total = spawn_sub_targets.len();
            sleep(Duration::from_millis(500)).await;
            for (idx, sub) in spawn_sub_targets.into_iter().enumerate() {
                let delta = sub.delay_ms.saturating_sub(prev_delay);
                prev_delay = sub.delay_ms;
                if delta > 0 {
                    sleep(Duration::from_millis(delta)).await;
                }
                let mask = generate_mask(
                    "missile_barrage",
                    sub.x,
                    sub.y,
                    "horizontal",
                    seed.wrapping_add(idx as u64 * 97),
                );
                apply_destructive_impact(
                    &spawn_state,
                    active_canvas_id,
                    spawn_user_id,
                    event_id,
                    &spawn_launch_id,
                    "missile_barrage",
                    sub.x,
                    sub.y,
                    "horizontal",
                    mask,
                    idx + 1 == total,
                )
                .await;
            }
        } else {
            sleep(Duration::from_millis(spec.fuse_ms)).await;
            let mask = generate_mask(spec.id, spawn_x, spawn_y, &spawn_orientation, seed);
            apply_destructive_impact(
                &spawn_state,
                active_canvas_id,
                spawn_user_id,
                event_id,
                &spawn_launch_id,
                spec.id,
                spawn_x,
                spawn_y,
                &spawn_orientation,
                mask,
                true,
            )
            .await;
        }
    });

    Ok(GadgetLaunchAck {
        cooldown_seconds: spec.cooldown_secs,
        fuse_ms: spec.fuse_ms,
        gadget_id: spec.id.to_string(),
        launch_id,
        remaining_quantity: remaining_qty,
        sub_targets,
    })
}
