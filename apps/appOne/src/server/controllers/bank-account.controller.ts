import {
  BankAccountServiceError,
  createBankAccount,
  deleteBankAccount,
  listBankAccounts,
  updateBankAccount,
} from '../services/bank-account.service.js';
import { getClientIp } from '../utils/ip.util.js';
import type { PublicUser } from '../services/auth.service.js';
import { recordAuditLog } from '../services/audit.service.js';
import type { Request, Response } from 'express';

function handleBankAccountError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof BankAccountServiceError) {
    res.status(error.status).json({
      code: error.code,
      error: error.message,
      ok: false,
    });
    return;
  }
  res.status(500).json({
    code: 'INTERNAL_SERVER_ERROR',
    error: fallbackMessage,
    ok: false,
  });
}

async function handleListBankAccounts(req: Request, res: Response): Promise<void> {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const bank_accounts = await listBankAccounts(search);
    res.status(200).json({ bank_accounts, ok: true });
  } catch (error) {
    handleBankAccountError(res, error, 'Failed to load bank accounts.');
  }
}

async function handleCreateBankAccount(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const bank_account = await createBankAccount(req.body || {});
    await recordAuditLog({
      action: 'bank_account.created',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: bank_account.uuid,
      entityType: 'bank_account',
      ipAddress: getClientIp(req),
      metadata: { bank_name: bank_account.bank_name, channel: bank_account.channel, is_active: bank_account.is_active },
      source: 'desktop',
    });
    res.status(201).json({ bank_account, ok: true });
  } catch (error) {
    handleBankAccountError(res, error, 'Failed to create bank account.');
  }
}

async function handleUpdateBankAccount(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const uuid = String(req.params.uuid || '').trim();
    const bank_account = await updateBankAccount(uuid, req.body || {});
    await recordAuditLog({
      action: 'bank_account.updated',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: bank_account.uuid,
      entityType: 'bank_account',
      ipAddress: getClientIp(req),
      metadata: { bank_name: bank_account.bank_name, channel: bank_account.channel, is_active: bank_account.is_active, is_saturated: bank_account.is_saturated },
      source: 'desktop',
    });
    res.status(200).json({ bank_account, ok: true });
  } catch (error) {
    handleBankAccountError(res, error, 'Failed to update bank account.');
  }
}

async function handleDeleteBankAccount(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const uuid = String(req.params.uuid || '').trim();
    await deleteBankAccount(uuid);
    await recordAuditLog({
      action: 'bank_account.deleted',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: uuid,
      entityType: 'bank_account',
      ipAddress: getClientIp(req),
      source: 'desktop',
    });
    res.status(200).json({ ok: true });
  } catch (error) {
    handleBankAccountError(res, error, 'Failed to delete bank account.');
  }
}

export {
  handleCreateBankAccount,
  handleDeleteBankAccount,
  handleListBankAccounts,
  handleUpdateBankAccount
};
