import {
  assignUserRoleHandler,
  enrollUserAppHandler,
  getAdminContextHandler,
  getAppsHandler,
  getAuditLogsHandler,
  getBillingHandler,
  getOverviewHandler,
  getRolesHandler,
  getUsersHandler,
  revokeUserRoleHandler,
  toggleAppPageHandler,
  updateUserStatusHandler,
} from '../controllers/admin.controller.js';
import { asyncHandler } from '../middlewares/async.middleware.js';
import {
  createAdminCanvasHandler,
  deleteAdminCanvasSecretImageHandler,
  listAdminCanvasesHandler,
  toggleAdminCanvasClosedHandler,
  toggleAdminCanvasStatusHandler,
  translateAdminCanvasHandler,
  updateAdminCanvasHandler,
  uploadAdminCanvasSecretImageHandler,
} from '../controllers/admin-canvases.controller.js';
import {
  createBackupHandler,
  deleteBackupHandler,
  downloadBackupHandler,
  getBackupScheduleHandler,
  getBackupTargetsHandler,
  listBackupsHandler,
  updateBackupScheduleHandler,
  verifyBackupHandler,
} from '../controllers/admin-backups.controller.js';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import {
  deleteAdminDesignHandler,
  getAdminDesignPreviewHandler,
  listAdminDesignReportsHandler,
  listAdminDesignsHandler,
  toggleAdminDesignVisibilityHandler,
  updateAdminDesignReportStatusHandler,
} from '../controllers/admin-designs.controller.js';
import express, { Router } from 'express';
import { requireAdminAuth, requireScopedPermission } from '../middlewares/auth.middleware.js';

const router = Router();

const adminActionLimiter = createRateLimiter({
  keyPrefix: 'rl:admin:actions',
  maxRequests: 120,
  windowSeconds: 60,
});

const backupActionLimiter = createRateLimiter({
  keyPrefix: 'rl:admin:backups:actions',
  maxRequests: 60,
  windowSeconds: 300,
});

const backupCreateLimiter = createRateLimiter({
  keyPrefix: 'rl:admin:backups:create',
  maxRequests: 10,
  windowSeconds: 300,
});

router.use('/admin', requireAdminAuth);

router.get('/admin/context', asyncHandler(getAdminContextHandler));
router.get('/admin/overview', requireScopedPermission('admin:overview:view'), asyncHandler(getOverviewHandler));

router.get('/admin/users', requireScopedPermission('admin:users:view'), asyncHandler(getUsersHandler));
router.patch('/admin/users/:id/status', adminActionLimiter, requireScopedPermission('admin:users:manage'), asyncHandler(updateUserStatusHandler));
router.post('/admin/users/:id/apps', adminActionLimiter, requireScopedPermission('admin:users:manage'), asyncHandler(enrollUserAppHandler));
router.post('/admin/users/:id/roles', adminActionLimiter, requireScopedPermission('admin:roles:assign'), asyncHandler(assignUserRoleHandler));
router.delete('/admin/users/:id/roles', adminActionLimiter, requireScopedPermission('admin:roles:assign'), asyncHandler(revokeUserRoleHandler));

router.get('/admin/roles', requireScopedPermission('admin:roles:view'), asyncHandler(getRolesHandler));

router.get('/admin/apps', requireScopedPermission('admin:apps:view', 'global'), asyncHandler(getAppsHandler));
router.patch('/admin/apps/pages/:pageId', adminActionLimiter, requireScopedPermission('admin:apps:manage', 'global'), asyncHandler(toggleAppPageHandler));

router.get('/admin/billing', requireScopedPermission('billing:view'), asyncHandler(getBillingHandler));
router.get('/admin/audit', requireScopedPermission('audit:read'), asyncHandler(getAuditLogsHandler));

router.get('/admin/canvases', requireScopedPermission('admin:overview:view'), asyncHandler(listAdminCanvasesHandler));
router.post('/admin/canvases', adminActionLimiter, requireScopedPermission('operations:manage'), asyncHandler(createAdminCanvasHandler));
router.post('/admin/canvases/translate', adminActionLimiter, requireScopedPermission('operations:manage'), asyncHandler(translateAdminCanvasHandler));
router.patch('/admin/canvases/:uuid', adminActionLimiter, requireScopedPermission('operations:manage'), asyncHandler(updateAdminCanvasHandler));
router.patch('/admin/canvases/:uuid/closed', adminActionLimiter, requireScopedPermission('operations:manage'), asyncHandler(toggleAdminCanvasClosedHandler));
router.patch('/admin/canvases/:uuid/status', adminActionLimiter, requireScopedPermission('operations:manage'), asyncHandler(toggleAdminCanvasStatusHandler));
router.post(
  '/admin/canvases/:uuid/secret-image',
  adminActionLimiter,
  requireScopedPermission('operations:manage'),
  express.raw({ limit: '20mb', type: 'image/png' }),
  asyncHandler(uploadAdminCanvasSecretImageHandler)
);
router.delete(
  '/admin/canvases/:uuid/secret-image',
  adminActionLimiter,
  requireScopedPermission('operations:manage'),
  asyncHandler(deleteAdminCanvasSecretImageHandler)
);

router.get('/admin/designs', requireScopedPermission('admin:overview:view'), asyncHandler(listAdminDesignsHandler));
router.get('/admin/designs/:uuid/preview', requireScopedPermission('admin:overview:view'), asyncHandler(getAdminDesignPreviewHandler));
router.get('/admin/designs/:uuid/reports', requireScopedPermission('admin:overview:view'), asyncHandler(listAdminDesignReportsHandler));
router.patch('/admin/designs/:uuid/reports/:reportUuid', adminActionLimiter, requireScopedPermission('operations:manage'), asyncHandler(updateAdminDesignReportStatusHandler));
router.patch('/admin/designs/:uuid/visibility', adminActionLimiter, requireScopedPermission('operations:manage'), asyncHandler(toggleAdminDesignVisibilityHandler));
router.delete('/admin/designs/:uuid', adminActionLimiter, requireScopedPermission('operations:manage'), asyncHandler(deleteAdminDesignHandler));

router.get('/admin/backups/targets', requireScopedPermission('backups:view', 'global'), asyncHandler(getBackupTargetsHandler));
router.get('/admin/backups/schedule', requireScopedPermission('backups:view', 'global'), asyncHandler(getBackupScheduleHandler));
router.patch('/admin/backups/schedule', backupActionLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(updateBackupScheduleHandler));
router.get('/admin/backups', requireScopedPermission('backups:view', 'global'), asyncHandler(listBackupsHandler));
router.post('/admin/backups', backupCreateLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(createBackupHandler));
router.post('/admin/backups/:uuid/verify', backupActionLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(verifyBackupHandler));
router.get('/admin/backups/:uuid/download', backupActionLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(downloadBackupHandler));
router.delete('/admin/backups/:uuid', backupActionLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(deleteBackupHandler));

export default router;
