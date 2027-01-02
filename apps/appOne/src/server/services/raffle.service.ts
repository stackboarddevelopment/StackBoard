import {
  getCachedJson,
  getCacheVersion,
  invalidateRaffleCache,
  PUBLIC_RAFFLES_LIST_KEY,
  setCachedJson,
} from './cache.service.js';
import crypto from 'crypto';
import { deleteFromS3 } from './s3.service.js';
import {
  getBankAccountIdsByRaffleIds,
  listBankAccountsForRaffle,
  setBankAccountsForRaffle,
} from './bank-account.service.js';
import {
  getActiveRaffleSummaryByUuid,
  getPaidTicketsCountForRaffle,
  getTakenTicketsCountForRaffle,
  isCutoffPassed,
  releaseExpiredReservationsThrottled,
} from './order.service.js';
import { pool } from '../config/database.config.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

type RaffleStatus = 'active' | 'closed' | 'completed' | 'draft' | 'rescheduled';

interface RaffleRow extends RowDataPacket {
  created_at: string;
  created_by: number | null;
  currency: string;
  cutoff_date: string;
  description: string | null;
  end_date: string;
  id: number;
  main_photo_url: string | null;
  min_paid_percent: number | null;
  name: string;
  secondary_photos_json: unknown;
  show_paid_progress: number | boolean;
  status: RaffleStatus;
  ticket_count: number;
  ticket_price: number | string;
  updated_at: string;
  uuid: string;
}

interface RaffleRecord {
  bank_account_ids: number[];
  created_at: string;
  created_by: number | null;
  currency: string;
  cutoff_date: string;
  description: string;
  end_date: string;
  id: number;
  in_review_tickets_count: number;
  main_photo_url: string | null;
  min_paid_percent: number | null;
  name: string;
  paid_percent: number;
  paid_tickets_count: number;
  secondary_photos: string[];
  show_paid_progress: boolean;
  status: RaffleStatus;
  ticket_count: number;
  ticket_price: number;
  updated_at: string;
  uuid: string;
}

interface PublicRaffleRecord {
  created_at: string;
  currency: string;
  cutoff_date: string;
  description: string;
  end_date: string;
  main_photo_url: string | null;
  min_paid_percent: number | null;
  name: string;
  secondary_photos: string[];
  show_paid_progress: boolean;
  status: RaffleStatus;
  ticket_count: number;
  ticket_price: number;
  uuid: string;
}

interface PublicRaffleDetailRecord extends PublicRaffleRecord {
  available_count: number;
  bank_accounts_count: number;
  is_cutoff_passed: boolean;
  paid_percent: number;
  paid_tickets_count: number;
  taken_count: number;
}

interface RaffleMutationInput {
  bank_account_ids?: unknown;
  currency?: unknown;
  cutoff_date: unknown;
  description?: unknown;
  end_date: unknown;
  main_photo_url?: unknown;
  min_paid_percent?: unknown;
  name: unknown;
  secondary_photos?: unknown;
  show_paid_progress?: unknown;
  status?: unknown;
  ticket_count: unknown;
  ticket_price: unknown;
}

interface ValidatedRaffleData {
  currency: string;
  cutoff_date: string;
  description: string | null;
  end_date: string;
  main_photo_url: string | null;
  min_paid_percent: number | null;
  name: string;
  secondary_photos: string[];
  show_paid_progress: boolean;
  status: RaffleStatus;
  ticket_count: number;
  ticket_price: number;
}

class RaffleServiceError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(message: string, code: string, status = 400) {
    super(message);
    this.name = 'RaffleServiceError';
    this.code = code;
    this.status = status;
  }
}

const ALLOWED_STATUSES: ReadonlySet<RaffleStatus> = new Set(['draft', 'active', 'rescheduled', 'closed', 'completed']);
const CURRENCY_PATTERN = /^[A-Z]{3,10}$/;
const MAX_PHOTO_URL_LENGTH = 512;
const MAX_SECONDARY_PHOTOS = 20;
const RAFFLE_SELECT_COLUMNS =
  'id, uuid, name, description, cutoff_date, end_date, ticket_count, ticket_price, currency, main_photo_url, secondary_photos_json, min_paid_percent, show_paid_progress, status, created_by, created_at, updated_at';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeDateTime(raw: unknown, code: string, label: string): { formatted: string; timestamp: number } {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new RaffleServiceError(`${label} is required.`, code, 400);
  }
  const trimmed = raw.trim();
  const hasExplicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const parsed = new Date(hasExplicitZone ? normalized : `${normalized}Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new RaffleServiceError(`Invalid ${label} format.`, code, 400);
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    formatted: `${parsed.getUTCFullYear()}-${pad(parsed.getUTCMonth() + 1)}-${pad(parsed.getUTCDate())} ${pad(parsed.getUTCHours())}:${pad(parsed.getUTCMinutes())}:${pad(parsed.getUTCSeconds())}`,
    timestamp: parsed.getTime(),
  };
}

function normalizePhotoUrl(raw: unknown, code: string, label: string): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (typeof raw !== 'string') {
    throw new RaffleServiceError(`${label} must be a valid URL.`, code, 400);
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > MAX_PHOTO_URL_LENGTH) {
    throw new RaffleServiceError(`${label} cannot exceed ${MAX_PHOTO_URL_LENGTH} characters.`, code, 400);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new RaffleServiceError(`${label} must be a valid HTTP or HTTPS URL.`, code, 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new RaffleServiceError(`${label} must use HTTP or HTTPS.`, code, 400);
  }
  return trimmed;
}

function normalizeSecondaryPhotos(raw: unknown): string[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  let items: unknown[];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) {
        throw new RaffleServiceError('Secondary photos must be a list of URLs.', 'INVALID_SECONDARY_PHOTOS', 400);
      }
      items = parsed;
    } catch (err) {
      if (err instanceof RaffleServiceError) throw err;
      throw new RaffleServiceError('Secondary photos must be a valid list of URLs.', 'INVALID_SECONDARY_PHOTOS', 400);
    }
  } else {
    throw new RaffleServiceError('Secondary photos must be a list of URLs.', 'INVALID_SECONDARY_PHOTOS', 400);
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const normalized = normalizePhotoUrl(item, 'INVALID_SECONDARY_PHOTOS', 'Secondary photo URL');
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
      if (result.length > MAX_SECONDARY_PHOTOS) {
        throw new RaffleServiceError(
          `Secondary photos cannot exceed ${MAX_SECONDARY_PHOTOS} items.`,
          'INVALID_SECONDARY_PHOTOS',
          400
        );
      }
    }
  }
  return result;
}

function parseSecondaryPhotosJson(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function validateRaffleInput(input: RaffleMutationInput): ValidatedRaffleData {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length < 2 || name.length > 150) {
    throw new RaffleServiceError('Raffle name must be between 2 and 150 characters.', 'INVALID_NAME', 400);
  }

  let description: string | null = null;
  if (input.description !== undefined && input.description !== null) {
    if (typeof input.description !== 'string') {
      throw new RaffleServiceError('Description must be a string.', 'INVALID_DESCRIPTION', 400);
    }
    const trimmed = input.description.trim();
    if (trimmed.length > 5000) {
      throw new RaffleServiceError('Description cannot exceed 5000 characters.', 'INVALID_DESCRIPTION', 400);
    }
    description = trimmed || null;
  }

  const cutoff = normalizeDateTime(input.cutoff_date, 'INVALID_DATES', 'Cutoff date');
  const end = normalizeDateTime(input.end_date, 'INVALID_DATES', 'End date');
  if (cutoff.timestamp > end.timestamp) {
    throw new RaffleServiceError('Cutoff date must be earlier than or equal to end date.', 'CUTOFF_AFTER_END', 400);
  }

  const ticketCount = Number(input.ticket_count);
  if (!Number.isInteger(ticketCount) || ticketCount < 1 || ticketCount > 10000000) {
    throw new RaffleServiceError('Ticket count must be an integer between 1 and 10,000,000.', 'INVALID_TICKET_COUNT', 400);
  }

  const ticketPrice = Number(input.ticket_price);
  if (!Number.isFinite(ticketPrice) || ticketPrice < 0 || ticketPrice > 99999999.99) {
    throw new RaffleServiceError('Ticket price must be a valid non-negative number.', 'INVALID_TICKET_PRICE', 400);
  }
  const roundedPrice = Math.round(ticketPrice * 100) / 100;

  const rawCurrency = typeof input.currency === 'string' && input.currency.trim()
    ? input.currency.trim().toUpperCase()
    : 'MXN';
  if (!CURRENCY_PATTERN.test(rawCurrency)) {
    throw new RaffleServiceError('Invalid currency code.', 'INVALID_CURRENCY', 400);
  }

  const rawStatus = typeof input.status === 'string' && input.status.trim()
    ? (input.status.trim().toLowerCase() as RaffleStatus)
    : 'active';
  if (!ALLOWED_STATUSES.has(rawStatus)) {
    throw new RaffleServiceError('Invalid raffle status.', 'INVALID_STATUS', 400);
  }

  const mainPhotoUrl = normalizePhotoUrl(input.main_photo_url, 'INVALID_MAIN_PHOTO', 'Main photo URL');
  const secondaryPhotos = normalizeSecondaryPhotos(input.secondary_photos);

  let minPaidPercent: number | null = null;
  if (input.min_paid_percent !== undefined && input.min_paid_percent !== null && String(input.min_paid_percent).trim() !== '') {
    const parsedMin = Number(input.min_paid_percent);
    if (!Number.isInteger(parsedMin) || parsedMin < 0 || parsedMin > 100) {
      throw new RaffleServiceError('Minimum paid percentage must be an integer between 0 and 100.', 'INVALID_MIN_PAID_PERCENT', 400);
    }
    minPaidPercent = parsedMin === 0 ? null : parsedMin;
  }

  const showPaidProgress = Boolean(input.show_paid_progress);

  return {
    currency: rawCurrency,
    cutoff_date: cutoff.formatted,
    description,
    end_date: end.formatted,
    main_photo_url: mainPhotoUrl,
    min_paid_percent: minPaidPercent,
    name,
    secondary_photos: secondaryPhotos,
    show_paid_progress: showPaidProgress,
    status: rawStatus,
    ticket_count: ticketCount,
    ticket_price: roundedPrice,
  };
}

function computePaidPercent(paidCount: number, ticketCount: number): number {
  if (ticketCount <= 0 || paidCount <= 0) return 0;
  return Math.min(100, Math.round((paidCount / ticketCount) * 1000) / 10);
}

function mapRaffleRow(
  row: RaffleRow,
  bankAccountIds: number[] = [],
  paidCount = 0,
  inReviewCount = 0
): RaffleRecord {
  const ticketCount = Number(row.ticket_count);
  return {
    bank_account_ids: bankAccountIds,
    created_at: row.created_at,
    created_by: row.created_by ?? null,
    currency: row.currency,
    cutoff_date: row.cutoff_date,
    description: row.description || '',
    end_date: row.end_date,
    id: row.id,
    in_review_tickets_count: inReviewCount,
    main_photo_url: row.main_photo_url || null,
    min_paid_percent: row.min_paid_percent !== null && row.min_paid_percent !== undefined ? Number(row.min_paid_percent) : null,
    name: row.name,
    paid_percent: computePaidPercent(paidCount, ticketCount),
    paid_tickets_count: paidCount,
    secondary_photos: parseSecondaryPhotosJson(row.secondary_photos_json),
    show_paid_progress: Boolean(row.show_paid_progress),
    status: row.status,
    ticket_count: ticketCount,
    ticket_price: Number(row.ticket_price),
    updated_at: row.updated_at,
    uuid: row.uuid,
  };
}

function mapPublicRaffleRow(row: RaffleRow): PublicRaffleRecord {
  const mapped = mapRaffleRow(row);
  return {
    created_at: mapped.created_at,
    currency: mapped.currency,
    cutoff_date: mapped.cutoff_date,
    description: mapped.description,
    end_date: mapped.end_date,
    main_photo_url: mapped.main_photo_url,
    min_paid_percent: mapped.min_paid_percent,
    name: mapped.name,
    secondary_photos: mapped.secondary_photos,
    show_paid_progress: mapped.show_paid_progress,
    status: mapped.status,
    ticket_count: mapped.ticket_count,
    ticket_price: mapped.ticket_price,
    uuid: mapped.uuid,
  };
}

function collectPhotoUrls(mainPhotoUrl: string | null, secondaryPhotos: string[]): string[] {
  const urls: string[] = [];
  if (mainPhotoUrl) urls.push(mainPhotoUrl);
  for (const url of secondaryPhotos) {
    if (url) urls.push(url);
  }
  return urls;
}

async function getOrderCountsByRaffleIds(
  raffleIds: number[]
): Promise<Map<number, { inReview: number; paid: number }>> {
  const map = new Map<number, { inReview: number; paid: number }>();
  if (raffleIds.length === 0) return map;
  const placeholders = raffleIds.map(() => '?').join(', ');
  const [rows] = await pool.execute<Array<RowDataPacket & { in_review_tickets: number; paid_tickets: number; raffle_id: number }>>(
    `SELECT
       raffle_id,
       COALESCE(SUM(CASE WHEN status = 'approved' THEN ticket_count ELSE 0 END), 0) AS paid_tickets,
       COALESCE(SUM(CASE WHEN status = 'in_review' THEN ticket_count ELSE 0 END), 0) AS in_review_tickets
     FROM ticket_orders
     WHERE raffle_id IN (${placeholders}) AND status IN ('approved', 'in_review')
     GROUP BY raffle_id`,
    raffleIds
  );
  for (const row of rows) {
    map.set(Number(row.raffle_id), {
      inReview: Number(row.in_review_tickets || 0),
      paid: Number(row.paid_tickets || 0),
    });
  }
  return map;
}

async function listRaffles(search = ''): Promise<RaffleRecord[]> {
  const trimmed = search.trim();
  let rows: RaffleRow[];
  if (trimmed) {
    const like = `%${trimmed}%`;
    const [found] = await pool.execute<RaffleRow[]>(
      `SELECT ${RAFFLE_SELECT_COLUMNS} FROM raffles WHERE name LIKE ? OR uuid LIKE ? OR description LIKE ? ORDER BY created_at DESC, id DESC`,
      [like, like, like]
    );
    rows = found;
  } else {
    const [found] = await pool.execute<RaffleRow[]>(
      `SELECT ${RAFFLE_SELECT_COLUMNS} FROM raffles ORDER BY created_at DESC, id DESC`
    );
    rows = found;
  }

  const ids = rows.map((row) => row.id);
  const [bankMap, countsMap] = await Promise.all([
    getBankAccountIdsByRaffleIds(ids),
    getOrderCountsByRaffleIds(ids),
  ]);
  return rows.map((row) => {
    const stats = countsMap.get(row.id) || { inReview: 0, paid: 0 };
    return mapRaffleRow(row, bankMap.get(row.id) || [], stats.paid, stats.inReview);
  });
}

async function listActiveRaffles(): Promise<PublicRaffleRecord[]> {
  const cached = await getCachedJson<PublicRaffleRecord[]>(PUBLIC_RAFFLES_LIST_KEY);
  if (cached) {
    return cached;
  }

  const [rows] = await pool.execute<RaffleRow[]>(
    `SELECT ${RAFFLE_SELECT_COLUMNS} FROM raffles WHERE status IN ('active', 'rescheduled') ORDER BY created_at DESC, id DESC`
  );
  const mapped = rows.map(mapPublicRaffleRow);
  await setCachedJson(PUBLIC_RAFFLES_LIST_KEY, mapped, 30);
  return mapped;
}

async function getPublicRaffleByUuid(uuid: string): Promise<PublicRaffleDetailRecord | null> {
  if (!UUID_PATTERN.test(uuid)) {
    return null;
  }

  const summary = await getActiveRaffleSummaryByUuid(uuid);
  if (!summary) {
    return null;
  }

  await releaseExpiredReservationsThrottled(summary.id);

  const version = await getCacheVersion(`raffle:${summary.id}`);
  const cacheKey = `raffle:${summary.id}:v${version}:meta`;
  const cached = await getCachedJson<Omit<PublicRaffleDetailRecord, 'is_cutoff_passed'>>(cacheKey);
  if (cached) {
    return {
      ...cached,
      is_cutoff_passed: isCutoffPassed(cached.cutoff_date),
    };
  }

  const [rows] = await pool.execute<RaffleRow[]>(
    `SELECT ${RAFFLE_SELECT_COLUMNS} FROM raffles WHERE id = ? AND status IN ('active', 'rescheduled') LIMIT 1`,
    [summary.id]
  );
  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];
  const base = mapPublicRaffleRow(row);
  const [takenCount, paidCount, linkedAccounts] = await Promise.all([
    getTakenTicketsCountForRaffle(row.id),
    getPaidTicketsCountForRaffle(row.id),
    listBankAccountsForRaffle(row.id, true),
  ]);
  const availableCount = Math.max(0, base.ticket_count - takenCount);

  const payload: Omit<PublicRaffleDetailRecord, 'is_cutoff_passed'> = {
    ...base,
    available_count: availableCount,
    bank_accounts_count: linkedAccounts.length,
    paid_percent: computePaidPercent(paidCount, base.ticket_count),
    paid_tickets_count: paidCount,
    taken_count: takenCount,
  };

  await setCachedJson(cacheKey, payload, 45);

  return {
    ...payload,
    is_cutoff_passed: isCutoffPassed(base.cutoff_date),
  };
}

async function getRaffleByUuid(uuid: string): Promise<RaffleRecord | null> {
  if (!UUID_PATTERN.test(uuid)) {
    return null;
  }
  const [rows] = await pool.execute<RaffleRow[]>(
    `SELECT ${RAFFLE_SELECT_COLUMNS} FROM raffles WHERE uuid = ? LIMIT 1`,
    [uuid]
  );
  if (rows.length === 0) {
    return null;
  }
  const id = rows[0].id;
  const [bankMap, countsMap] = await Promise.all([
    getBankAccountIdsByRaffleIds([id]),
    getOrderCountsByRaffleIds([id]),
  ]);
  const stats = countsMap.get(id) || { inReview: 0, paid: 0 };
  return mapRaffleRow(rows[0], bankMap.get(id) || [], stats.paid, stats.inReview);
}

async function createRaffle(input: RaffleMutationInput, createdBy: number | null): Promise<RaffleRecord> {
  const validated = validateRaffleInput(input);
  const uuid = crypto.randomUUID();

  const [insertRes] = await pool.execute<ResultSetHeader>(
    'INSERT INTO raffles (uuid, name, description, cutoff_date, end_date, ticket_count, ticket_price, currency, main_photo_url, secondary_photos_json, min_paid_percent, show_paid_progress, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      uuid,
      validated.name,
      validated.description,
      validated.cutoff_date,
      validated.end_date,
      validated.ticket_count,
      validated.ticket_price,
      validated.currency,
      validated.main_photo_url,
      JSON.stringify(validated.secondary_photos),
      validated.min_paid_percent,
      validated.show_paid_progress ? 1 : 0,
      validated.status,
      createdBy,
    ]
  );

  if (input.bank_account_ids !== undefined) {
    await setBankAccountsForRaffle(insertRes.insertId, input.bank_account_ids);
  }

  await invalidateRaffleCache(insertRes.insertId, uuid);

  const created = await getRaffleByUuid(uuid);
  if (!created) {
    throw new RaffleServiceError('Failed to load created raffle.', 'CREATE_FAILED', 500);
  }
  return created;
}

async function updateRaffle(uuid: string, input: RaffleMutationInput): Promise<RaffleRecord> {
  const existing = await getRaffleByUuid(uuid);
  if (!existing) {
    throw new RaffleServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const validated = validateRaffleInput(input);

  await pool.execute<ResultSetHeader>(
    'UPDATE raffles SET name = ?, description = ?, cutoff_date = ?, end_date = ?, ticket_count = ?, ticket_price = ?, currency = ?, main_photo_url = ?, secondary_photos_json = ?, min_paid_percent = ?, show_paid_progress = ?, status = ? WHERE uuid = ?',
    [
      validated.name,
      validated.description,
      validated.cutoff_date,
      validated.end_date,
      validated.ticket_count,
      validated.ticket_price,
      validated.currency,
      validated.main_photo_url,
      JSON.stringify(validated.secondary_photos),
      validated.min_paid_percent,
      validated.show_paid_progress ? 1 : 0,
      validated.status,
      uuid,
    ]
  );

  if (input.bank_account_ids !== undefined) {
    await setBankAccountsForRaffle(existing.id, input.bank_account_ids);
  }

  const nextUrlSet = new Set(collectPhotoUrls(validated.main_photo_url, validated.secondary_photos));
  const previousUrls = collectPhotoUrls(existing.main_photo_url, existing.secondary_photos);
  const removedUrls = previousUrls.filter((url) => !nextUrlSet.has(url));
  if (removedUrls.length > 0) {
    await Promise.allSettled(removedUrls.map((url) => deleteFromS3(url)));
  }

  await invalidateRaffleCache(existing.id, uuid);

  const updated = await getRaffleByUuid(uuid);
  if (!updated) {
    throw new RaffleServiceError('Failed to load updated raffle.', 'UPDATE_FAILED', 500);
  }
  return updated;
}

async function deleteRaffle(uuid: string): Promise<void> {
  const existing = await getRaffleByUuid(uuid);
  if (!existing) {
    throw new RaffleServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const [paidRows] = await pool.execute<Array<RowDataPacket & { total: number }>>(
    "SELECT COUNT(*) AS total FROM ticket_orders WHERE raffle_id = ? AND status IN ('approved', 'in_review')",
    [existing.id]
  );
  if (Number(paidRows[0]?.total || 0) > 0) {
    throw new RaffleServiceError(
      'Cannot delete a raffle that has approved or under-review orders. Close or complete it instead.',
      'RAFFLE_HAS_PAID_ORDERS',
      409
    );
  }

  const [receiptRows] = await pool.execute<Array<RowDataPacket & { receipt_url: string | null }>>(
    'SELECT receipt_url FROM ticket_orders WHERE raffle_id = ? AND receipt_url IS NOT NULL',
    [existing.id]
  );
  const receiptUrls = receiptRows
    .map((row) => row.receipt_url)
    .filter((url): url is string => typeof url === 'string' && url.trim().length > 0);

  await pool.execute<ResultSetHeader>('DELETE FROM raffles WHERE uuid = ?', [uuid]);

  const previousUrls = [...collectPhotoUrls(existing.main_photo_url, existing.secondary_photos), ...receiptUrls];
  if (previousUrls.length > 0) {
    await Promise.allSettled(previousUrls.map((url) => deleteFromS3(url)));
  }
  await invalidateRaffleCache(existing.id, uuid);
}

export {
  createRaffle,
  deleteRaffle,
  getPublicRaffleByUuid,
  getRaffleByUuid,
  listActiveRaffles,
  listRaffles,
  RaffleServiceError,
  updateRaffle
};

export type {
  PublicRaffleDetailRecord,
  PublicRaffleRecord,
  RaffleMutationInput,
  RaffleRecord,
  RaffleStatus
};
