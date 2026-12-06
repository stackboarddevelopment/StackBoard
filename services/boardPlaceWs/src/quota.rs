#[cfg(test)]
use serde::Deserialize;
use serde::Serialize;

pub const BUCKET_TTL_SECONDS: u64 = 86400;
pub const FREE_MAX_CHARGES: u32 = 5;
pub const FREE_RECHARGE_MS: u64 = 45_000;
pub const PRO_MAX_CHARGES: u32 = 15;
pub const PRO_RECHARGE_MS: u64 = 15_000;

const CONSUME_QUOTA_LUA: &str = r#"
local t = redis.call('TIME')
local now_ms = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local raw = redis.call('GET', KEYS[1])
local max_charges = tonumber(ARGV[1])
local recharge_ms = tonumber(ARGV[2])
local count = tonumber(ARGV[3])
local ttl_secs = tonumber(ARGV[4])

local charges = max_charges
local last_refill = now_ms

if raw then
  local sep = string.find(raw, ':')
  if sep then
    local c = tonumber(string.sub(raw, 1, sep - 1))
    local l = tonumber(string.sub(raw, sep + 1))
    if c and l then
      charges = c
      last_refill = l
    end
  end
end

if charges >= max_charges then
  charges = max_charges
  last_refill = now_ms
else
  local elapsed = now_ms - last_refill
  if elapsed > 0 then
    local gained = math.floor(elapsed / recharge_ms)
    if gained > 0 then
      local next_charges = charges + gained
      if next_charges >= max_charges then
        charges = max_charges
        last_refill = now_ms
      else
        charges = next_charges
        last_refill = last_refill + (gained * recharge_ms)
      end
    end
  end
end

if count == 0 then
  local next_ms = 0
  if charges < max_charges then
    next_ms = math.max(0, recharge_ms - math.max(0, now_ms - last_refill))
  end
  return { 1, charges, next_ms }
end

if charges < count then
  local next_ms = 0
  if charges < max_charges then
    next_ms = math.max(0, recharge_ms - math.max(0, now_ms - last_refill))
  end
  return { 0, charges, next_ms }
end

if charges >= max_charges then
  last_refill = now_ms
end
charges = charges - count
redis.call('SETEX', KEYS[1], ttl_secs, tostring(charges) .. ':' .. tostring(last_refill))

local next_ms = 0
if charges < max_charges then
  next_ms = math.max(0, recharge_ms - math.max(0, now_ms - last_refill))
end
return { 1, charges, next_ms }
"#;

#[cfg(test)]
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct BucketState {
    pub charges: u32,
    pub last_refill_ms: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaSnapshot {
    pub available: u32,
    pub max: u32,
    pub next_recharge_ms: u64,
    pub recharge_seconds: u64,
}

pub fn tier_limits(is_pro: bool) -> (u32, u64) {
    if is_pro {
        (PRO_MAX_CHARGES, PRO_RECHARGE_MS)
    } else {
        (FREE_MAX_CHARGES, FREE_RECHARGE_MS)
    }
}

#[cfg(test)]
pub fn refill_bucket(state: Option<BucketState>, now_ms: u64, is_pro: bool) -> BucketState {
    let (max_charges, recharge_ms) = tier_limits(is_pro);
    match state {
        None => BucketState {
            charges: max_charges,
            last_refill_ms: now_ms,
        },
        Some(mut current) => {
            if current.charges >= max_charges {
                return BucketState {
                    charges: max_charges,
                    last_refill_ms: now_ms,
                };
            }

            let elapsed = now_ms.saturating_sub(current.last_refill_ms);
            let gained = (elapsed / recharge_ms) as u32;
            if gained > 0 {
                let next_charges = current.charges.saturating_add(gained).min(max_charges);
                if next_charges >= max_charges {
                    current.charges = max_charges;
                    current.last_refill_ms = now_ms;
                } else {
                    current.charges = next_charges;
                    current.last_refill_ms = current
                        .last_refill_ms
                        .saturating_add((gained as u64) * recharge_ms);
                }
            }
            current
        }
    }
}

#[cfg(test)]
pub fn compute_quota_snapshot(
    state: Option<BucketState>,
    now_ms: u64,
    is_pro: bool,
) -> (BucketState, QuotaSnapshot) {
    let (max_charges, recharge_ms) = tier_limits(is_pro);
    let updated = refill_bucket(state, now_ms, is_pro);
    let next_recharge_ms = if updated.charges >= max_charges {
        0
    } else {
        let elapsed = now_ms.saturating_sub(updated.last_refill_ms);
        recharge_ms.saturating_sub(elapsed)
    };

    let snapshot = QuotaSnapshot {
        available: updated.charges,
        max: max_charges,
        next_recharge_ms,
        recharge_seconds: recharge_ms / 1000,
    };
    (updated, snapshot)
}

#[cfg(test)]
pub fn consume_charges(
    state: Option<BucketState>,
    count: u32,
    now_ms: u64,
    is_pro: bool,
) -> Result<(BucketState, QuotaSnapshot), QuotaSnapshot> {
    let (max_charges, recharge_ms) = tier_limits(is_pro);
    let mut updated = refill_bucket(state, now_ms, is_pro);

    if count == 0 || updated.charges < count {
        let next_recharge_ms = if updated.charges >= max_charges {
            0
        } else {
            recharge_ms.saturating_sub(now_ms.saturating_sub(updated.last_refill_ms))
        };
        return Err(QuotaSnapshot {
            available: updated.charges,
            max: max_charges,
            next_recharge_ms,
            recharge_seconds: recharge_ms / 1000,
        });
    }

    if updated.charges >= max_charges {
        updated.last_refill_ms = now_ms;
    }
    updated.charges -= count;

    let next_recharge_ms = if updated.charges >= max_charges {
        0
    } else {
        recharge_ms.saturating_sub(now_ms.saturating_sub(updated.last_refill_ms))
    };

    let snapshot = QuotaSnapshot {
        available: updated.charges,
        max: max_charges,
        next_recharge_ms,
        recharge_seconds: recharge_ms / 1000,
    };
    Ok((updated, snapshot))
}

pub fn bucket_redis_key(canvas_uuid: &str, user_id: u64) -> String {
    format!("place:bucket:v1:{canvas_uuid}:{user_id}")
}

pub async fn get_quota_redis(
    conn: &mut redis::aio::ConnectionManager,
    canvas_uuid: &str,
    user_id: u64,
    is_pro: bool,
) -> Result<QuotaSnapshot, redis::RedisError> {
    let (max_charges, recharge_ms) = tier_limits(is_pro);
    let key = bucket_redis_key(canvas_uuid, user_id);
    let script = redis::Script::new(CONSUME_QUOTA_LUA);
    let result: (i64, i64, i64) = script
        .key(key)
        .arg(max_charges)
        .arg(recharge_ms)
        .arg(0u32)
        .arg(BUCKET_TTL_SECONDS)
        .invoke_async(conn)
        .await?;

    Ok(QuotaSnapshot {
        available: result.1.max(0) as u32,
        max: max_charges,
        next_recharge_ms: result.2.max(0) as u64,
        recharge_seconds: recharge_ms / 1000,
    })
}

pub async fn consume_charges_redis(
    conn: &mut redis::aio::ConnectionManager,
    canvas_uuid: &str,
    user_id: u64,
    count: u32,
    is_pro: bool,
) -> Result<Result<QuotaSnapshot, QuotaSnapshot>, redis::RedisError> {
    let (max_charges, recharge_ms) = tier_limits(is_pro);
    let key = bucket_redis_key(canvas_uuid, user_id);
    let script = redis::Script::new(CONSUME_QUOTA_LUA);
    let result: (i64, i64, i64) = script
        .key(key)
        .arg(max_charges)
        .arg(recharge_ms)
        .arg(count)
        .arg(BUCKET_TTL_SECONDS)
        .invoke_async(conn)
        .await?;

    let snapshot = QuotaSnapshot {
        available: result.1.max(0) as u32,
        max: max_charges,
        next_recharge_ms: result.2.max(0) as u64,
        recharge_seconds: recharge_ms / 1000,
    };

    if result.0 == 1 {
        Ok(Ok(snapshot))
    } else {
        Ok(Err(snapshot))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::time::Instant;

    #[test]
    fn free_bucket_starts_full_and_recharges_every_45s() {
        let now = 1_000_000;
        let (b1, q1) = consume_charges(None, 3, now, false).unwrap();
        assert_eq!(q1.available, 2);
        assert_eq!(q1.max, 5);
        assert_eq!(q1.recharge_seconds, 45);
        assert_eq!(q1.next_recharge_ms, 45_000);

        let (_b2, q2) = compute_quota_snapshot(Some(b1.clone()), now + 50_000, false);
        assert_eq!(q2.available, 3);
        assert_eq!(q2.next_recharge_ms, 40_000);

        let (_b3, q3) = compute_quota_snapshot(Some(b1), now + 200_000, false);
        assert_eq!(q3.available, 5);
        assert_eq!(q3.next_recharge_ms, 0);
    }

    #[test]
    fn pro_bucket_allows_15_and_recharges_every_15s() {
        let now = 2_000_000;
        let (b1, q1) = consume_charges(None, 15, now, true).unwrap();
        assert_eq!(q1.available, 0);
        assert_eq!(q1.max, 15);
        assert_eq!(q1.recharge_seconds, 15);
        assert_eq!(q1.next_recharge_ms, 15_000);

        let denied = consume_charges(Some(b1.clone()), 1, now + 5_000, true).unwrap_err();
        assert_eq!(denied.available, 0);
        assert_eq!(denied.next_recharge_ms, 10_000);

        let (_b2, q2) = compute_quota_snapshot(Some(b1), now + 31_000, true);
        assert_eq!(q2.available, 2);
        assert_eq!(q2.next_recharge_ms, 14_000);
    }

    #[test]
    fn simulates_one_million_user_quota_and_coalescing_ops() {
        let start = Instant::now();
        let mut coalesced: HashMap<(u32, u32), usize> = HashMap::with_capacity(4096);
        let now = 5_000_000u64;

        for uid in 0u64..1_000_000 {
            let is_pro = (uid % 5) == 0;
            let req_count = if is_pro { 3 } else { 2 };
            let (bucket, snap) = consume_charges(None, req_count, now + (uid % 10_000), is_pro).unwrap();
            assert_eq!(snap.available, if is_pro { 12 } else { 3 });
            let (_refilled, _) = compute_quota_snapshot(Some(bucket), now + 60_000, is_pro);
            let x = (uid % 2000) as u32;
            let y = ((uid / 2000) % 2000) as u32;
            coalesced.insert((x, y), (uid % 12) as usize);
        }

        let elapsed = start.elapsed();
        assert!(coalesced.len() <= 1_000_000);
        assert!(elapsed.as_secs_f64() < 10.0);
    }
}
