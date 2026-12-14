import { appPool, centralPool } from '../config/database.config.js';
import {
  COIN_ACTION_COSTS,
  COIN_PACKAGES,
  type CoinPackage,
  type CoinPackageId,
  MAX_BONUS_PIXEL_BATCH,
  PIXEL_LIMIT_PACKS,
  type PixelLimitPack,
  type PixelLimitPackId,
  getCoinPackageById,
  getPixelLimitPackById,
} from '../config/coin-packages.config.js';
import { config } from '../config/env.config.js';
import { ensureUserAppProfile, invalidateUserCache } from './user.service.js';
import { getOrCreateStripeCustomer } from './subscription.service.js';
import type { RowDataPacket } from 'mysql2';
import Stripe from 'stripe';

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

function getCoinShopConfig(): {
  costs: typeof COIN_ACTION_COSTS;
  maxBonusPixelBatch: number;
  pixelPacks: PixelLimitPack[];
} {
  return {
    costs: COIN_ACTION_COSTS,
    maxBonusPixelBatch: MAX_BONUS_PIXEL_BATCH,
    pixelPacks: PIXEL_LIMIT_PACKS,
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
  maxBatch: number;
  maxBonusPixelBatch: number;
}> {
  const [[profileRows], [canvasRows]] = await Promise.all([
    appPool.execute<RowDataPacket[]>(
      'SELECT coins_balance, bonus_pixel_batch FROM user_app_profiles WHERE user_id = ? LIMIT 1',
      [userId]
    ),
    appPool.execute<RowDataPacket[]>(
      "SELECT pixel_batch_limit FROM canvases WHERE status = 'active' LIMIT 1"
    ),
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
    maxBatch: baseBatch + bonusPixelBatch,
    maxBonusPixelBatch: MAX_BONUS_PIXEL_BATCH,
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

export {
  CoinsError,
  confirmCoinPayment,
  createCoinPaymentIntent,
  getCoinPackagesConfig,
  getCoinShopConfig,
  getUserCoinsBalance,
  getUserPixelLimitInfo,
  purchasePixelLimitPack,
};

export type {
  CoinPaymentIntentResult,
  ConfirmCoinPaymentResult,
  PurchasePixelLimitResult,
};
