import { type ActiveHqShield, getActiveShieldsForCanvas, getUserGadgets } from './coins.service.js';
import { appPool, centralPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import type { RowDataPacket } from 'mysql2';

const MAX_COORD = 1_000_000;

interface CanvasRow extends RowDataPacket {
  id: number;
  is_read_only: number;
  name: string;
  pixel_batch_limit: number;
  pixel_recharge_seconds: number;
  slug: string;
  starts_at: string | null;
  status: string;
  uuid: string;
}

interface PaletteColorRow extends RowDataPacket {
  color_index: number;
  hex_color: string;
  is_enabled: number;
  name: string | null;
  pack_id: string | null;
  sort_order: number;
}

interface ActiveCanvasData {
  id: number;
  isReadOnly: boolean;
  name: string;
  palette: Array<{
    colorIndex: number;
    hexColor: string;
    isEnabled: boolean;
    name: string | null;
    packId: string | null;
    sortOrder: number;
  }>;
  pixelBatchLimit: number;
  pixelRechargeSeconds: number;
  slug: string;
  startsAt: string | null;
  status: string;
  uuid: string;
}

interface PixelRow extends RowDataPacket {
  color_index: number;
  color_name: string | null;
  custom_hex: string | null;
  hex_color: string | null;
  updated_at: string;
  updated_by: number | null;
}

interface AuthorRow extends RowDataPacket {
  avatar_url: string | null;
  id: number;
  username: string;
}

interface AuthorAllianceRow extends RowDataPacket {
  avatar_url: string | null;
  name: string;
  role: string;
  uuid: string;
}

interface PixelInfoResult {
  painted: boolean;
  pixel: {
    alliance: {
      avatarUrl: string | null;
      name: string;
      role: string;
      uuid: string;
    } | null;
    author: {
      avatarUrl: string | null;
      id: number;
      username: string;
    } | null;
    colorIndex: number;
    colorName: string | null;
    hexColor: string;
    updatedAt: string;
    x: number;
    y: number;
  } | null;
}

interface ActiveCanvasBootstrap {
  activeShields: ActiveHqShield[];
  canvas: ActiveCanvasData | null;
  chunkSize: number;
  gadgets: Record<string, number>;
  unlockedItems: string[];
  wsUrl: string;
}

async function getActiveCanvas(userId?: number): Promise<ActiveCanvasBootstrap> {
  const [canvasRows] = await appPool.execute<CanvasRow[]>(
    `SELECT id, uuid, slug, name,
            pixel_batch_limit, pixel_recharge_seconds, status, is_read_only,
            DATE_FORMAT(starts_at, '%Y-%m-%dT%H:%i:%sZ') AS starts_at
     FROM canvases
     WHERE status = 'active'
     LIMIT 1`
  );

  const unlockedPromise =
    userId && userId > 0
      ? appPool.execute<RowDataPacket[]>(
          'SELECT item_id FROM user_unlocked_items WHERE user_id = ? ORDER BY item_id ASC',
          [userId]
        )
      : Promise.resolve([[], []] as [RowDataPacket[], unknown]);

  const gadgetsPromise =
    userId && userId > 0
      ? getUserGadgets(userId)
      : Promise.resolve({} as Record<string, number>);

  const row = canvasRows[0];
  if (!row) {
    const [[unlockedRows], gadgets] = await Promise.all([unlockedPromise, gadgetsPromise]);
    return {
      activeShields: [],
      canvas: null,
      chunkSize: 64,
      gadgets,
      unlockedItems: unlockedRows.map((r) => String(r.item_id)),
      wsUrl: config.wsPublicUrl,
    };
  }

  const [[paletteRows], [unlockedRows], activeShields, gadgets] = await Promise.all([
    appPool.execute<PaletteColorRow[]>(
      `SELECT color_index, hex_color, name, sort_order, is_enabled, pack_id
       FROM canvas_palette_colors
       WHERE canvas_id = ?
       ORDER BY sort_order ASC, color_index ASC`,
      [row.id]
    ),
    unlockedPromise,
    getActiveShieldsForCanvas(Number(row.id)),
    gadgetsPromise,
  ]);

  return {
    activeShields,
    canvas: {
      id: Number(row.id),
      isReadOnly: Boolean(row.is_read_only),
      name: row.name,
      palette: paletteRows.map((color) => ({
        colorIndex: Number(color.color_index),
        hexColor: color.hex_color,
        isEnabled: Boolean(color.is_enabled),
        name: color.name,
        packId: color.pack_id || null,
        sortOrder: Number(color.sort_order),
      })),
      pixelBatchLimit: Number(row.pixel_batch_limit),
      pixelRechargeSeconds: Number(row.pixel_recharge_seconds),
      slug: row.slug,
      startsAt: row.starts_at,
      status: row.status,
      uuid: row.uuid,
    },
    chunkSize: 64,
    gadgets,
    unlockedItems: unlockedRows.map((r) => String(r.item_id)),
    wsUrl: config.wsPublicUrl,
  };
}

async function getPixelInfo(x: number, y: number): Promise<PixelInfoResult> {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    Math.abs(x) > MAX_COORD ||
    Math.abs(y) > MAX_COORD
  ) {
    throw new Error('Coordinates out of range.');
  }

  const [canvasRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT id FROM canvases WHERE status = 'active' LIMIT 1`
  );
  const activeCanvasId = Number(canvasRows[0]?.id ?? 0);
  if (!activeCanvasId) {
    return { painted: false, pixel: null };
  }

  const [pixelRows] = await appPool.execute<PixelRow[]>(
    `SELECT cp.color_index,
            cp.custom_hex,
            cp.updated_by,
            DATE_FORMAT(cp.updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at,
            cpc.hex_color,
            cpc.name AS color_name
     FROM canvas_pixels cp
     LEFT JOIN canvas_palette_colors cpc
       ON cpc.canvas_id = cp.canvas_id AND cpc.color_index = cp.color_index
     WHERE cp.canvas_id = ? AND cp.x = ? AND cp.y = ?
     LIMIT 1`,
    [activeCanvasId, x, y]
  );

  const pixelRow = pixelRows[0];
  if (!pixelRow) {
    return { painted: false, pixel: null };
  }

  const authorId = pixelRow.updated_by ? Number(pixelRow.updated_by) : 0;
  let author: PixelInfoResult['pixel'] extends infer P
    ? P extends { author: infer A }
      ? A
      : null
    : null = null;
  let alliance: PixelInfoResult['pixel'] extends infer P
    ? P extends { alliance: infer A }
      ? A
      : null
    : null = null;

  if (authorId > 0) {
    const [authorResult, allianceResult] = await Promise.all([
      centralPool.execute<AuthorRow[]>(
        `SELECT id, username, avatar_url
         FROM users
         WHERE id = ?
         LIMIT 1`,
        [authorId]
      ),
      appPool.execute<AuthorAllianceRow[]>(
        `SELECT a.uuid, a.name, a.avatar_url, am.role
         FROM alliance_members am
         INNER JOIN alliances a ON a.id = am.alliance_id
         WHERE am.canvas_id = ? AND am.user_id = ? AND a.canvas_id = ?
         LIMIT 1`,
        [activeCanvasId, authorId, activeCanvasId]
      ),
    ]);

    const authorRow = authorResult[0][0];
    if (authorRow) {
      author = {
        avatarUrl: authorRow.avatar_url || null,
        id: Number(authorRow.id),
        username: authorRow.username,
      };
    }

    const allianceRow = allianceResult[0][0];
    if (allianceRow) {
      alliance = {
        avatarUrl: allianceRow.avatar_url || null,
        name: allianceRow.name,
        role: allianceRow.role,
        uuid: allianceRow.uuid,
      };
    }
  }

  return {
    painted: true,
    pixel: {
      alliance,
      author,
      colorIndex: Number(pixelRow.color_index),
      colorName: pixelRow.custom_hex ? null : (pixelRow.color_name || null),
      hexColor: pixelRow.custom_hex || pixelRow.hex_color || '#000000',
      updatedAt: pixelRow.updated_at,
      x,
      y,
    },
  };
}

export {
  getActiveCanvas,
  getPixelInfo,
};

export type {
  ActiveCanvasBootstrap,
  ActiveCanvasData,
  PixelInfoResult,
};
