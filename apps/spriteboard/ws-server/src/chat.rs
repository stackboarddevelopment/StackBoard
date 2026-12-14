use crate::auth::AuthUser;
use chrono::Utc;
use serde::Serialize;
use serde_json::json;
use sqlx::{MySqlPool, Row};
use std::collections::{HashMap, HashSet};
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;

const HISTORY_LIMIT: i64 = 60;
const MAX_CHAT_CHARS: usize = 300;

#[derive(Debug)]
pub struct ChatError {
    pub code: &'static str,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessageDto {
    pub alliance_role: Option<String>,
    pub alliance_uuid: Option<String>,
    pub channel: String,
    pub content: String,
    pub created_at: String,
    pub id: String,
    pub user_id: i32,
    pub username: String,
}

#[derive(Clone, Debug)]
pub struct ChatHistoryResult {
    pub alliance_name: Option<String>,
    pub alliance_uuid: Option<String>,
    pub channel: String,
    pub messages: Vec<ChatMessageDto>,
    pub my_role: Option<String>,
}

pub struct ChatManager {
    connections: RwLock<HashMap<u64, (i32, mpsc::Sender<String>)>>,
}

fn role_rank(role: &str) -> u8 {
    match role {
        "leader" => 4,
        "admin" => 3,
        "moderator" => 2,
        "member" => 1,
        _ => 0,
    }
}

fn is_forbidden_format_char(ch: char) -> bool {
    ch.is_control()
        || matches!(
            ch,
            '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'
        )
}

pub fn sanitize_chat_content(raw: &str) -> Result<String, ChatError> {
    let mut cleaned = String::with_capacity(raw.len());
    let mut prev_space = false;

    for ch in raw.chars() {
        if is_forbidden_format_char(ch) {
            if (ch == '\n' || ch == '\r' || ch == '\t') && !prev_space && !cleaned.is_empty() {
                cleaned.push(' ');
                prev_space = true;
            }
            continue;
        }
        if ch.is_whitespace() {
            if !prev_space && !cleaned.is_empty() {
                cleaned.push(' ');
                prev_space = true;
            }
            continue;
        }
        cleaned.push(ch);
        prev_space = false;
    }

    let trimmed = cleaned.trim().to_string();
    let char_len = trimmed.chars().count();
    if char_len == 0 {
        return Err(ChatError {
            code: "EMPTY_MESSAGE",
            message: "Message cannot be empty.".to_string(),
        });
    }
    if char_len > MAX_CHAT_CHARS {
        return Err(ChatError {
            code: "MESSAGE_TOO_LONG",
            message: "Message cannot exceed 300 characters.".to_string(),
        });
    }

    Ok(trimmed)
}

async fn lookup_user_alliance(
    app_pool: &MySqlPool,
    canvas_id: i32,
    user_id: i32,
) -> Result<Option<(i32, String, String, String)>, ChatError> {
    let row = sqlx::query(
        "SELECT a.id AS alliance_id, a.uuid AS alliance_uuid, a.name AS alliance_name, am.role AS role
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
    .map_err(|e| ChatError {
        code: "DB_ERROR",
        message: format!("Failed to resolve alliance membership: {}", e),
    })?;

    let Some(r) = row else {
        return Ok(None);
    };

    Ok(Some((
        r.try_get("alliance_id").unwrap_or(0),
        r.try_get("alliance_uuid").unwrap_or_default(),
        r.try_get("alliance_name").unwrap_or_default(),
        r.try_get("role").unwrap_or_else(|_| "member".to_string()),
    )))
}

async fn ensure_not_blocked(
    app_pool: &MySqlPool,
    canvas_id: i32,
    user_id: i32,
) -> Result<(), ChatError> {
    let row = sqlx::query(
        "SELECT is_blocked,
                (blocked_until IS NULL OR blocked_until > CURRENT_TIMESTAMP) AS block_active
         FROM canvas_participants
         WHERE canvas_id = ? AND user_id = ?
         LIMIT 1",
    )
    .bind(canvas_id)
    .bind(user_id)
    .fetch_optional(app_pool)
    .await
    .map_err(|e| ChatError {
        code: "DB_ERROR",
        message: format!("Failed to check user moderation status: {}", e),
    })?;

    if let Some(r) = row {
        let is_blocked: bool = r.try_get("is_blocked").unwrap_or(false);
        let block_active: i64 = r.try_get("block_active").unwrap_or(0);
        if is_blocked && block_active != 0 {
            return Err(ChatError {
                code: "USER_BLOCKED",
                message: "You are blocked from participating on this canvas.".to_string(),
            });
        }
    }

    Ok(())
}

async fn load_alliance_member_ids(
    app_pool: &MySqlPool,
    alliance_id: i32,
    canvas_id: i32,
) -> Result<HashSet<i32>, ChatError> {
    let rows = sqlx::query(
        "SELECT user_id FROM alliance_members WHERE alliance_id = ? AND canvas_id = ?",
    )
    .bind(alliance_id)
    .bind(canvas_id)
    .fetch_all(app_pool)
    .await
    .map_err(|e| ChatError {
        code: "DB_ERROR",
        message: format!("Failed to load alliance recipients: {}", e),
    })?;

    let mut set = HashSet::with_capacity(rows.len());
    for row in rows {
        if let Ok(uid) = row.try_get::<i32, _>("user_id") {
            set.insert(uid);
        }
    }
    Ok(set)
}

impl ChatManager {
    pub fn new() -> Self {
        Self {
            connections: RwLock::new(HashMap::new()),
        }
    }

    pub async fn register_connection(
        &self,
        conn_id: u64,
        user_id: i32,
        tx: mpsc::Sender<String>,
    ) {
        let mut guard = self.connections.write().await;
        guard.insert(conn_id, (user_id, tx));
    }

    pub async fn unregister_connection(&self, conn_id: u64) {
        let mut guard = self.connections.write().await;
        guard.remove(&conn_id);
    }

    async fn broadcast_to_authenticated(&self, payload: String) {
        let targets: Vec<mpsc::Sender<String>> = {
            let guard = self.connections.read().await;
            guard.values().map(|(_, tx)| tx.clone()).collect()
        };
        for tx in targets {
            let _ = tx.send(payload.clone()).await;
        }
    }

    async fn broadcast_to_users(&self, users: &HashSet<i32>, payload: String) {
        let targets: Vec<mpsc::Sender<String>> = {
            let guard = self.connections.read().await;
            guard
                .values()
                .filter(|(uid, _)| users.contains(uid))
                .map(|(_, tx)| tx.clone())
                .collect()
        };
        for tx in targets {
            let _ = tx.send(payload.clone()).await;
        }
    }

    pub async fn fetch_history(
        &self,
        app_pool: &MySqlPool,
        canvas_id: i32,
        user_id: i32,
        channel: &str,
    ) -> Result<ChatHistoryResult, ChatError> {
        match channel {
            "global" => {
                let rows = sqlx::query(
                    "SELECT cm.uuid, cm.user_id, cm.username, cm.alliance_role, cm.content,
                            DATE_FORMAT(cm.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at_iso
                     FROM chat_messages cm
                     WHERE cm.canvas_id = ? AND cm.channel = 'global' AND cm.is_deleted = FALSE
                     ORDER BY cm.id DESC
                     LIMIT ?",
                )
                .bind(canvas_id)
                .bind(HISTORY_LIMIT)
                .fetch_all(app_pool)
                .await
                .map_err(|e| ChatError {
                    code: "DB_ERROR",
                    message: format!("Failed to fetch global chat history: {}", e),
                })?;

                let mut messages: Vec<ChatMessageDto> = rows
                    .into_iter()
                    .map(|r| ChatMessageDto {
                        alliance_role: r.try_get("alliance_role").unwrap_or(None),
                        alliance_uuid: None,
                        channel: "global".to_string(),
                        content: r.try_get("content").unwrap_or_default(),
                        created_at: r.try_get("created_at_iso").unwrap_or_default(),
                        id: r.try_get("uuid").unwrap_or_default(),
                        user_id: r.try_get("user_id").unwrap_or(0),
                        username: r.try_get("username").unwrap_or_default(),
                    })
                    .collect();
                messages.reverse();

                Ok(ChatHistoryResult {
                    alliance_name: None,
                    alliance_uuid: None,
                    channel: "global".to_string(),
                    messages,
                    my_role: None,
                })
            }
            "alliance" => {
                let Some((alliance_id, alliance_uuid, alliance_name, my_role)) =
                    lookup_user_alliance(app_pool, canvas_id, user_id).await?
                else {
                    return Ok(ChatHistoryResult {
                        alliance_name: None,
                        alliance_uuid: None,
                        channel: "alliance".to_string(),
                        messages: Vec::new(),
                        my_role: None,
                    });
                };

                let rows = sqlx::query(
                    "SELECT cm.uuid, cm.user_id, cm.username, cm.alliance_role, cm.content,
                            DATE_FORMAT(cm.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at_iso
                     FROM chat_messages cm
                     WHERE cm.canvas_id = ? AND cm.channel = 'alliance' AND cm.alliance_id = ? AND cm.is_deleted = FALSE
                     ORDER BY cm.id DESC
                     LIMIT ?",
                )
                .bind(canvas_id)
                .bind(alliance_id)
                .bind(HISTORY_LIMIT)
                .fetch_all(app_pool)
                .await
                .map_err(|e| ChatError {
                    code: "DB_ERROR",
                    message: format!("Failed to fetch alliance chat history: {}", e),
                })?;

                let mut messages: Vec<ChatMessageDto> = rows
                    .into_iter()
                    .map(|r| ChatMessageDto {
                        alliance_role: r.try_get("alliance_role").unwrap_or(None),
                        alliance_uuid: Some(alliance_uuid.clone()),
                        channel: "alliance".to_string(),
                        content: r.try_get("content").unwrap_or_default(),
                        created_at: r.try_get("created_at_iso").unwrap_or_default(),
                        id: r.try_get("uuid").unwrap_or_default(),
                        user_id: r.try_get("user_id").unwrap_or(0),
                        username: r.try_get("username").unwrap_or_default(),
                    })
                    .collect();
                messages.reverse();

                Ok(ChatHistoryResult {
                    alliance_name: Some(alliance_name),
                    alliance_uuid: Some(alliance_uuid),
                    channel: "alliance".to_string(),
                    messages,
                    my_role: Some(my_role),
                })
            }
            _ => Err(ChatError {
                code: "INVALID_CHANNEL",
                message: "Unsupported chat channel.".to_string(),
            }),
        }
    }

    pub async fn send_message(
        &self,
        app_pool: &MySqlPool,
        canvas_id: i32,
        user: &AuthUser,
        channel: &str,
        raw_content: &str,
    ) -> Result<(), ChatError> {
        ensure_not_blocked(app_pool, canvas_id, user.id).await?;
        let content = sanitize_chat_content(raw_content)?;
        let message_uuid = Uuid::new_v4().to_string();
        let created_at = Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();

        match channel {
            "global" => {
                sqlx::query(
                    "INSERT INTO chat_messages (uuid, canvas_id, channel, alliance_id, user_id, username, alliance_role, content)
                     VALUES (?, ?, 'global', NULL, ?, ?, NULL, ?)",
                )
                .bind(&message_uuid)
                .bind(canvas_id)
                .bind(user.id)
                .bind(&user.username)
                .bind(&content)
                .execute(app_pool)
                .await
                .map_err(|e| ChatError {
                    code: "DB_ERROR",
                    message: format!("Failed to store chat message: {}", e),
                })?;

                let dto = ChatMessageDto {
                    alliance_role: None,
                    alliance_uuid: None,
                    channel: "global".to_string(),
                    content,
                    created_at,
                    id: message_uuid,
                    user_id: user.id,
                    username: user.username.clone(),
                };

                let payload = json!({
                    "type": "chat_message",
                    "message": dto,
                })
                .to_string();

                self.broadcast_to_authenticated(payload).await;
                Ok(())
            }
            "alliance" => {
                let Some((alliance_id, alliance_uuid, _alliance_name, my_role)) =
                    lookup_user_alliance(app_pool, canvas_id, user.id).await?
                else {
                    return Err(ChatError {
                        code: "NO_ALLIANCE",
                        message: "You must join an alliance to use alliance chat.".to_string(),
                    });
                };

                sqlx::query(
                    "INSERT INTO chat_messages (uuid, canvas_id, channel, alliance_id, user_id, username, alliance_role, content)
                     VALUES (?, ?, 'alliance', ?, ?, ?, ?, ?)",
                )
                .bind(&message_uuid)
                .bind(canvas_id)
                .bind(alliance_id)
                .bind(user.id)
                .bind(&user.username)
                .bind(&my_role)
                .bind(&content)
                .execute(app_pool)
                .await
                .map_err(|e| ChatError {
                    code: "DB_ERROR",
                    message: format!("Failed to store alliance chat message: {}", e),
                })?;

                let dto = ChatMessageDto {
                    alliance_role: Some(my_role),
                    alliance_uuid: Some(alliance_uuid),
                    channel: "alliance".to_string(),
                    content,
                    created_at,
                    id: message_uuid,
                    user_id: user.id,
                    username: user.username.clone(),
                };

                let payload = json!({
                    "type": "chat_message",
                    "message": dto,
                })
                .to_string();

                let recipients = load_alliance_member_ids(app_pool, alliance_id, canvas_id).await?;
                self.broadcast_to_users(&recipients, payload).await;
                Ok(())
            }
            _ => Err(ChatError {
                code: "INVALID_CHANNEL",
                message: "Unsupported chat channel.".to_string(),
            }),
        }
    }

    pub async fn delete_message(
        &self,
        app_pool: &MySqlPool,
        canvas_id: i32,
        user: &AuthUser,
        message_uuid: &str,
    ) -> Result<(), ChatError> {
        let row = sqlx::query(
            "SELECT cm.id, cm.channel, cm.alliance_id, cm.user_id, cm.alliance_role, a.uuid AS alliance_uuid
             FROM chat_messages cm
             LEFT JOIN alliances a ON a.id = cm.alliance_id
             WHERE cm.uuid = ? AND cm.canvas_id = ? AND cm.is_deleted = FALSE
             LIMIT 1",
        )
        .bind(message_uuid)
        .bind(canvas_id)
        .fetch_optional(app_pool)
        .await
        .map_err(|e| ChatError {
            code: "DB_ERROR",
            message: format!("Failed to look up chat message: {}", e),
        })?;

        let Some(r) = row else {
            return Err(ChatError {
                code: "NOT_FOUND",
                message: "Chat message not found.".to_string(),
            });
        };

        let msg_id: i64 = r.try_get("id").unwrap_or(0);
        let channel: String = r.try_get("channel").unwrap_or_default();
        let alliance_id: Option<i32> = r.try_get("alliance_id").unwrap_or(None);
        let alliance_uuid: Option<String> = r.try_get("alliance_uuid").unwrap_or(None);
        let author_id: i32 = r.try_get("user_id").unwrap_or(0);
        let author_role: Option<String> = r.try_get("alliance_role").unwrap_or(None);

        let is_owner = author_id == user.id;
        let mut is_authorized = is_owner;

        if !is_authorized && channel == "alliance" {
            if let Some(aid) = alliance_id {
                if let Some((my_aid, _uuid, _name, my_role)) =
                    lookup_user_alliance(app_pool, canvas_id, user.id).await?
                {
                    let my_rank = role_rank(&my_role);
                    let target_rank = role_rank(author_role.as_deref().unwrap_or("member"));
                    if my_aid == aid && my_rank >= 2 && my_rank > target_rank {
                        is_authorized = true;
                    }
                }
            }
        }

        if !is_authorized {
            return Err(ChatError {
                code: "FORBIDDEN",
                message: "You do not have permission to delete this message.".to_string(),
            });
        }

        sqlx::query("UPDATE chat_messages SET is_deleted = TRUE, deleted_by = ? WHERE id = ?")
            .bind(user.id)
            .bind(msg_id)
            .execute(app_pool)
            .await
            .map_err(|e| ChatError {
                code: "DB_ERROR",
                message: format!("Failed to delete chat message: {}", e),
            })?;

        let payload = json!({
            "type": "chat_message_deleted",
            "channel": channel,
            "allianceUuid": alliance_uuid,
            "messageId": message_uuid,
        })
        .to_string();

        if channel == "alliance" {
            if let Some(aid) = alliance_id {
                let recipients = load_alliance_member_ids(app_pool, aid, canvas_id).await?;
                self.broadcast_to_users(&recipients, payload).await;
            }
        } else {
            self.broadcast_to_authenticated(payload).await;
        }

        Ok(())
    }
}
