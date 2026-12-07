import { appPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import { logger } from '../utils/logger.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import Stripe from 'stripe';

const MAX_DONATION_CENTS = 50000000;
const MIN_DONATION_CENTS = 100;
const STRIPE_PAYMENT_INTENT_ID_REGEX = /^pi_[A-Za-z0-9_]+$/;

const stripe = new Stripe(config.stripe.secretKey || '', {
  apiVersion: '2025-02-24.acacia' as any,
});

let supportTableEnsured = false;

class SupportDonationError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400, code = 'SUPPORT_DONATION_ERROR') {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface CreateSupportDonationIntentParams {
  amountCents: number;
  donorEmail: string | null;
  donorName: string | null;
  userId: number | null;
}

interface SupportDonationIntentResult {
  amountCents: number;
  clientSecret: string;
  currency: string;
  paymentIntentId: string;
  publishableKey: string;
}

interface ConfirmSupportDonationResult {
  amountCents: number;
  currency: string;
  paymentIntentId: string;
  status: 'completed' | 'processing';
}

async function ensureSupportDonationsTable(): Promise<void> {
  if (supportTableEnsured) {
    return;
  }

  await appPool.query(`
    CREATE TABLE IF NOT EXISTS support_donations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NULL,
      donor_name VARCHAR(120) NULL,
      donor_email VARCHAR(255) NULL,
      amount_cents INT UNSIGNED NOT NULL,
      currency VARCHAR(10) NOT NULL DEFAULT 'USD',
      status VARCHAR(32) NOT NULL DEFAULT 'pending',
      stripe_payment_intent_id VARCHAR(255) NOT NULL,
      stripe_charge_id VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE INDEX idx_support_donations_intent (stripe_payment_intent_id),
      INDEX idx_support_donations_user (user_id),
      INDEX idx_support_donations_status_date (status, created_at DESC)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const [cols] = await appPool.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'support_donations'
       AND COLUMN_NAME IN ('donor_name', 'stripe_charge_id')`
  );
  const existingCols = new Set(cols.map((row) => String(row.COLUMN_NAME)));
  if (!existingCols.has('donor_name')) {
    await appPool.query('ALTER TABLE support_donations ADD COLUMN donor_name VARCHAR(120) NULL AFTER user_id');
  }
  if (!existingCols.has('stripe_charge_id')) {
    await appPool.query('ALTER TABLE support_donations ADD COLUMN stripe_charge_id VARCHAR(255) NULL AFTER stripe_payment_intent_id');
  }

  supportTableEnsured = true;
}

async function createSupportDonationIntent(
  params: CreateSupportDonationIntentParams
): Promise<SupportDonationIntentResult> {
  const { amountCents, donorEmail, donorName, userId } = params;

  if (!Number.isInteger(amountCents) || amountCents < MIN_DONATION_CENTS || amountCents > MAX_DONATION_CENTS) {
    throw new SupportDonationError(
      'Donation amount must be between $1.00 and $500,000.00 USD.',
      400,
      'INVALID_AMOUNT'
    );
  }

  if (!config.stripe.secretKey || !config.stripe.publishableKey) {
    throw new SupportDonationError(
      'Payment gateway is temporarily unavailable.',
      503,
      'STRIPE_NOT_CONFIGURED'
    );
  }

  await ensureSupportDonationsTable();

  const normalizedName = typeof donorName === 'string' && donorName.trim()
    ? donorName.trim().slice(0, 120)
    : null;
  const normalizedEmail = typeof donorEmail === 'string' && donorEmail.trim()
    ? donorEmail.trim().toLowerCase().slice(0, 255)
    : null;
  const normalizedUserId = typeof userId === 'number' && Number.isInteger(userId) && userId > 0
    ? userId
    : null;

  const paymentIntent = await stripe.paymentIntents.create({
    amount: amountCents,
    automatic_payment_methods: { enabled: true },
    currency: 'usd',
    description: 'SpriteBoard Support Donation',
    metadata: {
      app_code: config.appCode || 'spriteboard',
      donorName: normalizedName ? normalizedName.slice(0, 100) : '',
      type: 'support_donation',
      userId: normalizedUserId ? String(normalizedUserId) : '',
    },
    receipt_email: normalizedEmail || undefined,
  });

  if (!paymentIntent.client_secret) {
    throw new SupportDonationError(
      'Failed to initialize Stripe PaymentIntent.',
      502,
      'STRIPE_INTENT_ERROR'
    );
  }

  await appPool.query(
    `INSERT INTO support_donations
       (user_id, donor_name, donor_email, amount_cents, currency, status, stripe_payment_intent_id)
     VALUES (?, ?, ?, ?, 'USD', 'pending', ?)
     ON DUPLICATE KEY UPDATE
       amount_cents = VALUES(amount_cents),
       donor_name = COALESCE(VALUES(donor_name), donor_name),
       donor_email = COALESCE(VALUES(donor_email), donor_email),
       updated_at = CURRENT_TIMESTAMP`,
    [normalizedUserId, normalizedName, normalizedEmail, amountCents, paymentIntent.id]
  );

  return {
    amountCents,
    clientSecret: paymentIntent.client_secret,
    currency: 'USD',
    paymentIntentId: paymentIntent.id,
    publishableKey: config.stripe.publishableKey,
  };
}

async function confirmSupportDonationPayment(
  paymentIntentId: string,
  verifiedIntent?: Stripe.PaymentIntent
): Promise<ConfirmSupportDonationResult> {
  const cleanId = String(paymentIntentId || '').trim();
  if (!STRIPE_PAYMENT_INTENT_ID_REGEX.test(cleanId)) {
    throw new SupportDonationError('Invalid PaymentIntent identifier.', 400, 'INVALID_PAYMENT_INTENT');
  }

  if (!verifiedIntent && !config.stripe.secretKey) {
    throw new SupportDonationError('Payment gateway is temporarily unavailable.', 503, 'STRIPE_NOT_CONFIGURED');
  }

  await ensureSupportDonationsTable();

  const pi = verifiedIntent || await stripe.paymentIntents.retrieve(cleanId, {
    expand: ['latest_charge'],
  });

  if (pi.metadata?.type !== 'support_donation') {
    throw new SupportDonationError('PaymentIntent does not correspond to a support donation.', 400, 'INVALID_PAYMENT_TYPE');
  }

  if (String(pi.currency || '').toLowerCase() !== 'usd') {
    throw new SupportDonationError('Unsupported payment currency.', 400, 'UNSUPPORTED_CURRENCY');
  }

  if (pi.status === 'processing') {
    return {
      amountCents: Number(pi.amount || 0),
      currency: 'USD',
      paymentIntentId: pi.id,
      status: 'processing',
    };
  }

  if (pi.status !== 'succeeded') {
    throw new SupportDonationError('Payment has not completed yet.', 400, 'PAYMENT_NOT_SUCCEEDED');
  }

  const verifiedAmountCents = Number(pi.amount_received && pi.amount_received > 0 ? pi.amount_received : pi.amount);
  const parsedUserId = Number(pi.metadata?.userId || 0);
  const normalizedUserId = Number.isInteger(parsedUserId) && parsedUserId > 0 ? parsedUserId : null;
  const latestChargeObj = typeof pi.latest_charge === 'object' && pi.latest_charge ? pi.latest_charge : null;
  const stripeChargeId = typeof pi.latest_charge === 'string'
    ? pi.latest_charge
    : (latestChargeObj?.id || null);
  const rawDonorName = latestChargeObj?.billing_details?.name || pi.metadata?.donorName || '';
  const donorName = typeof rawDonorName === 'string' && rawDonorName.trim()
    ? rawDonorName.trim().slice(0, 120)
    : null;
  const rawDonorEmail = pi.receipt_email || latestChargeObj?.billing_details?.email || '';
  const donorEmail = typeof rawDonorEmail === 'string' && rawDonorEmail.trim()
    ? rawDonorEmail.trim().toLowerCase().slice(0, 255)
    : null;

  await appPool.query(
    `INSERT INTO support_donations
       (user_id, donor_name, donor_email, amount_cents, currency, status, stripe_payment_intent_id, stripe_charge_id)
     VALUES (?, ?, ?, ?, 'USD', 'completed', ?, ?)
     ON DUPLICATE KEY UPDATE
       amount_cents = VALUES(amount_cents),
       donor_name = COALESCE(VALUES(donor_name), donor_name),
       donor_email = COALESCE(VALUES(donor_email), donor_email),
       stripe_charge_id = COALESCE(VALUES(stripe_charge_id), stripe_charge_id),
       status = IF(status = 'refunded', 'refunded', 'completed'),
       updated_at = CURRENT_TIMESTAMP`,
    [normalizedUserId, donorName, donorEmail, verifiedAmountCents, pi.id, stripeChargeId]
  );

  logger.app.info(`[Support] Confirmed donation ${pi.id} (${verifiedAmountCents} USD cents)`);

  return {
    amountCents: verifiedAmountCents,
    currency: 'USD',
    paymentIntentId: pi.id,
    status: 'completed',
  };
}

async function handleSupportDonationFailedOrCancelledByPaymentIntent(
  paymentIntentId: string,
  nextStatus: 'cancelled' | 'failed'
): Promise<boolean> {
  if (!STRIPE_PAYMENT_INTENT_ID_REGEX.test(paymentIntentId)) {
    return false;
  }

  await ensureSupportDonationsTable();
  const [result] = await appPool.query<ResultSetHeader>(
    `UPDATE support_donations
     SET status = ?, updated_at = CURRENT_TIMESTAMP
     WHERE stripe_payment_intent_id = ? AND status = 'pending'`,
    [nextStatus, paymentIntentId]
  );
  return result.affectedRows > 0;
}

async function handleSupportDonationRefundByPaymentIntent(
  paymentIntentId: string
): Promise<boolean> {
  if (!STRIPE_PAYMENT_INTENT_ID_REGEX.test(paymentIntentId)) {
    return false;
  }

  await ensureSupportDonationsTable();
  const [result] = await appPool.query<ResultSetHeader>(
    `UPDATE support_donations
     SET status = 'refunded', updated_at = CURRENT_TIMESTAMP
     WHERE stripe_payment_intent_id = ? AND status != 'refunded'`,
    [paymentIntentId]
  );
  return result.affectedRows > 0;
}

export {
  confirmSupportDonationPayment,
  createSupportDonationIntent,
  handleSupportDonationFailedOrCancelledByPaymentIntent,
  handleSupportDonationRefundByPaymentIntent,
  MAX_DONATION_CENTS,
  MIN_DONATION_CENTS,
  SupportDonationError
};

export type {
  ConfirmSupportDonationResult,
  CreateSupportDonationIntentParams,
  SupportDonationIntentResult
};
