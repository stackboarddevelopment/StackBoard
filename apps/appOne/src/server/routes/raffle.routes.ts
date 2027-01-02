import { asyncHandler } from '../middlewares/async.middleware.js';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import {
  handleCreateRaffle,
  handleDeleteRaffle,
  handleGetPublicRaffle,
  handleListPublicRaffles,
  handleListRaffles,
  handleUpdateRaffle,
  handleUploadRafflePhoto,
} from '../controllers/raffle.controller.js';
import multer from 'multer';
import type { NextFunction, Request, Response } from 'express';
import { requireAuth, requirePermission } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

const photoUpload = multer({
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  storage: multer.memoryStorage(),
});

const rafflesPublicLimiter = createRateLimiter({
  keyPrefix: 'raffles:public',
  maxRequests: 180,
  windowSeconds: 60,
});

const rafflesReadLimiter = createRateLimiter({
  keyPrefix: 'raffles:read',
  maxRequests: 120,
  windowSeconds: 60,
});

const rafflesWriteLimiter = createRateLimiter({
  keyPrefix: 'raffles:write',
  maxRequests: 40,
  windowSeconds: 300,
});

function parseOptionalMultipartPhoto(req: Request, res: Response, next: NextFunction): void {
  const contentType = req.headers['content-type'] || '';
  if (contentType.toLowerCase().includes('multipart/form-data')) {
    photoUpload.single('photo')(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({
          code: 'INVALID_PHOTO_FILE',
          error: 'Failed to process uploaded image.',
          ok: false,
        });
        return;
      }
      next();
    });
    return;
  }
  next();
}

router.get('/raffles/public', rafflesPublicLimiter, asyncHandler(handleListPublicRaffles));
router.get('/raffles/public/:uuid', rafflesPublicLimiter, asyncHandler(handleGetPublicRaffle));

router.use('/raffles', requireAuth);

router.get('/raffles', requirePermission('raffles.read'), rafflesReadLimiter, asyncHandler(handleListRaffles));
router.post('/raffles/upload-photo', requirePermission('raffles.upload_photo'), rafflesWriteLimiter, parseOptionalMultipartPhoto, asyncHandler(handleUploadRafflePhoto));
router.post('/raffles', requirePermission('raffles.create'), rafflesWriteLimiter, asyncHandler(handleCreateRaffle));
router.patch('/raffles/:uuid', requirePermission('raffles.update'), rafflesWriteLimiter, asyncHandler(handleUpdateRaffle));
router.delete('/raffles/:uuid', requirePermission('raffles.delete'), rafflesWriteLimiter, asyncHandler(handleDeleteRaffle));

export default router;
