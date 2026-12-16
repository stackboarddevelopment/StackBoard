import { acquireDistributedLock, getSharedStripeClient, releaseDistributedLock } from '@boardstack/shared/server';
import { appPool, centralPool } from '../config/database.config.js';
import { calculatePeriodEnd, getPriceAmount, PRO_PLAN } from '../config/subscription-plans.config.js';
import { config } from '../config/env.config.js';
import { ensureUserAppProfile, invalidateUserCache } from './user.service.js';
import { fulfillPixelPaymentIntent } from './canvas.service.js';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import type { RowDataPacket } from 'mysql2';
import type Stripe from 'stripe';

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

let cachedProProductId: string | null = null;

function parseUtcDate(raw?: string | Date | null): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isFinite(raw.getTime()) ? raw : null;
  }
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const iso = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`;
  const parsed = new Date(normalized);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function getStripeClient(): Stripe {
  return getSharedStripeClient(config.stripe.secretKey);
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
  const periodEndDate = parseUtcDate(periodEnd);

  const isActive =
    tier === 'pro' &&
    (status === 'active' || status === 'trialing') &&
    (!periodEndDate || periodEndDate.getTime() > Date.now());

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

  const redis = getRedisClient();
  const lockKey = `lock:stripe:customer:${userId}`;
  const lockToken = await acquireDistributedLock(redis as any, lockKey, 15).catch(() => null);

  try {
    const [recheckRows] = await appPool.query<RowDataPacket[]>(
      'SELECT stripe_customer_id FROM user_app_profiles WHERE user_id = ? LIMIT 1',
      [userId]
    );
    const lockedExistingId = recheckRows[0]?.stripe_customer_id;
    if (lockedExistingId) {
      try {
        const customer = await stripe.customers.retrieve(lockedExistingId);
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

    if (recheckRows.length === 0) {
      await ensureUserAppProfile(userId);
    }
    await appPool.query(
      'UPDATE user_app_profiles SET stripe_customer_id = ? WHERE user_id = ?',
      [customer.id, userId]
    );

    return customer.id;
  } finally {
    if (lockToken) {
      await releaseDistributedLock(redis as any, lockKey, lockToken);
    }
  }
}

async function getOrCreateStripeProProduct(stripe: Stripe): Promise<string> {
  if (cachedProProductId) {
    return cachedProProductId;
  }

  const appCode = config.appCode || 'spriteboard';
  const cacheKey = `stripe:product:${appCode}:pro`;
  const redis = getRedisClient();

  try {
    const fromRedis = await redis.get(cacheKey);
    if (fromRedis) {
      cachedProProductId = fromRedis;
      return fromRedis;
    }
  } catch {}

  const lockKey = `lock:stripe:product:${appCode}:pro`;
  const lockToken = await acquireDistributedLock(redis as any, lockKey, 15).catch(() => null);

  try {
    const products = await stripe.products.list({ active: true, limit: 25 });
    const existing = products.data.find(
      (prod) => prod.metadata?.appCode === appCode && prod.metadata?.planId === 'pro'
    );
    if (existing) {
      cachedProProductId = existing.id;
      await redis.set(cacheKey, existing.id, 'EX', 86400).catch(() => {});
      return existing.id;
    }

    const created = await stripe.products.create({
      description: PRO_PLAN.description,
      metadata: {
        appCode,
        planId: 'pro',
      },
      name: PRO_PLAN.name,
    });
    cachedProProductId = created.id;
    await redis.set(cacheKey, created.id, 'EX', 86400).catch(() => {});
    return created.id;
  } finally {
    if (lockToken) {
      await releaseDistributedLock(redis as any, lockKey, lockToken);
    }
  }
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
  const metadata = {
    billingPeriod: params.billingPeriod,
    billingType: params.billingType,
    planId: params.planId,
    type: 'subscription',
    userId: String(userId),
  };

  let clientSecret = '';
  let paymentIntentId = '';
  let stripeSubscriptionId: string | null = null;

  if (params.billingType === 'recurring') {
    const productId = await getOrCreateStripeProProduct(stripe);
    const interval: 'month' | 'year' = params.billingPeriod === 'yearly' ? 'year' : 'month';
    const subscription = await stripe.subscriptions.create({
      customer: customerId,
      expand: ['latest_invoice.confirmation_secret'],
      items: [
        {
          price_data: {
            currency: 'usd',
            product: productId,
            recurring: {
              interval,
            },
            unit_amount: amountInCents,
          },
        },
      ],
      metadata,
      payment_behavior: 'default_incomplete',
      payment_settings: {
        save_default_payment_method: 'on_subscription',
      },
    });

    stripeSubscriptionId = subscription.id;
    const latestInvoice = typeof subscription.latest_invoice === 'string'
      ? await stripe.invoices.retrieve(subscription.latest_invoice, { expand: ['confirmation_secret'] })
      : subscription.latest_invoice;

    clientSecret = latestInvoice?.confirmation_secret?.client_secret || '';
    if (!clientSecret) {
      throw new Error('Unable to initialize subscription payment intent.');
    }
    const secretSepIndex = clientSecret.indexOf('_secret_');
    paymentIntentId = secretSepIndex > 0 ? clientSecret.slice(0, secretSepIndex) : '';
    if (!paymentIntentId) {
      throw new Error('Unable to resolve subscription payment intent identifier.');
    }

    await stripe.paymentIntents.update(paymentIntentId, {
      metadata: {
        ...metadata,
        subscriptionId: subscription.id,
      },
    });
  } else {
    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountInCents,
      automatic_payment_methods: { enabled: true },
      currency: 'usd',
      customer: customerId,
      description: `${PRO_PLAN.name} - One-time payment ${params.billingPeriod}`,
      metadata,
    });

    if (!paymentIntent.client_secret) {
      throw new Error('Unable to initialize payment intent.');
    }
    clientSecret = paymentIntent.client_secret;
    paymentIntentId = paymentIntent.id;
  }

  const now = new Date();
  const periodEnd = calculatePeriodEnd(now, params.billingType, params.billingPeriod);

  await appPool.query(
    `INSERT INTO subscriptions (user_id, plan_id, billing_type, billing_period, amount, currency, status, stripe_customer_id, stripe_subscription_id, stripe_payment_intent_id, current_period_start, current_period_end)
     VALUES (?, ?, ?, ?, ?, 'USD', 'pending', ?, ?, ?, ?, ?)`,
    [
      userId,
      params.planId,
      params.billingType,
      params.billingPeriod,
      amount,
      customerId,
      stripeSubscriptionId,
      paymentIntentId,
      now,
      periodEnd,
    ]
  );

  return {
    amount,
    billingPeriod: params.billingPeriod,
    billingType: params.billingType,
    clientSecret,
    currency: 'USD',
    paymentIntentId,
    planId: params.planId,
    publishableKey: config.stripe.publishableKey,
  };
}

async function fulfillSubscriptionPaymentIntent(
  intent: Stripe.PaymentIntent,
  expectedUserId?: number
): Promise<{ ok: boolean; periodEnd: Date; status: string; tier: string }> {
  const metaUserId = Number(intent.metadata?.userId);
  const userId = expectedUserId ?? metaUserId;
  if (!userId || !intent.metadata?.userId || intent.metadata.userId !== String(userId)) {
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
  const subscriptionId = intent.metadata?.subscriptionId ? String(intent.metadata.subscriptionId) : null;
  const now = new Date();

  await ensureUserAppProfile(userId);

  const conn = await appPool.getConnection();
  try {
    await conn.beginTransaction();

    const [existingPurchases] = await conn.query<RowDataPacket[]>(
      'SELECT id FROM purchases WHERE stripe_payment_intent_id = ? LIMIT 1 FOR UPDATE',
      [intent.id]
    );

    const [profileRows] = await conn.query<RowDataPacket[]>(
      'SELECT subscription_period_end FROM user_app_profiles WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    const existingEnd = parseUtcDate(profileRows[0]?.subscription_period_end);

    if (existingPurchases.length > 0) {
      await conn.commit();
      await invalidateUserCache(userId);
      return {
        ok: true,
        periodEnd: existingEnd || calculatePeriodEnd(now, billingType, billingPeriod as any),
        status: 'active',
        tier: planId,
      };
    }

    const baseDate = existingEnd && existingEnd.getTime() > now.getTime() ? existingEnd : now;
    const periodEnd = calculatePeriodEnd(baseDate, billingType, billingPeriod as any);

    await conn.query(
      `UPDATE user_app_profiles
       SET subscription_tier = ?,
           subscription_status = 'active',
           subscription_period_end = ?,
           stripe_subscription_id = COALESCE(?, stripe_subscription_id),
           cancel_at_period_end = 0
       WHERE user_id = ?`,
      [planId, periodEnd, subscriptionId, userId]
    );

    await conn.query(
      `UPDATE subscriptions
       SET status = 'active',
           cancel_at_period_end = 0,
           current_period_start = ?,
           current_period_end = ?
       WHERE stripe_payment_intent_id = ? AND user_id = ?`,
      [baseDate, periodEnd, intent.id, userId]
    );

    const amountTotal = (intent.amount || 0) / 100;
    await conn.query(
      `INSERT INTO purchases (user_id, plan_id, billing_type, billing_period, amount_total, currency, status, stripe_payment_intent_id, stripe_subscription_id, stripe_customer_id, created_at)
       VALUES (?, ?, ?, ?, ?, 'USD', 'completed', ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = 'completed'`,
      [
        userId,
        planId,
        billingType,
        billingPeriod,
        amountTotal,
        intent.id,
        subscriptionId,
        intent.customer ? String(intent.customer) : null,
        now,
      ]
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

async function confirmSubscriptionPayment(
  userId: number,
  paymentIntentId: string
): Promise<{ ok: boolean; periodEnd: Date; status: string; tier: string }> {
  const stripe = getStripeClient();
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  return fulfillSubscriptionPaymentIntent(intent, userId);
}

async function handleInvoicePaid(invoice: Stripe.Invoice): Promise<void> {
  if (invoice.billing_reason === 'subscription_create') {
    return;
  }
  const subRef = invoice.parent?.subscription_details?.subscription;
  const subscriptionId = typeof subRef === 'string' ? subRef : subRef?.id;
  if (!subscriptionId) {
    return;
  }

  const [subRows] = await appPool.query<RowDataPacket[]>(
    'SELECT user_id, billing_period FROM subscriptions WHERE stripe_subscription_id = ? ORDER BY id DESC LIMIT 1',
    [subscriptionId]
  );
  const subRow = subRows[0];
  let userId = subRow?.user_id ? Number(subRow.user_id) : 0;

  if (!userId) {
    const [profileRows] = await appPool.query<RowDataPacket[]>(
      'SELECT user_id FROM user_app_profiles WHERE stripe_subscription_id = ? LIMIT 1',
      [subscriptionId]
    );
    userId = profileRows[0]?.user_id ? Number(profileRows[0].user_id) : 0;
  }
  if (!userId) {
    return;
  }

  const billingPeriod = subRow?.billing_period || 'monthly';
  const invoiceRef = invoice.id;
  const linePeriodEndUnix = invoice.lines?.data?.[0]?.period?.end;
  const now = new Date();
  const conn = await appPool.getConnection();

  try {
    await conn.beginTransaction();

    const [existing] = await conn.query<RowDataPacket[]>(
      'SELECT id FROM purchases WHERE stripe_payment_intent_id = ? LIMIT 1 FOR UPDATE',
      [invoiceRef]
    );
    if (existing.length > 0) {
      await conn.commit();
      return;
    }

    const [profileRows] = await conn.query<RowDataPacket[]>(
      'SELECT subscription_period_end FROM user_app_profiles WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    const existingEnd = parseUtcDate(profileRows[0]?.subscription_period_end);
    const baseDate = existingEnd && existingEnd.getTime() > now.getTime() ? existingEnd : now;
    const stripePeriodEnd = linePeriodEndUnix ? new Date(linePeriodEndUnix * 1000) : null;
    const periodEnd =
      stripePeriodEnd && stripePeriodEnd.getTime() > baseDate.getTime()
        ? stripePeriodEnd
        : calculatePeriodEnd(baseDate, 'recurring', billingPeriod);

    await conn.query(
      `UPDATE user_app_profiles
       SET subscription_tier = 'pro',
           subscription_status = 'active',
           subscription_period_end = ?
       WHERE user_id = ?`,
      [periodEnd, userId]
    );

    await conn.query(
      `UPDATE subscriptions
       SET status = 'active', current_period_start = ?, current_period_end = ?
       WHERE stripe_subscription_id = ? AND user_id = ?`,
      [baseDate, periodEnd, subscriptionId, userId]
    );

    await conn.query(
      `INSERT INTO purchases (user_id, plan_id, billing_type, billing_period, amount_total, currency, status, stripe_payment_intent_id, stripe_subscription_id, stripe_customer_id, created_at)
       VALUES (?, 'pro', 'recurring', ?, ?, ?, 'completed', ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = 'completed'`,
      [
        userId,
        billingPeriod,
        (invoice.amount_paid || 0) / 100,
        (invoice.currency || 'USD').toUpperCase(),
        invoiceRef,
        subscriptionId,
        typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id || null,
        now,
      ]
    );

    await conn.commit();
    await invalidateUserCache(userId);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function handleStripeSubscriptionSync(subscription: Stripe.Subscription, isDeleted: boolean): Promise<void> {
  const [rows] = await appPool.query<RowDataPacket[]>(
    'SELECT user_id FROM user_app_profiles WHERE stripe_subscription_id = ? LIMIT 1',
    [subscription.id]
  );
  const userId = rows[0]?.user_id ? Number(rows[0].user_id) : Number(subscription.metadata?.userId || 0);
  if (!userId) {
    return;
  }

  const itemPeriodEndUnix = subscription.items?.data?.[0]?.current_period_end;
  const periodEnd = itemPeriodEndUnix ? new Date(itemPeriodEndUnix * 1000) : null;
  const isCanceledOrInactive =
    isDeleted ||
    ['canceled', 'incomplete_expired', 'unpaid'].includes(subscription.status);
  const nextStatus = isCanceledOrInactive ? 'inactive' : (subscription.status === 'trialing' ? 'trialing' : 'active');
  const nextTier = isCanceledOrInactive ? 'free' : 'pro';
  const cancelAtPeriodEnd = subscription.cancel_at_period_end ? 1 : 0;

  await appPool.query(
    `UPDATE user_app_profiles
     SET subscription_tier = ?,
         subscription_status = ?,
         cancel_at_period_end = ?,
         subscription_period_end = COALESCE(?, subscription_period_end)
     WHERE user_id = ?`,
    [nextTier, nextStatus, cancelAtPeriodEnd, periodEnd, userId]
  );

  await appPool.query(
    `UPDATE subscriptions
     SET status = ?,
         cancel_at_period_end = ?,
         current_period_end = COALESCE(?, current_period_end)
     WHERE stripe_subscription_id = ? AND user_id = ?`,
    [isCanceledOrInactive ? 'canceled' : 'active', cancelAtPeriodEnd, periodEnd, subscription.id, userId]
  );

  await invalidateUserCache(userId);
}

async function handleStripeWebhook(rawBody: Buffer, signature: string): Promise<{ received: boolean }> {
  if (!config.stripe.webhookSecret) {
    throw new Error('Stripe webhook secret is not configured.');
  }

  const stripe = getStripeClient();
  const event = stripe.webhooks.constructEvent(rawBody, signature, config.stripe.webhookSecret);

  switch (event.type) {
    case 'payment_intent.succeeded': {
      const intent = event.data.object as Stripe.PaymentIntent;
      if (intent.metadata?.planId === 'pro') {
        await fulfillSubscriptionPaymentIntent(intent);
      } else if (intent.metadata?.purchaseType === 'pixel') {
        await fulfillPixelPaymentIntent(intent);
      }
      break;
    }
    case 'invoice.paid': {
      await handleInvoicePaid(event.data.object as Stripe.Invoice);
      break;
    }
    case 'customer.subscription.updated': {
      await handleStripeSubscriptionSync(event.data.object as Stripe.Subscription, false);
      break;
    }
    case 'customer.subscription.deleted': {
      await handleStripeSubscriptionSync(event.data.object as Stripe.Subscription, true);
      break;
    }
    default:
      break;
  }

  return { received: true };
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
       FROM subscriptions WHERE user_id = ? AND status != 'pending' ORDER BY id DESC LIMIT 1`,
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
  const periodEndRaw = profile.subscription_period_end || latestSub?.current_period_end || null;
  const periodEndDate = parseUtcDate(periodEndRaw);
  const notExpired = !periodEndDate || periodEndDate.getTime() > Date.now();

  const isPro = profile.subscription_tier === 'pro' && notExpired;
  const isActive = isPro && (profile.subscription_status === 'active' || profile.subscription_status === 'trialing');

  const billingType = latestSub?.billing_type || (profile.stripe_subscription_id ? 'recurring' : 'one_time');
  const billingPeriod = latestSub?.billing_period || 'monthly';
  const isOneTime = billingType === 'one_time';
  const cancelAtPeriodEnd = Boolean(profile.cancel_at_period_end || latestSub?.cancel_at_period_end);
  const fallbackAmount = getPriceAmount(
    billingType === 'recurring' ? 'recurring' : 'one_time',
    billingPeriod as any
  );

  return {
    amount: latestSub ? Number(latestSub.amount) : (isPro ? fallbackAmount : 0),
    billing_period: billingPeriod,
    billing_type: billingType,
    cancel_at_period_end: cancelAtPeriodEnd,
    current_period_end: periodEndRaw,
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

  if (!profile?.stripe_subscription_id) {
    throw new Error('No active recurring subscription found.');
  }

  await getStripeClient().subscriptions.update(profile.stripe_subscription_id, {
    cancel_at_period_end: cancelAtPeriodEnd,
  });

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
     FROM purchases WHERE user_id = ? AND status != 'pending' ORDER BY created_at DESC LIMIT 100`,
    [userId]
  );

  if (purchaseRows.length > 0) {
    return purchaseRows;
  }

  const [subRows] = await appPool.query<RowDataPacket[]>(
    `SELECT id, plan_id, billing_type, billing_period, amount AS amount_total,
            currency, status, stripe_payment_intent_id, stripe_subscription_id,
            created_at
     FROM subscriptions WHERE user_id = ? AND status != 'pending' ORDER BY created_at DESC LIMIT 100`,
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
  if (paymentIntentId && Boolean(config.stripe.secretKey)) {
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

    if (!foundInCache && paymentIntentId.startsWith('pi_')) {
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

  const createdDate = parseUtcDate(record.created_at) || new Date();
  const year = createdDate.getUTCFullYear();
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
  handleStripeWebhook,
  updateSubscriptionRenewal
};

export type {
  CreatePaymentIntentParams,
  InvoiceData,
  PaymentIntentResult,
  SubscriptionInfo
};
