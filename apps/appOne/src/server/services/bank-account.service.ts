import crypto from 'crypto';
import {
  getCachedJson,
  getCacheVersion,
  invalidatePublicRafflesList,
  invalidateRaffleCache,
  setCachedJson,
} from './cache.service.js';
import { pool } from '../config/database.config.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

type BankAccountChannel = 'cash_deposit' | 'transfer';

interface BankAccountRow extends RowDataPacket {
  account_number: string | null;
  bank_name: string;
  card_number: string | null;
  channel: BankAccountChannel;
  clabe: string | null;
  created_at: string;
  holder_name: string | null;
  id: number;
  is_active: number | boolean;
  is_saturated: number | boolean;
  updated_at: string;
  uuid: string;
}

interface BankAccountRecord {
  account_number: string | null;
  bank_name: string;
  card_number: string | null;
  channel: BankAccountChannel;
  clabe: string | null;
  created_at: string;
  holder_name: string | null;
  id: number;
  is_active: boolean;
  is_saturated: boolean;
  updated_at: string;
  uuid: string;
}

interface PublicBankAccountRecord {
  account_number: string | null;
  bank_name: string;
  card_number: string | null;
  channel: BankAccountChannel;
  clabe: string | null;
  holder_name: string | null;
  is_saturated: boolean;
  uuid: string;
}

interface BankAccountMutationInput {
  account_number?: unknown;
  bank_name: unknown;
  card_number?: unknown;
  channel: unknown;
  clabe?: unknown;
  holder_name?: unknown;
  is_active?: unknown;
  is_saturated?: unknown;
}

interface ValidatedBankAccountData {
  account_number: string | null;
  bank_name: string;
  card_number: string | null;
  channel: BankAccountChannel;
  clabe: string | null;
  holder_name: string | null;
  is_active: boolean;
  is_saturated: boolean;
}

class BankAccountServiceError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(message: string, code: string, status = 400) {
    super(message);
    this.name = 'BankAccountServiceError';
    this.code = code;
    this.status = status;
  }
}

const ALLOWED_CHANNELS: ReadonlySet<BankAccountChannel> = new Set(['transfer', 'cash_deposit']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeDigitsField(raw: unknown, minLen: number, maxLen: number, code: string, label: string): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    throw new BankAccountServiceError(`${label} must be a string.`, code, 400);
  }
  const digits = raw.replace(/[\s-]/g, '').trim();
  if (!digits) return null;
  if (!/^\d+$/.test(digits) || digits.length < minLen || digits.length > maxLen) {
    throw new BankAccountServiceError(
      `${label} must contain between ${minLen} and ${maxLen} digits.`,
      code,
      400
    );
  }
  return digits;
}

function validateBankAccountInput(input: BankAccountMutationInput): ValidatedBankAccountData {
  const rawChannel = typeof input.channel === 'string' ? input.channel.trim().toLowerCase() : '';
  if (!ALLOWED_CHANNELS.has(rawChannel as BankAccountChannel)) {
    throw new BankAccountServiceError('Invalid payment channel.', 'INVALID_CHANNEL', 400);
  }
  const channel = rawChannel as BankAccountChannel;

  const bankName = typeof input.bank_name === 'string' ? input.bank_name.trim() : '';
  if (bankName.length < 2 || bankName.length > 100) {
    throw new BankAccountServiceError('Bank name must be between 2 and 100 characters.', 'INVALID_BANK_NAME', 400);
  }

  let holderName: string | null = null;
  if (input.holder_name !== undefined && input.holder_name !== null) {
    if (typeof input.holder_name !== 'string') {
      throw new BankAccountServiceError('Account holder name must be a string.', 'INVALID_HOLDER_NAME', 400);
    }
    const trimmed = input.holder_name.trim();
    if (trimmed.length > 150) {
      throw new BankAccountServiceError('Account holder name cannot exceed 150 characters.', 'INVALID_HOLDER_NAME', 400);
    }
    holderName = trimmed || null;
  }

  const cardNumber = normalizeDigitsField(input.card_number, 12, 20, 'INVALID_CARD_NUMBER', 'Card number');
  const clabe = channel === 'transfer'
    ? normalizeDigitsField(input.clabe, 18, 18, 'INVALID_CLABE', 'CLABE')
    : null;
  const accountNumber = channel === 'transfer'
    ? normalizeDigitsField(input.account_number, 6, 20, 'INVALID_ACCOUNT_NUMBER', 'Account number')
    : null;

  if (channel === 'cash_deposit') {
    if (!cardNumber) {
      throw new BankAccountServiceError(
        'Card number is required for cash deposit accounts.',
        'CARD_NUMBER_REQUIRED',
        400
      );
    }
  } else {
    if (!holderName || holderName.length < 2) {
      throw new BankAccountServiceError(
        'Account holder name is required for transfer accounts.',
        'HOLDER_NAME_REQUIRED',
        400
      );
    }
    if (!cardNumber && !clabe && !accountNumber) {
      throw new BankAccountServiceError(
        'Provide at least a card number, CLABE, or account number.',
        'TRANSFER_DETAIL_REQUIRED',
        400
      );
    }
  }

  const isSaturated = input.is_saturated === true || input.is_saturated === 'true' || input.is_saturated === 1;
  const isActive = input.is_active === undefined
    ? true
    : (input.is_active === true || input.is_active === 'true' || input.is_active === 1);

  return {
    account_number: accountNumber,
    bank_name: bankName,
    card_number: cardNumber,
    channel,
    clabe,
    holder_name: holderName,
    is_active: isActive,
    is_saturated: isSaturated,
  };
}

function mapBankAccountRow(row: BankAccountRow): BankAccountRecord {
  return {
    account_number: row.account_number || null,
    bank_name: row.bank_name,
    card_number: row.card_number || null,
    channel: row.channel,
    clabe: row.clabe || null,
    created_at: row.created_at,
    holder_name: row.holder_name || null,
    id: row.id,
    is_active: Boolean(row.is_active),
    is_saturated: Boolean(row.is_saturated),
    updated_at: row.updated_at,
    uuid: row.uuid,
  };
}

function toPublicBankAccount(record: BankAccountRecord): PublicBankAccountRecord {
  return {
    account_number: record.account_number,
    bank_name: record.bank_name,
    card_number: record.card_number,
    channel: record.channel,
    clabe: record.clabe,
    holder_name: record.holder_name,
    is_saturated: record.is_saturated,
    uuid: record.uuid,
  };
}

async function listBankAccounts(search = ''): Promise<BankAccountRecord[]> {
  const trimmed = search.trim();
  if (trimmed) {
    const like = `%${trimmed}%`;
    const [rows] = await pool.execute<BankAccountRow[]>(
      'SELECT id, uuid, channel, bank_name, holder_name, card_number, clabe, account_number, is_saturated, is_active, created_at, updated_at FROM bank_accounts WHERE bank_name LIKE ? OR holder_name LIKE ? OR card_number LIKE ? OR clabe LIKE ? ORDER BY channel ASC, is_active DESC, created_at DESC',
      [like, like, like, like]
    );
    return rows.map(mapBankAccountRow);
  }
  const [rows] = await pool.execute<BankAccountRow[]>(
    'SELECT id, uuid, channel, bank_name, holder_name, card_number, clabe, account_number, is_saturated, is_active, created_at, updated_at FROM bank_accounts ORDER BY channel ASC, is_active DESC, created_at DESC'
  );
  return rows.map(mapBankAccountRow);
}

async function getBankAccountByUuid(uuid: string): Promise<BankAccountRecord | null> {
  if (!UUID_PATTERN.test(uuid)) return null;
  const [rows] = await pool.execute<BankAccountRow[]>(
    'SELECT id, uuid, channel, bank_name, holder_name, card_number, clabe, account_number, is_saturated, is_active, created_at, updated_at FROM bank_accounts WHERE uuid = ? LIMIT 1',
    [uuid]
  );
  if (rows.length === 0) return null;
  return mapBankAccountRow(rows[0]);
}

async function createBankAccount(input: BankAccountMutationInput): Promise<BankAccountRecord> {
  const validated = validateBankAccountInput(input);
  const uuid = crypto.randomUUID();
  await pool.execute<ResultSetHeader>(
    'INSERT INTO bank_accounts (uuid, channel, bank_name, holder_name, card_number, clabe, account_number, is_saturated, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      uuid,
      validated.channel,
      validated.bank_name,
      validated.holder_name,
      validated.card_number,
      validated.clabe,
      validated.account_number,
      validated.is_saturated ? 1 : 0,
      validated.is_active ? 1 : 0,
    ]
  );
  await invalidatePublicRafflesList();
  const created = await getBankAccountByUuid(uuid);
  if (!created) {
    throw new BankAccountServiceError('Failed to load created bank account.', 'CREATE_FAILED', 500);
  }
  return created;
}

async function invalidateLinkedRafflesForBankAccount(bankAccountId: number): Promise<void> {
  const [rows] = await pool.execute<Array<RowDataPacket & { id: number; uuid: string }>>(
    `SELECT r.id, r.uuid
     FROM raffles r
     INNER JOIN raffle_bank_accounts rba ON rba.raffle_id = r.id
     WHERE rba.bank_account_id = ?`,
    [bankAccountId]
  );
  await Promise.allSettled([
    invalidatePublicRafflesList(),
    ...rows.map((row) => invalidateRaffleCache(Number(row.id), row.uuid)),
  ]);
}

async function updateBankAccount(uuid: string, input: BankAccountMutationInput): Promise<BankAccountRecord> {
  const existing = await getBankAccountByUuid(uuid);
  if (!existing) {
    throw new BankAccountServiceError('Bank account not found.', 'BANK_ACCOUNT_NOT_FOUND', 404);
  }
  const validated = validateBankAccountInput(input);
  await pool.execute<ResultSetHeader>(
    'UPDATE bank_accounts SET channel = ?, bank_name = ?, holder_name = ?, card_number = ?, clabe = ?, account_number = ?, is_saturated = ?, is_active = ? WHERE uuid = ?',
    [
      validated.channel,
      validated.bank_name,
      validated.holder_name,
      validated.card_number,
      validated.clabe,
      validated.account_number,
      validated.is_saturated ? 1 : 0,
      validated.is_active ? 1 : 0,
      uuid,
    ]
  );
  await invalidateLinkedRafflesForBankAccount(existing.id);
  const updated = await getBankAccountByUuid(uuid);
  if (!updated) {
    throw new BankAccountServiceError('Failed to load updated bank account.', 'UPDATE_FAILED', 500);
  }
  return updated;
}

async function deleteBankAccount(uuid: string): Promise<void> {
  const existing = await getBankAccountByUuid(uuid);
  if (!existing) {
    throw new BankAccountServiceError('Bank account not found.', 'BANK_ACCOUNT_NOT_FOUND', 404);
  }
  await invalidateLinkedRafflesForBankAccount(existing.id);
  await pool.execute<ResultSetHeader>('DELETE FROM bank_accounts WHERE uuid = ?', [uuid]);
}

async function listBankAccountsForRaffle(raffleId: number, activeOnly = true): Promise<BankAccountRecord[]> {
  if (activeOnly) {
    const version = await getCacheVersion(`raffle:${raffleId}`);
    const cacheKey = `raffle:${raffleId}:v${version}:banks`;
    const cached = await getCachedJson<BankAccountRecord[]>(cacheKey);
    if (cached) {
      return cached;
    }
    const [rows] = await pool.execute<BankAccountRow[]>(
      `SELECT b.id, b.uuid, b.channel, b.bank_name, b.holder_name, b.card_number, b.clabe, b.account_number, b.is_saturated, b.is_active, b.created_at, b.updated_at
       FROM bank_accounts b
       INNER JOIN raffle_bank_accounts rba ON rba.bank_account_id = b.id
       WHERE rba.raffle_id = ? AND b.is_active = 1
       ORDER BY b.channel ASC, b.is_saturated ASC, b.id ASC`,
      [raffleId]
    );
    const mapped = rows.map(mapBankAccountRow);
    await setCachedJson(cacheKey, mapped, 60);
    return mapped;
  }

  const [rows] = await pool.execute<BankAccountRow[]>(
    `SELECT b.id, b.uuid, b.channel, b.bank_name, b.holder_name, b.card_number, b.clabe, b.account_number, b.is_saturated, b.is_active, b.created_at, b.updated_at
     FROM bank_accounts b
     INNER JOIN raffle_bank_accounts rba ON rba.bank_account_id = b.id
     WHERE rba.raffle_id = ?
     ORDER BY b.channel ASC, b.is_saturated ASC, b.id ASC`,
    [raffleId]
  );
  return rows.map(mapBankAccountRow);
}

async function getBankAccountIdsByRaffleIds(raffleIds: number[]): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  if (raffleIds.length === 0) return map;
  const placeholders = raffleIds.map(() => '?').join(', ');
  const [rows] = await pool.execute<Array<RowDataPacket & { bank_account_id: number; raffle_id: number }>>(
    `SELECT raffle_id, bank_account_id FROM raffle_bank_accounts WHERE raffle_id IN (${placeholders}) ORDER BY bank_account_id ASC`,
    raffleIds
  );
  for (const row of rows) {
    const list = map.get(row.raffle_id) || [];
    list.push(Number(row.bank_account_id));
    map.set(row.raffle_id, list);
  }
  return map;
}

async function setBankAccountsForRaffle(raffleId: number, rawIds: unknown): Promise<void> {
  if (rawIds === undefined) return;
  const parsedIds: number[] = [];
  if (Array.isArray(rawIds)) {
    const seen = new Set<number>();
    for (const item of rawIds) {
      const idNum = Number(item);
      if (Number.isInteger(idNum) && idNum > 0 && !seen.has(idNum)) {
        seen.add(idNum);
        parsedIds.push(idNum);
      }
    }
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute<ResultSetHeader>('DELETE FROM raffle_bank_accounts WHERE raffle_id = ?', [raffleId]);
    if (parsedIds.length > 0) {
      const placeholders = parsedIds.map(() => '?').join(', ');
      const [validRows] = await conn.execute<Array<RowDataPacket & { id: number }>>(
        `SELECT id FROM bank_accounts WHERE id IN (${placeholders})`,
        parsedIds
      );
      for (const row of validRows) {
        await conn.execute<ResultSetHeader>(
          'INSERT IGNORE INTO raffle_bank_accounts (raffle_id, bank_account_id) VALUES (?, ?)',
          [raffleId, row.id]
        );
      }
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  await invalidateRaffleCache(raffleId);
}

export {
  BankAccountServiceError,
  createBankAccount,
  deleteBankAccount,
  getBankAccountByUuid,
  getBankAccountIdsByRaffleIds,
  listBankAccounts,
  listBankAccountsForRaffle,
  setBankAccountsForRaffle,
  toPublicBankAccount,
  updateBankAccount
};

export type {
  BankAccountChannel,
  BankAccountMutationInput,
  BankAccountRecord,
  PublicBankAccountRecord
};
