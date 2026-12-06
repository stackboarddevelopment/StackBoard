use crate::ws::{
    apply_remote_pixels, broadcast_online_count, fetch_place_canvas_cached, AppState,
    CanvasStatusBroadcast, IncomingPixel, PaletteUpdateBroadcast, RoomState,
};
use futures_util::StreamExt;
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{broadcast, RwLock};

pub const CACHE_INVAL_CHANNEL: &str = "boardstack:cache:inval:v1";
pub const PLACE_PUBSUB_CHANNEL: &str = "place:pubsub:v1";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CacheInvalidationEnvelope {
    canvas_uuid: Option<String>,
    scope: Option<String>,
    user_id: Option<u64>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClusterFrameEnvelope {
    canvas_uuid: String,
    origin_node: String,
    pixels: Vec<IncomingPixel>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalPixelBatchBroadcast<'a> {
    canvas_uuid: &'a str,
    pixels: &'a [IncomingPixel],
    #[serde(rename = "type")]
    msg_type: &'static str,
}

pub async fn publish_cluster_frame(
    redis: &redis::aio::ConnectionManager,
    canvas_uuid: &str,
    origin_node: &str,
    pixels: &[IncomingPixel],
) {
    let envelope = ClusterFrameEnvelope {
        canvas_uuid: canvas_uuid.to_string(),
        origin_node: origin_node.to_string(),
        pixels: pixels.to_vec(),
    };
    let Ok(payload) = serde_json::to_string(&envelope) else {
        return;
    };

    let mut conn = redis.clone();
    if let Err(err) = conn.publish::<_, _, i64>(PLACE_PUBSUB_CHANNEL, payload).await {
        tracing::warn!("Failed publishing cross-node cluster frame: {err}");
    }
}

pub fn spawn_cluster_subscriber(
    redis_client: redis::Client,
    self_node_id: String,
    rooms: Arc<RwLock<HashMap<String, Arc<RoomState>>>>,
    redis_manager: redis::aio::ConnectionManager,
) {
    tokio::spawn(async move {
        let mut connected_once = false;
        loop {
            let Ok(mut pubsub) = redis_client.get_async_pubsub().await else {
                tracing::warn!("Cluster Pub/Sub connection failed; retrying in 2s.");
                tokio::time::sleep(Duration::from_secs(2)).await;
                continue;
            };

            if let Err(err) = pubsub.subscribe(PLACE_PUBSUB_CHANNEL).await {
                tracing::warn!("Cluster Pub/Sub subscribe failed: {err}; retrying in 2s.");
                tokio::time::sleep(Duration::from_secs(2)).await;
                continue;
            }

            if connected_once {
                let active_rooms: Vec<(String, Arc<RoomState>)> = {
                    let guard = rooms.read().await;
                    guard
                        .iter()
                        .map(|(k, v)| (k.clone(), Arc::clone(v)))
                        .collect()
                };
                for (uuid, room) in active_rooms {
                    let _ = room.tx.send(Arc::new("{\"type\":\"resync_required\"}".to_string()));
                    broadcast_online_count(&redis_manager, &uuid, &room).await;
                }
            }
            connected_once = true;

            let mut stream = pubsub.on_message();
            while let Some(msg) = stream.next().await {
                let Ok(raw_payload) = msg.get_payload::<String>() else {
                    continue;
                };
                let Ok(envelope) = serde_json::from_str::<ClusterFrameEnvelope>(&raw_payload) else {
                    continue;
                };
                if envelope.origin_node == self_node_id || envelope.pixels.is_empty() {
                    continue;
                }

                let target_room = {
                    let guard = rooms.read().await;
                    guard.get(&envelope.canvas_uuid).cloned()
                };

                if let Some(room) = target_room {
                    let accepted = apply_remote_pixels(&room, envelope.pixels).await;
                    if accepted.is_empty() {
                        continue;
                    }
                    if let Ok(local_json) = serde_json::to_string(&LocalPixelBatchBroadcast {
                        canvas_uuid: &envelope.canvas_uuid,
                        msg_type: "pixel_batch",
                        pixels: &accepted,
                    }) {
                        let _ = room.tx.send(Arc::new(local_json));
                    }
                }
            }

            tracing::warn!("Cluster Pub/Sub stream ended; reconnecting in 1s.");
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    });
}

pub fn spawn_cache_invalidation_subscriber(
    redis_client: redis::Client,
    state: AppState,
    revoked_user_tx: broadcast::Sender<u64>,
) {
    tokio::spawn(async move {
        loop {
            let Ok(mut pubsub) = redis_client.get_async_pubsub().await else {
                tracing::warn!("Cache invalidation Pub/Sub connection failed; retrying in 2s.");
                tokio::time::sleep(Duration::from_secs(2)).await;
                continue;
            };

            if let Err(err) = pubsub.subscribe(CACHE_INVAL_CHANNEL).await {
                tracing::warn!("Cache invalidation subscribe failed: {err}; retrying in 2s.");
                tokio::time::sleep(Duration::from_secs(2)).await;
                continue;
            }

            let mut stream = pubsub.on_message();
            while let Some(msg) = stream.next().await {
                let Ok(raw_payload) = msg.get_payload::<String>() else {
                    continue;
                };
                let Ok(envelope) = serde_json::from_str::<CacheInvalidationEnvelope>(&raw_payload)
                else {
                    continue;
                };

                let scope = envelope.scope.as_deref().unwrap_or("");
                if scope == "user" {
                    if let Some(uid) = envelope.user_id {
                        if uid > 0 {
                            let _ = revoked_user_tx.send(uid);
                        }
                    }
                    continue;
                }

                if scope == "all_canvases" {
                    let mut cache = state.canvas_meta_cache.write().await;
                    cache.clear();
                    continue;
                }

                if scope == "canvas_meta" || scope == "canvas_full" {
                    let Some(raw_uuid) = envelope.canvas_uuid else {
                        continue;
                    };
                    let uuid = raw_uuid.trim().to_lowercase();
                    if uuid.is_empty() {
                        continue;
                    }

                    {
                        let mut cache = state.canvas_meta_cache.write().await;
                        cache.remove(&uuid);
                    }

                    let target_room = {
                        let guard = state.rooms.read().await;
                        guard.get(&uuid).cloned()
                    };

                    if let Some(room) = target_room {
                        match fetch_place_canvas_cached(&state, &uuid).await {
                            Ok(Some(fresh_meta)) => {
                                if let Ok(palette_json) =
                                    serde_json::to_string(&PaletteUpdateBroadcast {
                                        canvas_uuid: uuid.clone(),
                                        msg_type: "palette_update",
                                        palette: (*fresh_meta.palette).clone(),
                                    })
                                {
                                    let _ = room.tx.send(Arc::new(palette_json));
                                }
                                if let Ok(status_json) =
                                    serde_json::to_string(&CanvasStatusBroadcast {
                                        canvas_uuid: uuid.clone(),
                                        is_closed: fresh_meta.is_closed,
                                        msg_type: "canvas_status",
                                    })
                                {
                                    let _ = room.tx.send(Arc::new(status_json));
                                }
                            }
                            Ok(None) => {
                                if let Ok(status_json) =
                                    serde_json::to_string(&CanvasStatusBroadcast {
                                        canvas_uuid: uuid.clone(),
                                        is_closed: true,
                                        msg_type: "canvas_status",
                                    })
                                {
                                    let _ = room.tx.send(Arc::new(status_json));
                                }
                            }
                            Err(_) => {}
                        }
                    }
                }
            }

            tracing::warn!("Cache invalidation Pub/Sub stream ended; reconnecting in 1s.");
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    });
}
