import { asyncHandler } from '../middlewares/async.middleware.js';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import {
  handleApproveRegistrationRequest,
  handleCreateBackup,
  handleDeleteBackup,
  handleDownloadBackup,
  handleGetPermissionsMatrix,
  handleListAuditLogs,
  handleListBackups,
  handleListRegistrationRequests,
  handleListUsers,
  handleRejectRegistrationRequest,
  handleUpdateBackupSettings,
  handleUpdateRolePermissions,
  handleUpdateUser,
} from '../controllers/admin.controller.js';
import { requireAuth, requirePermission } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

const adminReadLimiter = createRateLimiter({
  keyPrefix: 'admin:read',
  maxRequests: 120,
  windowSeconds: 60,
});

const adminWriteLimiter = createRateLimiter({
  keyPrefix: 'admin:write',
  maxRequests: 60,
  windowSeconds: 300,
});

router.use('/admin', requireAuth);

router.get('/admin/users', adminReadLimiter, requirePermission('users.read'), asyncHandler(handleListUsers));
router.patch('/admin/users/:uuid', adminWriteLimiter, requirePermission('users.manage'), asyncHandler(handleUpdateUser));

router.get('/admin/registration-requests', adminReadLimiter, requirePermission('registration_requests.read'), asyncHandler(handleListRegistrationRequests));
router.post('/admin/registration-requests/:uuid/approve', adminWriteLimiter, requirePermission('registration_requests.review'), asyncHandler(handleApproveRegistrationRequest));
router.post('/admin/registration-requests/:uuid/reject', adminWriteLimiter, requirePermission('registration_requests.review'), asyncHandler(handleRejectRegistrationRequest));

router.get('/admin/permissions', adminReadLimiter, requirePermission('permissions.read'), asyncHandler(handleGetPermissionsMatrix));
router.put('/admin/roles/:role/permissions', adminWriteLimiter, requirePermission('permissions.manage'), asyncHandler(handleUpdateRolePermissions));

router.get('/admin/audit-logs', adminReadLimiter, requirePermission('audit.read'), asyncHandler(handleListAuditLogs));

router.get('/admin/backups', adminReadLimiter, requirePermission('backups.read'), asyncHandler(handleListBackups));
router.post('/admin/backups', adminWriteLimiter, requirePermission('backups.manage'), asyncHandler(handleCreateBackup));
router.put('/admin/backups/settings', adminWriteLimiter, requirePermission('backups.manage'), asyncHandler(handleUpdateBackupSettings));
router.get('/admin/backups/:uuid/download', adminReadLimiter, requirePermission('backups.manage'), asyncHandler(handleDownloadBackup));
router.delete('/admin/backups/:uuid', adminWriteLimiter, requirePermission('backups.manage'), asyncHandler(handleDeleteBackup));

export default router;
