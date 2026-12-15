use crate::auth::AuthUser;
use crate::config::AppConfig;
use crate::s3::TimelapseArchive;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{MySqlPool, Row};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::{broadcast, mpsc, RwLock};
use uuid::Uuid;

const HOST_DISCONNECT_GRACE_SECS: u64 = 120;
const DEFAULT_MAX_MEMBERS: u32 = 50;
const MIN_MAX_MEMBERS: u32 = 2;
const MAX_MAX_MEMBERS: u32 = 500;
const MAX_ROOMS_PER_ALLIANCE: usize = 20;
const MIN_OVERLAY_SIZE: i32 = 8;
const MAX_OVERLAY_SIZE: i32 = 2000;
const MAX_COORD: i32 = 1_000_000;

#[derive(Debug)]
pub struct OverlayError {
    pub code: &'static str,
    pub message: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateOverlayRoomRequest {
    pub height: Option<i32>,
    pub image_s3_key: Option<String>,
    pub image_url: Option<String>,
    pub max_members: Option<u32>,
    pub natural_height: Option<u32>,
    pub natural_width: Option<u32>,
    pub opacity: Option<f32>,
    pub pixelated: Option<bool>,
    pub title: String,
    pub width: Option<i32>,
    pub x: Option<i32>,
    pub y: Option<i32>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateOverlayRoomRequest {
    pub height: Option<i32>,
    pub image_s3_key: Option<String>,
    pub image_url: Option<String>,
    pub locked: Option<bool>,
    pub max_members: Option<u32>,
    pub natural_height: Option<u32>,
    pub natural_width: Option<u32>,
    pub opacity: Option<f32>,
    pub pixelated: Option<bool>,
    pub room_id: String,
    pub title: Option<String>,
    pub width: Option<i32>,
    pub x: Option<i32>,
    pub y: Option<i32>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayRoomDto {
    pub alliance_uuid: String,
    pub canvas_id: i32,
    pub created_at: String,
    pub height: i32,
    pub host_connected: bool,
    pub host_user_id: i32,
    pub host_username: String,
    pub image_s3_key: Option<String>,
    pub image_url: Option<String>,
    pub locked: bool,
    pub max_members: u32,
    pub member_count: usize,
    pub natural_height: u32,
    pub natural_width: u32,
    pub opacity: f32,
    pub pixelated: bool,
    pub room_id: String,
    pub title: String,
    pub updated_at: String,
    pub width: i32,
    pub x: i32,
    pub y: i32,
}

#[derive(Clone, Debug)]
struct RoomMember {
    conn_ids: HashSet<u64>,
    user_id: i32,
}

#[derive(Clone, Debug)]
struct OverlayRoom {
    alliance_id: i32,
    alliance_uuid: String,
    canvas_id: i32,
    created_at: String,
    height: i32,
    host_connected: bool,
    host_disconnected_at: Option<Instant>,
    host_user_id: i32,
    host_username: String,
    image_s3_key: Option<String>,
    image_url: Option<String>,
    locked: bool,
    max_members: u32,
    members: HashMap<i32, RoomMember>,
    natural_height: u32,
    natural_width: u32,
    opacity: f32,
    pixelated: bool,
    room_id: String,
    title: String,
    updated_at: String,
    width: i32,
    x: i32,
    y: i32,
}

impl OverlayRoom {
    fn to_dto(&self) -> OverlayRoomDto {
        OverlayRoomDto {
            alliance_uuid: self.alliance_uuid.clone(),
            canvas_id: self.canvas_id,
            created_at: self.created_at.clone(),
            height: self.height,
            host_connected: self.host_connected,
            host_user_id: self.host_user_id,
            host_username: self.host_username.clone(),
            image_s3_key: self.image_s3_key.clone(),
            image_url: self.image_url.clone(),
            locked: self.locked,
            max_members: self.max_members,
            member_count: self.members.len(),
            natural_height: self.natural_height,
            natural_width: self.natural_width,
            opacity: self.opacity,
            pixelated: self.pixelated,
            room_id: self.room_id.clone(),
            title: self.title.clone(),
            updated_at: self.updated_at.clone(),
            width: self.width,
            x: self.x,
            y: self.y,
        }
    }

    fn all_conn_ids(&self) -> Vec<u64> {
        let mut ids = Vec::new();
        for member in self.members.values() {
            for cid in &member.conn_ids {
                ids.push(*cid);
            }
        }
        ids
    }
}

#[derive(Default)]
struct OverlayStore {
    conn_room: HashMap<u64, String>,
    connections: HashMap<u64, mpsc::Sender<String>>,
    rooms: HashMap<String, OverlayRoom>,
}

pub struct OverlayManager {
    broadcast_tx: broadcast::Sender<String>,
    store: RwLock<OverlayStore>,
}

fn validate_title(raw: &str) -> Result<String, OverlayError> {
    let trimmed = raw
        .split_whitespace()
        .collect::<Vec<&str>>()
        .join(" ");
    let char_count = trimmed.chars().count();
    if char_count < 2 || char_count > 60 {
        return Err(OverlayError {
            code: "INVALID_TITLE",
            message: "Room title must be between 2 and 60 characters.".to_string(),
        });
    }
    Ok(trimmed)
}

fn validate_image_fields(
    config: &AppConfig,
    image_url: Option<String>,
    image_s3_key: Option<String>,
) -> Result<(Option<String>, Option<String>), OverlayError> {
    match (image_url, image_s3_key) {
        (None, None) => Ok((None, None)),
        (Some(url), Some(key)) => {
            let trimmed_url = url.trim().to_string();
            let trimmed_key = key.trim().trim_start_matches('/').to_string();
            if !trimmed_key.starts_with("overlays/") || trimmed_key.contains("..") {
                return Err(OverlayError {
                    code: "INVALID_IMAGE",
                    message: "Invalid overlay image key.".to_string(),
                });
            }
            let base = config.aws_s3_public_url.trim_end_matches('/');
            if base.is_empty() || !trimmed_url.starts_with(base) {
                return Err(OverlayError {
                    code: "INVALID_IMAGE",
                    message: "Invalid overlay image URL.".to_string(),
                });
            }
            Ok((Some(trimmed_url), Some(trimmed_key)))
        }
        _ => Err(OverlayError {
            code: "INVALID_IMAGE",
            message: "Both imageUrl and imageS3Key are required together.".to_string(),
        }),
    }
}

fn clamp_coord(value: i32) -> i32 {
    value.clamp(-MAX_COORD, MAX_COORD)
}

fn clamp_size(value: i32) -> i32 {
    value.clamp(MIN_OVERLAY_SIZE, MAX_OVERLAY_SIZE)
}

fn clamp_opacity(value: f32) -> f32 {
    if !value.is_finite() {
        return 0.7;
    }
    value.clamp(0.05, 1.0)
}

async fn resolve_user_alliance(
    app_pool: &MySqlPool,
    canvas_id: i32,
    user_id: i32,
) -> Result<Option<(i32, String)>, OverlayError> {
    let row = sqlx::query(
        "SELECT a.id AS alliance_id, a.uuid AS alliance_uuid
         FROM alliance_members am
         INNER JOIN alliances a ON a.id = am.alliance_id
         WHERE am.canvas_id = ? AND am.user_id = ? AND a.canvas_id = ?
         LIMIT 1",
    )
    .bind(canvas_id)
    .bind(user_id)
    .bind(canvas_id)
    .fetch_optional(app_pool)
    .await
    .map_err(|e| OverlayError {
        code: "DB_ERROR",
        message: format!("Failed to verify alliance membership: {}", e),
    })?;

    let Some(row) = row else {
        return Ok(None);
    };
    let alliance_id: i32 = row.try_get("alliance_id").map_err(|e| OverlayError {
        code: "DB_ERROR",
        message: format!("Failed to read alliance id: {}", e),
    })?;
    let alliance_uuid: String = row.try_get("alliance_uuid").map_err(|e| OverlayError {
        code: "DB_ERROR",
        message: format!("Failed to read alliance uuid: {}", e),
    })?;
    Ok(Some((alliance_id, alliance_uuid)))
}

async fn is_user_active_pro(
    app_pool: &MySqlPool,
    user_id: i32,
) -> Result<bool, OverlayError> {
    let row = sqlx::query(
        "SELECT subscription_tier, subscription_status,
                (subscription_period_end IS NULL OR subscription_period_end > CURRENT_TIMESTAMP) AS not_expired
         FROM user_app_profiles
         WHERE user_id = ?
         LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(app_pool)
    .await
    .map_err(|e| OverlayError {
        code: "DB_ERROR",
        message: format!("Failed to check subscription status: {}", e),
    })?;

    let Some(r) = row else {
        return Ok(false);
    };
    let tier: String = r.try_get("subscription_tier").unwrap_or_default();
    let status: String = r.try_get("subscription_status").unwrap_or_default();
    let not_expired: i64 = r.try_get("not_expired").unwrap_or(0);
    Ok(tier == "pro" && status == "active" && not_expired != 0)
}

async fn send_to_conns(
    targets: Vec<(u64, mpsc::Sender<String>)>,
    payload: &str,
) {
    for (_, tx) in targets {
        let _ = tx.send(payload.to_string()).await;
    }
}

fn remove_conn_from_previous_room(
    store: &mut OverlayStore,
    conn_id: u64,
    user_id: i32,
) -> Option<(String, OverlayRoomDto, Vec<u64>, i32, String)> {
    let prev_room_id = store.conn_room.remove(&conn_id)?;
    let room = store.rooms.get_mut(&prev_room_id)?;
    let alliance_canvas_id = room.canvas_id;
    let alliance_uuid = room.alliance_uuid.clone();
    let mut member_removed = false;

    if let Some(member) = room.members.get_mut(&user_id) {
        member.conn_ids.remove(&conn_id);
        if member.conn_ids.is_empty() && room.host_user_id != user_id {
            room.members.remove(&user_id);
            member_removed = true;
        }
    }

    if member_removed {
        let dto = room.to_dto();
        let targets = room.all_conn_ids();
        return Some((prev_room_id, dto, targets, alliance_canvas_id, alliance_uuid));
    }
    None
}

impl OverlayManager {
    pub fn new(broadcast_tx: broadcast::Sender<String>) -> Arc<Self> {
        Arc::new(Self {
            broadcast_tx,
            store: RwLock::new(OverlayStore::default()),
        })
    }

    fn emit_rooms_changed(&self, canvas_id: i32, alliance_uuid: &str) {
        let payload = json!({
            "type": "overlay_rooms_changed",
            "canvasId": canvas_id,
            "allianceUuid": alliance_uuid,
        })
        .to_string();
        let _ = self.broadcast_tx.send(payload);
    }

    pub async fn register_connection(&self, conn_id: u64, tx: mpsc::Sender<String>) {
        let mut guard = self.store.write().await;
        guard.connections.insert(conn_id, tx);
    }

    pub async fn on_user_connected(
        &self,
        conn_id: u64,
        user_id: i32,
        canvas_id: i32,
    ) -> Option<OverlayRoomDto> {
        let (dto, targets) = {
            let mut guard = self.store.write().await;
            let target_room_id = guard
                .rooms
                .iter()
                .find(|(_, r)| r.canvas_id == canvas_id && r.host_user_id == user_id)
                .map(|(rid, _)| rid.clone())?;

            guard.conn_room.insert(conn_id, target_room_id.clone());
            let room = guard.rooms.get_mut(&target_room_id)?;
            room.host_connected = true;
            room.host_disconnected_at = None;
            room.updated_at = Utc::now().to_rfc3339();
            let member = room.members.entry(user_id).or_insert_with(|| RoomMember {
                conn_ids: HashSet::new(),
                user_id,
            });
            member.conn_ids.insert(conn_id);

            let dto = room.to_dto();
            let target_ids: Vec<u64> = room
                .all_conn_ids()
                .into_iter()
                .filter(|id| *id != conn_id)
                .collect();
            let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                .into_iter()
                .filter_map(|id| guard.connections.get(&id).cloned().map(|tx| (id, tx)))
                .collect();
            (dto, targets)
        };

        if !targets.is_empty() {
            let update_msg = json!({
                "type": "overlay_room_updated",
                "room": dto,
            })
            .to_string();
            send_to_conns(targets, &update_msg).await;
        }
        Some(dto)
    }

    pub async fn unregister_connection(&self, conn_id: u64) {
        let mut notify_update: Option<(OverlayRoomDto, Vec<(u64, mpsc::Sender<String>)>)> = None;
        let mut notify_changed: Option<(i32, String)> = None;

        {
            let mut guard = self.store.write().await;
            guard.connections.remove(&conn_id);
            let Some(room_id) = guard.conn_room.remove(&conn_id) else {
                return;
            };
            let Some(room) = guard.rooms.get_mut(&room_id) else {
                return;
            };

            let mut target_uid: Option<i32> = None;
            for (uid, member) in &mut room.members {
                if member.conn_ids.remove(&conn_id) {
                    target_uid = Some(*uid);
                    break;
                }
            }

            let Some(uid) = target_uid else {
                return;
            };

            let has_remaining_conns = room
                .members
                .get(&uid)
                .map(|m| !m.conn_ids.is_empty())
                .unwrap_or(false);

            let mut changed = false;
            if uid == room.host_user_id {
                if !has_remaining_conns {
                    room.host_connected = false;
                    room.host_disconnected_at = Some(Instant::now());
                    room.updated_at = Utc::now().to_rfc3339();
                    changed = true;
                }
            } else if !has_remaining_conns {
                room.members.remove(&uid);
                changed = true;
                notify_changed = Some((room.canvas_id, room.alliance_uuid.clone()));
            }

            if changed {
                let dto = room.to_dto();
                let target_ids = room.all_conn_ids();
                let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                    .into_iter()
                    .filter_map(|id| guard.connections.get(&id).cloned().map(|tx| (id, tx)))
                    .collect();
                notify_update = Some((dto, targets));
            }
        }

        if let Some((dto, targets)) = notify_update {
            let msg = json!({
                "type": "overlay_room_updated",
                "room": dto,
            })
            .to_string();
            send_to_conns(targets, &msg).await;
        }
        if let Some((canvas_id, alliance_uuid)) = notify_changed {
            self.emit_rooms_changed(canvas_id, &alliance_uuid);
        }
    }

    pub async fn list_rooms_for_user(
        &self,
        app_pool: &MySqlPool,
        canvas_id: i32,
        user_id: i32,
    ) -> Result<(Option<String>, Vec<OverlayRoomDto>), OverlayError> {
        let Some((alliance_id, alliance_uuid)) =
            resolve_user_alliance(app_pool, canvas_id, user_id).await?
        else {
            return Ok((None, Vec::new()));
        };

        let guard = self.store.read().await;
        let mut rooms: Vec<OverlayRoomDto> = guard
            .rooms
            .values()
            .filter(|r| r.canvas_id == canvas_id && r.alliance_id == alliance_id)
            .map(|r| r.to_dto())
            .collect();
        rooms.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        Ok((Some(alliance_uuid), rooms))
    }

    pub async fn get_room_for_alliance(
        &self,
        canvas_id: i32,
        alliance_id: i32,
        room_id: &str,
    ) -> Option<OverlayRoomDto> {
        let guard = self.store.read().await;
        let room = guard.rooms.get(room_id)?;
        if room.canvas_id != canvas_id || room.alliance_id != alliance_id {
            return None;
        }
        Some(room.to_dto())
    }

    pub async fn create_room(
        &self,
        app_pool: &MySqlPool,
        config: &AppConfig,
        conn_id: u64,
        auth_user: &AuthUser,
        canvas_id: i32,
        req: CreateOverlayRoomRequest,
    ) -> Result<OverlayRoomDto, OverlayError> {
        if !is_user_active_pro(app_pool, auth_user.id).await? {
            return Err(OverlayError {
                code: "PRO_REQUIRED",
                message: "An active Pro subscription is required to create broadcast rooms."
                    .to_string(),
            });
        }

        let Some((alliance_id, alliance_uuid)) =
            resolve_user_alliance(app_pool, canvas_id, auth_user.id).await?
        else {
            return Err(OverlayError {
                code: "NOT_IN_ALLIANCE",
                message: "You must belong to an alliance to create a broadcast room.".to_string(),
            });
        };

        let title = validate_title(&req.title)?;
        let (image_url, image_s3_key) =
            validate_image_fields(config, req.image_url, req.image_s3_key)?;
        let max_members = req
            .max_members
            .unwrap_or(DEFAULT_MAX_MEMBERS)
            .clamp(MIN_MAX_MEMBERS, MAX_MAX_MEMBERS);
        let natural_width = req.natural_width.unwrap_or(0);
        let natural_height = req.natural_height.unwrap_or(0);
        let width = clamp_size(req.width.unwrap_or(128));
        let height = clamp_size(req.height.unwrap_or(128));
        let x = clamp_coord(req.x.unwrap_or(-(width / 2)));
        let y = clamp_coord(req.y.unwrap_or(-(height / 2)));
        let opacity = clamp_opacity(req.opacity.unwrap_or(0.75));
        let pixelated = req.pixelated.unwrap_or(true);

        let now_str = Utc::now().to_rfc3339();
        let room_id = Uuid::new_v4().to_string();

        let (dto, prev_notify, prev_changed) = {
            let mut guard = self.store.write().await;

            if guard
                .rooms
                .values()
                .any(|r| r.canvas_id == canvas_id && r.host_user_id == auth_user.id)
            {
                return Err(OverlayError {
                    code: "ALREADY_HOSTING_ROOM",
                    message: "Close your active broadcast room before creating a new one."
                        .to_string(),
                });
            }

            let alliance_room_count = guard
                .rooms
                .values()
                .filter(|r| r.canvas_id == canvas_id && r.alliance_id == alliance_id)
                .count();
            if alliance_room_count >= MAX_ROOMS_PER_ALLIANCE {
                return Err(OverlayError {
                    code: "TOO_MANY_ROOMS",
                    message: "This alliance has reached the active broadcast room limit."
                        .to_string(),
                });
            }

            let prev_leave = remove_conn_from_previous_room(&mut guard, conn_id, auth_user.id);
            let prev_notify = prev_leave.as_ref().map(|(_, prev_dto, target_ids, _, _)| {
                let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                    .iter()
                    .filter_map(|id| guard.connections.get(id).cloned().map(|tx| (*id, tx)))
                    .collect();
                (prev_dto.clone(), targets)
            });
            let prev_changed = prev_leave
                .as_ref()
                .map(|(_, _, _, cid, auuid)| (*cid, auuid.clone()));

            let mut host_conns = HashSet::new();
            host_conns.insert(conn_id);
            let mut members = HashMap::new();
            members.insert(
                auth_user.id,
                RoomMember {
                    conn_ids: host_conns,
                    user_id: auth_user.id,
                },
            );

            let room = OverlayRoom {
                alliance_id,
                alliance_uuid: alliance_uuid.clone(),
                canvas_id,
                created_at: now_str.clone(),
                height,
                host_connected: true,
                host_disconnected_at: None,
                host_user_id: auth_user.id,
                host_username: auth_user.username.clone(),
                image_s3_key,
                image_url,
                locked: false,
                max_members,
                members,
                natural_height,
                natural_width,
                opacity,
                pixelated,
                room_id: room_id.clone(),
                title,
                updated_at: now_str,
                width,
                x,
                y,
            };
            let dto = room.to_dto();
            guard.rooms.insert(room_id.clone(), room);
            guard.conn_room.insert(conn_id, room_id);
            (dto, prev_notify, prev_changed)
        };

        if let Some((prev_dto, targets)) = prev_notify {
            let msg = json!({
                "type": "overlay_room_updated",
                "room": prev_dto,
            })
            .to_string();
            send_to_conns(targets, &msg).await;
        }
        if let Some((prev_cid, prev_auuid)) = prev_changed {
            if prev_cid != canvas_id || prev_auuid != alliance_uuid {
                self.emit_rooms_changed(prev_cid, &prev_auuid);
            }
        }
        self.emit_rooms_changed(canvas_id, &alliance_uuid);
        Ok(dto)
    }

    pub async fn join_room(
        &self,
        app_pool: &MySqlPool,
        conn_id: u64,
        auth_user: &AuthUser,
        canvas_id: i32,
        room_id: &str,
    ) -> Result<(OverlayRoomDto, bool), OverlayError> {
        let Some((alliance_id, _)) =
            resolve_user_alliance(app_pool, canvas_id, auth_user.id).await?
        else {
            return Err(OverlayError {
                code: "NOT_IN_ALLIANCE",
                message: "You must belong to an alliance to join a broadcast room.".to_string(),
            });
        };

        let (dto, is_host, notify_joined, prev_notify, prev_changed, alliance_uuid) = {
            let mut guard = self.store.write().await;

            if guard.rooms.values().any(|r| {
                r.canvas_id == canvas_id
                    && r.host_user_id == auth_user.id
                    && r.room_id != room_id
            }) {
                return Err(OverlayError {
                    code: "ALREADY_HOSTING_ROOM",
                    message: "Close your active broadcast room before joining another.".to_string(),
                });
            }

            {
                let Some(room) = guard.rooms.get(room_id) else {
                    return Err(OverlayError {
                        code: "ROOM_NOT_FOUND",
                        message: "Broadcast room no longer exists.".to_string(),
                    });
                };
                if room.canvas_id != canvas_id || room.alliance_id != alliance_id {
                    return Err(OverlayError {
                        code: "FORBIDDEN",
                        message: "You do not have access to this alliance broadcast room."
                            .to_string(),
                    });
                }
                let already_member = room.members.contains_key(&auth_user.id);
                if !already_member && room.members.len() >= (room.max_members as usize) {
                    return Err(OverlayError {
                        code: "ROOM_FULL",
                        message: "This broadcast room has reached its member limit.".to_string(),
                    });
                }
            }

            let prev_leave = remove_conn_from_previous_room(&mut guard, conn_id, auth_user.id);
            let prev_notify = prev_leave.as_ref().map(|(_, prev_dto, target_ids, _, _)| {
                let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                    .iter()
                    .filter_map(|id| guard.connections.get(id).cloned().map(|tx| (*id, tx)))
                    .collect();
                (prev_dto.clone(), targets)
            });
            let prev_changed = prev_leave
                .as_ref()
                .map(|(_, _, _, cid, auuid)| (*cid, auuid.clone()));

            let (dto, is_host, target_ids, alliance_uuid) = {
                let room = guard.rooms.get_mut(room_id).unwrap();
                let is_host = room.host_user_id == auth_user.id;
                if is_host {
                    room.host_connected = true;
                    room.host_disconnected_at = None;
                }
                let member = room
                    .members
                    .entry(auth_user.id)
                    .or_insert_with(|| RoomMember {
                        conn_ids: HashSet::new(),
                        user_id: auth_user.id,
                    });
                member.conn_ids.insert(conn_id);
                let dto = room.to_dto();
                let target_ids: Vec<u64> = room
                    .all_conn_ids()
                    .into_iter()
                    .filter(|id| *id != conn_id)
                    .collect();
                (dto, is_host, target_ids, room.alliance_uuid.clone())
            };

            guard.conn_room.insert(conn_id, room_id.to_string());

            let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                .into_iter()
                .filter_map(|id| guard.connections.get(&id).cloned().map(|tx| (id, tx)))
                .collect();

            (dto, is_host, targets, prev_notify, prev_changed, alliance_uuid)
        };

        if let Some((prev_dto, targets)) = prev_notify {
            let msg = json!({
                "type": "overlay_room_updated",
                "room": prev_dto,
            })
            .to_string();
            send_to_conns(targets, &msg).await;
        }
        if let Some((prev_cid, prev_auuid)) = prev_changed {
            self.emit_rooms_changed(prev_cid, &prev_auuid);
        }
        if !notify_joined.is_empty() {
            let msg = json!({
                "type": "overlay_room_updated",
                "room": dto,
            })
            .to_string();
            send_to_conns(notify_joined, &msg).await;
        }
        self.emit_rooms_changed(canvas_id, &alliance_uuid);
        Ok((dto, is_host))
    }

    pub async fn leave_room(
        &self,
        conn_id: u64,
        user_id: i32,
        room_id: &str,
    ) -> Result<(), OverlayError> {
        let (dto, targets, canvas_id, alliance_uuid) = {
            let mut guard = self.store.write().await;
            let result = {
                let Some(room) = guard.rooms.get_mut(room_id) else {
                    guard.conn_room.remove(&conn_id);
                    return Ok(());
                };
                if room.host_user_id == user_id {
                    return Err(OverlayError {
                        code: "HOST_MUST_CLOSE",
                        message: "Host must close the broadcast room instead of leaving."
                            .to_string(),
                    });
                }
                if let Some(member) = room.members.get_mut(&user_id) {
                    member.conn_ids.remove(&conn_id);
                    if member.conn_ids.is_empty() {
                        room.members.remove(&user_id);
                    }
                }
                let dto = room.to_dto();
                let target_ids = room.all_conn_ids();
                let canvas_id = room.canvas_id;
                let alliance_uuid = room.alliance_uuid.clone();
                (dto, target_ids, canvas_id, alliance_uuid)
            };
            guard.conn_room.remove(&conn_id);
            let (dto, target_ids, canvas_id, alliance_uuid) = result;
            let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                .into_iter()
                .filter_map(|id| guard.connections.get(&id).cloned().map(|tx| (id, tx)))
                .collect();
            (dto, targets, canvas_id, alliance_uuid)
        };

        if !targets.is_empty() {
            let msg = json!({
                "type": "overlay_room_updated",
                "room": dto,
            })
            .to_string();
            send_to_conns(targets, &msg).await;
        }
        self.emit_rooms_changed(canvas_id, &alliance_uuid);
        Ok(())
    }

    pub async fn update_room(
        &self,
        config: &AppConfig,
        archive: &Arc<TimelapseArchive>,
        user_id: i32,
        req: UpdateOverlayRoomRequest,
    ) -> Result<OverlayRoomDto, OverlayError> {
        let next_title = match req.title {
            Some(ref t) => Some(validate_title(t)?),
            None => None,
        };
        let next_image = if req.image_url.is_some() || req.image_s3_key.is_some() {
            Some(validate_image_fields(
                config,
                req.image_url.clone(),
                req.image_s3_key.clone(),
            )?)
        } else {
            None
        };

        let (dto, targets, old_s3_key, list_changed, canvas_id, alliance_uuid) = {
            let mut guard = self.store.write().await;
            let Some(room) = guard.rooms.get_mut(&req.room_id) else {
                return Err(OverlayError {
                    code: "ROOM_NOT_FOUND",
                    message: "Broadcast room no longer exists.".to_string(),
                });
            };
            if room.host_user_id != user_id {
                return Err(OverlayError {
                    code: "FORBIDDEN",
                    message: "Only the room host can modify this overlay.".to_string(),
                });
            }

            let mut list_changed = false;
            if let Some(t) = next_title {
                room.title = t;
                list_changed = true;
            }
            if let Some(mm) = req.max_members {
                let clamped = mm.clamp(MIN_MAX_MEMBERS, MAX_MAX_MEMBERS);
                if (clamped as usize) < room.members.len() {
                    return Err(OverlayError {
                        code: "INVALID_MAX_MEMBERS",
                        message: "Limit cannot be lower than current viewer count.".to_string(),
                    });
                }
                room.max_members = clamped;
                list_changed = true;
            }
            if let Some(x) = req.x {
                room.x = clamp_coord(x);
            }
            if let Some(y) = req.y {
                room.y = clamp_coord(y);
            }
            if let Some(w) = req.width {
                room.width = clamp_size(w);
            }
            if let Some(h) = req.height {
                room.height = clamp_size(h);
            }
            if let Some(nw) = req.natural_width {
                room.natural_width = nw;
            }
            if let Some(nh) = req.natural_height {
                room.natural_height = nh;
            }
            if let Some(op) = req.opacity {
                room.opacity = clamp_opacity(op);
            }
            if let Some(locked) = req.locked {
                if room.locked != locked {
                    room.locked = locked;
                    list_changed = true;
                }
            }
            if let Some(pixelated) = req.pixelated {
                room.pixelated = pixelated;
            }

            let mut old_key: Option<String> = None;
            if let Some((new_url, new_key)) = next_image {
                if room.image_s3_key != new_key {
                    old_key = room.image_s3_key.clone();
                    list_changed = true;
                }
                room.image_url = new_url;
                room.image_s3_key = new_key;
            }

            room.updated_at = Utc::now().to_rfc3339();
            let dto = room.to_dto();
            let target_ids = room.all_conn_ids();
            let canvas_id = room.canvas_id;
            let alliance_uuid = room.alliance_uuid.clone();
            let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                .into_iter()
                .filter_map(|id| guard.connections.get(&id).cloned().map(|tx| (id, tx)))
                .collect();
            (dto, targets, old_key, list_changed, canvas_id, alliance_uuid)
        };

        if let Some(stale_key) = old_s3_key {
            let archive_clone = archive.clone();
            tokio::spawn(async move {
                let _ = archive_clone.delete_object(&stale_key).await;
            });
        }

        if !targets.is_empty() {
            let msg = json!({
                "type": "overlay_room_updated",
                "room": dto,
            })
            .to_string();
            send_to_conns(targets, &msg).await;
        }
        if list_changed {
            self.emit_rooms_changed(canvas_id, &alliance_uuid);
        }
        Ok(dto)
    }

    pub async fn close_room(
        &self,
        archive: &Arc<TimelapseArchive>,
        user_id: i32,
        room_id: &str,
    ) -> Result<(), OverlayError> {
        let (targets, s3_key, canvas_id, alliance_uuid) = {
            let mut guard = self.store.write().await;
            let Some(room) = guard.rooms.get(room_id) else {
                return Err(OverlayError {
                    code: "ROOM_NOT_FOUND",
                    message: "Broadcast room no longer exists.".to_string(),
                });
            };
            if room.host_user_id != user_id {
                return Err(OverlayError {
                    code: "FORBIDDEN",
                    message: "Only the room host can close this broadcast room.".to_string(),
                });
            }

            let room = guard.rooms.remove(room_id).unwrap();
            let target_ids = room.all_conn_ids();
            for cid in &target_ids {
                guard.conn_room.remove(cid);
            }
            let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                .into_iter()
                .filter_map(|id| guard.connections.get(&id).cloned().map(|tx| (id, tx)))
                .collect();
            (targets, room.image_s3_key, room.canvas_id, room.alliance_uuid)
        };

        if let Some(key) = s3_key {
            let archive_clone = archive.clone();
            tokio::spawn(async move {
                let _ = archive_clone.delete_object(&key).await;
            });
        }

        if !targets.is_empty() {
            let msg = json!({
                "type": "overlay_room_closed",
                "roomId": room_id,
                "reason": "host_closed",
            })
            .to_string();
            send_to_conns(targets, &msg).await;
        }
        self.emit_rooms_changed(canvas_id, &alliance_uuid);
        Ok(())
    }

    pub async fn close_rooms_for_canvas(
        &self,
        archive: &Arc<TimelapseArchive>,
        canvas_id: i32,
    ) {
        let removed: Vec<(String, Vec<(u64, mpsc::Sender<String>)>, Option<String>, String)> = {
            let mut guard = self.store.write().await;
            let room_ids: Vec<String> = guard
                .rooms
                .iter()
                .filter(|(_, r)| r.canvas_id == canvas_id)
                .map(|(rid, _)| rid.clone())
                .collect();

            let mut out = Vec::new();
            for rid in room_ids {
                if let Some(room) = guard.rooms.remove(&rid) {
                    let target_ids = room.all_conn_ids();
                    for cid in &target_ids {
                        guard.conn_room.remove(cid);
                    }
                    let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                        .into_iter()
                        .filter_map(|id| guard.connections.get(&id).cloned().map(|tx| (id, tx)))
                        .collect();
                    out.push((rid, targets, room.image_s3_key, room.alliance_uuid));
                }
            }
            out
        };

        for (rid, targets, s3_key, alliance_uuid) in removed {
            if let Some(key) = s3_key {
                let archive_clone = archive.clone();
                tokio::spawn(async move {
                    let _ = archive_clone.delete_object(&key).await;
                });
            }
            if !targets.is_empty() {
                let msg = json!({
                    "type": "overlay_room_closed",
                    "roomId": rid,
                    "reason": "canvas_switched",
                })
                .to_string();
                send_to_conns(targets, &msg).await;
            }
            self.emit_rooms_changed(canvas_id, &alliance_uuid);
        }
    }

    pub async fn sweep_expired_rooms(&self, archive: &Arc<TimelapseArchive>) {
        let now = Instant::now();
        let expired: Vec<(String, Vec<(u64, mpsc::Sender<String>)>, Option<String>, i32, String)> = {
            let mut guard = self.store.write().await;
            let room_ids: Vec<String> = guard
                .rooms
                .iter()
                .filter(|(_, r)| {
                    !r.host_connected
                        && r.host_disconnected_at
                            .map(|t| now.duration_since(t).as_secs() >= HOST_DISCONNECT_GRACE_SECS)
                            .unwrap_or(true)
                })
                .map(|(rid, _)| rid.clone())
                .collect();

            let mut out = Vec::new();
            for rid in room_ids {
                if let Some(room) = guard.rooms.remove(&rid) {
                    let target_ids = room.all_conn_ids();
                    for cid in &target_ids {
                        guard.conn_room.remove(cid);
                    }
                    let targets: Vec<(u64, mpsc::Sender<String>)> = target_ids
                        .into_iter()
                        .filter_map(|id| guard.connections.get(&id).cloned().map(|tx| (id, tx)))
                        .collect();
                    out.push((
                        rid,
                        targets,
                        room.image_s3_key,
                        room.canvas_id,
                        room.alliance_uuid,
                    ));
                }
            }
            out
        };

        for (rid, targets, s3_key, canvas_id, alliance_uuid) in expired {
            if let Some(key) = s3_key {
                let archive_clone = archive.clone();
                tokio::spawn(async move {
                    let _ = archive_clone.delete_object(&key).await;
                });
            }
            if !targets.is_empty() {
                let msg = json!({
                    "type": "overlay_room_closed",
                    "roomId": rid,
                    "reason": "host_timeout",
                })
                .to_string();
                send_to_conns(targets, &msg).await;
            }
            self.emit_rooms_changed(canvas_id, &alliance_uuid);
        }
    }
}
