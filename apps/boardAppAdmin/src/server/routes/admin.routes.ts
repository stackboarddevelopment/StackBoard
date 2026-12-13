import { asyncHandler } from '../middlewares/async.middleware.js';
import { getAdminContextHandler } from '../controllers/admin.controller.js';
import { requireAdminAuth } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

router.use('/admin', requireAdminAuth);
router.get('/admin/context', asyncHandler(getAdminContextHandler));

export default router;
