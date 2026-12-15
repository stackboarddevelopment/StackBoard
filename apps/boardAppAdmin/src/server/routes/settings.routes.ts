import { asyncHandler } from '../middlewares/async.middleware.js';
import { createMemoryImageUpload } from '@boardstack/shared/server';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import {
  handleDeleteAvatar,
  handleDisable2FA,
  handleEnable2FA,
  handleGenerate2FA,
  handleGetPreferences,
  handleGetSecurityStatus,
  handleRequestEmailChangeCode,
  handleUpdateAvatar,
  handleUpdateEmail,
  handleUpdatePassword,
  handleUpdatePreferences,
  handleUpdateUsername,
  handleVerifyCurrentPassword,
  handleVerifyEmailChangeCode,
} from '../controllers/settings.controller.js';
import { requireAdminAuth } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

const handleAvatarUpload = createMemoryImageUpload({
  fieldName: 'avatar',
  invalidUploadMessage: 'Invalid image file upload.',
  maxSizeBytes: 2 * 1024 * 1024,
  maxSizeMessage: 'File size exceeds the allowed 2MB limit.',
});

const settingsReadLimiter = createRateLimiter({
  keyPrefix: 'rl:admin:settings:read',
  maxRequests: 60,
  windowSeconds: 60,
});

const settingsMutationLimiter = createRateLimiter({
  keyPrefix: 'rl:admin:settings:write',
  maxRequests: 20,
  windowSeconds: 300,
});

const settingsPreferencesLimiter = createRateLimiter({
  keyPrefix: 'rl:admin:settings:prefs',
  maxRequests: 60,
  windowSeconds: 60,
});

const settingsAvatarLimiter = createRateLimiter({
  keyPrefix: 'rl:admin:settings:avatar',
  maxRequests: 15,
  windowSeconds: 300,
});

router.use('/settings', requireAdminAuth);

router.get('/settings/security/status', settingsReadLimiter, asyncHandler(handleGetSecurityStatus));
router.post('/settings/password/verify', settingsMutationLimiter, asyncHandler(handleVerifyCurrentPassword));
router.post('/settings/password', settingsMutationLimiter, asyncHandler(handleUpdatePassword));
router.post('/settings/2fa/generate', settingsMutationLimiter, asyncHandler(handleGenerate2FA));
router.post('/settings/2fa/enable', settingsMutationLimiter, asyncHandler(handleEnable2FA));
router.post('/settings/2fa/disable', settingsMutationLimiter, asyncHandler(handleDisable2FA));

router.get('/settings/preferences', settingsReadLimiter, asyncHandler(handleGetPreferences));
router.post('/settings/preferences', settingsPreferencesLimiter, asyncHandler(handleUpdatePreferences));

router.post('/settings/username', settingsMutationLimiter, asyncHandler(handleUpdateUsername));
router.post('/settings/email/request-code', settingsMutationLimiter, asyncHandler(handleRequestEmailChangeCode));
router.post('/settings/email/verify-code', settingsMutationLimiter, asyncHandler(handleVerifyEmailChangeCode));
router.post('/settings/email', settingsMutationLimiter, asyncHandler(handleUpdateEmail));

router.post('/settings/avatar', settingsAvatarLimiter, handleAvatarUpload, asyncHandler(handleUpdateAvatar));
router.delete('/settings/avatar', settingsAvatarLimiter, asyncHandler(handleDeleteAvatar));

export default router;
