import { asyncHandler } from '../middlewares/async.middleware.js';
import {
  cancelCanvasPlacementHandler,
  confirmCanvasPlacementHandler,
  createCanvasPlacementIntentHandler,
  createSecretPixelIntentHandler,
  deleteMyDesignsHandler,
  exportMyDesignsPdfHandler,
  getCanvasByUuidHandler,
  getCanvasChunkHandler,
  getCanvasGridHandler,
  getCanvasPlacementDetailHandler,
  getCanvasPreviewHandler,
  getMyDesignPreviewHandler,
  getPlaceSessionHandler,
  getRandomCanvasPlacementHandler,
  listCanvasesHandler,
  listMyDesignsHandler,
  recordCanvasPlacementEventHandler,
  refillPlaceQuotaHandler,
  reportCanvasPlacementHandler,
  updateMyDesignMetadataHandler,
  voteCanvasPlacementHandler,
} from '../controllers/canvas.controller.js';
import {
  canvasChunkRateLimiter,
  canvasEventRateLimiter,
  canvasPaymentRateLimiter,
  canvasReadRateLimiter,
  canvasReportRateLimiter,
} from '../middlewares/rate-limit.middleware.js';
import multer from 'multer';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { Router, type NextFunction, type Request, type Response } from 'express';

const router = Router();

const uploadLogo = multer({
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/png', 'image/svg+xml'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported logo format. Please upload a PNG or SVG file.'));
    }
  },
  limits: {
    fieldSize: 32 * 1024 * 1024,
    fileSize: 5 * 1024 * 1024,
  },
  storage: multer.memoryStorage(),
});

function handleCanvasLogoUpload(req: Request, res: Response, next: NextFunction): void {
  uploadLogo.single('logo')(req, res, (err: any) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          code: 'LIMIT_FILE_SIZE',
          error: 'Logo file size exceeds the allowed 5MB limit.',
          message: 'Logo file size exceeds the allowed 5MB limit.',
          ok: false,
          success: false,
        });
        return;
      }
      if (err.code === 'LIMIT_FIELD_VALUE') {
        res.status(413).json({
          code: 'LIMIT_FIELD_VALUE',
          error: 'Placement pixel payload exceeds the allowed size limit.',
          message: 'Placement pixel payload exceeds the allowed size limit.',
          ok: false,
          success: false,
        });
        return;
      }
      res.status(400).json({
        code: 'INVALID_FILE_UPLOAD',
        error: 'Invalid logo file upload.',
        message: 'Invalid logo file upload.',
        ok: false,
        success: false,
      });
      return;
    }
    next();
  });
}

router.get('/canvases/my-publications', canvasReadRateLimiter, requireAuth, asyncHandler(listMyDesignsHandler));
router.post('/canvases/my-publications/report-pdf', canvasReadRateLimiter, requireAuth, asyncHandler(exportMyDesignsPdfHandler));
router.get('/canvases/my-publications/:placementUuid/preview', canvasReadRateLimiter, requireAuth, asyncHandler(getMyDesignPreviewHandler));
router.patch('/canvases/my-publications/:placementUuid', canvasPaymentRateLimiter, requireAuth, asyncHandler(updateMyDesignMetadataHandler));
router.delete('/canvases/my-publications', canvasPaymentRateLimiter, requireAuth, asyncHandler(deleteMyDesignsHandler));

router.get('/canvases/my-designs', canvasReadRateLimiter, requireAuth, asyncHandler(listMyDesignsHandler));
router.post('/canvases/my-designs/report-pdf', canvasReadRateLimiter, requireAuth, asyncHandler(exportMyDesignsPdfHandler));
router.get('/canvases/my-designs/:placementUuid/preview', canvasReadRateLimiter, requireAuth, asyncHandler(getMyDesignPreviewHandler));
router.patch('/canvases/my-designs/:placementUuid', canvasPaymentRateLimiter, requireAuth, asyncHandler(updateMyDesignMetadataHandler));
router.delete('/canvases/my-designs', canvasPaymentRateLimiter, requireAuth, asyncHandler(deleteMyDesignsHandler));
router.post('/canvases/placements/:placementUuid/event', canvasEventRateLimiter, asyncHandler(recordCanvasPlacementEventHandler));
router.post('/canvases/placements/:placementUuid/report', canvasReportRateLimiter, asyncHandler(reportCanvasPlacementHandler));
router.post('/canvases/placements/:placementUuid/vote', canvasEventRateLimiter, requireAuth, asyncHandler(voteCanvasPlacementHandler));

router.get('/canvases', canvasReadRateLimiter, asyncHandler(listCanvasesHandler));
router.get('/canvases/:uuid', canvasReadRateLimiter, asyncHandler(getCanvasByUuidHandler));
router.get('/canvases/:uuid/place-session', canvasReadRateLimiter, asyncHandler(getPlaceSessionHandler));
router.post('/canvases/:uuid/place-quota/refill', canvasEventRateLimiter, requireAuth, asyncHandler(refillPlaceQuotaHandler));
router.get('/canvases/:uuid/chunks/:cx/:cy', canvasChunkRateLimiter, asyncHandler(getCanvasChunkHandler));
router.get('/canvases/:uuid/grid', canvasReadRateLimiter, asyncHandler(getCanvasGridHandler));
router.get('/canvases/:uuid/preview', canvasReadRateLimiter, asyncHandler(getCanvasPreviewHandler));
router.get('/canvases/:uuid/random-placement', canvasChunkRateLimiter, asyncHandler(getRandomCanvasPlacementHandler));
router.get('/canvases/:uuid/placements/:identifier', canvasChunkRateLimiter, asyncHandler(getCanvasPlacementDetailHandler));
router.post(
  '/canvases/:uuid/placements/create-intent',
  canvasPaymentRateLimiter,
  requireAuth,
  handleCanvasLogoUpload,
  asyncHandler(createCanvasPlacementIntentHandler)
);
router.post(
  '/canvases/:uuid/placements/create-secret-intent',
  canvasPaymentRateLimiter,
  requireAuth,
  asyncHandler(createSecretPixelIntentHandler)
);
router.post(
  '/canvases/:uuid/placements/confirm',
  canvasPaymentRateLimiter,
  requireAuth,
  asyncHandler(confirmCanvasPlacementHandler)
);
router.post(
  '/canvases/:uuid/placements/:placementUuid/cancel',
  canvasPaymentRateLimiter,
  requireAuth,
  asyncHandler(cancelCanvasPlacementHandler)
);

export default router;
