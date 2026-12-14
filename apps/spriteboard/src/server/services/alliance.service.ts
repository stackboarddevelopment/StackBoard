import { appPool, centralPool } from '../config/database.config.js';
import { COIN_ACTION_COSTS } from '../config/coin-packages.config.js';
import crypto from 'crypto';
import { deleteFromS3, sanitizeAndUploadToS3 } from './s3.service.js';
import { invalidateUserCache } from './user.service.js';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

type AllianceRole = 'leader' | 'admin' | 'moderator' | 'member';
type AllianceSort = 'pixels' | 'members' | 'newest';

interface AllianceRow extends RowDataPacket {
  avatar_s3_key: string | null;
  avatar_url: string | null;
  banner_s3_key: string | null;
  banner_url: string | null;
  canvas_id: number;
  created_at: string;
  hq_height: number;
  hq_set_at: string | null;
  hq_width: number;
  hq_x: number | null;
  hq_y: number | null;
  id: number;
  leader_user_id: number;
  max_members: number;
  member_count: number;
  name: string;
  total_pixels_placed: number | string;
  uuid: string;
}

interface AllianceMemberRow extends RowDataPacket {
  alliance_id: number;
  canvas_id: number;
  id: number;
  joined_at: string;
  pixels_placed_count: number | string;
  role: AllianceRole;
  user_id: number;
}

interface AllianceBanRow extends RowDataPacket {
  alliance_id: number;
  banned_by_user_id: number;
  canvas_id: number;
  created_at: string;
  id: number;
  reason: string | null;
  user_id: number;
}

interface CentralUserRow extends RowDataPacket {
  avatar_url: string | null;
  id: number;
  username: string;
}

interface CanvasIdRow extends RowDataPacket {
  id: number;
  name: string;
  uuid: string;
}

interface AllianceHqItem {
  allianceUuid: string;
  hqHeight: number;
  hqWidth: number;
  hqX: number;
  hqY: number;
  name: string;
}

interface AllianceSummary {
  avatarUrl: string | null;
  bannerUrl: string | null;
  canvasId: number;
  createdAt: string;
  hqHeight: number;
  hqPlaced: boolean;
  hqSetAt: string | null;
  hqWidth: number;
  hqX: number | null;
  hqY: number | null;
  id: number;
  isBanned: boolean;
  leaderUserId: number;
  leaderUsername: string;
  maxMembers: number;
  memberCount: number;
  myRole: AllianceRole | null;
  name: string;
  totalPixelsPlaced: number;
  uuid: string;
}

interface AllianceMemberItem {
  avatarUrl: string | null;
  joinedAt: string;
  pixelsPlacedCount: number;
  role: AllianceRole;
  userId: number;
  username: string;
}

interface AllianceBanItem {
  avatarUrl: string | null;
  bannedByUserId: number;
  bannedByUsername: string;
  createdAt: string;
  reason: string | null;
  userId: number;
  username: string;
}

interface PaginatedAlliances {
  alliances: AllianceSummary[];
  canvasId: number;
  limit: number;
  page: number;
  total: number;
  totalPages: number;
}

interface PaginatedMembers {
  limit: number;
  members: AllianceMemberItem[];
  page: number;
  total: number;
  totalPages: number;
}

interface MyAllianceState {
  alliance: AllianceSummary | null;
  canvasId: number;
  membership: {
    joinedAt: string;
    pixelsPlacedCount: number;
    role: AllianceRole;
    userId: number;
  } | null;
}

class AllianceError extends Error {
  code: string;
  statusCode: number;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AllianceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const HQ_WIDTH = 2000;
const HQ_HEIGHT = 2000;
const MAX_ALLIANCE_MEMBERS = 10000;
const MIN_CANVAS_COORD = -1000000;
const MAX_CANVAS_COORD = 1000000;

const ROLE_RANK: Record<AllianceRole, number> = {
  admin: 3,
  leader: 4,
  member: 1,
  moderator: 2,
};

function normalizeAllianceName(rawName: string): { display: string; normalized: string } {
  const collapsed = String(rawName || '').trim().replace(/\s+/g, ' ');
  if (collapsed.length < 3 || collapsed.length > 40) {
    throw new AllianceError(400, 'INVALID_NAME', 'Alliance name must be between 3 and 40 characters.');
  }
  return {
    display: collapsed,
    normalized: collapsed.toLowerCase(),
  };
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

async function getActiveCanvasRow(conn?: PoolConnection): Promise<CanvasIdRow> {
  const executor = conn || appPool;
  const [rows] = await executor.execute<CanvasIdRow[]>(
    `SELECT id, uuid, name
     FROM canvases
     WHERE status = 'active'
     LIMIT 1`
  );
  if (rows.length === 0) {
    throw new AllianceError(404, 'NO_ACTIVE_CANVAS', 'No active canvas is configured.');
  }
  return rows[0];
}

async function fetchUserMap(userIds: number[]): Promise<Map<number, CentralUserRow>> {
  const uniqueIds = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  const map = new Map<number, CentralUserRow>();
  if (uniqueIds.length === 0) {
    return map;
  }
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const [rows] = await centralPool.execute<CentralUserRow[]>(
    `SELECT id, username, avatar_url
     FROM users
     WHERE id IN (${placeholders})`,
    uniqueIds
  );
  for (const row of rows) {
    map.set(Number(row.id), row);
  }
  return map;
}

function mapAllianceRow(
  row: AllianceRow,
  userMap: Map<number, CentralUserRow>,
  myMembershipMap: Map<number, AllianceRole>,
  myBanSet: Set<number>
): AllianceSummary {
  const leaderUser = userMap.get(Number(row.leader_user_id));
  const hqX = row.hq_x !== null && row.hq_x !== undefined ? Number(row.hq_x) : null;
  const hqY = row.hq_y !== null && row.hq_y !== undefined ? Number(row.hq_y) : null;
  return {
    avatarUrl: row.avatar_url || null,
    bannerUrl: row.banner_url || null,
    canvasId: Number(row.canvas_id),
    createdAt: String(row.created_at),
    hqHeight: Number(row.hq_height),
    hqPlaced: hqX !== null && hqY !== null,
    hqSetAt: row.hq_set_at ? String(row.hq_set_at) : null,
    hqWidth: Number(row.hq_width),
    hqX,
    hqY,
    id: Number(row.id),
    isBanned: myBanSet.has(Number(row.id)),
    leaderUserId: Number(row.leader_user_id),
    leaderUsername: leaderUser ? leaderUser.username : `User #${row.leader_user_id}`,
    maxMembers: Number(row.max_members),
    memberCount: Number(row.member_count),
    myRole: myMembershipMap.get(Number(row.id)) || null,
    name: row.name,
    totalPixelsPlaced: Number(row.total_pixels_placed || 0),
    uuid: row.uuid,
  };
}

async function getUserViewerContext(
  canvasId: number,
  viewerUserId: number | null
): Promise<{
  myBanSet: Set<number>;
  myMembershipMap: Map<number, AllianceRole>;
}> {
  const myMembershipMap = new Map<number, AllianceRole>();
  const myBanSet = new Set<number>();
  if (!viewerUserId) {
    return { myBanSet, myMembershipMap };
  }

  const [memberRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT alliance_id, role
     FROM alliance_members
     WHERE canvas_id = ? AND user_id = ?`,
    [canvasId, viewerUserId]
  );
  for (const row of memberRows) {
    myMembershipMap.set(Number(row.alliance_id), row.role as AllianceRole);
  }

  const [banRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT alliance_id
     FROM alliance_bans
     WHERE canvas_id = ? AND user_id = ?`,
    [canvasId, viewerUserId]
  );
  for (const row of banRows) {
    myBanSet.add(Number(row.alliance_id));
  }

  return { myBanSet, myMembershipMap };
}

async function listAlliances(
  viewerUserId: number | null,
  options: {
    limit?: number;
    page?: number;
    search?: string;
    sort?: AllianceSort;
  }
): Promise<PaginatedAlliances> {
  const canvas = await getActiveCanvasRow();
  const limit = Math.max(1, Math.min(50, Math.trunc(Number(options.limit) || 20)));
  const page = Math.max(1, Math.trunc(Number(options.page) || 1));
  const search = String(options.search || '').trim().toLowerCase();
  const sort: AllianceSort =
    options.sort === 'members' || options.sort === 'newest' ? options.sort : 'pixels';

  const whereClauses = ['canvas_id = ?'];
  const params: Array<string | number> = [canvas.id];
  if (search.length > 0) {
    whereClauses.push('name_normalized LIKE ?');
    params.push(`%${search}%`);
  }
  const whereSql = whereClauses.join(' AND ');

  const [countRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM alliances WHERE ${whereSql}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * limit;

  let orderSql = 'total_pixels_placed DESC, member_count DESC, id ASC';
  if (sort === 'members') {
    orderSql = 'member_count DESC, total_pixels_placed DESC, id ASC';
  } else if (sort === 'newest') {
    orderSql = 'created_at DESC, id DESC';
  }

  const [rows] = await appPool.execute<AllianceRow[]>(
    `SELECT id, uuid, canvas_id, name, avatar_url, avatar_s3_key, banner_url, banner_s3_key, leader_user_id,
            hq_x, hq_y, hq_width, hq_height,
            DATE_FORMAT(hq_set_at, '%Y-%m-%dT%H:%i:%sZ') AS hq_set_at,
            max_members, member_count, total_pixels_placed,
            DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at
     FROM alliances
     WHERE ${whereSql}
     ORDER BY ${orderSql}
     LIMIT ${limit} OFFSET ${offset}`,
    params
  );

  const leaderIds = rows.map((r) => Number(r.leader_user_id));
  const [userMap, viewerCtx] = await Promise.all([
    fetchUserMap(leaderIds),
    getUserViewerContext(canvas.id, viewerUserId),
  ]);

  return {
    alliances: rows.map((r) =>
      mapAllianceRow(r, userMap, viewerCtx.myMembershipMap, viewerCtx.myBanSet)
    ),
    canvasId: canvas.id,
    limit,
    page: safePage,
    total,
    totalPages,
  };
}

async function listCanvasHqs(): Promise<{ canvasId: number; hqs: AllianceHqItem[] }> {
  const canvas = await getActiveCanvasRow();
  const [rows] = await appPool.execute<AllianceRow[]>(
    `SELECT uuid, name, hq_x, hq_y, hq_width, hq_height
     FROM alliances
     WHERE canvas_id = ? AND hq_x IS NOT NULL AND hq_y IS NOT NULL
     ORDER BY id ASC`,
    [canvas.id]
  );

  return {
    canvasId: canvas.id,
    hqs: rows.map((row) => ({
      allianceUuid: row.uuid,
      hqHeight: Number(row.hq_height),
      hqWidth: Number(row.hq_width),
      hqX: Number(row.hq_x),
      hqY: Number(row.hq_y),
      name: row.name,
    })),
  };
}

async function getMyAlliance(userId: number): Promise<MyAllianceState> {
  const canvas = await getActiveCanvasRow();
  const [memberRows] = await appPool.execute<AllianceMemberRow[]>(
    `SELECT id, alliance_id, canvas_id, user_id, role, pixels_placed_count,
            DATE_FORMAT(joined_at, '%Y-%m-%dT%H:%i:%sZ') AS joined_at
     FROM alliance_members
     WHERE canvas_id = ? AND user_id = ?
     LIMIT 1`,
    [canvas.id, userId]
  );

  if (memberRows.length === 0) {
    return {
      alliance: null,
      canvasId: canvas.id,
      membership: null,
    };
  }

  const membershipRow = memberRows[0];
  const [allianceRows] = await appPool.execute<AllianceRow[]>(
    `SELECT id, uuid, canvas_id, name, avatar_url, avatar_s3_key, banner_url, banner_s3_key, leader_user_id,
            hq_x, hq_y, hq_width, hq_height,
            DATE_FORMAT(hq_set_at, '%Y-%m-%dT%H:%i:%sZ') AS hq_set_at,
            max_members, member_count, total_pixels_placed,
            DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at
     FROM alliances
     WHERE id = ? AND canvas_id = ?
     LIMIT 1`,
    [membershipRow.alliance_id, canvas.id]
  );

  if (allianceRows.length === 0) {
    return {
      alliance: null,
      canvasId: canvas.id,
      membership: null,
    };
  }

  const allianceRow = allianceRows[0];
  const userMap = await fetchUserMap([Number(allianceRow.leader_user_id)]);
  const myMembershipMap = new Map<number, AllianceRole>([
    [Number(allianceRow.id), membershipRow.role],
  ]);

  return {
    alliance: mapAllianceRow(allianceRow, userMap, myMembershipMap, new Set<number>()),
    canvasId: canvas.id,
    membership: {
      joinedAt: String(membershipRow.joined_at),
      pixelsPlacedCount: Number(membershipRow.pixels_placed_count || 0),
      role: membershipRow.role,
      userId: Number(membershipRow.user_id),
    },
  };
}

async function getAllianceByUuidOrThrow(
  canvasId: number,
  allianceUuid: string,
  conn?: PoolConnection
): Promise<AllianceRow> {
  const executor = conn || appPool;
  const [rows] = await executor.execute<AllianceRow[]>(
    `SELECT id, uuid, canvas_id, name, avatar_url, avatar_s3_key, banner_url, banner_s3_key, leader_user_id,
            hq_x, hq_y, hq_width, hq_height,
            DATE_FORMAT(hq_set_at, '%Y-%m-%dT%H:%i:%sZ') AS hq_set_at,
            max_members, member_count, total_pixels_placed,
            DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at
     FROM alliances
     WHERE uuid = ? AND canvas_id = ?
     LIMIT 1${conn ? ' FOR UPDATE' : ''}`,
    [allianceUuid, canvasId]
  );
  if (rows.length === 0) {
    throw new AllianceError(404, 'ALLIANCE_NOT_FOUND', 'Alliance not found on the active canvas.');
  }
  return rows[0];
}

async function getAllianceDetail(
  allianceUuid: string,
  viewerUserId: number | null
): Promise<AllianceSummary> {
  const canvas = await getActiveCanvasRow();
  const row = await getAllianceByUuidOrThrow(canvas.id, allianceUuid);
  const [userMap, viewerCtx] = await Promise.all([
    fetchUserMap([Number(row.leader_user_id)]),
    getUserViewerContext(canvas.id, viewerUserId),
  ]);
  return mapAllianceRow(row, userMap, viewerCtx.myMembershipMap, viewerCtx.myBanSet);
}

async function listAllianceMembers(
  allianceUuid: string,
  options: {
    limit?: number;
    page?: number;
    search?: string;
  }
): Promise<PaginatedMembers> {
  const canvas = await getActiveCanvasRow();
  const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid);
  const limit = Math.max(1, Math.min(50, Math.trunc(Number(options.limit) || 20)));
  const page = Math.max(1, Math.trunc(Number(options.page) || 1));
  const search = String(options.search || '').trim().toLowerCase();

  const [allMemberRows] = await appPool.execute<AllianceMemberRow[]>(
    `SELECT id, alliance_id, canvas_id, user_id, role, pixels_placed_count,
            DATE_FORMAT(joined_at, '%Y-%m-%dT%H:%i:%sZ') AS joined_at
     FROM alliance_members
     WHERE alliance_id = ? AND canvas_id = ?
     ORDER BY FIELD(role, 'leader', 'admin', 'moderator', 'member') ASC,
              pixels_placed_count DESC,
              joined_at ASC,
              user_id ASC`,
    [alliance.id, canvas.id]
  );

  const userMap = await fetchUserMap(allMemberRows.map((m) => Number(m.user_id)));
  const enriched: AllianceMemberItem[] = allMemberRows.map((m) => {
    const u = userMap.get(Number(m.user_id));
    return {
      avatarUrl: u ? u.avatar_url : null,
      joinedAt: String(m.joined_at),
      pixelsPlacedCount: Number(m.pixels_placed_count || 0),
      role: m.role,
      userId: Number(m.user_id),
      username: u ? u.username : `User #${m.user_id}`,
    };
  });

  const filtered =
    search.length > 0
      ? enriched.filter((item) => item.username.toLowerCase().includes(search))
      : enriched;

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * limit;

  return {
    limit,
    members: filtered.slice(offset, offset + limit),
    page: safePage,
    total,
    totalPages,
  };
}

async function listAllianceBans(
  allianceUuid: string,
  actorUserId: number
): Promise<AllianceBanItem[]> {
  const canvas = await getActiveCanvasRow();
  const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid);

  const [actorRows] = await appPool.execute<AllianceMemberRow[]>(
    `SELECT role FROM alliance_members WHERE alliance_id = ? AND user_id = ? LIMIT 1`,
    [alliance.id, actorUserId]
  );
  if (actorRows.length === 0 || ROLE_RANK[actorRows[0].role] < ROLE_RANK.moderator) {
    throw new AllianceError(403, 'FORBIDDEN', 'Only alliance staff can view banned users.');
  }

  const [banRows] = await appPool.execute<AllianceBanRow[]>(
    `SELECT id, alliance_id, canvas_id, user_id, banned_by_user_id, reason,
            DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at
     FROM alliance_bans
     WHERE alliance_id = ? AND canvas_id = ?
     ORDER BY created_at DESC, id DESC`,
    [alliance.id, canvas.id]
  );

  const userIds: number[] = [];
  for (const b of banRows) {
    userIds.push(Number(b.user_id), Number(b.banned_by_user_id));
  }
  const userMap = await fetchUserMap(userIds);

  return banRows.map((b) => {
    const bannedUser = userMap.get(Number(b.user_id));
    const actorUser = userMap.get(Number(b.banned_by_user_id));
    return {
      avatarUrl: bannedUser ? bannedUser.avatar_url : null,
      bannedByUserId: Number(b.banned_by_user_id),
      bannedByUsername: actorUser ? actorUser.username : `User #${b.banned_by_user_id}`,
      createdAt: String(b.created_at),
      reason: b.reason,
      userId: Number(b.user_id),
      username: bannedUser ? bannedUser.username : `User #${b.user_id}`,
    };
  });
}

async function deductUserCoinsInTx(
  conn: PoolConnection,
  userId: number,
  cost: number,
  reason: string,
  packageId: string | null
): Promise<number> {
  await conn.execute(
    'INSERT IGNORE INTO user_app_profiles (user_id) VALUES (?)',
    [userId]
  );
  const [profileRows] = await conn.execute<RowDataPacket[]>(
    'SELECT coins_balance FROM user_app_profiles WHERE user_id = ? LIMIT 1 FOR UPDATE',
    [userId]
  );
  const currentCoins = Number(profileRows[0]?.coins_balance || 0);
  if (currentCoins < cost) {
    throw new AllianceError(
      402,
      'INSUFFICIENT_COINS',
      `You need ${cost} coins to complete this action.`
    );
  }
  const nextCoins = currentCoins - cost;
  await conn.execute(
    'UPDATE user_app_profiles SET coins_balance = ? WHERE user_id = ?',
    [nextCoins, userId]
  );
  await conn.execute(
    `INSERT INTO coin_transactions (
      user_id, delta, balance_after, reason, package_id, stripe_payment_intent_id
    ) VALUES (?, ?, ?, ?, ?, NULL)`,
    [userId, -cost, nextCoins, reason, packageId]
  );
  return nextCoins;
}

async function createAlliance(
  userId: number,
  rawName: string
): Promise<{ alliance: AllianceSummary; coinsBalance: number }> {
  const { display, normalized } = normalizeAllianceName(rawName);
  const conn = await appPool.getConnection();
  let createdUuid = '';
  let canvasId = 0;
  let nextCoins = 0;

  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);
    canvasId = canvas.id;

    const [existingMember] = await conn.execute<RowDataPacket[]>(
      `SELECT alliance_id
       FROM alliance_members
       WHERE canvas_id = ? AND user_id = ?
       LIMIT 1
       FOR UPDATE`,
      [canvasId, userId]
    );
    if (existingMember.length > 0) {
      throw new AllianceError(
        409,
        'ALREADY_IN_ALLIANCE',
        'You already belong to an alliance on the active canvas.'
      );
    }

    const [existingName] = await conn.execute<RowDataPacket[]>(
      `SELECT id
       FROM alliances
       WHERE canvas_id = ? AND name_normalized = ?
       LIMIT 1
       FOR UPDATE`,
      [canvasId, normalized]
    );
    if (existingName.length > 0) {
      throw new AllianceError(409, 'ALLIANCE_NAME_TAKEN', 'An alliance with that name already exists.');
    }

    createdUuid = crypto.randomUUID();
    nextCoins = await deductUserCoinsInTx(
      conn,
      userId,
      COIN_ACTION_COSTS.createAlliance,
      'alliance_create',
      createdUuid
    );

    const [insertRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO alliances (
        uuid, canvas_id, name, name_normalized, leader_user_id,
        hq_width, hq_height, max_members, member_count, total_pixels_placed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
      [createdUuid, canvasId, display, normalized, userId, HQ_WIDTH, HQ_HEIGHT, MAX_ALLIANCE_MEMBERS]
    );

    const allianceId = Number(insertRes.insertId);
    await conn.execute(
      `INSERT INTO alliance_members (alliance_id, canvas_id, user_id, role, pixels_placed_count)
       VALUES (?, ?, ?, 'leader', 0)`,
      [allianceId, canvasId, userId]
    );

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    if (error instanceof AllianceError) {
      throw error;
    }
    const errAny = error as any;
    if (errAny && errAny.code === 'ER_DUP_ENTRY') {
      throw new AllianceError(
        409,
        'ALLIANCE_CONFLICT',
        'Alliance name is taken or you are already in an alliance.'
      );
    }
    throw error;
  } finally {
    conn.release();
  }

  await invalidateUserCache(userId);
  const alliance = await getAllianceDetail(createdUuid, userId);
  return { alliance, coinsBalance: nextCoins };
}

async function renameAlliance(
  allianceUuid: string,
  actorUserId: number,
  rawName: string
): Promise<{ alliance: AllianceSummary; coinsBalance: number }> {
  const { display, normalized } = normalizeAllianceName(rawName);
  const conn = await appPool.getConnection();
  let nextCoins = 0;

  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);
    const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);

    if (Number(alliance.leader_user_id) !== actorUserId) {
      throw new AllianceError(403, 'FORBIDDEN', 'Only the alliance leader can rename the alliance.');
    }

    if (alliance.name.trim().replace(/\s+/g, ' ').toLowerCase() === normalized) {
      throw new AllianceError(400, 'SAME_NAME', 'Enter a different alliance name.');
    }

    const [conflictRows] = await conn.execute<RowDataPacket[]>(
      `SELECT id
       FROM alliances
       WHERE canvas_id = ? AND name_normalized = ? AND id <> ?
       LIMIT 1
       FOR UPDATE`,
      [canvas.id, normalized, alliance.id]
    );
    if (conflictRows.length > 0) {
      throw new AllianceError(409, 'ALLIANCE_NAME_TAKEN', 'An alliance with that name already exists.');
    }

    nextCoins = await deductUserCoinsInTx(
      conn,
      actorUserId,
      COIN_ACTION_COSTS.renameAlliance,
      'alliance_rename',
      allianceUuid
    );

    await conn.execute(
      `UPDATE alliances SET name = ?, name_normalized = ? WHERE id = ?`,
      [display, normalized, alliance.id]
    );

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    if (error instanceof AllianceError) {
      throw error;
    }
    const errAny = error as any;
    if (errAny && errAny.code === 'ER_DUP_ENTRY') {
      throw new AllianceError(409, 'ALLIANCE_NAME_TAKEN', 'An alliance with that name already exists.');
    }
    throw error;
  } finally {
    conn.release();
  }

  await invalidateUserCache(actorUserId);
  const updated = await getAllianceDetail(allianceUuid, actorUserId);
  return { alliance: updated, coinsBalance: nextCoins };
}

async function setAllianceHq(
  allianceUuid: string,
  userId: number,
  rawHqX: unknown,
  rawHqY: unknown
): Promise<AllianceSummary> {
  const hqX = Number(rawHqX);
  const hqY = Number(rawHqY);
  if (
    !Number.isInteger(hqX) ||
    !Number.isInteger(hqY) ||
    hqX < MIN_CANVAS_COORD ||
    hqY < MIN_CANVAS_COORD ||
    hqX + HQ_WIDTH > MAX_CANVAS_COORD ||
    hqY + HQ_HEIGHT > MAX_CANVAS_COORD
  ) {
    throw new AllianceError(
      400,
      'INVALID_HQ_COORDS',
      'Headquarters coordinates must be valid integers within canvas bounds.'
    );
  }

  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);

    await conn.execute<RowDataPacket[]>(
      `SELECT id FROM canvases WHERE id = ? FOR UPDATE`,
      [canvas.id]
    );

    const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);
    if (Number(alliance.leader_user_id) !== userId) {
      throw new AllianceError(403, 'FORBIDDEN', 'Only the alliance leader can define the headquarters.');
    }

    if (alliance.hq_x !== null || alliance.hq_y !== null) {
      throw new AllianceError(
        409,
        'HQ_ALREADY_SET',
        'Alliance headquarters has already been placed and cannot be moved.'
      );
    }

    const [placedHqs] = await conn.execute<AllianceRow[]>(
      `SELECT id, name, hq_x, hq_y, hq_width, hq_height
       FROM alliances
       WHERE canvas_id = ? AND id <> ? AND hq_x IS NOT NULL AND hq_y IS NOT NULL
       FOR UPDATE`,
      [canvas.id, alliance.id]
    );

    for (const existing of placedHqs) {
      const ex = Number(existing.hq_x);
      const ey = Number(existing.hq_y);
      const ew = Number(existing.hq_width);
      const eh = Number(existing.hq_height);
      if (rectsOverlap(hqX, hqY, HQ_WIDTH, HQ_HEIGHT, ex, ey, ew, eh)) {
        throw new AllianceError(
          409,
          'HQ_OVERLAP',
          'Headquarters area overlaps with an existing alliance headquarters.'
        );
      }
    }

    await conn.execute(
      `UPDATE alliances
       SET hq_x = ?, hq_y = ?, hq_width = ?, hq_height = ?, hq_set_at = CURRENT_TIMESTAMP
       WHERE id = ? AND hq_x IS NULL`,
      [hqX, hqY, HQ_WIDTH, HQ_HEIGHT, alliance.id]
    );

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }

  return getAllianceDetail(allianceUuid, userId);
}

async function joinAlliance(allianceUuid: string, userId: number): Promise<AllianceSummary> {
  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);
    const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);

    const [banRows] = await conn.execute<RowDataPacket[]>(
      `SELECT id FROM alliance_bans WHERE alliance_id = ? AND user_id = ? LIMIT 1 FOR UPDATE`,
      [alliance.id, userId]
    );
    if (banRows.length > 0) {
      throw new AllianceError(
        403,
        'ALLIANCE_BANNED',
        'You have been banned from this alliance and cannot rejoin.'
      );
    }

    const [existingMember] = await conn.execute<RowDataPacket[]>(
      `SELECT alliance_id
       FROM alliance_members
       WHERE canvas_id = ? AND user_id = ?
       LIMIT 1
       FOR UPDATE`,
      [canvas.id, userId]
    );
    if (existingMember.length > 0) {
      throw new AllianceError(
        409,
        'ALREADY_IN_ALLIANCE',
        'You already belong to an alliance on the active canvas.'
      );
    }

    if (Number(alliance.member_count) >= Number(alliance.max_members)) {
      throw new AllianceError(409, 'ALLIANCE_FULL', 'This alliance has reached the 10,000 member limit.');
    }

    await conn.execute(
      `INSERT INTO alliance_members (alliance_id, canvas_id, user_id, role, pixels_placed_count)
       VALUES (?, ?, ?, 'member', 0)`,
      [alliance.id, canvas.id, userId]
    );

    await conn.execute(
      `UPDATE alliances
       SET member_count = member_count + 1
       WHERE id = ?`,
      [alliance.id]
    );

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }

  return getAllianceDetail(allianceUuid, userId);
}

async function leaveAlliance(allianceUuid: string, userId: number): Promise<void> {
  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);
    const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);

    const [memberRows] = await conn.execute<AllianceMemberRow[]>(
      `SELECT id, role
       FROM alliance_members
       WHERE alliance_id = ? AND user_id = ?
       LIMIT 1
       FOR UPDATE`,
      [alliance.id, userId]
    );
    if (memberRows.length === 0) {
      throw new AllianceError(403, 'NOT_MEMBER', 'You are not a member of this alliance.');
    }

    if (memberRows[0].role === 'leader') {
      throw new AllianceError(
        409,
        'LEADER_CANNOT_LEAVE',
        'The leader must transfer leadership or disband the alliance before leaving.'
      );
    }

    await conn.execute(
      `DELETE FROM alliance_members WHERE id = ?`,
      [memberRows[0].id]
    );

    await conn.execute(
      `UPDATE alliances
       SET member_count = GREATEST(member_count - 1, 0)
       WHERE id = ?`,
      [alliance.id]
    );

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }
}

async function kickMember(
  allianceUuid: string,
  actorUserId: number,
  targetUserId: number,
  reason?: string
): Promise<void> {
  if (actorUserId === targetUserId) {
    throw new AllianceError(400, 'CANNOT_KICK_SELF', 'You cannot kick yourself from the alliance.');
  }

  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);
    const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);

    const [memberRows] = await conn.execute<AllianceMemberRow[]>(
      `SELECT id, user_id, role
       FROM alliance_members
       WHERE alliance_id = ? AND user_id IN (?, ?)
       FOR UPDATE`,
      [alliance.id, actorUserId, targetUserId]
    );

    const actorMember = memberRows.find((r) => Number(r.user_id) === actorUserId);
    const targetMember = memberRows.find((r) => Number(r.user_id) === targetUserId);

    if (!actorMember) {
      throw new AllianceError(403, 'NOT_MEMBER', 'You are not a member of this alliance.');
    }
    if (!targetMember) {
      throw new AllianceError(404, 'TARGET_NOT_MEMBER', 'Target user is not a member of this alliance.');
    }

    const actorRank = ROLE_RANK[actorMember.role];
    const targetRank = ROLE_RANK[targetMember.role];
    if (actorRank < ROLE_RANK.moderator || targetMember.role === 'leader' || actorRank <= targetRank) {
      throw new AllianceError(
        403,
        'CANNOT_KICK_RANK',
        'You do not have permission to kick a member with this role.'
      );
    }

    await conn.execute(`DELETE FROM alliance_members WHERE id = ?`, [targetMember.id]);
    await conn.execute(
      `UPDATE alliances SET member_count = GREATEST(member_count - 1, 0) WHERE id = ?`,
      [alliance.id]
    );

    const trimmedReason = reason ? String(reason).trim().slice(0, 255) || null : null;
    await conn.execute(
      `INSERT INTO alliance_bans (alliance_id, canvas_id, user_id, banned_by_user_id, reason)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         banned_by_user_id = VALUES(banned_by_user_id),
         reason = VALUES(reason),
         created_at = CURRENT_TIMESTAMP`,
      [alliance.id, canvas.id, targetUserId, actorUserId, trimmedReason]
    );

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }
}

async function unbanMember(
  allianceUuid: string,
  actorUserId: number,
  targetUserId: number
): Promise<void> {
  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);
    const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);

    const [actorRows] = await conn.execute<AllianceMemberRow[]>(
      `SELECT role FROM alliance_members WHERE alliance_id = ? AND user_id = ? LIMIT 1 FOR UPDATE`,
      [alliance.id, actorUserId]
    );
    if (actorRows.length === 0 || ROLE_RANK[actorRows[0].role] < ROLE_RANK.admin) {
      throw new AllianceError(403, 'FORBIDDEN', 'Only alliance leaders and admins can unban users.');
    }

    await conn.execute(
      `DELETE FROM alliance_bans WHERE alliance_id = ? AND user_id = ?`,
      [alliance.id, targetUserId]
    );

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }
}

async function updateMemberRole(
  allianceUuid: string,
  actorUserId: number,
  targetUserId: number,
  newRole: unknown
): Promise<void> {
  if (newRole !== 'admin' && newRole !== 'moderator' && newRole !== 'member') {
    throw new AllianceError(400, 'INVALID_ROLE', 'Invalid target role specified.');
  }
  if (actorUserId === targetUserId) {
    throw new AllianceError(400, 'CANNOT_EDIT_SELF', 'You cannot change your own role here.');
  }

  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);
    const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);

    const [memberRows] = await conn.execute<AllianceMemberRow[]>(
      `SELECT id, user_id, role
       FROM alliance_members
       WHERE alliance_id = ? AND user_id IN (?, ?)
       FOR UPDATE`,
      [alliance.id, actorUserId, targetUserId]
    );

    const actorMember = memberRows.find((r) => Number(r.user_id) === actorUserId);
    const targetMember = memberRows.find((r) => Number(r.user_id) === targetUserId);
    if (!actorMember) {
      throw new AllianceError(403, 'NOT_MEMBER', 'You are not a member of this alliance.');
    }
    if (!targetMember) {
      throw new AllianceError(404, 'TARGET_NOT_MEMBER', 'Target user is not a member of this alliance.');
    }
    if (targetMember.role === 'leader') {
      throw new AllianceError(403, 'CANNOT_EDIT_LEADER', 'Cannot modify the alliance leader role directly.');
    }

    const actorRank = ROLE_RANK[actorMember.role];
    const targetRank = ROLE_RANK[targetMember.role];
    const nextRank = ROLE_RANK[newRole];
    if (actorRank < ROLE_RANK.admin || actorRank <= targetRank || actorRank <= nextRank) {
      throw new AllianceError(403, 'FORBIDDEN', 'You do not have permission to assign this role.');
    }

    await conn.execute(
      `UPDATE alliance_members SET role = ? WHERE id = ?`,
      [newRole, targetMember.id]
    );

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }
}

async function transferLeadership(
  allianceUuid: string,
  actorUserId: number,
  targetUserId: number
): Promise<AllianceSummary> {
  if (actorUserId === targetUserId) {
    throw new AllianceError(400, 'INVALID_TARGET', 'You are already the alliance leader.');
  }

  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);
    const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);

    if (Number(alliance.leader_user_id) !== actorUserId) {
      throw new AllianceError(403, 'FORBIDDEN', 'Only the alliance leader can transfer leadership.');
    }

    const [memberRows] = await conn.execute<AllianceMemberRow[]>(
      `SELECT id, user_id, role
       FROM alliance_members
       WHERE alliance_id = ? AND user_id IN (?, ?)
       FOR UPDATE`,
      [alliance.id, actorUserId, targetUserId]
    );
    const actorMember = memberRows.find((r) => Number(r.user_id) === actorUserId);
    const targetMember = memberRows.find((r) => Number(r.user_id) === targetUserId);
    if (!actorMember || !targetMember) {
      throw new AllianceError(404, 'TARGET_NOT_MEMBER', 'Target user must be an alliance member.');
    }

    await conn.execute(`UPDATE alliance_members SET role = 'admin' WHERE id = ?`, [actorMember.id]);
    await conn.execute(`UPDATE alliance_members SET role = 'leader' WHERE id = ?`, [targetMember.id]);
    await conn.execute(`UPDATE alliances SET leader_user_id = ? WHERE id = ?`, [
      targetUserId,
      alliance.id,
    ]);

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }

  return getAllianceDetail(allianceUuid, actorUserId);
}

async function updateAllianceMedia(
  allianceUuid: string,
  actorUserId: number,
  kind: 'avatar' | 'banner',
  fileBuffer: Buffer,
  originalName: string
): Promise<AllianceSummary> {
  const canvas = await getActiveCanvasRow();
  const initialAlliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid);

  const [roleRows] = await appPool.execute<AllianceMemberRow[]>(
    `SELECT id, role
     FROM alliance_members
     WHERE alliance_id = ? AND canvas_id = ? AND user_id = ?
     LIMIT 1`,
    [initialAlliance.id, canvas.id, actorUserId]
  );

  const actorRole = roleRows[0]?.role;
  if (actorRole !== 'leader' && actorRole !== 'admin') {
    throw new AllianceError(
      403,
      'FORBIDDEN',
      'Only the alliance leader or an admin can update alliance media.'
    );
  }

  const upload = await sanitizeAndUploadToS3({
    allowedCategories: ['image'],
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    body: fileBuffer,
    folder: kind === 'avatar' ? 'alliances/avatars' : 'alliances/banners',
    maxSizeBytes: 5 * 1024 * 1024,
    originalName: originalName || `${kind}.png`,
    prefix: `alliance_${initialAlliance.id}_${kind}`,
  });

  let previousKey: string | null = null;
  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();
    const locked = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);
    const [lockedMember] = await conn.execute<AllianceMemberRow[]>(
      `SELECT id, role
       FROM alliance_members
       WHERE alliance_id = ? AND canvas_id = ? AND user_id = ?
       LIMIT 1
       FOR UPDATE`,
      [locked.id, canvas.id, actorUserId]
    );
    const lockedRole = lockedMember[0]?.role;
    if (lockedRole !== 'leader' && lockedRole !== 'admin') {
      throw new AllianceError(
        403,
        'FORBIDDEN',
        'Only the alliance leader or an admin can update alliance media.'
      );
    }

    if (kind === 'avatar') {
      previousKey = locked.avatar_s3_key || null;
      await conn.execute(
        `UPDATE alliances SET avatar_url = ?, avatar_s3_key = ? WHERE id = ?`,
        [upload.url, upload.key, locked.id]
      );
    } else {
      previousKey = locked.banner_s3_key || null;
      await conn.execute(
        `UPDATE alliances SET banner_url = ?, banner_s3_key = ? WHERE id = ?`,
        [upload.url, upload.key, locked.id]
      );
    }

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    void deleteFromS3(upload.key);
    throw error;
  } finally {
    conn.release();
  }

  if (previousKey && previousKey !== upload.key) {
    void deleteFromS3(previousKey);
  }

  return getAllianceDetail(allianceUuid, actorUserId);
}

async function disbandAlliance(allianceUuid: string, actorUserId: number): Promise<void> {
  const conn = await appPool.getConnection();
  let avatarKey: string | null = null;
  let bannerKey: string | null = null;
  try {
    await conn.beginTransaction();
    const canvas = await getActiveCanvasRow(conn);
    const alliance = await getAllianceByUuidOrThrow(canvas.id, allianceUuid, conn);

    if (Number(alliance.leader_user_id) !== actorUserId) {
      throw new AllianceError(403, 'FORBIDDEN', 'Only the alliance leader can disband the alliance.');
    }

    avatarKey = alliance.avatar_s3_key || null;
    bannerKey = alliance.banner_s3_key || null;
    await conn.execute(`DELETE FROM alliances WHERE id = ?`, [alliance.id]);
    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }

  if (avatarKey) {
    void deleteFromS3(avatarKey);
  }
  if (bannerKey) {
    void deleteFromS3(bannerKey);
  }
}

export {
  AllianceError,
  createAlliance,
  disbandAlliance,
  getAllianceDetail,
  getMyAlliance,
  joinAlliance,
  kickMember,
  leaveAlliance,
  listAllianceBans,
  listAllianceMembers,
  listAlliances,
  listCanvasHqs,
  renameAlliance,
  setAllianceHq,
  transferLeadership,
  unbanMember,
  updateAllianceMedia,
  updateMemberRole,
};

export type {
  AllianceBanItem,
  AllianceHqItem,
  AllianceMemberItem,
  AllianceRole,
  AllianceSort,
  AllianceSummary,
  MyAllianceState,
  PaginatedAlliances,
  PaginatedMembers,
};
