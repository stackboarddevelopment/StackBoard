import { appPool, centralPool } from '../config/database.config.js';
import { calculatePeriodEnd, getPriceAmount } from '../config/subscription-plans.config.js';
import { config } from '../config/env.config.js';
import { ensureUserAppProfile, invalidateUserCache } from './user.service.js';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import type { RowDataPacket } from 'mysql2';
import Stripe from 'stripe';

let stripeClient: Stripe | null = null;

function getStripeClient(): Stripe {
  if (!config.stripe.secretKey) {
    throw new Error('Stripe secret key is not configured.');
  }
  if (!stripeClient) {
    stripeClient = new Stripe(config.stripe.secretKey, {
      apiVersion: '2025-02-24.acacia' as any,
    });
  }
  return stripeClient;
}

interface SubscriptionInfo {
  billing_period?: string;
  billing_type?: string;
  is_active: boolean;
  period_end?: string | null;
  status: string;
  tier: string;
}

interface CreatePaymentIntentParams {
  billingPeriod: '1_month' | '6_months' | '12_months' | 'monthly' | 'yearly';
  billingType: 'one_time' | 'recurring';
  planId: 'pro';
}

interface InvoiceData {
  amount: string;
  billingPeriod?: string | null;
  billingType?: string | null;
  createdAt: string;
  currency: string;
  customerEmail: string;
  customerName: string;
  id: number | string;
  invoiceNumber: string;
  planId: string;
  receiptUrl: string | null;
  reference: string;
  status: string;
}

interface PaymentIntentResult {
  amount: number;
  billingPeriod: string;
  billingType: string;
  clientSecret: string;
  currency: string;
  paymentIntentId: string;
  planId: string;
  publishableKey: string;
}

async function getUserSubscriptionInfo(userId: number): Promise<SubscriptionInfo> {
  const [rows] = await appPool.query<RowDataPacket[]>(
    'SELECT subscription_tier, subscription_status, subscription_period_end FROM user_app_profiles WHERE user_id = ? LIMIT 1',
    [userId]
  );

  if (!rows || rows.length === 0) {
    return { is_active: false, status: 'inactive', tier: 'free' };
  }

  const profile = rows[0];
  const tier = profile.subscription_tier || 'free';
  const status = profile.subscription_status || 'inactive';
  const periodEnd = profile.subscription_period_end || null;

  const isActive = tier === 'pro' && status === 'active' && (!periodEnd || new Date(periodEnd).getTime() > Date.now());

  return {
    is_active: isActive,
    period_end: periodEnd,
    status: isActive ? 'active' : 'inactive',
    tier: isActive ? 'pro' : 'free',
  };
}

async function getOrCreateStripeCustomer(userId: number, email: string): Promise<string> {
  const stripe = getStripeClient();
  const [rows] = await appPool.query<RowDataPacket[]>(
    'SELECT stripe_customer_id FROM user_app_profiles WHERE user_id = ? LIMIT 1',
    [userId]
  );

  const existingId = rows[0]?.stripe_customer_id;
  if (existingId) {
    try {
      const customer = await stripe.customers.retrieve(existingId);
      if (!customer.deleted) {
        return customer.id;
      }
    } catch {}
  }

  const customer = await stripe.customers.create({
    email: email.toLowerCase().trim(),
    metadata: {
      userId: String(userId),
    },
  });

  if (rows.length === 0) {
    await ensureUserAppProfile(userId);
  }
  await appPool.query(
    'UPDATE user_app_profiles SET stripe_customer_id = ? WHERE user_id = ?',
    [customer.id, userId]
  );

  return customer.id;
}

async function createSubscriptionPaymentIntent(
  userId: number,
  email: string,
  params: CreatePaymentIntentParams
): Promise<PaymentIntentResult> {
  const stripe = getStripeClient();
  const [userRows] = await centralPool.query<RowDataPacket[]>(
    'SELECT id, email FROM users WHERE id = ?',
    [userId]
  );
  if (!userRows || userRows.length === 0) {
    throw new Error('User not found.');
  }

  const validPeriods = params.billingType === 'recurring'
    ? ['monthly', 'yearly']
    : ['1_month', '6_months', '12_months'];
  if (!validPeriods.includes(params.billingPeriod)) {
    throw new Error('Invalid billing period for selected billing type.');
  }

  const customerId = await getOrCreateStripeCustomer(userId, email);
  const amount = getPriceAmount(params.billingType, params.billingPeriod);
  const amountInCents = Math.round(amount * 100);

  const paymentIntent = await stripe.paymentIntents.create({
    amount: amountInCents,
    automatic_payment_methods: { enabled: true },
    currency: 'usd',
    customer: customerId,
    description: `Spriteboard Pro - ${params.billingType === 'recurring' ? 'Subscription ' + params.billingPeriod : 'One-time payment ' + params.billingPeriod}`,
    metadata: {
      billingPeriod: params.billingPeriod,
      billingType: params.billingType,
      planId: params.planId,
      type: 'subscription',
      userId: String(userId),
    },
  });

  if (!paymentIntent.client_secret) {
    throw new Error('Unable to initialize payment intent.');
  }

  const now = new Date();
  const periodEnd = calculatePeriodEnd(now, params.billingType, params.billingPeriod);

  await appPool.query(
    `INSERT INTO subscriptions (user_id, plan_id, billing_type, billing_period, amount, currency, status, stripe_customer_id, stripe_payment_intent_id, current_period_start, current_period_end)
     VALUES (?, ?, ?, ?, ?, 'USD', 'pending', ?, ?, ?, ?)`,
    [
      userId,
      params.planId,
      params.billingType,
      params.billingPeriod,
      amount,
      customerId,
      paymentIntent.id,
      now,
      periodEnd,
    ]
  );

  return {
    amount,
    billingPeriod: params.billingPeriod,
    billingType: params.billingType,
    clientSecret: paymentIntent.client_secret,
    currency: 'USD',
    paymentIntentId: paymentIntent.id,
    planId: params.planId,
    publishableKey: config.stripe.publishableKey,
  };
}

async function confirmSubscriptionPayment(
  userId: number,
  paymentIntentId: string
): Promise<{ ok: boolean; periodEnd: Date; status: string; tier: string }> {
  const stripe = getStripeClient();
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);

  if (!intent.metadata?.userId || intent.metadata.userId !== String(userId)) {
    throw new Error('Payment intent does not belong to this user.');
  }

  if (
    (intent.metadata?.type && intent.metadata.type !== 'subscription') ||
    intent.metadata?.planId !== 'pro'
  ) {
    throw new Error('Payment intent metadata mismatch.');
  }

  if (intent.status !== 'succeeded') {
    throw new Error(`Payment has not yet succeeded (Current status: ${intent.status}).`);
  }

  const billingType = intent.metadata.billingType;
  const billingPeriod = intent.metadata.billingPeriod;
  if (billingType !== 'one_time' && billingType !== 'recurring') {
    throw new Error('Invalid payment billing type.');
  }
  const validPeriods = billingType === 'recurring'
    ? ['monthly', 'yearly']
    : ['1_month', '6_months', '12_months'];
  if (!billingPeriod || !validPeriods.includes(billingPeriod)) {
    throw new Error('Invalid payment billing period.');
  }

  if ((intent.currency || '').toLowerCase() !== 'usd') {
    throw new Error('Payment currency mismatch.');
  }

  const expectedAmountCents = Math.round(getPriceAmount(billingType, billingPeriod as any) * 100);
  if (intent.amount !== expectedAmountCents) {
    throw new Error('Payment amount mismatch.');
  }
  if (typeof intent.amount_received === 'number' && intent.amount_received < expectedAmountCents) {
    throw new Error('Insufficient payment amount received.');
  }

  const planId = 'pro' as const;

  const now = new Date();
  const periodEnd = calculatePeriodEnd(now, billingType, billingPeriod as any);

  const [existingPurchases] = await appPool.query<RowDataPacket[]>(
    'SELECT id, created_at FROM purchases WHERE stripe_payment_intent_id = ? LIMIT 1',
    [paymentIntentId]
  );

  if (existingPurchases && existingPurchases.length > 0) {
    await invalidateUserCache(userId);
    return {
      ok: true,
      periodEnd,
      status: 'active',
      tier: planId,
    };
  }

  await ensureUserAppProfile(userId);

  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      `UPDATE user_app_profiles
       SET subscription_tier = ?, subscription_status = 'active', subscription_period_end = ?
       WHERE user_id = ?`,
      [planId, periodEnd, userId]
    );

    await conn.query(
      `UPDATE subscriptions
       SET status = 'active', current_period_start = ?, current_period_end = ?
       WHERE stripe_payment_intent_id = ? AND user_id = ?`,
      [now, periodEnd, paymentIntentId, userId]
    );

    const amountTotal = (intent.amount || 0) / 100;
    await conn.query(
      `INSERT INTO purchases (user_id, plan_id, billing_type, billing_period, amount_total, currency, status, stripe_payment_intent_id, stripe_customer_id, created_at)
       VALUES (?, ?, ?, ?, ?, 'USD', 'completed', ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = 'completed'`,
      [userId, planId, billingType, billingPeriod, amountTotal, paymentIntentId, intent.customer ? String(intent.customer) : null, now]
    );

    await conn.commit();
    await invalidateUserCache(userId);

    return {
      ok: true,
      periodEnd,
      status: 'active',
      tier: planId,
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function getBillingDetails(userId: number): Promise<any> {
  const [[profileRows], [subRows]] = await Promise.all([
    appPool.query<RowDataPacket[]>(
      `SELECT subscription_tier, subscription_status, subscription_period_end,
              stripe_customer_id, stripe_subscription_id, cancel_at_period_end
       FROM user_app_profiles WHERE user_id = ? LIMIT 1`,
      [userId]
    ),
    appPool.query<RowDataPacket[]>(
      `SELECT amount, billing_period, billing_type, cancel_at_period_end,
              currency, current_period_end
       FROM subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
      [userId]
    ),
  ]);

  if (!profileRows || profileRows.length === 0) {
    return {
      amount: 0,
      billing_period: null,
      billing_type: null,
      cancel_at_period_end: false,
      current_period_end: null,
      hasSubscription: false,
      is_one_time: false,
      ok: true,
      status: 'inactive',
      success: true,
      tier: 'free',
    };
  }

  const profile = profileRows[0];
  const latestSub = subRows[0] || null;

  const isPro = profile.subscription_tier === 'pro';
  const isActive = isPro && (profile.subscription_status === 'active' || profile.subscription_status === 'trialing');

  const billingType = latestSub?.billing_type || (profile.stripe_subscription_id ? 'recurring' : 'one_time');
  const billingPeriod = latestSub?.billing_period || 'monthly';
  const isOneTime = billingType === 'one_time';
  const cancelAtPeriodEnd = Boolean(profile.cancel_at_period_end || latestSub?.cancel_at_period_end);

  return {
    amount: latestSub ? Number(latestSub.amount) : (isPro ? 9.99 : 0),
    billing_period: billingPeriod,
    billing_type: billingType,
    cancel_at_period_end: cancelAtPeriodEnd,
    current_period_end: profile.subscription_period_end || latestSub?.current_period_end || null,
    currency: latestSub?.currency || 'USD',
    hasSubscription: isActive,
    is_one_time: isOneTime,
    ok: true,
    status: isActive ? 'active' : 'inactive',
    stripe_subscription_id: profile.stripe_subscription_id || null,
    success: true,
    tier: isPro ? 'pro' : 'free',
  };
}

async function updateSubscriptionRenewal(
  userId: number,
  cancelAtPeriodEnd: boolean
): Promise<{ cancel_at_period_end: boolean; current_period_end: string | null; success: boolean }> {
  const [profileRows] = await appPool.query<RowDataPacket[]>(
    'SELECT stripe_subscription_id, subscription_period_end FROM user_app_profiles WHERE user_id = ? LIMIT 1',
    [userId]
  );
  if (profileRows.length === 0) {
    await ensureUserAppProfile(userId);
  }
  const profile = profileRows[0];

  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      'UPDATE user_app_profiles SET cancel_at_period_end = ? WHERE user_id = ?',
      [cancelAtPeriodEnd ? 1 : 0, userId]
    );

    await conn.query(
      'UPDATE subscriptions SET cancel_at_period_end = ? WHERE user_id = ? AND status = "active"',
      [cancelAtPeriodEnd ? 1 : 0, userId]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await invalidateUserCache(userId);

  if (profile?.stripe_subscription_id) {
    try {
      await getStripeClient().subscriptions.update(profile.stripe_subscription_id, {
        cancel_at_period_end: cancelAtPeriodEnd,
      });
    } catch (err) {
      logger.system.warn('[Subscription] Stripe update warning:', err);
    }
  }

  return {
    cancel_at_period_end: cancelAtPeriodEnd,
    current_period_end: profile?.subscription_period_end || null,
    success: true,
  };
}

async function getUserPurchases(userId: number): Promise<any[]> {
  const [purchaseRows] = await appPool.query<RowDataPacket[]>(
    `SELECT id, plan_id, billing_type, billing_period, amount_total,
            currency, status, stripe_payment_intent_id, stripe_session_id,
            stripe_subscription_id, created_at
     FROM purchases WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
    [userId]
  );

  if (purchaseRows.length > 0) {
    return purchaseRows;
  }

  const [subRows] = await appPool.query<RowDataPacket[]>(
    `SELECT id, plan_id, billing_type, billing_period, amount AS amount_total,
            currency, status, stripe_payment_intent_id, stripe_subscription_id,
            created_at
     FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
    [userId]
  );

  return subRows;
}

async function getPurchaseInvoice(userId: number, purchaseId: number | string): Promise<InvoiceData | null> {
  const [purchaseRows] = await appPool.query<RowDataPacket[]>(
    'SELECT * FROM purchases WHERE id = ? AND user_id = ? LIMIT 1',
    [purchaseId, userId]
  );

  let record = purchaseRows[0] || null;

  if (!record) {
    const [subRows] = await appPool.query<RowDataPacket[]>(
      `SELECT id, plan_id, billing_type, billing_period, amount AS amount_total,
              currency, status, stripe_payment_intent_id, stripe_subscription_id,
              created_at
       FROM subscriptions WHERE id = ? AND user_id = ? LIMIT 1`,
      [purchaseId, userId]
    );
    record = subRows[0] || null;
  }

  if (!record) {
    return null;
  }

  const [userRows] = await centralPool.query<RowDataPacket[]>(
    'SELECT username, email FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  const user = userRows[0] || {};

  let receiptUrl: string | null = null;
  const paymentIntentId = record.stripe_payment_intent_id;
  if (paymentIntentId && config.stripe.secretKey && !config.stripe.secretKey.includes('placeholder')) {
    const receiptCacheKey = `stripe:receipt:${paymentIntentId}`;
    let foundInCache = false;
    try {
      const redis = getRedisClient();
      const cachedUrl = await redis.get(receiptCacheKey);
      if (cachedUrl) {
        receiptUrl = cachedUrl;
        foundInCache = true;
      }
    } catch {}

    if (!foundInCache) {
      try {
        const intent = await getStripeClient().paymentIntents.retrieve(paymentIntentId, {
          expand: ['latest_charge'],
        });
        if (intent.latest_charge && typeof intent.latest_charge !== 'string') {
          receiptUrl = (intent.latest_charge as any).receipt_url || null;
          if (receiptUrl) {
            try {
              const redis = getRedisClient();
              await redis.set(receiptCacheKey, receiptUrl, 'EX', 86400);
            } catch {}
          }
        }
      } catch (stripeErr) {
        logger.app.warn('[Subscription] Could not retrieve Stripe receipt URL:', stripeErr);
      }
    }
  }

  const createdDate = record.created_at ? new Date(record.created_at) : new Date();
  const year = createdDate.getFullYear();
  const paddedId = String(record.id).padStart(6, '0');

  return {
    amount: Number(record.amount_total || record.amount || 0).toFixed(2),
    billingPeriod: record.billing_period || null,
    billingType: record.billing_type || null,
    createdAt: createdDate.toISOString(),
    currency: (record.currency || 'USD').toUpperCase(),
    customerEmail: user.email || '',
    customerName: user.username || 'Customer',
    id: record.id,
    invoiceNumber: `INV-${year}-${paddedId}`,
    planId: record.plan_id || 'pro',
    receiptUrl,
    reference: record.stripe_payment_intent_id || record.stripe_subscription_id || `#${record.id}`,
    status: record.status || 'completed',
  };
}

export {
  confirmSubscriptionPayment,
  createSubscriptionPaymentIntent,
  getBillingDetails,
  getOrCreateStripeCustomer,
  getPurchaseInvoice,
  getUserPurchases,
  getUserSubscriptionInfo,
  updateSubscriptionRenewal
};

export type {
  CreatePaymentIntentParams,
  InvoiceData,
  PaymentIntentResult,
  SubscriptionInfo
};
