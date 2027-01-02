import { asyncHandler } from '../middlewares/async.middleware.js';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import {
  handleCreateBankAccount,
  handleDeleteBankAccount,
  handleListBankAccounts,
  handleUpdateBankAccount,
} from '../controllers/bank-account.controller.js';
import { requireAuth, requirePermission } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

const bankReadLimiter = createRateLimiter({
  keyPrefix: 'bank_accounts:read',
  maxRequests: 120,
  windowSeconds: 60,
});

const bankWriteLimiter = createRateLimiter({
  keyPrefix: 'bank_accounts:write',
  maxRequests: 40,
  windowSeconds: 300,
});

router.use('/bank-accounts', requireAuth);

router.get('/bank-accounts', requirePermission('bank_accounts.read'), bankReadLimiter, asyncHandler(handleListBankAccounts));
router.post('/bank-accounts', requirePermission('bank_accounts.create'), bankWriteLimiter, asyncHandler(handleCreateBankAccount));
router.patch('/bank-accounts/:uuid', requirePermission('bank_accounts.update'), bankWriteLimiter, asyncHandler(handleUpdateBankAccount));
router.delete('/bank-accounts/:uuid', requirePermission('bank_accounts.delete'), bankWriteLimiter, asyncHandler(handleDeleteBankAccount));

export default router;
