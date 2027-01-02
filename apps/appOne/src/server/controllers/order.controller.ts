import type { BankAccountChannel } from '../services/bank-account.service.js';
import { config } from '../config/env.config.js';
import {
  drawRandomWinnerForRaffle,
  exportPaidTicketsCsvForRaffle,
  getOrderReceiptAsset,
  getPaidTicketWinnerForRaffle,
  getPublicOrderByUuid,
  getPublicRaffleTicketsPage,
  listOrdersForRaffle,
  lookupBuyerProfileByPhone,
  OrderServiceError,
  pickRandomAvailableTicketsForRaffle,
  reserveTickets,
  reviewOrder,
  submitOrderReceipt,
  verifyTickets,
} from '../services/order.service.js';
import { FileSanitizationError } from '../utils/sanitizer.util.js';
import { getClientIp } from '../utils/ip.util.js';
import type { PublicUser } from '../services/auth.service.js';
import { recordAuditLog } from '../services/audit.service.js';
import type { Request, Response } from 'express';

function handleOrderError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof OrderServiceError) {
    res.status(error.status).json({
      ...(error.details || {}),
      code: error.code,
      error: error.message,
      ok: false,
    });
    return;
  }
  if (error instanceof FileSanitizationError) {
    res.status(400).json({
      code: 'INVALID_RECEIPT_FILE',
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

async function handleGetPublicRaffleTickets(req: Request, res: Response): Promise<void> {
  try {
    const raffleUuid = String(req.params.uuid || '').trim();
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 200);
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const data = await getPublicRaffleTicketsPage(raffleUuid, page, limit, search);
    res.status(200).json({ ...data, ok: true });
  } catch (error) {
    handleOrderError(res, error, 'Failed to load tickets.');
  }
}

async function handlePickRandomTickets(req: Request, res: Response): Promise<void> {
  try {
    const raffleUuid = String(req.params.uuid || '').trim();
    const result = await pickRandomAvailableTicketsForRaffle(raffleUuid, req.body?.count);
    res.status(200).json({ ...result, ok: true });
  } catch (error) {
    handleOrderError(res, error, 'Failed to generate random tickets.');
  }
}

async function handleReserveTickets(req: Request, res: Response): Promise<void> {
  try {
    const raffleUuid = String(req.params.uuid || '').trim();
    const clientIp = getClientIp(req);
    const order = await reserveTickets(raffleUuid, req.body || {}, clientIp);
    await recordAuditLog({
      action: 'order.reserved',
      actorLabel: order.phone,
      actorType: 'buyer',
      entityId: order.uuid,
      entityType: 'order',
      ipAddress: clientIp,
      metadata: {
        raffle_uuid: raffleUuid,
        state_mx: order.state_mx,
        ticket_count: order.ticket_count,
        tickets: order.tickets.slice(0, 20),
        total_amount: order.total_amount,
      },
      source: 'web',
    });
    res.status(201).json({ ok: true, order });
  } catch (error) {
    handleOrderError(res, error, 'Failed to reserve tickets.');
  }
}

async function handleVerifyTickets(req: Request, res: Response): Promise<void> {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const raffle = typeof req.query.raffle === 'string' ? req.query.raffle.trim() : '';
    const results = await verifyTickets(q, raffle);
    res.status(200).json({ ok: true, results });
  } catch (error) {
    handleOrderError(res, error, 'Failed to verify tickets.');
  }
}

async function handleGetPublicOrder(req: Request, res: Response): Promise<void> {
  try {
    const orderUuid = String(req.params.orderUuid || '').trim();
    const order = await getPublicOrderByUuid(orderUuid);
    if (!order) {
      res.status(404).json({
        code: 'ORDER_NOT_FOUND',
        error: 'Reservation not found.',
        ok: false,
      });
      return;
    }
    res.status(200).json({ ok: true, order });
  } catch (error) {
    handleOrderError(res, error, 'Failed to load reservation.');
  }
}

async function handleSubmitOrderReceipt(req: Request, res: Response): Promise<void> {
  try {
    const orderUuid = String(req.params.orderUuid || '').trim();
    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      res.status(400).json({
        code: 'RECEIPT_FILE_REQUIRED',
        error: 'Please attach a valid payment receipt file.',
        ok: false,
      });
      return;
    }

    const channel = String(req.body?.channel || '').trim().toLowerCase() as BankAccountChannel;
    const bankAccountUuid = typeof req.body?.bank_account_uuid === 'string'
      ? req.body.bank_account_uuid.trim()
      : undefined;

    const order = await submitOrderReceipt(orderUuid, {
      bankAccountUuid: bankAccountUuid || undefined,
      channel,
      fileBuffer: file.buffer,
      originalName: file.originalname || 'receipt',
    });

    await recordAuditLog({
      action: 'order.receipt_uploaded',
      actorLabel: order.phone,
      actorType: 'buyer',
      entityId: order.uuid,
      entityType: 'order',
      ipAddress: getClientIp(req),
      metadata: {
        bank_account_uuid: bankAccountUuid || null,
        channel,
        raffle_uuid: order.raffle_uuid,
        receipt_mime: order.receipt_mime,
      },
      source: 'web',
    });

    res.status(200).json({ ok: true, order });
  } catch (error) {
    handleOrderError(res, error, 'Failed to upload payment receipt.');
  }
}

async function handleListRaffleOrders(req: Request, res: Response): Promise<void> {
  try {
    const raffleUuid = String(req.params.uuid || '').trim();
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 50);
    const result = await listOrdersForRaffle(raffleUuid, status, search, page, limit);
    res.status(200).json({ ok: true, orders: result.orders, pagination: result.pagination });
  } catch (error) {
    handleOrderError(res, error, 'Failed to load raffle orders.');
  }
}

async function handleStreamOrderReceipt(req: Request, res: Response): Promise<void> {
  try {
    const orderUuid = String(req.params.orderUuid || '').trim();
    const asset = await getOrderReceiptAsset(orderUuid);
    if (!asset) {
      res.status(404).json({
        code: 'RECEIPT_NOT_FOUND',
        error: 'Receipt file not found.',
        ok: false,
      });
      return;
    }
    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.status(200).send(asset.buffer);
  } catch (error) {
    handleOrderError(res, error, 'Failed to load receipt file.');
  }
}

async function handleGetAdminOrderReceiptData(req: Request, res: Response): Promise<void> {
  try {
    const orderUuid = String(req.params.orderUuid || '').trim();
    const asset = await getOrderReceiptAsset(orderUuid);
    if (!asset) {
      res.status(404).json({
        code: 'RECEIPT_NOT_FOUND',
        error: 'Receipt file not found.',
        ok: false,
      });
      return;
    }
    const base64 = asset.buffer.toString('base64');
    res.status(200).json({
      content_type: asset.contentType,
      data_url: `data:${asset.contentType};base64,${base64}`,
      ok: true,
    });
  } catch (error) {
    handleOrderError(res, error, 'Failed to load receipt file.');
  }
}

async function handleGetPublicConfig(_req: Request, res: Response): Promise<void> {
  res.status(200).json({
    ok: true,
    turnstile_enabled: config.turnstile.enabled,
    turnstile_site_key: config.turnstile.enabled ? config.turnstile.siteKey : '',
  });
}

async function handleReviewOrder(req: Request, res: Response): Promise<void> {
  try {
    const orderUuid = String(req.params.orderUuid || '').trim();
    const authUser = (req as any).authUser as PublicUser | undefined;
    const order = await reviewOrder(
      orderUuid,
      req.body?.status,
      req.body?.review_note,
      authUser?.id ?? null
    );
    await recordAuditLog({
      action: 'order.reviewed',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: order.uuid,
      entityType: 'order',
      ipAddress: getClientIp(req),
      metadata: {
        raffle_uuid: order.raffle_uuid,
        review_note: order.review_note,
        status: order.status,
        ticket_count: order.ticket_count,
      },
      source: 'desktop',
    });
    res.status(200).json({ ok: true, order });
  } catch (error) {
    handleOrderError(res, error, 'Failed to update order status.');
  }
}

async function handleLookupBuyerProfile(req: Request, res: Response): Promise<void> {
  try {
    const phone = typeof req.query.phone === 'string' ? req.query.phone : '';
    const profile = await lookupBuyerProfileByPhone(phone);
    res.status(200).json({
      found: Boolean(profile),
      ok: true,
      profile,
    });
  } catch (error) {
    handleOrderError(res, error, 'Failed to look up buyer profile.');
  }
}

async function handleDrawRaffleWinner(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const raffleUuid = String(req.params.uuid || '').trim();
    const winner = await drawRandomWinnerForRaffle(
      raffleUuid,
      req.body?.date_from,
      req.body?.date_to,
      authUser?.id ?? null
    );
    await recordAuditLog({
      action: 'raffle.winner_drawn',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: raffleUuid,
      entityType: 'raffle',
      ipAddress: getClientIp(req),
      metadata: {
        date_from: req.body?.date_from || null,
        date_to: req.body?.date_to || null,
        eligible_tickets: winner.eligible_tickets,
        order_uuid: winner.order_uuid,
        ticket_number: winner.ticket_number,
      },
      source: 'desktop',
    });
    res.status(200).json({ ok: true, winner });
  } catch (error) {
    handleOrderError(res, error, 'Failed to draw random winner.');
  }
}

async function handleExportPaidTicketsCsv(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const raffleUuid = String(req.params.uuid || '').trim();
    const exported = await exportPaidTicketsCsvForRaffle(raffleUuid);
    await recordAuditLog({
      action: 'raffle.paid_tickets_exported',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: raffleUuid,
      entityType: 'raffle',
      ipAddress: getClientIp(req),
      metadata: {
        file_name: exported.fileName,
        paid_count: exported.paidCount,
      },
      source: 'desktop',
    });
    res.status(200).json({
      csv: exported.csv,
      file_name: exported.fileName,
      ok: true,
      paid_count: exported.paidCount,
      raffle_name: exported.raffleName,
    });
  } catch (error) {
    handleOrderError(res, error, 'Failed to export paid tickets.');
  }
}

async function handleGetPaidTicketWinner(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const raffleUuid = String(req.params.uuid || '').trim();
    const ticketNumber = req.params.ticketNumber;
    const winner = await getPaidTicketWinnerForRaffle(raffleUuid, ticketNumber);
    await recordAuditLog({
      action: 'raffle.grand_prize_card_generated',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: raffleUuid,
      entityType: 'raffle',
      ipAddress: getClientIp(req),
      metadata: {
        order_uuid: winner.order_uuid,
        ticket_number: winner.ticket_number,
      },
      source: 'desktop',
    });
    res.status(200).json({ ok: true, winner });
  } catch (error) {
    handleOrderError(res, error, 'Failed to look up winning ticket.');
  }
}

export {
  handleDrawRaffleWinner,
  handleExportPaidTicketsCsv,
  handleGetAdminOrderReceiptData,
  handleGetPaidTicketWinner,
  handleGetPublicConfig,
  handleGetPublicOrder,
  handleGetPublicRaffleTickets,
  handleListRaffleOrders,
  handleLookupBuyerProfile,
  handlePickRandomTickets,
  handleReserveTickets,
  handleReviewOrder,
  handleStreamOrderReceipt,
  handleSubmitOrderReceipt,
  handleVerifyTickets
};
