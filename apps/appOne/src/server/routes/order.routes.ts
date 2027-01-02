import { asyncHandler } from '../middlewares/async.middleware.js';
import { config } from '../config/env.config.js';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import { createTurnstileMiddleware } from '@boardstack/shared/server';
import {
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
  handleVerifyTickets,
} from '../controllers/order.controller.js';
import multer from 'multer';
import type { NextFunction, Request, Response } from 'express';
import { requireAuth, requirePermission } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

const receiptUpload = multer({
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
  storage: multer.memoryStorage(),
});

const ticketsPageLimiter = createRateLimiter({
  keyPrefix: 'raffles:tickets:page',
  maxRequests: 240,
  windowSeconds: 60,
});

const randomTicketsLimiter = createRateLimiter({
  keyPrefix: 'raffles:tickets:random',
  maxRequests: 60,
  windowSeconds: 60,
});

const reserveLimiter = createRateLimiter({
  keyPrefix: 'orders:reserve',
  maxRequests: 8,
  windowSeconds: 600,
});

const buyerLookupLimiter = createRateLimiter({
  keyPrefix: 'buyers:lookup',
  maxRequests: 20,
  windowSeconds: 300,
});

const verifyLimiter = createRateLimiter({
  keyPrefix: 'tickets:verify',
  maxRequests: 120,
  windowSeconds: 60,
});

const turnstileGuard = createTurnstileMiddleware({
  appUrl: config.appUrl,
  enabled: config.turnstile.enabled,
  secretKey: config.turnstile.secretKey,
  trustCloudflare: config.trustCloudflare,
});

const receiptUploadLimiter = createRateLimiter({
  keyPrefix: 'orders:receipt',
  maxRequests: 25,
  windowSeconds: 300,
});

const adminOrdersReadLimiter = createRateLimiter({
  keyPrefix: 'orders:admin:read',
  maxRequests: 120,
  windowSeconds: 60,
});

const adminOrdersWriteLimiter = createRateLimiter({
  keyPrefix: 'orders:admin:write',
  maxRequests: 60,
  windowSeconds: 300,
});

function parseReceiptMultipart(req: Request, res: Response, next: NextFunction): void {
  receiptUpload.single('receipt')(req, res, (err: any) => {
    if (err) {
      const isTooLarge = err?.code === 'LIMIT_FILE_SIZE';
      res.status(400).json({
        code: isTooLarge ? 'RECEIPT_TOO_LARGE' : 'INVALID_RECEIPT_FILE',
        error: isTooLarge ? 'Receipt file exceeds the 10 MB limit.' : 'Failed to process receipt file.',
        ok: false,
      });
      return;
    }
    next();
  });
}

router.get('/config/public', verifyLimiter, asyncHandler(handleGetPublicConfig));
router.get('/buyers/lookup', buyerLookupLimiter, asyncHandler(handleLookupBuyerProfile));
router.get('/raffles/public/:uuid/tickets', ticketsPageLimiter, asyncHandler(handleGetPublicRaffleTickets));
router.post('/raffles/public/:uuid/random-tickets', randomTicketsLimiter, asyncHandler(handlePickRandomTickets));
router.post('/raffles/public/:uuid/reserve', reserveLimiter, turnstileGuard, asyncHandler(handleReserveTickets));
router.get('/tickets/verify', verifyLimiter, asyncHandler(handleVerifyTickets));
router.get('/orders/:orderUuid', verifyLimiter, asyncHandler(handleGetPublicOrder));
router.get('/orders/:orderUuid/receipt-file', verifyLimiter, asyncHandler(handleStreamOrderReceipt));
router.post('/orders/:orderUuid/receipt', receiptUploadLimiter, parseReceiptMultipart, turnstileGuard, asyncHandler(handleSubmitOrderReceipt));

router.get('/raffles/:uuid/orders', requireAuth, requirePermission('orders.read'), adminOrdersReadLimiter, asyncHandler(handleListRaffleOrders));
router.get('/raffles/:uuid/paid-tickets-export', requireAuth, requirePermission('orders.read'), adminOrdersReadLimiter, asyncHandler(handleExportPaidTicketsCsv));
router.get('/admin/orders/:orderUuid/receipt-file', requireAuth, requirePermission('orders.view_receipt'), adminOrdersReadLimiter, asyncHandler(handleStreamOrderReceipt));
router.get('/admin/orders/:orderUuid/receipt-data', requireAuth, requirePermission('orders.view_receipt'), adminOrdersReadLimiter, asyncHandler(handleGetAdminOrderReceiptData));
router.post('/raffles/:uuid/draw-winner', requireAuth, requirePermission('raffles.draw_winner'), adminOrdersWriteLimiter, asyncHandler(handleDrawRaffleWinner));
router.get('/raffles/:uuid/winner-ticket/:ticketNumber', requireAuth, requirePermission('raffles.draw_winner'), adminOrdersReadLimiter, asyncHandler(handleGetPaidTicketWinner));
router.patch('/orders/:orderUuid/review', requireAuth, requirePermission('orders.review'), adminOrdersWriteLimiter, asyncHandler(handleReviewOrder));

export default router;
