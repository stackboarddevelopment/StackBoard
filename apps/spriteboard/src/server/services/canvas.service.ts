import { appPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import type { RowDataPacket } from 'mysql2';

interface CanvasRow extends RowDataPacket {
  ends_at: string | null;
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
  sort_order: number;
}

interface ActiveCanvasData {
  endsAt: string | null;
  id: number;
  isReadOnly: boolean;
  name: string;
  palette: Array<{
    colorIndex: number;
    hexColor: string;
    isEnabled: boolean;
    name: string | null;
    sortOrder: number;
  }>;
  pixelBatchLimit: number;
  pixelRechargeSeconds: number;
  slug: string;
  startsAt: string | null;
  status: string;
  uuid: string;
}

interface ActiveCanvasBootstrap {
  canvas: ActiveCanvasData | null;
  chunkSize: number;
  wsUrl: string;
}

async function getActiveCanvas(): Promise<ActiveCanvasBootstrap> {
  const [canvasRows] = await appPool.execute<CanvasRow[]>(
    `SELECT id, uuid, slug, name,
            pixel_batch_limit, pixel_recharge_seconds, status, is_read_only,
            DATE_FORMAT(starts_at, '%Y-%m-%dT%H:%i:%sZ') AS starts_at,
            DATE_FORMAT(ends_at, '%Y-%m-%dT%H:%i:%sZ') AS ends_at
     FROM canvases
     WHERE status = 'active'
     LIMIT 1`
  );

  const row = canvasRows[0];
  if (!row) {
    return {
      canvas: null,
      chunkSize: 64,
      wsUrl: config.wsPublicUrl,
    };
  }

  const [paletteRows] = await appPool.execute<PaletteColorRow[]>(
    `SELECT color_index, hex_color, name, sort_order, is_enabled
     FROM canvas_palette_colors
     WHERE canvas_id = ?
     ORDER BY sort_order ASC, color_index ASC`,
    [row.id]
  );

  return {
    canvas: {
      endsAt: row.ends_at,
      id: Number(row.id),
      isReadOnly: Boolean(row.is_read_only),
      name: row.name,
      palette: paletteRows.map((color) => ({
        colorIndex: Number(color.color_index),
        hexColor: color.hex_color,
        isEnabled: Boolean(color.is_enabled),
        name: color.name,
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
    wsUrl: config.wsPublicUrl,
  };
}

export {
  getActiveCanvas
};

export type {
  ActiveCanvasBootstrap,
  ActiveCanvasData
};
