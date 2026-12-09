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
import { requireAdminAuth, requireScopedPermission } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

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

router.get('/admin/backups/targets', requireScopedPermission('backups:view', 'global'), asyncHandler(getBackupTargetsHandler));
router.get('/admin/backups/schedule', requireScopedPermission('backups:view', 'global'), asyncHandler(getBackupScheduleHandler));
router.patch('/admin/backups/schedule', backupActionLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(updateBackupScheduleHandler));
router.get('/admin/backups', requireScopedPermission('backups:view', 'global'), asyncHandler(listBackupsHandler));
router.post('/admin/backups', backupCreateLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(createBackupHandler));
router.post('/admin/backups/:uuid/verify', backupActionLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(verifyBackupHandler));
router.get('/admin/backups/:uuid/download', backupActionLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(downloadBackupHandler));
router.delete('/admin/backups/:uuid', backupActionLimiter, requireScopedPermission('backups:manage', 'global'), asyncHandler(deleteBackupHandler));

export default router;
