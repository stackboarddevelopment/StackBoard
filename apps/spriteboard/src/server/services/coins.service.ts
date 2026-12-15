import { appPool, centralPool } from '../config/database.config.js';
import {
  COIN_ACTION_COSTS,
  COIN_PACKAGES,
  CONTENT_PACKS,
  type CoinPackage,
  type CoinPackageId,
  type ContentPack,
  type ContentPackId,
  GADGET_PACKS,
  type GadgetId,
  type GadgetPack,
  HQ_SHIELD_PACK,
  type HqShieldPack,
  MAX_BONUS_PIXEL_BATCH,
  PIXEL_LIMIT_PACKS,
  type PixelLimitPack,
  type PixelLimitPackId,
  getCoinPackageById,
  getContentPackById,
  getGadgetPackById,
  getPixelLimitPackById,
} from '../config/coin-packages.config.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { ensureUserAppProfile, invalidateUserCache } from './user.service.js';
import { getOrCreateStripeCustomer } from './subscription.service.js';
import { logger } from '../utils/logger.js';
import type { RowDataPacket } from 'mysql2';
import Stripe from 'stripe';

interface ActiveHqShield {
  allianceId: number;
  allianceName: string;
  allianceUuid: string;
  canvasId: number;
  expiresAt: string;
  hqHeight: number;
  hqWidth: number;
  hqX: number;
  hqY: number;
  id: number;
}

interface PurchaseGadgetResult {
  coinsBalance: number;
  gadgetId: GadgetId;
  gadgets: Record<string, number>;
  quantityAdded: number;
}

interface PurchaseHqShieldResult {
  coinsBalance: number;
  shield: ActiveHqShield;
}

interface CoinPaymentIntentResult {
  amount: number;
  clientSecret: string;
  coins: number;
  currency: string;
  packageId: CoinPackageId;
  paymentIntentId: string;
  publishableKey: string;
}

interface ConfirmCoinPaymentResult {
  coinsAdded: number;
  coinsBalance: number;
  ok: boolean;
  packageId: CoinPackageId;
}

interface PurchasePixelLimitResult {
  availablePixels: number;
  bonusPixelBatch: number;
  coinsBalance: number;
  extraPixels: number;
  maxBatch: number;
  packId: PixelLimitPackId;
}

interface PurchaseContentPackResult {
  coinsBalance: number;
  packId: ContentPackId;
  unlockedItems: string[];
}

class CoinsError extends Error {
  code: string;
  statusCode: number;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'CoinsError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

let stripeClient: Stripe | null = null;

function getStripeClient(): Stripe {
  if (!config.stripe.secretKey) {
    throw new CoinsError(503, 'STRIPE_NOT_CONFIGURED', 'Stripe payment gateway is not configured.');
  }
  if (!stripeClient) {
    stripeClient = new Stripe(config.stripe.secretKey, {
      apiVersion: '2025-02-24.acacia' as any,
    });
  }
  return stripeClient;
}

function getCoinPackagesConfig(): {
  packages: CoinPackage[];
  publishableKey: string;
} {
  return {
    packages: COIN_PACKAGES,
    publishableKey: config.stripe.publishableKey,
  };
}

async function notifyWsInternalSync(payload: {
  actorUserId?: number | null;
  canvasId: number;
  data?: unknown;
  event: string;
  userId?: number | null;
}): Promise<void> {
  const base = config.wsInternalUrl.replace(/\/+$/, '');
  if (!base) {
    return;
  }
  const ts = String(Math.floor(Date.now() / 1000));
  const bodyStr = JSON.stringify(payload);
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`${ts}.${bodyStr}`)
    .digest('hex');

  try {
    const res = await fetch(`${base}/internal/sync`, {
      body: bodyStr,
      headers: {
        'Content-Type': 'application/json',
        'x-internal-signature': sig,
        'x-internal-timestamp': ts,
      },
      method: 'POST',
    });
    if (!res.ok) {
      logger.app.warn(`[Coins] Internal WS sync failed with status ${res.status}`);
    }
  } catch (err) {
    logger.app.warn('[Coins] Failed to notify WS server:', err);
  }
}

function getCoinShopConfig(): {
  contentPacks: ContentPack[];
  costs: typeof COIN_ACTION_COSTS;
  gadgetPacks: GadgetPack[];
  hqShieldPack: HqShieldPack;
  maxBonusPixelBatch: number;
  pixelPacks: PixelLimitPack[];
} {
  return {
    contentPacks: CONTENT_PACKS,
    costs: COIN_ACTION_COSTS,
    gadgetPacks: GADGET_PACKS,
    hqShieldPack: HQ_SHIELD_PACK,
    maxBonusPixelBatch: MAX_BONUS_PIXEL_BATCH,
    pixelPacks: PIXEL_LIMIT_PACKS,
  };
}

async function getUserUnlockedItems(userId: number): Promise<string[]> {
  const [rows] = await appPool.execute<RowDataPacket[]>(
    'SELECT item_id FROM user_unlocked_items WHERE user_id = ? ORDER BY item_id ASC',
    [userId]
  );
  return rows.map((r) => String(r.item_id));
}

async function getUserGadgets(userId: number): Promise<Record<string, number>> {
  const [rows] = await appPool.execute<RowDataPacket[]>(
    'SELECT gadget_id, quantity FROM user_gadgets WHERE user_id = ? AND quantity > 0',
    [userId]
  );
  const map: Record<string, number> = {};
  for (const row of rows) {
    map[String(row.gadget_id)] = Number(row.quantity || 0);
  }
  return map;
}

async function getActiveShieldsForCanvas(canvasId: number): Promise<ActiveHqShield[]> {
  const [rows] = await appPool.execute<RowDataPacket[]>(
    `SELECT s.id, s.canvas_id, s.alliance_id,
            DATE_FORMAT(s.expires_at, '%Y-%m-%dT%H:%i:%sZ') AS expires_at,
            a.uuid AS alliance_uuid, a.name AS alliance_name,
            a.hq_x, a.hq_y, a.hq_width, a.hq_height
     FROM alliance_hq_shields s
     INNER JOIN alliances a ON a.id = s.alliance_id
     WHERE s.canvas_id = ?
       AND s.expires_at > CURRENT_TIMESTAMP
       AND a.hq_x IS NOT NULL
       AND a.hq_y IS NOT NULL
     ORDER BY s.expires_at DESC`,
    [canvasId]
  );
  return rows.map((r) => ({
    allianceId: Number(r.alliance_id),
    allianceName: String(r.alliance_name || ''),
    allianceUuid: String(r.alliance_uuid || ''),
    canvasId: Number(r.canvas_id),
    expiresAt: String(r.expires_at),
    hqHeight: Number(r.hq_height || 2000),
    hqWidth: Number(r.hq_width || 2000),
    hqX: Number(r.hq_x),
    hqY: Number(r.hq_y),
    id: Number(r.id),
  }));
}

async function getUserAllianceShieldStatus(userId: number): Promise<{
  myAllianceHasHq: boolean;
  myAllianceName: string | null;
  myAllianceShield: ActiveHqShield | null;
}> {
  const [canvasRows] = await appPool.execute<RowDataPacket[]>(
    "SELECT id FROM canvases WHERE status = 'active' LIMIT 1"
  );
  if (canvasRows.length === 0) {
    return {
      myAllianceHasHq: false,
      myAllianceName: null,
      myAllianceShield: null,
    };
  }
  const canvasId = Number(canvasRows[0].id);
  const [memberRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT a.id AS alliance_id, a.uuid AS alliance_uuid, a.name AS alliance_name,
            a.hq_x, a.hq_y, a.hq_width, a.hq_height
     FROM alliance_members am
     INNER JOIN alliances a ON a.id = am.alliance_id
     WHERE am.canvas_id = ? AND am.user_id = ? AND a.canvas_id = ?
     LIMIT 1`,
    [canvasId, userId, canvasId]
  );
  if (memberRows.length === 0) {
    return {
      myAllianceHasHq: false,
      myAllianceName: null,
      myAllianceShield: null,
    };
  }
  const alliance = memberRows[0];
  const hasHq = alliance.hq_x !== null && alliance.hq_y !== null;
  if (!hasHq) {
    return {
      myAllianceHasHq: false,
      myAllianceName: String(alliance.alliance_name || ''),
      myAllianceShield: null,
    };
  }
  const [shieldRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT id, DATE_FORMAT(expires_at, '%Y-%m-%dT%H:%i:%sZ') AS expires_at
     FROM alliance_hq_shields
     WHERE canvas_id = ? AND alliance_id = ? AND expires_at > CURRENT_TIMESTAMP
     ORDER BY expires_at DESC
     LIMIT 1`,
    [canvasId, Number(alliance.alliance_id)]
  );
  const shieldRow = shieldRows[0];
  return {
    myAllianceHasHq: true,
    myAllianceName: String(alliance.alliance_name || ''),
    myAllianceShield: shieldRow
      ? {
          allianceId: Number(alliance.alliance_id),
          allianceName: String(alliance.alliance_name || ''),
          allianceUuid: String(alliance.alliance_uuid || ''),
          canvasId,
          expiresAt: String(shieldRow.expires_at),
          hqHeight: Number(alliance.hq_height || 2000),
          hqWidth: Number(alliance.hq_width || 2000),
          hqX: Number(alliance.hq_x),
          hqY: Number(alliance.hq_y),
          id: Number(shieldRow.id),
        }
      : null,
  };
}

async function getUserCoinsBalance(userId: number): Promise<number> {
  const [rows] = await appPool.execute<RowDataPacket[]>(
    'SELECT coins_balance FROM user_app_profiles WHERE user_id = ? LIMIT 1',
    [userId]
  );
  if (rows.length === 0) {
    await ensureUserAppProfile(userId);
    return 0;
  }
  return Number(rows[0].coins_balance || 0);
}

async function getUserPixelLimitInfo(userId: number): Promise<{
  bonusPixelBatch: number;
  coinsBalance: number;
  gadgets: Record<string, number>;
  maxBatch: number;
  maxBonusPixelBatch: number;
  myAllianceHasHq: boolean;
  myAllianceName: string | null;
  myAllianceShield: ActiveHqShield | null;
  unlockedItems: string[];
}> {
  const [[profileRows], [canvasRows], unlockedItems, gadgets, allianceShieldStatus] = await Promise.all([
    appPool.execute<RowDataPacket[]>(
      'SELECT coins_balance, bonus_pixel_batch FROM user_app_profiles WHERE user_id = ? LIMIT 1',
      [userId]
    ),
    appPool.execute<RowDataPacket[]>(
      "SELECT pixel_batch_limit FROM canvases WHERE status = 'active' LIMIT 1"
    ),
    getUserUnlockedItems(userId),
    getUserGadgets(userId),
    getUserAllianceShieldStatus(userId),
  ]);

  if (profileRows.length === 0) {
    await ensureUserAppProfile(userId);
  }
  const coinsBalance = profileRows.length > 0 ? Number(profileRows[0].coins_balance || 0) : 0;
  const bonusPixelBatch = profileRows.length > 0
    ? Math.min(MAX_BONUS_PIXEL_BATCH, Number(profileRows[0].bonus_pixel_batch || 0))
    : 0;
  const baseBatch = canvasRows.length > 0 ? Number(canvasRows[0].pixel_batch_limit || 10) : 10;

  return {
    bonusPixelBatch,
    coinsBalance,
    gadgets,
    maxBatch: baseBatch + bonusPixelBatch,
    maxBonusPixelBatch: MAX_BONUS_PIXEL_BATCH,
    myAllianceHasHq: allianceShieldStatus.myAllianceHasHq,
    myAllianceName: allianceShieldStatus.myAllianceName,
    myAllianceShield: allianceShieldStatus.myAllianceShield,
    unlockedItems,
  };
}

async function purchasePixelLimitPack(
  userId: number,
  rawPackId: unknown
): Promise<PurchasePixelLimitResult> {
  const pack = getPixelLimitPackById(rawPackId);
  if (!pack) {
    throw new CoinsError(400, 'INVALID_PACK', 'Invalid pixel limit upgrade package selected.');
  }

  await ensureUserAppProfile(userId);
  const conn = await appPool.getConnection();

  let coinsBalance = 0;
  let nextBonus = 0;
  let newMaxBatch = pack.extraPixels;
  let availablePixels = pack.extraPixels;

  try {
    await conn.beginTransaction();

    const [profileRows] = await conn.query<RowDataPacket[]>(
      `SELECT coins_balance,
              bonus_pixel_batch,
              subscription_tier,
              subscription_status,
              (subscription_period_end IS NULL OR subscription_period_end > CURRENT_TIMESTAMP) AS not_expired
       FROM user_app_profiles
       WHERE user_id = ?
       LIMIT 1
       FOR UPDATE`,
      [userId]
    );

    const currentCoins = Number(profileRows[0]?.coins_balance || 0);
    const currentBonus = Math.min(
      MAX_BONUS_PIXEL_BATCH,
      Number(profileRows[0]?.bonus_pixel_batch || 0)
    );
    const isActivePro =
      String(profileRows[0]?.subscription_tier || '') === 'pro' &&
      String(profileRows[0]?.subscription_status || '') === 'active' &&
      Number(profileRows[0]?.not_expired || 0) !== 0;

    if (currentBonus + pack.extraPixels > MAX_BONUS_PIXEL_BATCH) {
      throw new CoinsError(
        409,
        'MAX_PIXEL_LIMIT_REACHED',
        `You cannot exceed the maximum bonus pixel limit of +${MAX_BONUS_PIXEL_BATCH} pixels.`
      );
    }

    if (currentCoins < pack.coinCost) {
      throw new CoinsError(
        402,
        'INSUFFICIENT_COINS',
        `You need ${pack.coinCost} coins to purchase this upgrade.`
      );
    }

    coinsBalance = currentCoins - pack.coinCost;
    nextBonus = currentBonus + pack.extraPixels;

    await conn.query(
      'UPDATE user_app_profiles SET coins_balance = ?, bonus_pixel_batch = ? WHERE user_id = ?',
      [coinsBalance, nextBonus, userId]
    );

    await conn.query(
      `INSERT INTO coin_transactions (
        user_id, delta, balance_after, reason, package_id, stripe_payment_intent_id
      ) VALUES (?, ?, ?, 'pixel_limit_upgrade', ?, NULL)`,
      [userId, -pack.coinCost, coinsBalance, pack.id]
    );

    const [canvasRows] = await conn.query<RowDataPacket[]>(
      "SELECT id, pixel_batch_limit, pixel_recharge_seconds FROM canvases WHERE status = 'active' LIMIT 1"
    );

    if (canvasRows.length > 0) {
      const activeCanvas = canvasRows[0];
      const canvasId = Number(activeCanvas.id);
      const baseBatch = Number(activeCanvas.pixel_batch_limit || 10);
      const baseRechargeSeconds = Number(activeCanvas.pixel_recharge_seconds || 0);
      const rechargeSeconds =
        isActivePro && baseRechargeSeconds > 0
          ? Math.max(1, Math.floor(baseRechargeSeconds / 2))
          : baseRechargeSeconds;
      const oldMaxBatch = baseBatch + currentBonus;
      newMaxBatch = baseBatch + nextBonus;

      await conn.query(
        `INSERT IGNORE INTO canvas_participants (canvas_id, user_id, available_pixels, last_recharge_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP(3))`,
        [canvasId, userId, oldMaxBatch]
      );

      const [partRows] = await conn.query<RowDataPacket[]>(
        `SELECT available_pixels,
                TIMESTAMPDIFF(SECOND, last_recharge_at, CURRENT_TIMESTAMP(3)) AS elapsed_secs
         FROM canvas_participants
         WHERE canvas_id = ? AND user_id = ?
         LIMIT 1
         FOR UPDATE`,
        [canvasId, userId]
      );

      const storedAvailable = Number(partRows[0]?.available_pixels ?? oldMaxBatch);
      const elapsedSecs = Math.max(0, Number(partRows[0]?.elapsed_secs || 0));
      const gained = rechargeSeconds > 0 ? Math.floor(elapsedSecs / rechargeSeconds) : oldMaxBatch;
      const rechargedAvailable = Math.min(oldMaxBatch, storedAvailable + gained);
      availablePixels = Math.min(newMaxBatch, rechargedAvailable + pack.extraPixels);

      await conn.query(
        `UPDATE canvas_participants
         SET available_pixels = ?, last_recharge_at = CURRENT_TIMESTAMP(3)
         WHERE canvas_id = ? AND user_id = ?`,
        [availablePixels, canvasId, userId]
      );
    }

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }

  await invalidateUserCache(userId);

  return {
    availablePixels,
    bonusPixelBatch: nextBonus,
    coinsBalance,
    extraPixels: pack.extraPixels,
    maxBatch: newMaxBatch,
    packId: pack.id,
  };
}

async function createCoinPaymentIntent(
  userId: number,
  email: string,
  rawPackageId: unknown
): Promise<CoinPaymentIntentResult> {
  const pkg = getCoinPackageById(rawPackageId);
  if (!pkg) {
    throw new CoinsError(400, 'INVALID_PACKAGE', 'Invalid coin package selected.');
  }

  const [userRows] = await centralPool.query<RowDataPacket[]>(
    'SELECT id, email FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  if (userRows.length === 0) {
    throw new CoinsError(401, 'USER_NOT_FOUND', 'User not found or session expired.');
  }

  const stripe = getStripeClient();
  const customerId = await getOrCreateStripeCustomer(userId, email);
  const amountInCents = Math.round(pkg.priceUsd * 100);

  const paymentIntent = await stripe.paymentIntents.create({
    amount: amountInCents,
    automatic_payment_methods: { enabled: true },
    currency: 'usd',
    customer: customerId,
    description: `Spriteboard Coins - ${pkg.id} (${pkg.totalCoins} coins)`,
    metadata: {
      coins: String(pkg.totalCoins),
      packageId: pkg.id,
      type: 'coins',
      userId: String(userId),
    },
  });

  if (!paymentIntent.client_secret) {
    throw new CoinsError(500, 'INTENT_FAILED', 'Unable to initialize payment intent.');
  }

  return {
    amount: pkg.priceUsd,
    clientSecret: paymentIntent.client_secret,
    coins: pkg.totalCoins,
    currency: 'USD',
    packageId: pkg.id,
    paymentIntentId: paymentIntent.id,
    publishableKey: config.stripe.publishableKey,
  };
}

async function confirmCoinPayment(
  userId: number,
  paymentIntentId: string
): Promise<ConfirmCoinPaymentResult> {
  const stripe = getStripeClient();
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);

  if (!intent.metadata?.userId || intent.metadata.userId !== String(userId)) {
    throw new CoinsError(403, 'FORBIDDEN', 'Payment intent does not belong to this user.');
  }
  if (intent.metadata?.type !== 'coins') {
    throw new CoinsError(400, 'METADATA_MISMATCH', 'Payment intent is not a coin package purchase.');
  }

  const pkg = getCoinPackageById(intent.metadata?.packageId);
  if (!pkg) {
    throw new CoinsError(400, 'INVALID_PACKAGE', 'Invalid coin package in payment metadata.');
  }
  if (intent.status !== 'succeeded') {
    throw new CoinsError(
      400,
      'PAYMENT_NOT_SUCCEEDED',
      `Payment has not succeeded yet (status: ${intent.status}).`
    );
  }
  if ((intent.currency || '').toLowerCase() !== 'usd') {
    throw new CoinsError(400, 'CURRENCY_MISMATCH', 'Payment currency mismatch.');
  }

  const expectedAmountCents = Math.round(pkg.priceUsd * 100);
  if (intent.amount !== expectedAmountCents) {
    throw new CoinsError(400, 'AMOUNT_MISMATCH', 'Payment amount mismatch.');
  }
  if (typeof intent.amount_received === 'number' && intent.amount_received < expectedAmountCents) {
    throw new CoinsError(400, 'INSUFFICIENT_AMOUNT', 'Insufficient payment amount received.');
  }

  await ensureUserAppProfile(userId);
  const conn = await appPool.getConnection();

  try {
    await conn.beginTransaction();

    const [profileRows] = await conn.query<RowDataPacket[]>(
      'SELECT coins_balance FROM user_app_profiles WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    const currentBalance = Number(profileRows[0]?.coins_balance || 0);

    const [existingTx] = await conn.query<RowDataPacket[]>(
      'SELECT balance_after FROM coin_transactions WHERE stripe_payment_intent_id = ? LIMIT 1',
      [paymentIntentId]
    );

    if (existingTx.length > 0) {
      await conn.commit();
      await invalidateUserCache(userId);
      return {
        coinsAdded: 0,
        coinsBalance: currentBalance,
        ok: true,
        packageId: pkg.id,
      };
    }

    const nextBalance = currentBalance + pkg.totalCoins;

    await conn.query(
      'UPDATE user_app_profiles SET coins_balance = ? WHERE user_id = ?',
      [nextBalance, userId]
    );

    await conn.query(
      `INSERT INTO coin_transactions (
        user_id, delta, balance_after, reason, package_id, stripe_payment_intent_id
      ) VALUES (?, ?, ?, 'stripe_purchase', ?, ?)`,
      [userId, pkg.totalCoins, nextBalance, pkg.id, paymentIntentId]
    );

    await conn.query(
      `INSERT INTO purchases (
        user_id, plan_id, billing_type, billing_period, amount_total, currency, status,
        stripe_payment_intent_id, stripe_customer_id, created_at
      ) VALUES (?, 'coins', 'one_time', ?, ?, 'USD', 'completed', ?, ?, CURRENT_TIMESTAMP)
      ON DUPLICATE KEY UPDATE status = 'completed'`,
      [
        userId,
        pkg.id,
        pkg.priceUsd,
        paymentIntentId,
        intent.customer ? String(intent.customer) : null,
      ]
    );

    await conn.commit();
    await invalidateUserCache(userId);

    return {
      coinsAdded: pkg.totalCoins,
      coinsBalance: nextBalance,
      ok: true,
      packageId: pkg.id,
    };
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }
}

async function purchaseContentPack(
  userId: number,
  rawPackId: unknown
): Promise<PurchaseContentPackResult> {
  const pack = getContentPackById(rawPackId);
  if (!pack) {
    throw new CoinsError(400, 'INVALID_PACK', 'Invalid content pack selected.');
  }

  await ensureUserAppProfile(userId);
  const conn = await appPool.getConnection();
  let coinsBalance = 0;

  try {
    await conn.beginTransaction();

    const [profileRows] = await conn.query<RowDataPacket[]>(
      'SELECT coins_balance FROM user_app_profiles WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    const currentCoins = Number(profileRows[0]?.coins_balance || 0);

    const [existingRows] = await conn.query<RowDataPacket[]>(
      'SELECT id FROM user_unlocked_items WHERE user_id = ? AND item_id = ? LIMIT 1 FOR UPDATE',
      [userId, pack.id]
    );
    if (existingRows.length > 0) {
      throw new CoinsError(409, 'ALREADY_OWNED', 'You have already unlocked this content pack.');
    }

    if (currentCoins < pack.coinCost) {
      throw new CoinsError(
        402,
        'INSUFFICIENT_COINS',
        `You need ${pack.coinCost} coins to unlock this content pack.`
      );
    }

    coinsBalance = currentCoins - pack.coinCost;

    await conn.query(
      'UPDATE user_app_profiles SET coins_balance = ? WHERE user_id = ?',
      [coinsBalance, userId]
    );

    await conn.query(
      `INSERT INTO user_unlocked_items (user_id, item_id, item_type, coin_cost)
       VALUES (?, ?, ?, ?)`,
      [userId, pack.id, pack.itemType, pack.coinCost]
    );

    await conn.query(
      `INSERT INTO coin_transactions (
        user_id, delta, balance_after, reason, package_id, stripe_payment_intent_id
      ) VALUES (?, ?, ?, 'content_pack_purchase', ?, NULL)`,
      [userId, -pack.coinCost, coinsBalance, pack.id]
    );

    await conn.commit();
    await invalidateUserCache(userId);
    const unlockedItems = await getUserUnlockedItems(userId);

    return {
      coinsBalance,
      packId: pack.id,
      unlockedItems,
    };
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }
}

async function purchaseGadgetPack(
  userId: number,
  rawGadgetId: unknown
): Promise<PurchaseGadgetResult> {
  const pack = getGadgetPackById(rawGadgetId);
  if (!pack) {
    throw new CoinsError(400, 'INVALID_GADGET', 'Invalid gadget selected.');
  }

  await ensureUserAppProfile(userId);
  const conn = await appPool.getConnection();
  let coinsBalance = 0;

  try {
    await conn.beginTransaction();

    const [profileRows] = await conn.query<RowDataPacket[]>(
      'SELECT coins_balance FROM user_app_profiles WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    const currentCoins = Number(profileRows[0]?.coins_balance || 0);

    const [gadgetRows] = await conn.query<RowDataPacket[]>(
      'SELECT quantity FROM user_gadgets WHERE user_id = ? AND gadget_id = ? LIMIT 1 FOR UPDATE',
      [userId, pack.id]
    );
    const currentQty = Number(gadgetRows[0]?.quantity || 0);

    if (currentQty + pack.quantity > pack.maxStack) {
      throw new CoinsError(
        409,
        'MAX_GADGET_STACK_REACHED',
        `You cannot hold more than ${pack.maxStack} charges of this gadget.`
      );
    }

    if (currentCoins < pack.coinCost) {
      throw new CoinsError(
        402,
        'INSUFFICIENT_COINS',
        `You need ${pack.coinCost} coins to purchase this gadget.`
      );
    }

    coinsBalance = currentCoins - pack.coinCost;

    await conn.query(
      'UPDATE user_app_profiles SET coins_balance = ? WHERE user_id = ?',
      [coinsBalance, userId]
    );

    await conn.query(
      `INSERT INTO user_gadgets (user_id, gadget_id, quantity)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity)`,
      [userId, pack.id, pack.quantity]
    );

    await conn.query(
      `INSERT INTO coin_transactions (
        user_id, delta, balance_after, reason, package_id, stripe_payment_intent_id
      ) VALUES (?, ?, ?, 'gadget_purchase', ?, NULL)`,
      [userId, -pack.coinCost, coinsBalance, pack.id]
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

  await invalidateUserCache(userId);
  const gadgets = await getUserGadgets(userId);

  return {
    coinsBalance,
    gadgetId: pack.id,
    gadgets,
    quantityAdded: pack.quantity,
  };
}

async function purchaseHqShield(userId: number): Promise<PurchaseHqShieldResult> {
  await ensureUserAppProfile(userId);
  const conn = await appPool.getConnection();
  let coinsBalance = 0;
  let canvasId = 0;
  let shield: ActiveHqShield | null = null;

  try {
    await conn.beginTransaction();

    const [canvasRows] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM canvases WHERE status = 'active' LIMIT 1"
    );
    if (canvasRows.length === 0) {
      throw new CoinsError(400, 'NO_ACTIVE_CANVAS', 'There is no active canvas.');
    }
    canvasId = Number(canvasRows[0].id);

    const [memberRows] = await conn.query<RowDataPacket[]>(
      'SELECT alliance_id FROM alliance_members WHERE canvas_id = ? AND user_id = ? LIMIT 1',
      [canvasId, userId]
    );
    if (memberRows.length === 0) {
      throw new CoinsError(400, 'NO_ALLIANCE', 'You must belong to an alliance to activate an HQ shield.');
    }
    const allianceId = Number(memberRows[0].alliance_id);

    const [allianceRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, uuid, name, hq_x, hq_y, hq_width, hq_height
       FROM alliances
       WHERE id = ? AND canvas_id = ?
       LIMIT 1
       FOR UPDATE`,
      [allianceId, canvasId]
    );
    const alliance = allianceRows[0];
    if (!alliance || alliance.hq_x === null || alliance.hq_y === null) {
      throw new CoinsError(400, 'HQ_NOT_PLACED', 'Your alliance must place its headquarters before activating a shield.');
    }

    const [existingShieldRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, DATE_FORMAT(expires_at, '%Y-%m-%dT%H:%i:%sZ') AS expires_at
       FROM alliance_hq_shields
       WHERE canvas_id = ? AND alliance_id = ? AND expires_at > CURRENT_TIMESTAMP
       LIMIT 1
       FOR UPDATE`,
      [canvasId, allianceId]
    );
    if (existingShieldRows.length > 0) {
      throw new CoinsError(409, 'SHIELD_ALREADY_ACTIVE', 'Your alliance headquarters already has an active shield.');
    }

    const [profileRows] = await conn.query<RowDataPacket[]>(
      'SELECT coins_balance FROM user_app_profiles WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    const currentCoins = Number(profileRows[0]?.coins_balance || 0);

    if (currentCoins < HQ_SHIELD_PACK.coinCost) {
      throw new CoinsError(
        402,
        'INSUFFICIENT_COINS',
        `You need ${HQ_SHIELD_PACK.coinCost} coins to activate the HQ shield.`
      );
    }

    coinsBalance = currentCoins - HQ_SHIELD_PACK.coinCost;

    await conn.query(
      'UPDATE user_app_profiles SET coins_balance = ? WHERE user_id = ?',
      [coinsBalance, userId]
    );

    await conn.query(
      `INSERT INTO coin_transactions (
        user_id, delta, balance_after, reason, package_id, stripe_payment_intent_id
      ) VALUES (?, ?, ?, 'hq_shield_purchase', ?, NULL)`,
      [userId, -HQ_SHIELD_PACK.coinCost, coinsBalance, HQ_SHIELD_PACK.id]
    );

    const [insertRes] = await conn.query<any>(
      `INSERT INTO alliance_hq_shields (
        canvas_id, alliance_id, activated_by_user_id, coin_cost, expires_at
      ) VALUES (?, ?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? HOUR))`,
      [canvasId, allianceId, userId, HQ_SHIELD_PACK.coinCost, HQ_SHIELD_PACK.durationHours]
    );

    const insertedId = Number(insertRes.insertId);
    const [createdRows] = await conn.query<RowDataPacket[]>(
      "SELECT DATE_FORMAT(expires_at, '%Y-%m-%dT%H:%i:%sZ') AS expires_at FROM alliance_hq_shields WHERE id = ? LIMIT 1",
      [insertedId]
    );

    shield = {
      allianceId,
      allianceName: String(alliance.name || ''),
      allianceUuid: String(alliance.uuid || ''),
      canvasId,
      expiresAt: String(createdRows[0]?.expires_at || ''),
      hqHeight: Number(alliance.hq_height || 2000),
      hqWidth: Number(alliance.hq_width || 2000),
      hqX: Number(alliance.hq_x),
      hqY: Number(alliance.hq_y),
      id: insertedId,
    };

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    throw error;
  } finally {
    conn.release();
  }

  await invalidateUserCache(userId);
  await notifyWsInternalSync({
    actorUserId: userId,
    canvasId,
    data: shield,
    event: 'shield_activated',
  });

  return {
    coinsBalance,
    shield,
  };
}

export {
  CoinsError,
  confirmCoinPayment,
  createCoinPaymentIntent,
  getActiveShieldsForCanvas,
  getCoinPackagesConfig,
  getCoinShopConfig,
  getUserCoinsBalance,
  getUserGadgets,
  getUserPixelLimitInfo,
  getUserUnlockedItems,
  purchaseContentPack,
  purchaseGadgetPack,
  purchaseHqShield,
  purchasePixelLimitPack,
};

export type {
  ActiveHqShield,
  CoinPaymentIntentResult,
  ConfirmCoinPaymentResult,
  PurchaseContentPackResult,
  PurchaseGadgetResult,
  PurchaseHqShieldResult,
  PurchasePixelLimitResult,
};
