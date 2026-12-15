import {
  applyImageStampHandler,
  getActiveCanvasHandler,
  getPixelInfoHandler,
  getStampConfigHandler,
} from '../controllers/canvas.controller.js';
import { asyncHandler } from '../middlewares/async.middleware.js';
import multer from 'multer';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { Router, type NextFunction, type Request, type Response } from 'express';

const router = Router();

const stampUpload = multer({
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported image format. Please use PNG, JPEG, WEBP or GIF.'));
    }
  },
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  storage: multer.memoryStorage(),
});

function handleStampUpload(req: Request, res: Response, next: NextFunction): void {
  stampUpload.single('image')(req, res, (err: any) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          code: 'LIMIT_FILE_SIZE',
          error: 'Image size exceeds the allowed 5MB limit.',
          ok: false,
        });
        return;
      }
      res.status(400).json({
        code: err.code || 'INVALID_FILE_UPLOAD',
        error: err.message || 'Invalid stamp image upload.',
        ok: false,
      });
      return;
    }
    next();
  });
}

router.get('/canvas/active', asyncHandler(getActiveCanvasHandler));
router.get('/canvas/pixel', asyncHandler(getPixelInfoHandler));
router.get('/canvas/stamp/config', asyncHandler(getStampConfigHandler));
router.post('/canvas/stamp', requireAuth, handleStampUpload, asyncHandler(applyImageStampHandler));

export default router;
