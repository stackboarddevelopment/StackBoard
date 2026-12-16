import { acquireDistributedLock, getCanvasTemplatePixelColor, getSharedStripeClient, releaseDistributedLock } from '@boardstack/shared/server';
import { appPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import { createAutoSnapshotForCompletedCanvas } from './snapshot.service.js';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import type Stripe from 'stripe';

const DEFAULT_PIXEL_COLOR = '#ef4444';
const DEFAULT_PIXEL_PRICE_CENTS = 100;
const MIN_PIXEL_PRICE_CENTS = 50;
const SPRITEBOARD_EVENTS_CHANNEL = 'spriteboard:events';

class PixelServiceError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface ActiveCanvasRow extends RowDataPacket {
  completed_at: string | null;
  created_at: string;
  height: number;
  id: number;
  is_active: number;
  is_completed: number;
  latest_snapshot_uuid: string | null;
  name: string;
  pixel_price_cents: number;
  template_image: string | null;
  updated_at: string;
  uuid: string;
  width: number;
}

interface ActiveCanvasPayload {
  completed_at: string | null;
  created_at: string;
  height: number;
  id: number;
  is_active: boolean;
  is_completed: boolean;
  latest_snapshot_uuid: string | null;
  name: string;
  pixel_price_cents: number;
  template_image: string | null;
  updated_at: string;
  uuid: string;
  width: number;
}

interface CanvasLockRow extends RowDataPacket {
  height: number;
  id: number;
  is_completed: number;
  width: number;
}

interface CountRow extends RowDataPacket {
  total: number;
}

interface PaintedPixelRow extends RowDataPacket {
  author_name: string | null;
  canvas_id: number;
  color: string;
  country: string;
  created_at: string;
  id: number;
  is_anonymous: number;
  message: string;
  title: string;
  x: number;
  y: number;
}

interface PaintedPixelPayload {
  author_name: string | null;
  canvas_id: number;
  color: string;
  country: string;
  created_at: string;
  id: number;
  is_anonymous: boolean;
  message: string;
  title: string;
  x: number;
  y: number;
}

interface PixelOrderRow extends RowDataPacket {
  author_name: string | null;
  canvas_id: number;
  color: string;
  country: string;
  currency: string;
  id: number;
  is_anonymous: number;
  message: string;
  price_cents: number;
  status: 'completed' | 'failed' | 'pending' | 'refunded';
  stripe_payment_intent_id: string;
  title: string;
  user_id: number | null;
  x: number;
  y: number;
}

function serializeActiveCanvas(row: ActiveCanvasRow): ActiveCanvasPayload {
  return {
    completed_at: row.completed_at ?? null,
    created_at: row.created_at,
    height: Number(row.height),
    id: Number(row.id),
    is_active: Boolean(row.is_active),
    is_completed: Boolean(row.is_completed),
    latest_snapshot_uuid: row.latest_snapshot_uuid ? String(row.latest_snapshot_uuid) : null,
    name: String(row.name),
    pixel_price_cents: Number(row.pixel_price_cents ?? DEFAULT_PIXEL_PRICE_CENTS),
    template_image: row.template_image ? String(row.template_image) : null,
    updated_at: row.updated_at,
    uuid: String(row.uuid),
    width: Number(row.width),
  };
}

function serializePaintedPixel(row: PaintedPixelRow): PaintedPixelPayload {
  const isAnonymous = Boolean(row.is_anonymous);
  return {
    author_name: isAnonymous ? null : (row.author_name ? String(row.author_name) : null),
    canvas_id: Number(row.canvas_id),
    color: String(row.color || DEFAULT_PIXEL_COLOR),
    country: String(row.country),
    created_at: row.created_at,
    id: Number(row.id),
    is_anonymous: isAnonymous,
    message: String(row.message),
    title: String(row.title),
    x: Number(row.x),
    y: Number(row.y),
  };
}

function getStripeClient(): Stripe {
  if (!config.stripe.secretKey) {
    throw new PixelServiceError(503, 'STRIPE_NOT_CONFIGURED', 'Payment gateway is not configured.');
  }
  return getSharedStripeClient(config.stripe.secretKey);
}

async function publishPixelPaintedEvent(pixel: PaintedPixelPayload): Promise<void> {
  try {
    const redis = getRedisClient();
    const payload = JSON.stringify({
      canvasId: pixel.canvas_id,
      event: 'pixel:painted',
      pixel,
      timestamp: Date.now(),
    });
    await redis.publish(SPRITEBOARD_EVENTS_CHANNEL, payload);
  } catch (err) {
    logger.app.warn('[Pixel] Failed to publish Redis pixel painted event:', err);
  }
}

async function getActiveCanvas(): Promise<ActiveCanvasPayload | null> {
  const [rows] = await appPool.execute<ActiveCanvasRow[]>(
    'SELECT id, uuid, name, width, height, pixel_price_cents, template_image, is_active, is_completed, completed_at, latest_snapshot_uuid, created_at, updated_at FROM canvases WHERE is_active = TRUE LIMIT 1'
  );
  return rows[0] ? serializeActiveCanvas(rows[0]) : null;
}

async function listCanvasPixels(canvasId: number): Promise<PaintedPixelPayload[]> {
  const [rows] = await appPool.execute<PaintedPixelRow[]>(
    `SELECT id, canvas_id, x, y, color, title, message, country, is_anonymous, author_name, created_at
     FROM canvas_pixels
     WHERE canvas_id = ?
     ORDER BY id ASC`,
    [canvasId]
  );
  return rows.map(serializePaintedPixel);
}

function validatePixelSubmission(input: {
  authorName?: unknown;
  country: unknown;
  isAnonymous?: unknown;
  message: unknown;
  title: unknown;
}): {
  authorName: string | null;
  country: string;
  isAnonymous: boolean;
  message: string;
  title: string;
} {
  const title = String(input.title ?? '').trim();
  if (title.length < 1 || title.length > 120) {
    throw new PixelServiceError(400, 'INVALID_TITLE', 'Title must be between 1 and 120 characters.');
  }

  const message = String(input.message ?? '').trim();
  if (message.length < 1 || message.length > 500) {
    throw new PixelServiceError(400, 'INVALID_MESSAGE', 'Secret message must be between 1 and 500 characters.');
  }

  const country = String(input.country ?? '').trim();
  if (country.length < 2 || country.length > 80) {
    throw new PixelServiceError(400, 'INVALID_COUNTRY', 'Country must be between 2 and 80 characters.');
  }

  const isAnonymous = Boolean(input.isAnonymous);
  const rawAuthor = String(input.authorName ?? '').trim();
  if (!isAnonymous && (rawAuthor.length < 1 || rawAuthor.length > 80)) {
    throw new PixelServiceError(400, 'INVALID_AUTHOR_NAME', 'Author name is required when not posting anonymously.');
  }

  return {
    authorName: isAnonymous ? null : rawAuthor,
    country,
    isAnonymous,
    message,
    title,
  };
}

async function createPixelPaymentIntent(params: {
  authorName?: unknown;
  canvasId?: unknown;
  country: unknown;
  isAnonymous?: unknown;
  message: unknown;
  title: unknown;
  userEmail?: string | null;
  userId?: number | null;
  x: unknown;
  y: unknown;
}): Promise<{
  canvasId: number;
  clientSecret: string;
  currency: string;
  paymentIntentId: string;
  priceCents: number;
  publishableKey: string;
  x: number;
  y: number;
}> {
  const activeCanvas = await getActiveCanvas();
  if (!activeCanvas) {
    throw new PixelServiceError(404, 'NO_ACTIVE_CANVAS', 'There is no active canvas right now.');
  }
  if (activeCanvas.is_completed) {
    throw new PixelServiceError(409, 'CANVAS_COMPLETED', 'This canvas is completed and is now in read-only mode.');
  }

  if (params.canvasId !== undefined && params.canvasId !== null && Number(params.canvasId) !== activeCanvas.id) {
    throw new PixelServiceError(409, 'CANVAS_CHANGED', 'The active canvas has changed. Please reload and select a pixel again.');
  }

  const x = Number(params.x);
  const y = Number(params.y);
  if (!Number.isInteger(x) || x < 0 || x >= activeCanvas.width) {
    throw new PixelServiceError(400, 'INVALID_PIXEL_X', 'Pixel X coordinate is out of bounds.');
  }
  if (!Number.isInteger(y) || y < 0 || y >= activeCanvas.height) {
    throw new PixelServiceError(400, 'INVALID_PIXEL_Y', 'Pixel Y coordinate is out of bounds.');
  }

  const validated = validatePixelSubmission({
    authorName: params.authorName,
    country: params.country,
    isAnonymous: params.isAnonymous,
    message: params.message,
    title: params.title,
  });

  const [existingRows] = await appPool.execute<RowDataPacket[]>(
    'SELECT id FROM canvas_pixels WHERE canvas_id = ? AND x = ? AND y = ? LIMIT 1',
    [activeCanvas.id, x, y]
  );
  if (existingRows.length > 0) {
    throw new PixelServiceError(409, 'PIXEL_ALREADY_TAKEN', 'This pixel has already been claimed.');
  }

  const priceCents = Math.max(MIN_PIXEL_PRICE_CENTS, Number(activeCanvas.pixel_price_cents || DEFAULT_PIXEL_PRICE_CENTS));
  const pixelColor = await getCanvasTemplatePixelColor(activeCanvas.template_image, x, y, DEFAULT_PIXEL_COLOR);
  const stripe = getStripeClient();

  const intent = await stripe.paymentIntents.create({
    amount: priceCents,
    automatic_payment_methods: {
      enabled: true,
    },
    currency: 'usd',
    description: `SpriteBoard Pixel (${x}, ${y}) - ${activeCanvas.name}`,
    metadata: {
      appCode: 'spriteboard',
      canvasId: String(activeCanvas.id),
      purchaseType: 'pixel',
      x: String(x),
      y: String(y),
    },
    receipt_email: params.userEmail || undefined,
  });

  if (!intent.client_secret) {
    throw new PixelServiceError(500, 'PAYMENT_INTENT_FAILED', 'Failed to initialize Stripe payment intent.');
  }

  await appPool.execute(
    `INSERT INTO pixel_orders (
      canvas_id, x, y, color, title, message, country, is_anonymous, author_name, user_id, price_cents, currency, stripe_payment_intent_id, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', ?, 'pending')`,
    [
      activeCanvas.id,
      x,
      y,
      pixelColor,
      validated.title,
      validated.message,
      validated.country,
      validated.isAnonymous ? 1 : 0,
      validated.authorName,
      params.userId ?? null,
      priceCents,
      intent.id,
    ]
  );

  return {
    canvasId: activeCanvas.id,
    clientSecret: intent.client_secret,
    currency: 'USD',
    paymentIntentId: intent.id,
    priceCents,
    publishableKey: config.stripe.publishableKey,
    x,
    y,
  };
}

async function fulfillPixelPaymentIntent(intent: Stripe.PaymentIntent): Promise<PaintedPixelPayload> {
  if (intent.status !== 'succeeded') {
    throw new PixelServiceError(402, 'PAYMENT_NOT_SUCCEEDED', 'Payment has not succeeded yet.');
  }
  if (intent.metadata?.purchaseType !== 'pixel') {
    throw new PixelServiceError(400, 'INVALID_PAYMENT_INTENT', 'Payment intent is not for a pixel purchase.');
  }

  const lockKey = `lock:spriteboard:pixel:${intent.metadata.canvasId || '0'}:${intent.metadata.x || '0'}:${intent.metadata.y || '0'}`;
  let redis: ReturnType<typeof getRedisClient> | null = null;
  let lockToken: string | null = null;
  try {
    redis = getRedisClient();
    lockToken = await acquireDistributedLock(redis as any, lockKey, 15);
  } catch {}

  let didReachCompletion = false;
  let shouldPublish = false;
  let resultPixel: PaintedPixelPayload | null = null;

  try {
    const conn = await appPool.getConnection();
    try {
      await conn.beginTransaction();

      const [orderRows] = await conn.execute<PixelOrderRow[]>(
        `SELECT id, canvas_id, x, y, color, title, message, country, is_anonymous, author_name, user_id, price_cents, currency, stripe_payment_intent_id, status
         FROM pixel_orders
         WHERE stripe_payment_intent_id = ?
         LIMIT 1
         FOR UPDATE`,
        [intent.id]
      );

      const order = orderRows[0];
      if (!order) {
        throw new PixelServiceError(404, 'PIXEL_ORDER_NOT_FOUND', 'Pixel order record not found.');
      }

      if (order.status === 'completed') {
        const [existingPixelRows] = await conn.execute<PaintedPixelRow[]>(
          `SELECT id, canvas_id, x, y, color, title, message, country, is_anonymous, author_name, created_at
           FROM canvas_pixels
           WHERE stripe_payment_intent_id = ?
           LIMIT 1`,
          [intent.id]
        );
        await conn.commit();
        if (existingPixelRows[0]) {
          return serializePaintedPixel(existingPixelRows[0]);
        }
        throw new PixelServiceError(404, 'PIXEL_NOT_FOUND', 'Completed pixel record not found.');
      }

      if (order.status === 'refunded') {
        throw new PixelServiceError(409, 'PIXEL_ALREADY_TAKEN_REFUNDED', 'This pixel was already claimed and your payment was refunded.');
      }

      const [canvasRows] = await conn.execute<CanvasLockRow[]>(
        'SELECT id, width, height, is_completed FROM canvases WHERE id = ? LIMIT 1 FOR UPDATE',
        [order.canvas_id]
      );
      const lockedCanvas = canvasRows[0];

      if (lockedCanvas && Boolean(lockedCanvas.is_completed)) {
        try {
          const stripe = getStripeClient();
          await stripe.refunds.create({ payment_intent: intent.id });
        } catch (refundErr) {
          logger.app.error(`[Pixel] Failed to issue automatic refund for completed canvas ${intent.id}:`, refundErr);
        }
        await conn.execute('UPDATE pixel_orders SET status = ? WHERE id = ?', ['refunded', order.id]);
        await conn.commit();
        throw new PixelServiceError(409, 'CANVAS_COMPLETED', 'This canvas is already completed and in read-only mode. Your payment has been refunded.');
      }

      const [takenRows] = await conn.execute<RowDataPacket[]>(
        'SELECT id FROM canvas_pixels WHERE canvas_id = ? AND x = ? AND y = ? LIMIT 1 FOR UPDATE',
        [order.canvas_id, order.x, order.y]
      );

      if (takenRows.length > 0) {
        try {
          const stripe = getStripeClient();
          await stripe.refunds.create({ payment_intent: intent.id });
        } catch (refundErr) {
          logger.app.error(`[Pixel] Failed to issue automatic refund for ${intent.id}:`, refundErr);
        }
        await conn.execute('UPDATE pixel_orders SET status = ? WHERE id = ?', ['refunded', order.id]);
        await conn.commit();
        throw new PixelServiceError(409, 'PIXEL_ALREADY_TAKEN_REFUNDED', 'This pixel was just claimed by another user. Your payment has been refunded.');
      }

      const [insertRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO canvas_pixels (
          canvas_id, x, y, color, title, message, country, is_anonymous, author_name, user_id, price_cents, currency, stripe_payment_intent_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          order.canvas_id,
          order.x,
          order.y,
          order.color || DEFAULT_PIXEL_COLOR,
          order.title,
          order.message,
          order.country,
          order.is_anonymous ? 1 : 0,
          order.is_anonymous ? null : order.author_name,
          order.user_id ?? null,
          order.price_cents,
          order.currency || 'USD',
          intent.id,
        ]
      );

      await conn.execute('UPDATE pixel_orders SET status = ? WHERE id = ?', ['completed', order.id]);

      if (order.user_id) {
        const amountTotal = (Number(order.price_cents) / 100).toFixed(2);
        await conn.execute(
          `INSERT IGNORE INTO purchases (
            user_id, plan_id, billing_type, billing_period, amount_total, currency, status, stripe_payment_intent_id
          ) VALUES (?, 'pixel', 'one_time', 'pixel', ?, ?, 'completed', ?)`,
          [order.user_id, amountTotal, order.currency || 'USD', intent.id]
        );
      }

      const [createdRows] = await conn.execute<PaintedPixelRow[]>(
        `SELECT id, canvas_id, x, y, color, title, message, country, is_anonymous, author_name, created_at
         FROM canvas_pixels
         WHERE id = ?
         LIMIT 1`,
        [insertRes.insertId]
      );

      if (lockedCanvas) {
        const [countRows] = await conn.execute<CountRow[]>(
          'SELECT COUNT(*) AS total FROM canvas_pixels WHERE canvas_id = ?',
          [order.canvas_id]
        );
        const totalPainted = Number(countRows[0]?.total || 0);
        const totalCapacity = Number(lockedCanvas.width) * Number(lockedCanvas.height);
        if (totalCapacity > 0 && totalPainted >= totalCapacity) {
          await conn.execute(
            'UPDATE canvases SET is_completed = TRUE, completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP) WHERE id = ?',
            [order.canvas_id]
          );
          didReachCompletion = true;
        }
      }

      await conn.commit();

      if (createdRows[0]) {
        resultPixel = serializePaintedPixel(createdRows[0]);
        shouldPublish = true;
      }
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  } finally {
    if (redis && lockToken) {
      await releaseDistributedLock(redis as any, lockKey, lockToken).catch(() => {});
    }
  }

  if (!resultPixel) {
    throw new PixelServiceError(500, 'PIXEL_SAVE_FAILED', 'Failed to persist painted pixel.');
  }

  if (shouldPublish) {
    await publishPixelPaintedEvent(resultPixel);
  }

  if (didReachCompletion) {
    void createAutoSnapshotForCompletedCanvas(resultPixel.canvas_id).catch((err) => {
      logger.app.error('[Snapshot] Failed to create auto-completed snapshot:', err);
    });
  }

  return resultPixel;
}

async function confirmPixelPayment(paymentIntentId: string): Promise<PaintedPixelPayload> {
  const cleanId = String(paymentIntentId || '').trim();
  if (!cleanId) {
    throw new PixelServiceError(400, 'INVALID_PAYMENT_INTENT', 'Payment intent ID is required.');
  }

  const stripe = getStripeClient();
  const intent = await stripe.paymentIntents.retrieve(cleanId);
  return fulfillPixelPaymentIntent(intent);
}

export {
  DEFAULT_PIXEL_COLOR,
  DEFAULT_PIXEL_PRICE_CENTS,
  PixelServiceError,
  confirmPixelPayment,
  createPixelPaymentIntent,
  fulfillPixelPaymentIntent,
  getActiveCanvas,
  listCanvasPixels
};

export type {
  ActiveCanvasPayload,
  PaintedPixelPayload
};
