import {
  clearPending2FASetup,
  generateBackupCodes,
  generateTotpSecret,
  getOtpAuthUrl,
  getPending2FASetup,
  savePending2FASetup,
  verifyAndConsumeTotpCode,
  verifyTotpCode,
} from '../services/two-factor.service.js';
import {
  createEmailChangeCode,
  createEmailChangeTicket,
  createSecurityActionTicket,
  verifyAndConsumeEmailChangeCode,
  verifyAndConsumeEmailChangeTicket,
  verifyAndConsumeSecurityActionTicket,
} from '../services/verification.service.js';
import { deleteFromS3, sanitizeAndUploadToS3 } from '../services/s3.service.js';
import {
  disableUser2FA,
  enableUser2FA,
  findUserById,
  getUserPreferences,
  updateUserAvatar,
  updateUserEmail,
  updateUsername,
  updateUserPassword,
  updateUserPreferences,
  verifyAndConsumeBackupCode,
} from '../services/user.service.js';
import { FileSanitizationError } from '../utils/sanitizer.util.js';
import { getClientIp } from '../utils/ip.util.js';
import {
  getMultiAccountSession,
  hashPassword,
  revokeOtherAdminSessions,
  updateActiveAccountInSession,
  verifyPassword,
} from '../services/auth.service.js';
import { logger } from '../utils/logger.js';
import { recordAdminAuditLog } from '../services/admin-rbac.service.js';
import type { Request, Response } from 'express';
import { sendEmailChangeCodeEmail } from '../services/mail.service.js';
import type { ValidatedAdminSession } from '../middlewares/auth.middleware.js';

function getAdminSession(req: Request): ValidatedAdminSession {
  return (req as any).adminSession as ValidatedAdminSession;
}

async function handleGetSecurityStatus(req: Request, res: Response): Promise<void> {
  try {
    const adminSession = getAdminSession(req);
    const fullUser = await findUserById(adminSession.user.id);
    if (!fullUser) {
      res.status(404).json({ error: 'User not found.', ok: false });
      return;
    }

    res.json({
      account: {
        email: fullUser.email,
        google_connected: Boolean(fullUser.google_id),
        has_password: Boolean(fullUser.password_hash),
        id: fullUser.id,
        two_factor_enabled: Boolean(fullUser.two_factor_enabled),
        username: fullUser.username,
      },
      ok: true,
    });
  } catch (error) {
    logger.app.error('[AdminSecurity] Error loading security status:', error);
    res.status(500).json({ error: 'Failed to retrieve security settings.', ok: false });
  }
}

async function handleGetPreferences(req: Request, res: Response): Promise<void> {
  try {
    const adminSession = getAdminSession(req);
    const preferences = await getUserPreferences(adminSession.user.id);
    res.json({ ok: true, preferences });
  } catch (error) {
    logger.app.error('[AdminSettings] Error fetching preferences:', error);
    res.status(500).json({ error: 'Error fetching preferences.', ok: false });
  }
}

async function handleUpdatePreferences(req: Request, res: Response): Promise<void> {
  try {
    const adminSession = getAdminSession(req);
    const { extended_alerts, high_contrast, reduce_motion, theme } = req.body || {};
    const preferences = await updateUserPreferences(adminSession.user.id, {
      extended_alerts,
      high_contrast,
      reduce_motion,
      theme,
    });
    res.json({
      message: 'Preferences updated successfully.',
      ok: true,
      preferences,
    });
  } catch (error) {
    logger.app.error('[AdminSettings] Error updating preferences:', error);
    res.status(500).json({ error: 'Error saving preferences.', ok: false });
  }
}

async function handleUpdateUsername(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const adminSession = getAdminSession(req);
    const userId = adminSession.user.id;
    const { username } = req.body || {};
    if (!username || typeof username !== 'string') {
      res.status(400).json({ error: 'Username is required.', ok: false });
      return;
    }

    const cleanUsername = username.trim();
    if (cleanUsername.length < 3 || cleanUsername.length > 30) {
      res.status(400).json({ error: 'Username must be between 3 and 30 characters.', ok: false });
      return;
    }
    if (!/^[a-zA-Z0-9_]+$/.test(cleanUsername)) {
      res.status(400).json({ error: 'Username can only contain letters, numbers, and underscores.', ok: false });
      return;
    }

    const success = await updateUsername(userId, cleanUsername);
    if (!success) {
      res.status(409).json({ error: 'Username is already taken.', ok: false });
      return;
    }

    updateActiveAccountInSession(res, req, { username: cleanUsername });

    await recordAdminAuditLog({
      action: 'admin.settings.username_update',
      actorUserId: userId,
      details: { username: cleanUsername },
      ipAddress: clientIp,
      resourceId: String(userId),
      resourceType: 'user',
      targetUserId: userId,
    });

    res.json({
      message: 'Username updated successfully.',
      ok: true,
      username: cleanUsername,
    });
  } catch (error) {
    logger.app.error('[AdminSettings] Error updating username:', error);
    res.status(500).json({ error: 'Error updating username.', ok: false });
  }
}

async function handleRequestEmailChangeCode(req: Request, res: Response): Promise<void> {
  try {
    const adminSession = getAdminSession(req);
    const fullUser = await findUserById(adminSession.user.id);
    if (!fullUser) {
      res.status(404).json({ error: 'User not found.', ok: false });
      return;
    }

    const { code, reused } = await createEmailChangeCode(fullUser.email, 600);
    if (!reused) {
      await sendEmailChangeCodeEmail(fullUser.email, code);
    }

    res.json({
      message: reused
        ? 'Active verification code is still valid. Please check your email.'
        : 'Verification code sent successfully to your current email.',
      ok: true,
      reused,
    });
  } catch (error) {
    logger.app.error('[AdminSettings] Error requesting email change code:', error);
    res.status(500).json({ error: 'Error sending verification code.', ok: false });
  }
}

async function handleVerifyEmailChangeCode(req: Request, res: Response): Promise<void> {
  try {
    const adminSession = getAdminSession(req);
    const fullUser = await findUserById(adminSession.user.id);
    if (!fullUser) {
      res.status(404).json({ error: 'User not found.', ok: false });
      return;
    }

    const { code } = req.body || {};
    if (!code || typeof code !== 'string') {
      res.status(400).json({ error: 'Verification code is required.', ok: false });
      return;
    }

    const verification = await verifyAndConsumeEmailChangeCode(fullUser.email, code.trim());
    if (!verification.success) {
      res.status(400).json({ error: verification.error || 'Invalid or expired code.', ok: false });
      return;
    }

    const ticket = createEmailChangeTicket(fullUser.id, fullUser.email);

    res.json({
      message: 'Code verified successfully. You can now enter your new email.',
      ok: true,
      ticket,
    });
  } catch (error) {
    logger.app.error('[AdminSettings] Error verifying email code:', error);
    res.status(500).json({ error: 'Error verifying code.', ok: false });
  }
}

async function handleUpdateEmail(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const adminSession = getAdminSession(req);
    const userId = adminSession.user.id;
    const { email, ticket } = req.body || {};
    if (!ticket || typeof ticket !== 'string') {
      res.status(403).json({ error: 'Security ticket is missing. Please verify your current email first.', ok: false });
      return;
    }

    const isTicketValid = await verifyAndConsumeEmailChangeTicket(ticket, userId);
    if (!isTicketValid || !isTicketValid.valid) {
      res.status(403).json({ error: 'Security ticket is expired or invalid. Please verify again.', ok: false });
      return;
    }

    if (!email || typeof email !== 'string') {
      res.status(400).json({ error: 'Email address is required.', ok: false });
      return;
    }

    const cleanEmail = email.toLowerCase().trim();
    if (cleanEmail.length > 254) {
      res.status(400).json({ error: 'Email cannot exceed 254 characters.', ok: false });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Invalid email address format.', ok: false });
      return;
    }
    if (cleanEmail === isTicketValid.email.toLowerCase()) {
      res.status(400).json({ error: 'New email address must be different from current email.', ok: false });
      return;
    }

    const success = await updateUserEmail(userId, cleanEmail);
    if (!success) {
      res.status(409).json({ error: 'Email address is already registered with another account.', ok: false });
      return;
    }

    updateActiveAccountInSession(res, req, { email: cleanEmail });

    await recordAdminAuditLog({
      action: 'admin.settings.email_update',
      actorUserId: userId,
      details: { email: cleanEmail },
      ipAddress: clientIp,
      resourceId: String(userId),
      resourceType: 'user',
      targetUserId: userId,
    });

    res.json({
      email: cleanEmail,
      message: 'Email address updated successfully.',
      ok: true,
    });
  } catch (error) {
    logger.app.error('[AdminSettings] Error updating email:', error);
    res.status(500).json({ error: 'Error updating email address.', ok: false });
  }
}

async function handleUpdateAvatar(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const adminSession = getAdminSession(req);
    const userId = adminSession.user.id;

    if (!req.file || !req.file.buffer) {
      res.status(400).json({ error: 'A valid image file is required.', ok: false });
      return;
    }

    const uploadResult = await sanitizeAndUploadToS3({
      allowedCategories: ['image'],
      allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
      body: req.file.buffer,
      folder: 'avatars',
      maxSizeBytes: 2 * 1024 * 1024,
      originalName: req.file.originalname,
      prefix: `avatar_${userId}`,
    });

    const previousUser = await findUserById(userId);
    if (previousUser?.avatar_url) {
      void deleteFromS3(previousUser.avatar_url);
    }

    await updateUserAvatar(userId, uploadResult.url);
    updateActiveAccountInSession(res, req, { avatar_url: uploadResult.url });

    await recordAdminAuditLog({
      action: 'admin.settings.avatar_update',
      actorUserId: userId,
      ipAddress: clientIp,
      resourceId: String(userId),
      resourceType: 'user',
      targetUserId: userId,
    });

    res.json({
      avatar_url: uploadResult.url,
      message: 'Profile avatar updated successfully.',
      ok: true,
    });
  } catch (error: any) {
    logger.app.error('[AdminSettings] Error updating profile avatar:', error);
    const isSanitizationError = error instanceof FileSanitizationError;
    const message = isSanitizationError ? error.message : 'Failed to process and upload profile avatar.';
    const code = isSanitizationError ? error.code : 'AVATAR_UPLOAD_FAILED';
    const statusCode = isSanitizationError ? 400 : 500;
    res.status(statusCode).json({ code, error: message, ok: false });
  }
}

async function handleDeleteAvatar(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const adminSession = getAdminSession(req);
    const userId = adminSession.user.id;

    const fullUser = await findUserById(userId);
    if (fullUser?.avatar_url) {
      await deleteFromS3(fullUser.avatar_url);
    }

    await updateUserAvatar(userId, null);
    updateActiveAccountInSession(res, req, { avatar_url: null });

    await recordAdminAuditLog({
      action: 'admin.settings.avatar_delete',
      actorUserId: userId,
      ipAddress: clientIp,
      resourceId: String(userId),
      resourceType: 'user',
      targetUserId: userId,
    });

    res.json({
      avatar_url: null,
      message: 'Profile avatar removed.',
      ok: true,
    });
  } catch (error) {
    logger.app.error('[AdminSettings] Error deleting profile avatar:', error);
    res.status(500).json({ error: 'Failed to delete profile avatar.', ok: false });
  }
}

async function handleVerifyCurrentPassword(req: Request, res: Response): Promise<void> {
  try {
    const adminSession = getAdminSession(req);
    const fullUser = await findUserById(adminSession.user.id);
    if (!fullUser) {
      res.status(404).json({ error: 'User not found.', ok: false });
      return;
    }

    const { currentPassword } = req.body || {};
    if (!currentPassword || typeof currentPassword !== 'string') {
      res.status(400).json({ error: 'Current password is required.', ok: false });
      return;
    }

    if (!fullUser.password_hash) {
      res.status(400).json({ error: 'Account does not have a password configured.', ok: false });
      return;
    }

    const isMatch = await verifyPassword(currentPassword, fullUser.password_hash);
    if (!isMatch) {
      res.status(400).json({ error: 'Current password is incorrect.', ok: false });
      return;
    }

    const securityTicket = createSecurityActionTicket(fullUser.id);

    res.json({
      message: 'Password verified successfully.',
      ok: true,
      securityTicket,
    });
  } catch (error) {
    logger.app.error('[AdminSecurity] Error verifying current password:', error);
    res.status(500).json({ error: 'Error verifying current password.', ok: false });
  }
}

async function handleUpdatePassword(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const adminSession = getAdminSession(req);
    const fullUser = await findUserById(adminSession.user.id);
    if (!fullUser) {
      res.status(404).json({ error: 'User not found.', ok: false });
      return;
    }

    const { currentPassword, newPassword, securityTicket } = req.body || {};
    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.', ok: false });
      return;
    }
    if (newPassword.length > 128) {
      res.status(400).json({ error: 'New password cannot exceed 128 characters.', ok: false });
      return;
    }

    const hasValidTicket =
      typeof securityTicket === 'string' &&
      await verifyAndConsumeSecurityActionTicket(securityTicket, fullUser.id);

    if (!hasValidTicket) {
      if (fullUser.password_hash) {
        if (!currentPassword || typeof currentPassword !== 'string') {
          res.status(400).json({ error: 'Current password is required.', ok: false });
          return;
        }
        const isMatch = await verifyPassword(currentPassword, fullUser.password_hash);
        if (!isMatch) {
          res.status(400).json({ error: 'Current password is incorrect.', ok: false });
          return;
        }
      } else {
        res.status(403).json({ error: 'Identity verification is required to set a password.', ok: false });
        return;
      }
    }

    if (fullUser.password_hash) {
      const isSame = await verifyPassword(newPassword, fullUser.password_hash);
      if (isSame) {
        res.status(400).json({ error: 'New password must be different from current password.', ok: false });
        return;
      }
    }

    const newHash = await hashPassword(newPassword);
    await updateUserPassword(fullUser.id, newHash);

    const multiSession = getMultiAccountSession(req);
    await revokeOtherAdminSessions(fullUser.id, multiSession?.sid);
    updateActiveAccountInSession(res, req, { has_password: true }, { refreshIssuedAt: true });

    await recordAdminAuditLog({
      action: 'admin.security.password_update',
      actorUserId: fullUser.id,
      ipAddress: clientIp,
      resourceId: String(fullUser.id),
      resourceType: 'user',
      targetUserId: fullUser.id,
    });

    res.json({
      message: 'Password updated successfully.',
      ok: true,
    });
  } catch (error) {
    logger.app.error('[AdminSecurity] Error updating password:', error);
    res.status(500).json({ error: 'Error updating password.', ok: false });
  }
}

async function handleGenerate2FA(req: Request, res: Response): Promise<void> {
  try {
    const adminSession = getAdminSession(req);
    const user = adminSession.user;
    const fullUser = await findUserById(user.id);
    if (fullUser?.two_factor_enabled) {
      res.status(400).json({ error: 'Two-factor authentication is already enabled.', ok: false });
      return;
    }
    const forceNew = req.query.force === 'true';
    let pending = forceNew ? null : await getPending2FASetup(user.id);

    if (!pending) {
      const secret = generateTotpSecret(20);
      const backupCodes = generateBackupCodes(10);
      await savePending2FASetup(user.id, { backupCodes, secret }, 900);
      pending = { backupCodes, expiresAt: Date.now() + 900000, secret };
    }

    const qrUri = getOtpAuthUrl(pending.secret, user.username || user.email, 'BoardStack');

    res.json({
      backupCodes: pending.backupCodes,
      ok: true,
      qrUri,
      secret: pending.secret,
    });
  } catch (error) {
    logger.app.error('[AdminSecurity] Error generating 2FA setup:', error);
    res.status(500).json({ error: 'Error generating two-factor authentication setup.', ok: false });
  }
}

async function handleEnable2FA(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const adminSession = getAdminSession(req);
    const user = adminSession.user;
    const fullUser = await findUserById(user.id);
    if (fullUser?.two_factor_enabled) {
      res.status(400).json({ error: 'Two-factor authentication is already enabled.', ok: false });
      return;
    }
    const { code } = req.body || {};
    if (!code || typeof code !== 'string') {
      res.status(400).json({ error: '6-digit code from authenticator app is required.', ok: false });
      return;
    }

    const pending = await getPending2FASetup(user.id);
    if (!pending) {
      res.status(400).json({ error: 'Setup session expired. Please generate a new QR code.', ok: false });
      return;
    }

    const isValid = verifyTotpCode(code.trim(), pending.secret, 1);
    if (!isValid) {
      res.status(400).json({ error: 'Invalid or expired code.', ok: false });
      return;
    }

    await enableUser2FA(user.id, pending.secret, pending.backupCodes);
    await clearPending2FASetup(user.id);
    updateActiveAccountInSession(res, req, { two_factor_enabled: true });

    await recordAdminAuditLog({
      action: 'admin.security.2fa_enable',
      actorUserId: user.id,
      ipAddress: clientIp,
      resourceId: String(user.id),
      resourceType: 'user',
      targetUserId: user.id,
    });

    res.json({
      backupCodes: pending.backupCodes,
      message: 'Two-factor authentication enabled successfully.',
      ok: true,
    });
  } catch (error) {
    logger.app.error('[AdminSecurity] Error enabling 2FA:', error);
    res.status(500).json({ error: 'Error enabling two-factor authentication.', ok: false });
  }
}

async function handleDisable2FA(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const adminSession = getAdminSession(req);
    const fullUser = await findUserById(adminSession.user.id);
    if (!fullUser) {
      res.status(404).json({ error: 'User not found.', ok: false });
      return;
    }

    const { code, password } = req.body || {};
    let isAuthorized = false;

    if (fullUser.password_hash && password && typeof password === 'string') {
      const isMatch = await verifyPassword(password, fullUser.password_hash);
      if (isMatch) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized && code && typeof code === 'string') {
      const cleanCode = code.trim();
      if (/^\d{6}$/.test(cleanCode) && fullUser.two_factor_secret) {
        if (await verifyAndConsumeTotpCode(fullUser.id, cleanCode, fullUser.two_factor_secret, 1)) {
          isAuthorized = true;
        }
      }
      if (!isAuthorized) {
        const backupConsumed = await verifyAndConsumeBackupCode(fullUser.id, cleanCode);
        if (backupConsumed) {
          isAuthorized = true;
        }
      }
    }

    if (!isAuthorized) {
      res.status(400).json({
        error: 'Current password or valid verification code is required to disable two-factor authentication.',
        ok: false,
      });
      return;
    }

    await disableUser2FA(fullUser.id);
    updateActiveAccountInSession(res, req, { two_factor_enabled: false });

    await recordAdminAuditLog({
      action: 'admin.security.2fa_disable',
      actorUserId: fullUser.id,
      ipAddress: clientIp,
      resourceId: String(fullUser.id),
      resourceType: 'user',
      targetUserId: fullUser.id,
    });

    res.json({
      message: 'Two-factor authentication disabled successfully.',
      ok: true,
    });
  } catch (error) {
    logger.app.error('[AdminSecurity] Error disabling 2FA:', error);
    res.status(500).json({ error: 'Error disabling two-factor authentication.', ok: false });
  }
}

export {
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
  handleVerifyEmailChangeCode
};
