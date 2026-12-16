import { asyncHandler } from '../middlewares/async.middleware.js';
import { createMemoryImageUpload } from '@boardstack/shared/server';
import {
  handleDeleteAccount,
  handleDeleteAvatar,
  handleDisable2FA,
  handleEnable2FA,
  handleGenerate2FA,
  handleGet2FAStatus,
  handleGetAccountStatus,
  handleGetPasswordStatus,
  handleGetPreferences,
  handleRequestEmailChangeCode,
  handleUpdateAvatar,
  handleUpdateEmail,
  handleUpdatePassword,
  handleUpdatePreferences,
  handleUpdateUsername,
  handleVerifyCurrentPassword,
  handleVerifyEmailChangeCode,
} from '../controllers/settings.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { Router } from 'express';
import {
  settingsAvatarRateLimiter,
  settingsGeneralRateLimiter,
  settingsPasswordVerifyRateLimiter,
  settingsPreferencesRateLimiter,
  settingsSecurityRateLimiter,
} from '../middlewares/rate-limit.middleware.js';

const router = Router();

const handleAvatarUpload = createMemoryImageUpload({
  fieldName: 'avatar',
  invalidUploadMessage: 'Invalid image file upload.',
  maxSizeBytes: 2 * 1024 * 1024,
  maxSizeMessage: 'File size exceeds the allowed 2MB limit.',
});

router.use('/settings', requireAuth);

router.get('/settings/account/status', settingsGeneralRateLimiter, asyncHandler(handleGetAccountStatus));
router.post('/settings/username', settingsGeneralRateLimiter, asyncHandler(handleUpdateUsername));
router.post('/settings/email/request-code', settingsSecurityRateLimiter, asyncHandler(handleRequestEmailChangeCode));
router.post('/settings/email/verify-code', settingsSecurityRateLimiter, asyncHandler(handleVerifyEmailChangeCode));
router.post('/settings/email', settingsSecurityRateLimiter, asyncHandler(handleUpdateEmail));

router.post('/settings/avatar', settingsAvatarRateLimiter, handleAvatarUpload, asyncHandler(handleUpdateAvatar));
router.delete('/settings/avatar', settingsAvatarRateLimiter, asyncHandler(handleDeleteAvatar));
router.post('/settings/avatar/delete', settingsAvatarRateLimiter, asyncHandler(handleDeleteAvatar));

router.get('/settings/password/status', settingsGeneralRateLimiter, asyncHandler(handleGetPasswordStatus));
router.post('/settings/password/verify', settingsPasswordVerifyRateLimiter, asyncHandler(handleVerifyCurrentPassword));
router.post('/settings/password', settingsSecurityRateLimiter, asyncHandler(handleUpdatePassword));

router.get('/settings/2fa/status', settingsGeneralRateLimiter, asyncHandler(handleGet2FAStatus));
router.post('/settings/2fa/generate', settingsSecurityRateLimiter, asyncHandler(handleGenerate2FA));
router.post('/settings/2fa/enable', settingsSecurityRateLimiter, asyncHandler(handleEnable2FA));
router.post('/settings/2fa/disable', settingsSecurityRateLimiter, asyncHandler(handleDisable2FA));

router.post('/settings/account/delete', settingsSecurityRateLimiter, asyncHandler(handleDeleteAccount));
router.delete('/settings/account', settingsSecurityRateLimiter, asyncHandler(handleDeleteAccount));

router.get('/settings/preferences', settingsGeneralRateLimiter, asyncHandler(handleGetPreferences));
router.post('/settings/preferences', settingsPreferencesRateLimiter, asyncHandler(handleUpdatePreferences));

export default router;
