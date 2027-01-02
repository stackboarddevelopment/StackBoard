import {
  getCachedJson,
  getCacheVersion,
  invalidateBuyerProfileCache,
  invalidateRaffleCache,
  setCachedJson,
  tryAcquireCacheLock,
} from './cache.service.js';
import crypto from 'crypto';
import { deleteFromS3, getObjectBufferFromS3, sanitizeAndUploadToS3 } from './s3.service.js';
import {
  listBankAccountsForRaffle,
  toPublicBankAccount,
  type BankAccountChannel,
  type PublicBankAccountRecord,
} from './bank-account.service.js';
import { pool } from '../config/database.config.js';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { recordAuditLog } from './audit.service.js';

type TicketOrderStatus = 'approved' | 'attention' | 'expired' | 'in_review' | 'unpaid';

interface TicketOrderRow extends RowDataPacket {
  bank_account_id: number | null;
  bank_account_uuid?: string | null;
  bank_card_number?: string | null;
  bank_channel?: BankAccountChannel | null;
  bank_clabe?: string | null;
  bank_holder_name?: string | null;
  bank_name?: string | null;
  created_at: string;
  currency: string;
  expires_at: string;
  first_name: string;
  id: number;
  last_name: string;
  payment_channel: BankAccountChannel | null;
  phone: string;
  raffle_cutoff_date?: string;
  raffle_end_date?: string;
  raffle_id: number;
  raffle_name?: string;
  raffle_ticket_count?: number;
  raffle_uuid?: string;
  receipt_mime: string | null;
  receipt_uploaded_at: string | null;
  receipt_url: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  reviewed_by: number | null;
  state_mx: string;
  status: TicketOrderStatus;
  ticket_count: number;
  total_amount: number | string;
  updated_at: string;
  uuid: string;
}

interface RaffleLockRow extends RowDataPacket {
  currency: string;
  cutoff_date: string;
  end_date: string;
  id: number;
  name: string;
  status: string;
  ticket_count: number;
  ticket_price: number | string;
  uuid: string;
}

interface TicketNumberRow extends RowDataPacket {
  order_id: number;
  ticket_number: number;
}

interface ReserveTicketsInput {
  first_name: unknown;
  last_name: unknown;
  phone: unknown;
  state_mx: unknown;
  tickets: unknown;
}

interface PublicOrderSummary {
  created_at: string;
  currency: string;
  expires_at: string;
  first_name: string;
  last_name: string;
  payment_channel: BankAccountChannel | null;
  phone: string;
  raffle_cutoff_date: string;
  raffle_end_date: string;
  raffle_name: string;
  raffle_ticket_count: number;
  raffle_uuid: string;
  receipt_mime: string | null;
  receipt_uploaded_at: string | null;
  receipt_url: string | null;
  review_note: string | null;
  state_mx: string;
  status: TicketOrderStatus;
  ticket_count: number;
  tickets: number[];
  total_amount: number;
  uuid: string;
}

interface PublicOrderDetail extends PublicOrderSummary {
  bank_accounts: PublicBankAccountRecord[];
  selected_bank_account_uuid: string | null;
}

interface AdminOrderRecord extends PublicOrderSummary {
  bank_account_label: string | null;
  bank_account_uuid: string | null;
  id: number;
  reviewed_at: string | null;
  reviewed_by: number | null;
}

interface AdminOrdersPageResult {
  orders: AdminOrderRecord[];
  pagination: {
    limit: number;
    page: number;
    total: number;
    total_pages: number;
  };
}

interface VerifiedTicketItem {
  created_at: string;
  currency: string;
  expires_at: string;
  first_name: string;
  last_name: string;
  matched_ticket: number | null;
  order_total: number;
  order_uuid: string;
  phone: string;
  raffle_cutoff_date: string;
  raffle_end_date: string;
  raffle_name: string;
  raffle_ticket_count: number;
  raffle_uuid: string;
  receipt_url: string | null;
  review_note: string | null;
  state_mx: string;
  status: TicketOrderStatus;
  ticket_count: number;
  tickets_in_order: number[];
}

interface PublicTicketsPageResult {
  end: number;
  limit: number;
  matches: number[] | null;
  page: number;
  raffle_uuid: string;
  search: string;
  start: number;
  taken_tickets: number[];
  ticket_count: number;
  total_pages: number;
}

interface RandomTicketsResult {
  available_count: number;
  tickets: number[];
}

interface ActiveRaffleCacheSummary {
  cutoff_date: string;
  id: number;
  status: string;
  ticket_count: number;
  uuid: string;
}

interface BuyerProfileRecord {
  first_name: string;
  last_name: string;
  phone: string;
  state_mx: string;
}

interface DrawWinnerRecord {
  created_at: string;
  eligible_tickets: number;
  first_name: string;
  last_name: string;
  main_photo_url: string | null;
  order_uuid: string;
  phone: string;
  raffle_name: string;
  raffle_ticket_count: number;
  raffle_uuid: string;
  reviewed_at: string | null;
  state_mx: string;
  status: TicketOrderStatus;
  ticket_number: number;
}

class OrderServiceError extends Error {
  public readonly code: string;
  public readonly details?: Record<string, unknown>;
  public readonly status: number;

  constructor(message: string, code: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'OrderServiceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const ALLOWED_RECEIPT_MIMES = [
  'application/pdf',
  'image/heic',
  'image/heif',
  'image/jpeg',
  'image/png',
];
const MAX_NAME_LENGTH = 52;
const MAX_PHONE_DIGITS = 12;
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const MAX_TICKETS_PER_ORDER = 50;
const MAX_UNPAID_ORDERS_PER_IP = 3;
const MAX_UNPAID_ORDERS_PER_PHONE_PER_RAFFLE = 2;
const MAX_UNPAID_TICKETS_PER_IP = 100;
const MAX_UNPAID_TICKETS_PER_PHONE_PER_RAFFLE = 50;
const NAME_ALLOWED_PATTERN = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+(?:[\s'-][A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+)*$/;
const PHONE_INPUT_PATTERN = /^\+?\d{10,12}$/;
const RESERVATION_HOURS = 2;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERIFY_QUERY_PATTERN = /^\+?\d{1,12}$/;

const MEXICAN_STATES: readonly string[] = [
  'Aguascalientes',
  'Baja California',
  'Baja California Sur',
  'Campeche',
  'Chiapas',
  'Chihuahua',
  'Ciudad de México',
  'Coahuila',
  'Colima',
  'Durango',
  'Estado de México',
  'Guanajuato',
  'Guerrero',
  'Hidalgo',
  'Jalisco',
  'Michoacán',
  'Morelos',
  'Nayarit',
  'Nuevo León',
  'Oaxaca',
  'Puebla',
  'Querétaro',
  'Quintana Roo',
  'San Luis Potosí',
  'Sinaloa',
  'Sonora',
  'Tabasco',
  'Tamaulipas',
  'Tlaxcala',
  'Veracruz',
  'Yucatán',
  'Zacatecas',
];

const NORMALIZED_STATE_MAP = new Map<string, string>(
  MEXICAN_STATES.map((state) => [
    state.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(),
    state,
  ])
);

function normalizeMexicanState(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new OrderServiceError('Mexican state is required.', 'INVALID_STATE', 400);
  }
  const key = raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const canonical = NORMALIZED_STATE_MAP.get(key);
  if (!canonical) {
    throw new OrderServiceError('Please select a valid state of Mexico.', 'INVALID_STATE', 400);
  }
  return canonical;
}

function normalizePersonName(raw: unknown, code: string, label: string): string {
  if (typeof raw !== 'string') {
    throw new OrderServiceError(`${label} is required.`, code, 400);
  }
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (collapsed.length < 2 || collapsed.length > MAX_NAME_LENGTH) {
    throw new OrderServiceError(
      `${label} must be between 2 and ${MAX_NAME_LENGTH} characters.`,
      code,
      400
    );
  }
  if (!NAME_ALLOWED_PATTERN.test(collapsed)) {
    throw new OrderServiceError(
      `${label} can only contain letters and spaces (no numbers or symbols).`,
      code,
      400
    );
  }
  return collapsed;
}

function normalizePhone(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new OrderServiceError('Phone number is required.', 'INVALID_PHONE', 400);
  }
  const trimmed = raw.trim();
  if (!PHONE_INPUT_PATTERN.test(trimmed)) {
    throw new OrderServiceError(
      `Phone number must contain 10 to ${MAX_PHONE_DIGITS} digits (optional leading +).`,
      'INVALID_PHONE',
      400
    );
  }
  return trimmed.replace(/^\+/, '');
}

async function getActiveRaffleSummaryByUuid(raffleUuid: string): Promise<ActiveRaffleCacheSummary | null> {
  if (!UUID_PATTERN.test(raffleUuid)) {
    return null;
  }
  const cacheKey = `raffle:uuid:${raffleUuid}`;
  const cached = await getCachedJson<ActiveRaffleCacheSummary>(cacheKey);
  if (cached && cached.id > 0) {
    return cached;
  }

  const [rows] = await pool.execute<Array<RowDataPacket & ActiveRaffleCacheSummary>>(
    "SELECT id, uuid, status, cutoff_date, ticket_count FROM raffles WHERE uuid = ? AND status IN ('active', 'rescheduled') LIMIT 1",
    [raffleUuid]
  );
  if (rows.length === 0) {
    return null;
  }
  const summary: ActiveRaffleCacheSummary = {
    cutoff_date: String(rows[0].cutoff_date),
    id: Number(rows[0].id),
    status: String(rows[0].status),
    ticket_count: Math.max(1, Number(rows[0].ticket_count)),
    uuid: String(rows[0].uuid),
  };
  await setCachedJson(cacheKey, summary, 60);
  return summary;
}

async function lookupBuyerProfileByPhone(rawPhone: string): Promise<BuyerProfileRecord | null> {
  const trimmed = String(rawPhone || '').trim();
  if (!PHONE_INPUT_PATTERN.test(trimmed)) {
    return null;
  }
  const digits = trimmed.replace(/^\+/, '');
  const last10 = digits.slice(-10);

  const cacheKey = `buyer:phone:${last10}`;
  const cached = await getCachedJson<{ found: boolean; profile: BuyerProfileRecord | null }>(cacheKey);
  if (cached && typeof cached.found === 'boolean') {
    return cached.profile;
  }

  const [rows] = await pool.execute<Array<RowDataPacket & BuyerProfileRecord>>(
    'SELECT phone, first_name, last_name, state_mx FROM buyer_profiles WHERE phone = ? OR phone_last10 = ? ORDER BY (phone = ?) DESC, updated_at DESC LIMIT 1',
    [digits, last10, digits]
  );

  if (rows.length === 0) {
    await setCachedJson(cacheKey, { found: false, profile: null }, 30);
    return null;
  }
  const profile: BuyerProfileRecord = {
    first_name: rows[0].first_name,
    last_name: rows[0].last_name,
    phone: rows[0].phone,
    state_mx: rows[0].state_mx,
  };
  await setCachedJson(cacheKey, { found: true, profile }, 120);
  return profile;
}

function isCutoffPassed(cutoffRaw: string): boolean {
  if (!cutoffRaw) return false;
  const trimmed = String(cutoffRaw).trim();
  const hasExplicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const timestamp = new Date(hasExplicitZone ? normalized : `${normalized}Z`).getTime();
  if (Number.isNaN(timestamp)) return false;
  return Date.now() >= timestamp;
}

function maskPhoneForPublic(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

function maskLastNameForPublic(lastName: string): string {
  const trimmed = String(lastName || '').trim();
  if (!trimmed) return '';
  return trimmed
    .split(/\s+/)
    .map((part) => (part.length <= 1 ? '*' : `${part.charAt(0)}***`))
    .join(' ');
}

async function releaseExpiredOnConnection(conn: PoolConnection, raffleId?: number): Promise<{ affectedRaffleIds: number[]; releasedCount: number }> {
  const whereClause = raffleId !== undefined
    ? "status = 'unpaid' AND expires_at <= NOW() AND raffle_id = ?"
    : "status = 'unpaid' AND expires_at <= NOW()";
  const params = raffleId !== undefined ? [raffleId] : [];

  const [probeRows] = await conn.execute<Array<RowDataPacket & { id: number }>>(
    `SELECT id FROM ticket_orders WHERE ${whereClause} LIMIT 1`,
    params
  );

  if (probeRows.length === 0) {
    return { affectedRaffleIds: [], releasedCount: 0 };
  }

  const [expiredRows] = await conn.execute<Array<RowDataPacket & { id: number; raffle_id: number }>>(
    `SELECT id, raffle_id FROM ticket_orders WHERE ${whereClause} LIMIT 500 FOR UPDATE`,
    params
  );

  if (expiredRows.length === 0) {
    return { affectedRaffleIds: [], releasedCount: 0 };
  }

  const orderIds = expiredRows.map((row) => row.id);
  const affectedRaffleIds = Array.from(new Set(expiredRows.map((row) => Number(row.raffle_id))));
  const placeholders = orderIds.map(() => '?').join(', ');

  await conn.execute<ResultSetHeader>(
    `DELETE FROM raffle_tickets WHERE order_id IN (${placeholders})`,
    orderIds
  );
  await conn.execute<ResultSetHeader>(
    `UPDATE ticket_orders SET status = 'expired' WHERE id IN (${placeholders})`,
    orderIds
  );

  return { affectedRaffleIds, releasedCount: orderIds.length };
}

async function releaseExpiredReservations(raffleId?: number): Promise<number> {
  const conn = await pool.getConnection();
  let result = { affectedRaffleIds: [] as number[], releasedCount: 0 };
  try {
    await conn.beginTransaction();
    result = await releaseExpiredOnConnection(conn, raffleId);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  if (result.affectedRaffleIds.length > 0) {
    await Promise.allSettled(result.affectedRaffleIds.map((rid) => invalidateRaffleCache(rid)));
  }

  if (result.releasedCount > 0) {
    await recordAuditLog({
      action: 'order.expired_sweep',
      actorLabel: 'system',
      actorType: 'system',
      entityId: raffleId !== undefined ? String(raffleId) : 'global',
      entityType: 'order',
      metadata: {
        affected_raffle_ids: result.affectedRaffleIds,
        released_count: result.releasedCount,
      },
      source: 'system',
    });
  }

  return result.releasedCount;
}

async function releaseExpiredReservationsThrottled(raffleId?: number): Promise<number> {
  const lockKey = raffleId !== undefined ? `expiry:raffle:${raffleId}` : 'expiry:global';
  const acquired = await tryAcquireCacheLock(lockKey, 15);
  if (!acquired) {
    return 0;
  }
  return releaseExpiredReservations(raffleId);
}

async function getPaidTicketsCountForRaffle(raffleId: number): Promise<number> {
  const version = await getCacheVersion(`raffle:${raffleId}`);
  const cacheKey = `raffle:${raffleId}:v${version}:paid_count`;
  const cached = await getCachedJson<number>(cacheKey);
  if (typeof cached === 'number') {
    return cached;
  }

  const [rows] = await pool.execute<Array<RowDataPacket & { total: number }>>(
    "SELECT COALESCE(SUM(ticket_count), 0) AS total FROM ticket_orders WHERE raffle_id = ? AND status = 'approved'",
    [raffleId]
  );
  const count = Number(rows[0]?.total || 0);
  await setCachedJson(cacheKey, count, 60);
  return count;
}

async function getTakenTicketsCountForRaffle(raffleId: number): Promise<number> {
  const version = await getCacheVersion(`raffle:${raffleId}`);
  const cacheKey = `raffle:${raffleId}:v${version}:taken_count`;
  const cached = await getCachedJson<number>(cacheKey);
  if (typeof cached === 'number') {
    return cached;
  }

  const [rows] = await pool.execute<Array<RowDataPacket & { total: number }>>(
    'SELECT COUNT(*) AS total FROM raffle_tickets WHERE raffle_id = ?',
    [raffleId]
  );
  const count = Number(rows[0]?.total || 0);
  await setCachedJson(cacheKey, count, 60);
  return count;
}

function buildNumericSearchCandidates(searchDigits: string, ticketCount: number, maxCandidates: number): number[] {
  const candidates: number[] = [];
  const seen = new Set<number>();

  const pushCandidate = (num: number): void => {
    if (candidates.length >= maxCandidates) return;
    if (num >= 1 && num <= ticketCount && !seen.has(num)) {
      seen.add(num);
      candidates.push(num);
    }
  };

  const exactNum = Number(searchDigits);
  if (Number.isInteger(exactNum) && exactNum >= 1 && exactNum <= ticketCount) {
    pushCandidate(exactNum);
  }

  const stripped = searchDigits.replace(/^0+/, '');
  if (stripped) {
    let prefix = Number(stripped);
    let span = 10;
    while (candidates.length < maxCandidates && prefix * 10 <= ticketCount) {
      const rangeStart = prefix * 10;
      const rangeEnd = Math.min(ticketCount, rangeStart + span - 1);
      for (let num = rangeStart; num <= rangeEnd && candidates.length < maxCandidates; num++) {
        pushCandidate(num);
      }
      prefix *= 10;
      span *= 10;
    }
  }

  if (candidates.length < maxCandidates && ticketCount <= 25000) {
    const digits = Math.max(3, String(ticketCount).length);
    for (let num = 1; num <= ticketCount && candidates.length < maxCandidates; num++) {
      const padded = String(num).padStart(digits, '0');
      if (padded.includes(searchDigits)) {
        pushCandidate(num);
      }
    }
  }

  candidates.sort((a, b) => a - b);
  return candidates;
}

async function getPublicRaffleTicketsPage(
  raffleUuid: string,
  rawPage = 1,
  rawLimit = 200,
  rawSearch = ''
): Promise<PublicTicketsPageResult> {
  const raffle = await getActiveRaffleSummaryByUuid(raffleUuid);
  if (!raffle) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const ticketCount = raffle.ticket_count;
  const limit = Math.max(50, Math.min(500, Number.isInteger(rawLimit) ? rawLimit : 200));
  const searchDigits = rawSearch.replace(/\D/g, '').trim();

  await releaseExpiredReservationsThrottled(raffle.id);

  if (searchDigits) {
    const matches = buildNumericSearchCandidates(searchDigits, ticketCount, limit);
    if (matches.length === 0) {
      return {
        end: 0,
        limit,
        matches: [],
        page: 1,
        raffle_uuid: raffleUuid,
        search: searchDigits,
        start: 0,
        taken_tickets: [],
        ticket_count: ticketCount,
        total_pages: 1,
      };
    }

    const placeholders = matches.map(() => '?').join(', ');
    const [takenRows] = await pool.execute<Array<RowDataPacket & { ticket_number: number }>>(
      `SELECT ticket_number FROM raffle_tickets WHERE raffle_id = ? AND ticket_number IN (${placeholders}) ORDER BY ticket_number ASC`,
      [raffle.id, ...matches]
    );

    return {
      end: matches[matches.length - 1],
      limit,
      matches,
      page: 1,
      raffle_uuid: raffleUuid,
      search: searchDigits,
      start: matches[0],
      taken_tickets: takenRows.map((row) => Number(row.ticket_number)),
      ticket_count: ticketCount,
      total_pages: 1,
    };
  }

  const totalPages = Math.max(1, Math.ceil(ticketCount / limit));
  const page = Math.max(1, Math.min(totalPages, Number.isInteger(rawPage) ? rawPage : 1));
  const start = (page - 1) * limit + 1;
  const end = Math.min(ticketCount, page * limit);

  const version = await getCacheVersion(`raffle:${raffle.id}`);
  const cacheKey = `raffle:${raffle.id}:v${version}:p${page}:${limit}`;
  const cached = await getCachedJson<PublicTicketsPageResult>(cacheKey);
  if (cached) {
    return cached;
  }

  const [takenRows] = await pool.execute<Array<RowDataPacket & { ticket_number: number }>>(
    'SELECT ticket_number FROM raffle_tickets WHERE raffle_id = ? AND ticket_number BETWEEN ? AND ? ORDER BY ticket_number ASC',
    [raffle.id, start, end]
  );

  const payload: PublicTicketsPageResult = {
    end,
    limit,
    matches: null,
    page,
    raffle_uuid: raffleUuid,
    search: '',
    start,
    taken_tickets: takenRows.map((row) => Number(row.ticket_number)),
    ticket_count: ticketCount,
    total_pages: totalPages,
  };

  await setCachedJson(cacheKey, payload, 60);
  return payload;
}

async function pickRandomAvailableTicketsForRaffle(
  raffleUuid: string,
  rawCount: unknown
): Promise<RandomTicketsResult> {
  if (!UUID_PATTERN.test(raffleUuid)) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const requestedCount = Number(rawCount);
  if (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > MAX_TICKETS_PER_ORDER) {
    throw new OrderServiceError(
      `Quantity must be an integer between 1 and ${MAX_TICKETS_PER_ORDER}.`,
      'INVALID_RANDOM_QUANTITY',
      400
    );
  }

  const raffle = await getActiveRaffleSummaryByUuid(raffleUuid);
  if (!raffle) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  if (isCutoffPassed(raffle.cutoff_date)) {
    throw new OrderServiceError(
      'The cutoff date for this raffle has passed. Ticket reservations are closed.',
      'RAFFLE_CUTOFF_PASSED',
      400
    );
  }

  await releaseExpiredReservationsThrottled(raffle.id);

  const ticketCount = Math.max(1, Number(raffle.ticket_count));
  const takenCount = await getTakenTicketsCountForRaffle(raffle.id);
  const availableCount = Math.max(0, ticketCount - takenCount);
  if (availableCount === 0) {
    throw new OrderServiceError('No available tickets left in this raffle.', 'NO_AVAILABLE_TICKETS', 400);
  }

  const targetCount = Math.min(requestedCount, availableCount);
  const picked = new Set<number>();

  for (let round = 0; round < 5 && picked.size < targetCount; round++) {
    const needed = targetCount - picked.size;
    const sampleSize = Math.min(250, Math.max(needed * 3, needed + 10), ticketCount);
    const candidates = new Set<number>();
    let attempts = 0;
    while (candidates.size < sampleSize && attempts < sampleSize * 4) {
      attempts++;
      const num = crypto.randomInt(1, ticketCount + 1);
      if (!picked.has(num)) {
        candidates.add(num);
      }
    }

    if (candidates.size === 0) break;

    const candidateArr = Array.from(candidates);
    const placeholders = candidateArr.map(() => '?').join(', ');
    const [takenRows] = await pool.execute<Array<RowDataPacket & { ticket_number: number }>>(
      `SELECT ticket_number FROM raffle_tickets WHERE raffle_id = ? AND ticket_number IN (${placeholders})`,
      [raffle.id, ...candidateArr]
    );

    const takenSet = new Set(takenRows.map((row) => Number(row.ticket_number)));
    for (const num of candidateArr) {
      if (!takenSet.has(num)) {
        picked.add(num);
        if (picked.size >= targetCount) break;
      }
    }
  }

  if (picked.size < targetCount) {
    const windowSize = Math.min(2000, ticketCount);
    const startOffset = crypto.randomInt(1, ticketCount + 1);
    for (let slice = 0; slice < 6 && picked.size < targetCount; slice++) {
      const rangeStart = ((startOffset - 1 + slice * windowSize) % ticketCount) + 1;
      const rangeEnd = Math.min(ticketCount, rangeStart + windowSize - 1);
      const [takenRows] = await pool.execute<Array<RowDataPacket & { ticket_number: number }>>(
        'SELECT ticket_number FROM raffle_tickets WHERE raffle_id = ? AND ticket_number BETWEEN ? AND ?',
        [raffle.id, rangeStart, rangeEnd]
      );
      const takenSet = new Set(takenRows.map((row) => Number(row.ticket_number)));
      const freeInSlice: number[] = [];
      for (let num = rangeStart; num <= rangeEnd; num++) {
        if (!takenSet.has(num) && !picked.has(num)) {
          freeInSlice.push(num);
        }
      }
      for (let i = freeInSlice.length - 1; i > 0; i--) {
        const j = crypto.randomInt(0, i + 1);
        const tmp = freeInSlice[i];
        freeInSlice[i] = freeInSlice[j];
        freeInSlice[j] = tmp;
      }
      for (const num of freeInSlice) {
        picked.add(num);
        if (picked.size >= targetCount) break;
      }
    }
  }

  return {
    available_count: availableCount,
    tickets: Array.from(picked).sort((a, b) => a - b),
  };
}

async function getTicketsMapByOrderIds(orderIds: number[]): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  if (orderIds.length === 0) return map;
  const placeholders = orderIds.map(() => '?').join(', ');
  const [rows] = await pool.execute<TicketNumberRow[]>(
    `SELECT order_id, ticket_number FROM raffle_tickets WHERE order_id IN (${placeholders}) ORDER BY ticket_number ASC`,
    orderIds
  );
  for (const row of rows) {
    const list = map.get(row.order_id) || [];
    list.push(Number(row.ticket_number));
    map.set(row.order_id, list);
  }
  return map;
}

function mapOrderSummary(row: TicketOrderRow, tickets: number[]): PublicOrderSummary {
  return {
    created_at: row.created_at,
    currency: row.currency,
    expires_at: row.expires_at,
    first_name: row.first_name,
    last_name: row.last_name,
    payment_channel: row.payment_channel || null,
    phone: row.phone,
    raffle_cutoff_date: row.raffle_cutoff_date || '',
    raffle_end_date: row.raffle_end_date || '',
    raffle_name: row.raffle_name || '',
    raffle_ticket_count: Number(row.raffle_ticket_count || 0),
    raffle_uuid: row.raffle_uuid || '',
    receipt_mime: row.receipt_mime || null,
    receipt_uploaded_at: row.receipt_uploaded_at || null,
    receipt_url: row.receipt_url ? `/api/orders/${row.uuid}/receipt-file` : null,
    review_note: row.review_note || null,
    state_mx: row.state_mx,
    status: row.status,
    ticket_count: Number(row.ticket_count),
    tickets,
    total_amount: Number(row.total_amount),
    uuid: row.uuid,
  };
}

async function reserveTickets(
  raffleUuid: string,
  input: ReserveTicketsInput,
  ipAddress: string | null = null
): Promise<PublicOrderDetail> {
  if (!UUID_PATTERN.test(raffleUuid)) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const firstName = normalizePersonName(input.first_name, 'INVALID_FIRST_NAME', 'First name');
  const lastName = normalizePersonName(input.last_name, 'INVALID_LAST_NAME', 'Last name');
  const phone = normalizePhone(input.phone);
  const stateMx = normalizeMexicanState(input.state_mx);

  if (!Array.isArray(input.tickets) || input.tickets.length === 0) {
    throw new OrderServiceError('Select at least one ticket to reserve.', 'NO_TICKETS_SELECTED', 400);
  }

  const seen = new Set<number>();
  const ticketNumbers: number[] = [];
  for (const rawNum of input.tickets) {
    const num = Number(rawNum);
    if (!Number.isInteger(num) || num < 1) {
      throw new OrderServiceError('Invalid ticket number provided.', 'INVALID_TICKET_NUMBER', 400);
    }
    if (!seen.has(num)) {
      seen.add(num);
      ticketNumbers.push(num);
    }
  }

  if (ticketNumbers.length === 0 || ticketNumbers.length > MAX_TICKETS_PER_ORDER) {
    throw new OrderServiceError(
      `You can reserve between 1 and ${MAX_TICKETS_PER_ORDER} tickets per order.`,
      'TOO_MANY_TICKETS',
      400
    );
  }
  ticketNumbers.sort((a, b) => a - b);

  const phoneLast10 = phone.slice(-10);
  const cleanIp = ipAddress ? String(ipAddress).trim().slice(0, 45) : null;
  const maxAttempts = 3;
  let orderUuid = '';
  let lockedRaffleId = 0;
  let committedOrderBase: Omit<PublicOrderDetail, 'bank_accounts' | 'selected_bank_account_uuid'> | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [raffleRows] = await conn.execute<RaffleLockRow[]>(
        'SELECT id, uuid, name, cutoff_date, end_date, ticket_count, ticket_price, currency, status FROM raffles WHERE uuid = ? LIMIT 1',
        [raffleUuid]
      );

      if (raffleRows.length === 0) {
        throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
      }

      const raffle = raffleRows[0];
      lockedRaffleId = raffle.id;
      if (raffle.status === 'rescheduled') {
        throw new OrderServiceError(
          'This raffle is being rescheduled. New dates will be announced soon.',
          'RAFFLE_RESCHEDULED',
          400
        );
      }
      if (raffle.status !== 'active') {
        throw new OrderServiceError('This raffle is no longer active.', 'RAFFLE_NOT_ACTIVE', 400);
      }

      if (isCutoffPassed(raffle.cutoff_date)) {
        throw new OrderServiceError(
          'The cutoff date for this raffle has passed. Ticket reservations are closed.',
          'RAFFLE_CUTOFF_PASSED',
          400
        );
      }

      const maxTicket = Number(raffle.ticket_count);
      for (const num of ticketNumbers) {
        if (num < 1 || num > maxTicket) {
          throw new OrderServiceError(
            `Ticket number ${num} is out of range for this raffle.`,
            'INVALID_TICKET_NUMBER',
            400
          );
        }
      }

      const [phoneUnpaidRows] = await conn.execute<Array<RowDataPacket & { order_count: number; ticket_sum: number }>>(
        `SELECT COUNT(*) AS order_count, COALESCE(SUM(ticket_count), 0) AS ticket_sum
         FROM ticket_orders
         WHERE raffle_id = ? AND phone_last10 = ? AND status = 'unpaid' AND expires_at > NOW()`,
        [raffle.id, phoneLast10]
      );
      const activePhoneOrders = Number(phoneUnpaidRows[0]?.order_count || 0);
      const activePhoneTickets = Number(phoneUnpaidRows[0]?.ticket_sum || 0);
      if (
        activePhoneOrders >= MAX_UNPAID_ORDERS_PER_PHONE_PER_RAFFLE ||
        activePhoneTickets + ticketNumbers.length > MAX_UNPAID_TICKETS_PER_PHONE_PER_RAFFLE
      ) {
        throw new OrderServiceError(
          'You already have pending unpaid reservations for this raffle. Please upload your payment receipt before reserving more tickets.',
          'PHONE_UNPAID_LIMIT_REACHED',
          429
        );
      }

      if (cleanIp) {
        const [ipUnpaidRows] = await conn.execute<Array<RowDataPacket & { order_count: number; ticket_sum: number }>>(
          `SELECT COUNT(*) AS order_count, COALESCE(SUM(ticket_count), 0) AS ticket_sum
           FROM ticket_orders
           WHERE ip_address = ? AND status = 'unpaid' AND expires_at > NOW()`,
          [cleanIp]
        );
        const activeIpOrders = Number(ipUnpaidRows[0]?.order_count || 0);
        const activeIpTickets = Number(ipUnpaidRows[0]?.ticket_sum || 0);
        if (
          activeIpOrders >= MAX_UNPAID_ORDERS_PER_IP ||
          activeIpTickets + ticketNumbers.length > MAX_UNPAID_TICKETS_PER_IP
        ) {
          throw new OrderServiceError(
            'Too many unpaid reservations from your connection. Please upload your payment receipt for existing orders first.',
            'IP_UNPAID_LIMIT_REACHED',
            429
          );
        }
      }

      const placeholders = ticketNumbers.map(() => '?').join(', ');
      let [existingTickets] = await conn.execute<Array<RowDataPacket & { is_expired: number; ticket_number: number }>>(
        `SELECT rt.ticket_number, (o.status = 'unpaid' AND o.expires_at <= NOW()) AS is_expired
         FROM raffle_tickets rt
         INNER JOIN ticket_orders o ON o.id = rt.order_id
         WHERE rt.raffle_id = ? AND rt.ticket_number IN (${placeholders})`,
        [raffle.id, ...ticketNumbers]
      );

      if (existingTickets.some((row) => Number(row.is_expired) === 1)) {
        await releaseExpiredOnConnection(conn, raffle.id);
        const [rechecked] = await conn.execute<Array<RowDataPacket & { is_expired: number; ticket_number: number }>>(
          `SELECT rt.ticket_number, 0 AS is_expired
           FROM raffle_tickets rt
           WHERE rt.raffle_id = ? AND rt.ticket_number IN (${placeholders})`,
          [raffle.id, ...ticketNumbers]
        );
        existingTickets = rechecked;
      }

      if (existingTickets.length > 0) {
        const unavailable = existingTickets.map((row) => Number(row.ticket_number)).sort((a, b) => a - b);
        throw new OrderServiceError(
          'One or more selected tickets are no longer available.',
          'TICKETS_UNAVAILABLE',
          409,
          { unavailable_tickets: unavailable }
        );
      }

      orderUuid = crypto.randomUUID();
      const unitPrice = Number(raffle.ticket_price);
      const totalAmount = Math.round(unitPrice * ticketNumbers.length * 100) / 100;

      const [insertRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO ticket_orders (uuid, raffle_id, first_name, last_name, phone, phone_last10, ip_address, state_mx, ticket_count, total_amount, currency, status, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', DATE_ADD(NOW(), INTERVAL ? HOUR))`,
        [
          orderUuid,
          raffle.id,
          firstName,
          lastName,
          phone,
          phoneLast10,
          cleanIp,
          stateMx,
          ticketNumbers.length,
          totalAmount,
          raffle.currency,
          RESERVATION_HOURS,
        ]
      );

      const orderId = insertRes.insertId;
      const batchPlaceholders = ticketNumbers.map(() => '(?, ?, ?)').join(', ');
      const batchParams: number[] = [];
      for (const num of ticketNumbers) {
        batchParams.push(raffle.id, orderId, num);
      }
      await conn.execute<ResultSetHeader>(
        `INSERT INTO raffle_tickets (raffle_id, order_id, ticket_number) VALUES ${batchPlaceholders}`,
        batchParams
      );

      const [timeRows] = await conn.execute<Array<RowDataPacket & { created_at: string; expires_at: string }>>(
        'SELECT created_at, expires_at FROM ticket_orders WHERE id = ? LIMIT 1',
        [orderId]
      );

      await conn.commit();

      committedOrderBase = {
        created_at: timeRows[0]?.created_at || new Date().toISOString(),
        currency: raffle.currency,
        expires_at: timeRows[0]?.expires_at || new Date(Date.now() + RESERVATION_HOURS * 3600 * 1000).toISOString(),
        first_name: firstName,
        last_name: lastName,
        payment_channel: null,
        phone,
        raffle_cutoff_date: raffle.cutoff_date,
        raffle_end_date: raffle.end_date,
        raffle_name: raffle.name,
        raffle_ticket_count: maxTicket,
        raffle_uuid: raffle.uuid,
        receipt_mime: null,
        receipt_uploaded_at: null,
        receipt_url: null,
        review_note: null,
        state_mx: stateMx,
        status: 'unpaid',
        ticket_count: ticketNumbers.length,
        tickets: ticketNumbers,
        total_amount: totalAmount,
        uuid: orderUuid,
      };
      break;
    } catch (err: any) {
      await conn.rollback();
      if (err instanceof OrderServiceError) {
        throw err;
      }
      if (err?.code === 'ER_DUP_ENTRY') {
        throw new OrderServiceError(
          'One or more selected tickets were just reserved by another buyer.',
          'TICKETS_UNAVAILABLE',
          409
        );
      }
      if (
        (err?.code === 'ER_LOCK_DEADLOCK' || err?.code === 'ER_LOCK_WAIT_TIMEOUT') &&
        attempt < maxAttempts
      ) {
        const delayMs = 15 + crypto.randomInt(0, 30);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  try {
    await pool.execute<ResultSetHeader>(
      `INSERT INTO buyer_profiles (phone, phone_last10, first_name, last_name, state_mx)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         phone_last10 = VALUES(phone_last10),
         first_name = VALUES(first_name),
         last_name = VALUES(last_name),
         state_mx = VALUES(state_mx)`,
      [phone, phoneLast10, firstName, lastName, stateMx]
    );
    await invalidateBuyerProfileCache(phoneLast10);
  } catch {}

  if (lockedRaffleId > 0) {
    await invalidateRaffleCache(lockedRaffleId, raffleUuid);
  }

  if (!committedOrderBase) {
    throw new OrderServiceError('Failed to load created reservation.', 'CREATE_FAILED', 500);
  }

  const linkedAccounts = await listBankAccountsForRaffle(lockedRaffleId, true);
  return {
    ...committedOrderBase,
    bank_accounts: linkedAccounts.map(toPublicBankAccount),
    selected_bank_account_uuid: null,
  };
}

async function getPublicOrderByUuid(orderUuid: string): Promise<PublicOrderDetail | null> {
  if (!UUID_PATTERN.test(orderUuid)) return null;
  await releaseExpiredReservationsThrottled();

  const [rows] = await pool.execute<TicketOrderRow[]>(
    `SELECT o.*, r.uuid AS raffle_uuid, r.name AS raffle_name, r.cutoff_date AS raffle_cutoff_date, r.end_date AS raffle_end_date, r.ticket_count AS raffle_ticket_count, b.uuid AS bank_account_uuid
     FROM ticket_orders o
     INNER JOIN raffles r ON r.id = o.raffle_id
     LEFT JOIN bank_accounts b ON b.id = o.bank_account_id
     WHERE o.uuid = ?
     LIMIT 1`,
    [orderUuid]
  );

  if (rows.length === 0) return null;
  const row = rows[0];
  const ticketsMap = await getTicketsMapByOrderIds([row.id]);
  const tickets = ticketsMap.get(row.id) || [];
  const linkedAccounts = await listBankAccountsForRaffle(row.raffle_id, true);

  return {
    ...mapOrderSummary(row, tickets),
    bank_accounts: linkedAccounts.map(toPublicBankAccount),
    selected_bank_account_uuid: row.bank_account_uuid || null,
  };
}

async function verifyTickets(rawQuery: string, raffleUuid = ''): Promise<VerifiedTicketItem[]> {
  await releaseExpiredReservationsThrottled();

  const trimmedQuery = String(rawQuery || '').trim();
  if (!trimmedQuery) {
    return [];
  }
  if (!VERIFY_QUERY_PATTERN.test(trimmedQuery)) {
    throw new OrderServiceError(
      'Enter only digits (maximum 12, optional leading +).',
      'INVALID_VERIFY_QUERY',
      400
    );
  }

  const cleanedDigits = trimmedQuery.replace(/^\+/, '');
  const hasPlus = trimmedQuery.startsWith('+');
  const hasRaffleFilter = Boolean(raffleUuid && UUID_PATTERN.test(raffleUuid));
  const numericTicket = Number(cleanedDigits);
  const canMatchTicketNumber = !hasPlus && Number.isInteger(numericTicket) && numericTicket >= 1 && numericTicket <= 10000000;
  const canMatchPhone = cleanedDigits.length >= 10 && cleanedDigits.length <= MAX_PHONE_DIGITS;
  const last10 = canMatchPhone ? cleanedDigits.slice(-10) : '';

  const conditions: string[] = [];
  const params: Array<number | string> = [];

  if (canMatchPhone && canMatchTicketNumber) {
    conditions.push('(o.phone = ? OR o.phone_last10 = ? OR rt.ticket_number = ?)');
    params.push(cleanedDigits, last10, numericTicket);
  } else if (canMatchPhone) {
    conditions.push('(o.phone = ? OR o.phone_last10 = ?)');
    params.push(cleanedDigits, last10);
  } else if (canMatchTicketNumber) {
    conditions.push('rt.ticket_number = ?');
    params.push(numericTicket);
  } else {
    return [];
  }

  let raffleClause = '';
  if (hasRaffleFilter) {
    raffleClause = ' AND r.uuid = ?';
    params.push(raffleUuid);
  }

  const [rows] = await pool.execute<Array<TicketOrderRow & { matched_ticket_number: number }>>(
    `SELECT o.*, rt.ticket_number AS matched_ticket_number, r.uuid AS raffle_uuid, r.name AS raffle_name, r.cutoff_date AS raffle_cutoff_date, r.end_date AS raffle_end_date, r.ticket_count AS raffle_ticket_count
     FROM raffle_tickets rt
     INNER JOIN ticket_orders o ON o.id = rt.order_id
     INNER JOIN raffles r ON r.id = o.raffle_id
     WHERE o.status IN ('unpaid', 'in_review', 'approved', 'attention')
       AND ${conditions.join(' AND ')}${raffleClause}
     ORDER BY o.created_at DESC, rt.ticket_number ASC
     LIMIT 500`,
    params
  );

  if (rows.length === 0) return [];

  const uniqueOrders = new Map<number, TicketOrderRow & { matched_ticket_number: number }>();
  for (const row of rows) {
    if (!uniqueOrders.has(row.id)) {
      uniqueOrders.set(row.id, row);
    }
  }

  const uniqueOrderIds = Array.from(uniqueOrders.keys());
  const ticketsMap = await getTicketsMapByOrderIds(uniqueOrderIds);

  return Array.from(uniqueOrders.values()).map((row) => {
    const tickets = ticketsMap.get(row.id) || [Number(row.matched_ticket_number)];
    const matchedByTicket = canMatchTicketNumber && tickets.includes(numericTicket) ? numericTicket : null;
    const matchedByPhone = canMatchPhone && (row.phone === cleanedDigits || row.phone.slice(-10) === last10);
    const shouldMaskPii = !matchedByPhone;

    return {
      created_at: row.created_at,
      currency: row.currency,
      expires_at: row.expires_at,
      first_name: row.first_name,
      last_name: shouldMaskPii ? maskLastNameForPublic(row.last_name) : row.last_name,
      matched_ticket: matchedByTicket,
      order_total: Number(row.total_amount),
      order_uuid: row.uuid,
      phone: shouldMaskPii ? maskPhoneForPublic(row.phone) : row.phone,
      raffle_cutoff_date: row.raffle_cutoff_date || '',
      raffle_end_date: row.raffle_end_date || '',
      raffle_name: row.raffle_name || '',
      raffle_ticket_count: Number(row.raffle_ticket_count || 0),
      raffle_uuid: row.raffle_uuid || '',
      receipt_url: shouldMaskPii ? null : (row.receipt_url ? `/api/orders/${row.uuid}/receipt-file` : null),
      review_note: row.review_note || null,
      state_mx: row.state_mx,
      status: row.status,
      ticket_count: tickets.length,
      tickets_in_order: tickets,
    };
  });
}

async function getOrderReceiptAsset(orderUuid: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!UUID_PATTERN.test(orderUuid)) {
    return null;
  }
  const [rows] = await pool.execute<Array<RowDataPacket & { receipt_mime: string | null; receipt_url: string | null }>>(
    'SELECT receipt_url, receipt_mime FROM ticket_orders WHERE uuid = ? LIMIT 1',
    [orderUuid]
  );
  if (rows.length === 0 || !rows[0].receipt_url) {
    return null;
  }
  const asset = await getObjectBufferFromS3(rows[0].receipt_url);
  if (!asset) {
    return null;
  }
  return {
    buffer: asset.buffer,
    contentType: rows[0].receipt_mime || asset.contentType,
  };
}

async function submitOrderReceipt(
  orderUuid: string,
  params: {
    bankAccountUuid?: string;
    channel: BankAccountChannel;
    fileBuffer: Buffer;
    originalName: string;
  }
): Promise<PublicOrderDetail> {
  if (!UUID_PATTERN.test(orderUuid)) {
    throw new OrderServiceError('Order not found.', 'ORDER_NOT_FOUND', 404);
  }
  await releaseExpiredReservations();

  const [rows] = await pool.execute<TicketOrderRow[]>(
    'SELECT * FROM ticket_orders WHERE uuid = ? LIMIT 1',
    [orderUuid]
  );
  if (rows.length === 0) {
    throw new OrderServiceError('Order not found.', 'ORDER_NOT_FOUND', 404);
  }
  const order = rows[0];

  if (order.status === 'expired') {
    throw new OrderServiceError(
      'This reservation has expired after 2 hours without payment.',
      'ORDER_EXPIRED',
      400
    );
  }
  if (order.status === 'approved') {
    throw new OrderServiceError('This order is already approved.', 'ORDER_ALREADY_APPROVED', 400);
  }
  if (order.status !== 'unpaid' && order.status !== 'attention') {
    throw new OrderServiceError(
      'A payment receipt is already under review for this order.',
      'ORDER_ALREADY_IN_REVIEW',
      400
    );
  }

  if (params.channel !== 'transfer' && params.channel !== 'cash_deposit') {
    throw new OrderServiceError('Invalid payment channel.', 'INVALID_CHANNEL', 400);
  }

  const linkedAccounts = await listBankAccountsForRaffle(order.raffle_id, true);
  const channelAccounts = linkedAccounts.filter((acc) => acc.channel === params.channel);
  let bankAccountId: number | null = null;

  if (params.bankAccountUuid) {
    const matched = channelAccounts.find((acc) => acc.uuid === params.bankAccountUuid);
    if (!matched) {
      throw new OrderServiceError(
        'Selected bank account is not active for this raffle and payment method.',
        'INVALID_BANK_ACCOUNT',
        400
      );
    }
    bankAccountId = matched.id;
  } else if (channelAccounts.length > 0) {
    throw new OrderServiceError('Please select the destination bank account.', 'BANK_ACCOUNT_REQUIRED', 400);
  }

  const uploaded = await sanitizeAndUploadToS3({
    allowedCategories: ['image', 'document'],
    allowedMimeTypes: ALLOWED_RECEIPT_MIMES,
    body: params.fileBuffer,
    folder: 'receipts',
    maxSizeBytes: MAX_RECEIPT_BYTES,
    originalName: params.originalName,
    prefix: 'receipt',
  });

  let previousReceiptUrl: string | null = null;
  let expiredRaffleIdToInvalidate = 0;
  let committedUpdate = false;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [lockedRows] = await conn.execute<Array<TicketOrderRow & { is_expired_now: number }>>(
      "SELECT *, (status = 'unpaid' AND expires_at <= NOW()) AS is_expired_now FROM ticket_orders WHERE uuid = ? LIMIT 1 FOR UPDATE",
      [orderUuid]
    );

    if (lockedRows.length === 0) {
      throw new OrderServiceError('Order not found.', 'ORDER_NOT_FOUND', 404);
    }

    const lockedOrder = lockedRows[0];
    if (lockedOrder.status === 'expired' || Number(lockedOrder.is_expired_now) === 1) {
      if (lockedOrder.status === 'unpaid') {
        await conn.execute<ResultSetHeader>('DELETE FROM raffle_tickets WHERE order_id = ?', [lockedOrder.id]);
        await conn.execute<ResultSetHeader>("UPDATE ticket_orders SET status = 'expired' WHERE id = ?", [lockedOrder.id]);
        await conn.commit();
        expiredRaffleIdToInvalidate = lockedOrder.raffle_id;
      } else {
        await conn.rollback();
      }
      throw new OrderServiceError(
        'This reservation has expired after 2 hours without payment.',
        'ORDER_EXPIRED',
        400
      );
    }

    if (lockedOrder.status === 'approved') {
      throw new OrderServiceError('This order is already approved.', 'ORDER_ALREADY_APPROVED', 400);
    }
    if (lockedOrder.status !== 'unpaid' && lockedOrder.status !== 'attention') {
      throw new OrderServiceError(
        'A payment receipt is already under review for this order.',
        'ORDER_ALREADY_IN_REVIEW',
        400
      );
    }

    const [ticketCheck] = await conn.execute<Array<RowDataPacket & { cnt: number }>>(
      'SELECT COUNT(*) AS cnt FROM raffle_tickets WHERE order_id = ?',
      [lockedOrder.id]
    );
    if (Number(ticketCheck[0]?.cnt || 0) === 0) {
      await conn.execute<ResultSetHeader>("UPDATE ticket_orders SET status = 'expired' WHERE id = ?", [lockedOrder.id]);
      await conn.commit();
      expiredRaffleIdToInvalidate = lockedOrder.raffle_id;
      throw new OrderServiceError(
        'This reservation has expired after 2 hours without payment.',
        'ORDER_EXPIRED',
        400
      );
    }

    previousReceiptUrl = lockedOrder.receipt_url;

    await conn.execute<ResultSetHeader>(
      `UPDATE ticket_orders
       SET status = 'in_review',
           payment_channel = ?,
           bank_account_id = ?,
           receipt_url = ?,
           receipt_mime = ?,
           receipt_uploaded_at = NOW(),
           review_note = NULL
       WHERE id = ?`,
      [params.channel, bankAccountId, uploaded.url, uploaded.sanitized.detectedMimeType, lockedOrder.id]
    );

    await conn.commit();
    committedUpdate = true;
  } catch (err) {
    if (!expiredRaffleIdToInvalidate) {
      try {
        await conn.rollback();
      } catch {}
    }
    throw err;
  } finally {
    conn.release();
    if (expiredRaffleIdToInvalidate > 0) {
      await invalidateRaffleCache(expiredRaffleIdToInvalidate);
    }
    if (!committedUpdate) {
      await deleteFromS3(uploaded.url);
    }
  }

  if (previousReceiptUrl && previousReceiptUrl !== uploaded.url) {
    await deleteFromS3(previousReceiptUrl);
  }

  const updated = await getPublicOrderByUuid(orderUuid);
  if (!updated) {
    throw new OrderServiceError('Failed to load updated order.', 'UPDATE_FAILED', 500);
  }
  return updated;
}

async function listOrdersForRaffle(
  raffleUuid: string,
  statusFilter = '',
  search = '',
  rawPage = 1,
  rawLimit = 50
): Promise<AdminOrdersPageResult> {
  if (!UUID_PATTERN.test(raffleUuid)) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const [raffleRows] = await pool.execute<Array<RowDataPacket & { id: number }>>(
    'SELECT id FROM raffles WHERE uuid = ? LIMIT 1',
    [raffleUuid]
  );
  if (raffleRows.length === 0) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const raffleId = raffleRows[0].id;
  await releaseExpiredReservationsThrottled(raffleId);

  const conditions: string[] = ['o.raffle_id = ?'];
  const params: Array<number | string> = [raffleId];

  const cleanStatus = statusFilter.trim().toLowerCase();
  if (cleanStatus && ['unpaid', 'in_review', 'approved', 'attention', 'expired'].includes(cleanStatus)) {
    conditions.push('o.status = ?');
    params.push(cleanStatus);
  }

  const trimmedSearch = search.trim();
  if (trimmedSearch) {
    const like = `%${trimmedSearch}%`;
    const digitsOnly = trimmedSearch.replace(/\D/g, '');
    if (digitsOnly && Number.isInteger(Number(digitsOnly)) && Number(digitsOnly) > 0) {
      conditions.push(
        '(o.first_name LIKE ? OR o.last_name LIKE ? OR o.phone LIKE ? OR o.uuid LIKE ? OR EXISTS (SELECT 1 FROM raffle_tickets rt2 WHERE rt2.order_id = o.id AND rt2.ticket_number = ?))'
      );
      params.push(like, like, like, like, Number(digitsOnly));
    } else {
      conditions.push('(o.first_name LIKE ? OR o.last_name LIKE ? OR o.phone LIKE ? OR o.uuid LIKE ?)');
      params.push(like, like, like, like);
    }
  }

  const whereSql = conditions.join(' AND ');
  const limit = Math.max(10, Math.min(100, Number.isInteger(rawLimit) ? rawLimit : 50));

  const [countRows] = await pool.execute<Array<RowDataPacket & { total: number }>>(
    `SELECT COUNT(*) AS total FROM ticket_orders o WHERE ${whereSql}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.max(1, Math.min(totalPages, Number.isInteger(rawPage) ? rawPage : 1));
  const offset = (page - 1) * limit;

  if (total === 0) {
    return {
      orders: [],
      pagination: { limit, page, total: 0, total_pages: 1 },
    };
  }

  const [rows] = await pool.execute<TicketOrderRow[]>(
    `SELECT o.*,
            r.uuid AS raffle_uuid,
            r.name AS raffle_name,
            r.cutoff_date AS raffle_cutoff_date,
            r.end_date AS raffle_end_date,
            r.ticket_count AS raffle_ticket_count,
            b.uuid AS bank_account_uuid,
            b.bank_name AS bank_name,
            b.card_number AS bank_card_number,
            b.clabe AS bank_clabe,
            b.channel AS bank_channel
     FROM ticket_orders o
     INNER JOIN raffles r ON r.id = o.raffle_id
     LEFT JOIN bank_accounts b ON b.id = o.bank_account_id
     WHERE ${whereSql}
     ORDER BY FIELD(o.status, 'in_review', 'attention', 'unpaid', 'approved', 'expired'), o.created_at DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params
  );

  if (rows.length === 0) {
    return {
      orders: [],
      pagination: { limit, page, total, total_pages: totalPages },
    };
  }

  const orderIds = rows.map((row) => row.id);
  const ticketsMap = await getTicketsMapByOrderIds(orderIds);

  const orders = rows.map((row) => {
    const tail = row.bank_card_number
      ? `•••• ${row.bank_card_number.slice(-4)}`
      : (row.bank_clabe ? `CLABE •••• ${row.bank_clabe.slice(-4)}` : '');
    const bankLabel = row.bank_name ? `${row.bank_name}${tail ? ` (${tail})` : ''}` : null;

    return {
      ...mapOrderSummary(row, ticketsMap.get(row.id) || []),
      bank_account_label: bankLabel,
      bank_account_uuid: row.bank_account_uuid || null,
      id: row.id,
      reviewed_at: row.reviewed_at || null,
      reviewed_by: row.reviewed_by ?? null,
    };
  });

  return {
    orders,
    pagination: { limit, page, total, total_pages: totalPages },
  };
}

async function reviewOrder(
  orderUuid: string,
  decision: unknown,
  rawNote: unknown,
  reviewerId: number | null
): Promise<AdminOrderRecord> {
  if (!UUID_PATTERN.test(orderUuid)) {
    throw new OrderServiceError('Order not found.', 'ORDER_NOT_FOUND', 404);
  }

  const normalizedDecision = typeof decision === 'string' ? decision.trim().toLowerCase() : '';
  if (!['approved', 'attention', 'expired'].includes(normalizedDecision)) {
    throw new OrderServiceError('Invalid review decision.', 'INVALID_DECISION', 400);
  }

  const note = typeof rawNote === 'string' ? rawNote.trim().slice(0, 500) : '';
  if (normalizedDecision === 'attention' && note.length < 3) {
    throw new OrderServiceError(
      'Please provide a note explaining what is missing or needs attention.',
      'REVIEW_NOTE_REQUIRED',
      400
    );
  }

  const conn = await pool.getConnection();
  let raffleUuid = '';
  let targetRaffleId = 0;
  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute<Array<TicketOrderRow & { raffle_uuid: string }>>(
      `SELECT o.*, r.uuid AS raffle_uuid
       FROM ticket_orders o
       INNER JOIN raffles r ON r.id = o.raffle_id
       WHERE o.uuid = ?
       LIMIT 1
       FOR UPDATE`,
      [orderUuid]
    );

    if (rows.length === 0) {
      throw new OrderServiceError('Order not found.', 'ORDER_NOT_FOUND', 404);
    }

    const order = rows[0];
    raffleUuid = order.raffle_uuid;
    targetRaffleId = order.raffle_id;

    if (normalizedDecision === 'expired') {
      await conn.execute<ResultSetHeader>('DELETE FROM raffle_tickets WHERE order_id = ?', [order.id]);
      await conn.execute<ResultSetHeader>(
        "UPDATE ticket_orders SET status = 'expired', review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
        [note || null, reviewerId, order.id]
      );
    } else if (normalizedDecision === 'approved') {
      if (order.status === 'expired') {
        throw new OrderServiceError('Cannot approve an expired order whose tickets were released.', 'ORDER_EXPIRED', 400);
      }
      await conn.execute<ResultSetHeader>(
        "UPDATE ticket_orders SET status = 'approved', review_note = NULL, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
        [reviewerId, order.id]
      );
    } else {
      if (order.status === 'expired') {
        throw new OrderServiceError('Cannot mark an expired order for attention.', 'ORDER_EXPIRED', 400);
      }
      await conn.execute<ResultSetHeader>(
        "UPDATE ticket_orders SET status = 'attention', review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
        [note, reviewerId, order.id]
      );
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  if (targetRaffleId > 0) {
    await invalidateRaffleCache(targetRaffleId, raffleUuid);
  }

  const pageRes = await listOrdersForRaffle(raffleUuid, '', orderUuid, 1, 10);
  const updated = pageRes.orders.find((item) => item.uuid === orderUuid);
  if (!updated) {
    throw new OrderServiceError('Failed to load updated order.', 'UPDATE_FAILED', 500);
  }
  return updated;
}

function normalizeOptionalFilterDate(raw: unknown, code: string, label: string): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw new OrderServiceError(`Invalid ${label} format.`, code, 400);
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hasExplicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const parsed = new Date(hasExplicitZone ? normalized : `${normalized}Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new OrderServiceError(`Invalid ${label} format.`, code, 400);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getUTCFullYear()}-${pad(parsed.getUTCMonth() + 1)}-${pad(parsed.getUTCDate())} ${pad(parsed.getUTCHours())}:${pad(parsed.getUTCMinutes())}:${pad(parsed.getUTCSeconds())}`;
}

async function drawRandomWinnerForRaffle(
  raffleUuid: string,
  dateFromRaw?: unknown,
  dateToRaw?: unknown,
  drawnBy: number | null = null
): Promise<DrawWinnerRecord> {
  if (!UUID_PATTERN.test(raffleUuid)) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const dateFrom = normalizeOptionalFilterDate(dateFromRaw, 'INVALID_DATE_RANGE', 'start date');
  const dateTo = normalizeOptionalFilterDate(dateToRaw, 'INVALID_DATE_RANGE', 'end date');
  if (dateFrom && dateTo && new Date(dateFrom.replace(' ', 'T')).getTime() > new Date(dateTo.replace(' ', 'T')).getTime()) {
    throw new OrderServiceError('Start date must be earlier than or equal to end date.', 'INVALID_DATE_RANGE', 400);
  }

  const [raffleRows] = await pool.execute<Array<RowDataPacket & { id: number; main_photo_url: string | null; name: string; ticket_count: number; uuid: string }>>(
    'SELECT id, uuid, name, ticket_count, main_photo_url FROM raffles WHERE uuid = ? LIMIT 1',
    [raffleUuid]
  );
  if (raffleRows.length === 0) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const raffle = raffleRows[0];
  const conditions: string[] = ["rt.raffle_id = ?", "o.status = 'approved'"];
  const params: Array<number | string> = [raffle.id];

  if (dateFrom) {
    conditions.push('o.created_at >= ?');
    params.push(dateFrom);
  }
  if (dateTo) {
    conditions.push('o.created_at <= ?');
    params.push(dateTo);
  }

  const whereSql = conditions.join(' AND ');
  const [countRows] = await pool.execute<Array<RowDataPacket & { total: number }>>(
    `SELECT COUNT(*) AS total
     FROM raffle_tickets rt
     INNER JOIN ticket_orders o ON o.id = rt.order_id
     WHERE ${whereSql}`,
    params
  );

  const totalEligible = Number(countRows[0]?.total || 0);
  if (totalEligible === 0) {
    throw new OrderServiceError(
      'No paid/approved tickets were found for this raffle and date filter.',
      'NO_ELIGIBLE_TICKETS',
      404
    );
  }

  const winningOffset = crypto.randomInt(0, totalEligible);
  const [winnerRows] = await pool.execute<Array<RowDataPacket & {
    created_at: string;
    first_name: string;
    last_name: string;
    order_id: number;
    order_uuid: string;
    phone: string;
    reviewed_at: string | null;
    state_mx: string;
    status: TicketOrderStatus;
    ticket_number: number;
  }>>(
    `SELECT rt.ticket_number, o.id AS order_id, o.uuid AS order_uuid, o.first_name, o.last_name, o.phone, o.state_mx, o.status, o.created_at, o.reviewed_at
     FROM raffle_tickets rt
     INNER JOIN ticket_orders o ON o.id = rt.order_id
     WHERE ${whereSql}
     ORDER BY rt.id ASC
     LIMIT 1 OFFSET ${winningOffset}`,
    params
  );

  if (winnerRows.length === 0) {
    throw new OrderServiceError('Failed to select winner.', 'DRAW_FAILED', 500);
  }

  const row = winnerRows[0];
  try {
    await pool.execute<ResultSetHeader>(
      `INSERT INTO raffle_winners (uuid, raffle_id, order_id, ticket_number, date_from, date_to, eligible_tickets, drawn_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        raffle.id,
        row.order_id,
        Number(row.ticket_number),
        dateFrom,
        dateTo,
        totalEligible,
        drawnBy,
      ]
    );
  } catch {}

  return {
    created_at: row.created_at,
    eligible_tickets: totalEligible,
    first_name: row.first_name,
    last_name: row.last_name,
    main_photo_url: raffle.main_photo_url || null,
    order_uuid: row.order_uuid,
    phone: row.phone,
    raffle_name: raffle.name,
    raffle_ticket_count: Number(raffle.ticket_count),
    raffle_uuid: raffle.uuid,
    reviewed_at: row.reviewed_at || null,
    state_mx: row.state_mx,
    status: row.status,
    ticket_number: Number(row.ticket_number),
  };
}

function escapeCsvCell(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const neutralized = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function slugifyRaffleName(name: string): string {
  return String(name || 'sorteo')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'sorteo';
}

async function exportPaidTicketsCsvForRaffle(
  raffleUuid: string
): Promise<{ csv: string; fileName: string; paidCount: number; raffleName: string }> {
  if (!UUID_PATTERN.test(raffleUuid)) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const [raffleRows] = await pool.execute<Array<RowDataPacket & { id: number; name: string; ticket_count: number }>>(
    'SELECT id, name, ticket_count FROM raffles WHERE uuid = ? LIMIT 1',
    [raffleUuid]
  );
  if (raffleRows.length === 0) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }

  const raffle = raffleRows[0];
  const digits = Math.max(3, String(raffle.ticket_count || 100).length);

  const [rows] = await pool.execute<Array<RowDataPacket & {
    created_at: string;
    currency: string;
    first_name: string;
    last_name: string;
    order_ticket_count: number;
    order_uuid: string;
    phone: string;
    reviewed_at: string | null;
    state_mx: string;
    ticket_number: number;
    total_amount: number | string;
  }>>(
    `SELECT rt.ticket_number, o.uuid AS order_uuid, o.first_name, o.last_name, o.phone, o.state_mx,
            o.ticket_count AS order_ticket_count, o.total_amount, o.currency, o.created_at, o.reviewed_at
     FROM raffle_tickets rt
     INNER JOIN ticket_orders o ON o.id = rt.order_id
     WHERE rt.raffle_id = ? AND o.status = 'approved'
     ORDER BY rt.ticket_number ASC`,
    [raffle.id]
  );

  const header = [
    'Boleto',
    'Orden_UUID',
    'Nombre',
    'Apellido',
    'Telefono',
    'Estado',
    'Boletos_En_Orden',
    'Total_Orden',
    'Moneda',
    'Fecha_Apartado_UTC',
    'Fecha_Aprobacion_UTC',
  ];

  const lines: string[] = [header.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    const paddedTicket = String(row.ticket_number).padStart(digits, '0');
    lines.push(
      [
        paddedTicket,
        row.order_uuid,
        row.first_name,
        row.last_name,
        row.phone,
        row.state_mx,
        row.order_ticket_count,
        Number(row.total_amount).toFixed(2),
        row.currency,
        row.created_at,
        row.reviewed_at || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStamp = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
  const fileName = `${slugifyRaffleName(raffle.name)}_boletos_pagados_${dateStamp}.csv`;

  return {
    csv: `\uFEFF${lines.join('\r\n')}\r\n`,
    fileName,
    paidCount: rows.length,
    raffleName: raffle.name,
  };
}

async function getPaidTicketWinnerForRaffle(
  raffleUuid: string,
  rawTicketNumber: unknown
): Promise<DrawWinnerRecord> {
  if (!UUID_PATTERN.test(raffleUuid)) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }
  const ticketNumber = Number(String(rawTicketNumber ?? '').trim());
  if (!Number.isInteger(ticketNumber) || ticketNumber < 1) {
    throw new OrderServiceError('Enter a valid ticket number.', 'INVALID_TICKET_NUMBER', 400);
  }

  const [raffleRows] = await pool.execute<Array<RowDataPacket & { id: number; main_photo_url: string | null; name: string; ticket_count: number; uuid: string }>>(
    'SELECT id, uuid, name, ticket_count, main_photo_url FROM raffles WHERE uuid = ? LIMIT 1',
    [raffleUuid]
  );
  if (raffleRows.length === 0) {
    throw new OrderServiceError('Raffle not found.', 'RAFFLE_NOT_FOUND', 404);
  }
  const raffle = raffleRows[0];
  if (ticketNumber > Number(raffle.ticket_count)) {
    throw new OrderServiceError('Ticket number is out of range for this raffle.', 'INVALID_TICKET_NUMBER', 400);
  }

  const [rows] = await pool.execute<Array<RowDataPacket & {
    created_at: string;
    first_name: string;
    last_name: string;
    order_uuid: string;
    phone: string;
    reviewed_at: string | null;
    state_mx: string;
    status: TicketOrderStatus;
    ticket_number: number;
  }>>(
    `SELECT rt.ticket_number, o.uuid AS order_uuid, o.first_name, o.last_name, o.phone, o.state_mx, o.status, o.created_at, o.reviewed_at
     FROM raffle_tickets rt
     INNER JOIN ticket_orders o ON o.id = rt.order_id
     WHERE rt.raffle_id = ? AND rt.ticket_number = ? AND o.status = 'approved'
     LIMIT 1`,
    [raffle.id, ticketNumber]
  );

  if (rows.length === 0) {
    throw new OrderServiceError(
      'No approved paid ticket was found with that number in this raffle.',
      'TICKET_NOT_PAID',
      404
    );
  }

  const row = rows[0];
  return {
    created_at: row.created_at,
    eligible_tickets: 1,
    first_name: row.first_name,
    last_name: row.last_name,
    main_photo_url: raffle.main_photo_url || null,
    order_uuid: row.order_uuid,
    phone: row.phone,
    raffle_name: raffle.name,
    raffle_ticket_count: Number(raffle.ticket_count),
    raffle_uuid: raffle.uuid,
    reviewed_at: row.reviewed_at || null,
    state_mx: row.state_mx,
    status: row.status,
    ticket_number: Number(row.ticket_number),
  };
}

export {
  drawRandomWinnerForRaffle,
  exportPaidTicketsCsvForRaffle,
  getActiveRaffleSummaryByUuid,
  getOrderReceiptAsset,
  getPaidTicketWinnerForRaffle,
  getPaidTicketsCountForRaffle,
  getPublicOrderByUuid,
  getPublicRaffleTicketsPage,
  getTakenTicketsCountForRaffle,
  isCutoffPassed,
  listOrdersForRaffle,
  lookupBuyerProfileByPhone,
  MEXICAN_STATES,
  OrderServiceError,
  pickRandomAvailableTicketsForRaffle,
  releaseExpiredReservations,
  releaseExpiredReservationsThrottled,
  reserveTickets,
  reviewOrder,
  submitOrderReceipt,
  verifyTickets
};

export type {
  AdminOrderRecord,
  AdminOrdersPageResult,
  BuyerProfileRecord,
  DrawWinnerRecord,
  PublicOrderDetail,
  PublicOrderSummary,
  PublicTicketsPageResult,
  RandomTicketsResult,
  ReserveTicketsInput,
  TicketOrderStatus,
  VerifiedTicketItem
};
