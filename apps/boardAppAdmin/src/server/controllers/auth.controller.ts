import {
  addAccountToSession,
  clearSessionCookie,
  getMultiAccountSession,
  hashPassword,
  isAccountExpired,
  removeAccountFromSession,
  removeAdminSessionRecord,
  revokeOtherAdminSessions,
  SESSION_TTL_SECONDS,
  switchAccountInSession,
  verifyPassword,
} from '../services/auth.service.js';
import { centralPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import {
  create2FALoginTicket,
  is2FALoginTicketConsumed,
  record2FAFailedAttempt,
  verify2FALoginTicket,
  verifyAndConsume2FALoginTicket,
  verifyAndConsumeTotpCode,
} from '../services/two-factor.service.js';
import {
  createPasswordResetToken,
  verifyAndConsumePasswordResetToken,
} from '../services/verification.service.js';
import {
  findUserByEmail,
  findUserById,
  getUser2FASecret,
  getUserPreferences,
  updateUserLastLogin,
  updateUserPassword,
  verifyAndConsumeBackupCode,
} from '../services/user.service.js';
import {
  getAdminAccessSummary,
  getAppByCode,
  recordAdminAuditLog,
} from '../services/admin-rbac.service.js';
import { getClientIp } from '../utils/ip.util.js';
import { getCurrentUser, getValidatedAdminSession } from '../middlewares/auth.middleware.js';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import { sanitizeUser } from '../utils/user.util.js';
import { sendPasswordResetEmail } from '../services/mail.service.js';

async function recordAdminAppTouch(userId: number): Promise<void> {
  try {
    const adminApp = await getAppByCode(config.appCode || 'board_app_admin');
    if (!adminApp) return;
    await centralPool.execute(
      `INSERT INTO user_apps (user_id, app_id, status, enrolled_via, first_access_at, last_access_at)
       VALUES (?, ?, 'active', 'admin_assigned', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE status = 'active', last_access_at = CURRENT_TIMESTAMP`,
      [userId, adminApp.id]
    );
  } catch {}
}

async function login(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { email, password, tempToken, twoFactorCode } = req.body || {};

    if (tempToken && twoFactorCode) {
      const ticketStr = String(tempToken);
      const userId = verify2FALoginTicket(ticketStr);
      if (!userId || await is2FALoginTicketConsumed(ticketStr)) {
        logger.auth.warn(`[AdminLogin2FA] Invalid or expired 2FA ticket from IP ${clientIp}`);
        res.status(401).json({ error: 'Two-factor session expired. Please log in again.', ok: false });
        return;
      }

      const userRow = await findUserById(userId);
      if (!userRow) {
        res.status(404).json({ error: 'User not found.', ok: false });
        return;
      }

      if (userRow.status !== 'active') {
        res.status(403).json({ error: 'This account is suspended or disabled.', ok: false });
        return;
      }

      const twoFactorData = await getUser2FASecret(userRow.id);
      const cleanCode = String(twoFactorCode).trim();
      let is2faValid = false;

      if (/^\d{6}$/.test(cleanCode) && twoFactorData?.two_factor_secret) {
        if (await verifyAndConsumeTotpCode(userRow.id, cleanCode, twoFactorData.two_factor_secret, 1)) {
          is2faValid = true;
        }
      }

      if (!is2faValid) {
        const backupConsumed = await verifyAndConsumeBackupCode(userRow.id, cleanCode);
        if (backupConsumed) {
          is2faValid = true;
        }
      }

      if (!is2faValid) {
        await record2FAFailedAttempt(ticketStr);
        logger.auth.warn(`[AdminLogin2FA] Invalid 2FA code for user ID ${userRow.id} from IP ${clientIp}`);
        res.status(401).json({ error: 'Invalid two-factor authentication code or backup code.', ok: false });
        return;
      }

      const consumedUserId = await verifyAndConsume2FALoginTicket(ticketStr);
      if (!consumedUserId || consumedUserId !== userRow.id) {
        logger.auth.warn(`[AdminLogin2FA] 2FA ticket replay attempt for user ID ${userRow.id} from IP ${clientIp}`);
        res.status(401).json({ error: 'Two-factor session expired. Please log in again.', ok: false });
        return;
      }

      const adminContext = await getAdminAccessSummary(userRow.id, true);
      if (!adminContext.hasAdminAccess) {
        logger.auth.warn(`[AdminLogin2FA] Access denied for non-admin user ID ${userRow.id} (${userRow.email}) from IP ${clientIp}`);
        res.status(403).json({
          error: 'Access denied: an administrative role with console permissions is required.',
          ok: false,
        });
        return;
      }

      void updateUserLastLogin(userRow.id, clientIp);
      await recordAdminAppTouch(userRow.id);
      await recordAdminAuditLog({
        action: 'admin.login',
        actorUserId: userRow.id,
        details: { method: '2fa' },
        ipAddress: clientIp,
        resourceId: String(userRow.id),
        resourceType: 'session',
        targetUserId: userRow.id,
      });

      const roles = Array.from(new Set(adminContext.accessibleScopes.flatMap((s) => s.roles))).sort();
      const permissions = Array.from(new Set(adminContext.accessibleScopes.flatMap((s) => s.permissions))).sort();
      const user = sanitizeUser({ ...userRow, permissions, roles });
      const session = await addAccountToSession(res, req, user);

      res.status(200).json({
        accounts: session.accounts.map(sanitizeUser),
        adminContext,
        message: 'Administrative login successful.',
        ok: true,
        user,
      });
      return;
    }

    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.', ok: false });
      return;
    }

    if (email.trim().length > 254 || password.length > 128) {
      res.status(401).json({ error: 'Invalid credentials.', ok: false });
      return;
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const userRow = await findUserByEmail(trimmedEmail);

    if (!userRow || !userRow.password_hash) {
      logger.auth.warn(`[AdminLogin] Failed login attempt for ${trimmedEmail} from IP ${clientIp}`);
      res.status(401).json({ error: 'Invalid credentials.', ok: false });
      return;
    }

    const isMatch = await verifyPassword(String(password), userRow.password_hash);
    if (!isMatch) {
      logger.auth.warn(`[AdminLogin] Invalid password for user ID ${userRow.id} (${trimmedEmail}) from IP ${clientIp}`);
      res.status(401).json({ error: 'Invalid credentials.', ok: false });
      return;
    }

    if (userRow.status !== 'active') {
      res.status(403).json({ error: 'This account is suspended or disabled.', ok: false });
      return;
    }

    const adminContext = await getAdminAccessSummary(userRow.id, true);
    if (!adminContext.hasAdminAccess) {
      logger.auth.warn(`[AdminLogin] Denied non-admin user ID ${userRow.id} (${trimmedEmail}) from IP ${clientIp}`);
      res.status(403).json({
        error: 'Access denied: an administrative role with console permissions is required.',
        ok: false,
      });
      return;
    }

    if (userRow.two_factor_enabled) {
      const ticket = create2FALoginTicket(userRow.id);
      logger.auth.info(`[AdminLogin] 2FA required for admin ID ${userRow.id} (${trimmedEmail}) from IP ${clientIp}`);
      res.status(200).json({
        message: 'Two-factor authentication code required.',
        ok: true,
        requires2FA: true,
        tempToken: ticket,
      });
      return;
    }

    void updateUserLastLogin(userRow.id, clientIp);
    await recordAdminAppTouch(userRow.id);
    await recordAdminAuditLog({
      action: 'admin.login',
      actorUserId: userRow.id,
      details: { method: 'password' },
      ipAddress: clientIp,
      resourceId: String(userRow.id),
      resourceType: 'session',
      targetUserId: userRow.id,
    });

    const roles = Array.from(new Set(adminContext.accessibleScopes.flatMap((s) => s.roles))).sort();
    const permissions = Array.from(new Set(adminContext.accessibleScopes.flatMap((s) => s.permissions))).sort();
    const user = sanitizeUser({ ...userRow, permissions, roles });
    const session = await addAccountToSession(res, req, user);

    res.status(200).json({
      accounts: session.accounts.map(sanitizeUser),
      adminContext,
      message: 'Administrative login successful.',
      ok: true,
      user,
    });
  } catch (error) {
    logger.auth.error('[AdminLogin] Error in login:', error);
    res.status(500).json({ error: 'Error logging in. Please try again later.', ok: false });
  }
}

async function forgotPassword(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { email } = req.body || {};

    if (!email || typeof email !== 'string') {
      res.status(400).json({ error: 'Email address is required.', ok: false });
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    const user = await findUserByEmail(trimmedEmail);

    if (user && user.status === 'active') {
      const access = await getAdminAccessSummary(user.id, true);
      if (access.hasAdminAccess) {
        const { reused, token } = await createPasswordResetToken(trimmedEmail, 600);
        if (!reused) {
          const resetUrl = `${config.appUrl}/reset-password?email=${encodeURIComponent(trimmedEmail)}&token=${encodeURIComponent(token)}`;
          try {
            await sendPasswordResetEmail(trimmedEmail, resetUrl);
            logger.auth.info(`[AdminForgotPassword] Password reset email sent to ${trimmedEmail} (IP: ${clientIp})`);
          } catch (mailError) {
            logger.auth.error('[AdminForgotPassword] Failed to send password reset email via SMTP:', mailError);
          }
        }
      }
    }

    res.status(200).json({
      message: 'If the administrative email is registered, you will receive a password reset link.',
      ok: true,
    });
  } catch (error) {
    logger.auth.error('[AdminForgotPassword] Error in forgotPassword:', error);
    res.status(500).json({ error: 'Error processing password reset.', ok: false });
  }
}

async function resetPassword(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { confirmPassword, email, newPassword, token } = req.body || {};

    if (!email || !token || !newPassword) {
      res.status(400).json({ error: 'Missing required parameters.', ok: false });
      return;
    }

    if (confirmPassword && newPassword !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.', ok: false });
      return;
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters long.', ok: false });
      return;
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanToken = String(token).trim();

    const verification = await verifyAndConsumePasswordResetToken(cleanEmail, cleanToken);
    if (!verification.success) {
      logger.auth.warn(`[AdminResetPassword] Invalid or expired token for ${cleanEmail} (IP: ${clientIp})`);
      res.status(400).json({ error: verification.error || 'Invalid or expired link.', ok: false });
      return;
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user) {
      res.status(400).json({ error: 'User not found.', ok: false });
      return;
    }

    const newHash = await hashPassword(newPassword);
    await updateUserPassword(user.id, newHash);

    logger.auth.info(`[AdminResetPassword] Password reset successfully for user ID ${user.id} (${cleanEmail}) from IP ${clientIp}`);

    res.status(200).json({
      message: 'Password updated successfully. You can now log in.',
      ok: true,
    });
  } catch (error) {
    logger.auth.error('[AdminResetPassword] Error in resetPassword:', error);
    res.status(500).json({ error: 'Error resetting password. Please try again later.', ok: false });
  }
}

async function me(req: Request, res: Response): Promise<void> {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const validated = await getValidatedAdminSession(req, res);

    if (!validated) {
      res.status(200).json({
        accounts: [],
        adminContext: null,
        preferences: null,
        user: null,
      });
      return;
    }

    const preferences = await getUserPreferences(validated.user.id);

    res.status(200).json({
      accounts: validated.accounts.map(sanitizeUser),
      adminContext: validated.adminContext,
      preferences,
      user: sanitizeUser(validated.user),
    });
  } catch (error) {
    logger.auth.error('[AdminMe] Error in me:', error);
    res.status(500).json({ error: 'Error retrieving current session.', ok: false });
  }
}

async function switchAccount(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { userId } = req.body || {};
    const targetUserId = Number(userId);

    if (!targetUserId || isNaN(targetUserId)) {
      res.status(400).json({ error: 'Invalid user identifier.', ok: false });
      return;
    }

    const session = getMultiAccountSession(req);
    const targetAccount = session?.accounts.find((a) => a.id === targetUserId);
    if (!session || !targetAccount) {
      res.status(403).json({ error: 'Account is not linked to the active admin session.', ok: false });
      return;
    }

    if (isAccountExpired(targetAccount, session.exp)) {
      res.status(401).json({ error: 'Session for the target account has expired or been revoked.', ok: false });
      return;
    }

    const targetSid = targetAccount.sid || session.sid;
    try {
      const redis = getRedisClient();
      const targetIat = typeof targetAccount.iat === 'number' ? targetAccount.iat : session.iat;
      const keys = [`user:session_revoked:${targetUserId}`];
      if (targetSid) {
        keys.push(`admin:session_revoked:${targetUserId}:${targetSid}`);
      }
      const values = await redis.mget(...keys);
      const revokedAt = values[0] ? Number(values[0]) : 0;
      const sidRevoked = Boolean(targetSid && values[1]);
      if (sidRevoked || (revokedAt > 0 && targetIat && targetIat < revokedAt)) {
        res.status(401).json({ error: 'Session for the target account has expired or been revoked.', ok: false });
        return;
      }
    } catch {
      res.status(503).json({ error: 'Unable to validate admin account session state.', ok: false });
      return;
    }

    const targetRow = await findUserById(targetUserId);
    if (!targetRow || targetRow.status !== 'active') {
      res.status(403).json({ error: 'Target account is not active.', ok: false });
      return;
    }

    const targetContext = await getAdminAccessSummary(targetUserId, true);
    if (!targetContext.hasAdminAccess) {
      res.status(403).json({ error: 'Target account does not hold administrative access.', ok: false });
      return;
    }

    const result = await switchAccountInSession(res, req, targetUserId);
    if (!result.success || !result.activeUser) {
      res.status(400).json({ error: 'Failed to switch to the specified account.', ok: false });
      return;
    }

    logger.auth.info(`[AdminSwitchAccount] Switched to admin account ID ${targetUserId} from IP ${clientIp}`);

    res.status(200).json({
      accounts: result.accounts.map(sanitizeUser),
      adminContext: targetContext,
      message: 'Account switched successfully.',
      ok: true,
      user: sanitizeUser(result.activeUser),
    });
  } catch (error) {
    logger.auth.error('[AdminSwitchAccount] Error in switchAccount:', error);
    res.status(500).json({ error: 'Error switching account.', ok: false });
  }
}

async function logout(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { userId } = req.body || {};
    const targetUserId = userId ? Number(userId) : undefined;
    const session = getMultiAccountSession(req);
    const activeUser = getCurrentUser(req);
    const removedUserId = targetUserId ?? activeUser?.id;
    const removedAccount = removedUserId ? session?.accounts.find((a) => a.id === removedUserId) : undefined;
    const targetSid = removedAccount?.sid || session?.sid;

    const result = await removeAccountFromSession(res, req, targetUserId);
    if (removedUserId && targetSid) {
      try {
        const redis = getRedisClient();
        await redis.set(`admin:session_revoked:${removedUserId}:${targetSid}`, '1', 'EX', SESSION_TTL_SECONDS);
      } catch {}
      await removeAdminSessionRecord(removedUserId, targetSid);
    }

    logger.auth.info(`[AdminLogout] User ${targetUserId || 'active'} logged out from IP ${clientIp}`);

    res.status(200).json({
      accounts: result.accounts.map(sanitizeUser),
      ok: true,
      remainingCount: result.remainingCount,
      switched: result.remainingCount > 0,
      user: result.activeUser ? sanitizeUser(result.activeUser) : null,
    });
  } catch (error) {
    logger.auth.error('[AdminLogout] Error in logout:', error);
    res.status(500).json({ error: 'Error logging out.', ok: false });
  }
}

async function logoutAll(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const session = getMultiAccountSession(req);
    const user = getCurrentUser(req);
    const idsToRevoke = new Set<number>();
    const sidEntries: Array<{ id: number; sid: string }> = [];

    if (session?.accounts) {
      for (const acc of session.accounts) {
        if (typeof acc.id === 'number') {
          idsToRevoke.add(acc.id);
          const sid = acc.sid || session.sid;
          if (sid) {
            sidEntries.push({ id: acc.id, sid });
          }
        }
      }
    }
    if (user && typeof user.id === 'number') {
      idsToRevoke.add(user.id);
      const sid = user.sid || session?.sid;
      if (sid && !sidEntries.some((entry) => entry.id === user.id && entry.sid === sid)) {
        sidEntries.push({ id: user.id, sid });
      }
    }

    if (idsToRevoke.size > 0 || sidEntries.length > 0) {
      try {
        const redis = getRedisClient();
        const nowTs = Date.now();
        const pipeline = redis.pipeline();
        for (const id of idsToRevoke) {
          pipeline.set(`user:session_revoked:${id}`, nowTs, 'EX', SESSION_TTL_SECONDS);
        }
        for (const entry of sidEntries) {
          pipeline.set(`admin:session_revoked:${entry.id}:${entry.sid}`, '1', 'EX', SESSION_TTL_SECONDS);
        }
        await pipeline.exec();
      } catch {}
      await Promise.all(Array.from(idsToRevoke).map((id) => revokeOtherAdminSessions(id)));
    }
    clearSessionCookie(res);
    logger.auth.info(`[AdminLogoutAll] Cleared all admin sessions from IP ${clientIp}`);
    res.status(200).json({
      accounts: [],
      message: 'All sessions have been terminated.',
      ok: true,
      user: null,
    });
  } catch (error) {
    logger.auth.error('[AdminLogoutAll] Error in logoutAll:', error);
    res.status(500).json({ error: 'Error terminating all sessions.', ok: false });
  }
}

export {
  forgotPassword,
  login,
  logout,
  logoutAll,
  me,
  resetPassword,
  switchAccount
};
