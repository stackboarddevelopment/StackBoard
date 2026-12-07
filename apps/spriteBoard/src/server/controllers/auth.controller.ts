import {
  addAccountToSession,
  clearSessionCookie,
  getMultiAccountSession,
  hashPassword,
  removeAccountFromSession,
  SESSION_TTL_SECONDS,
  switchAccountInSession,
  updateActiveAccountInSession,
  verifyPassword,
} from '../services/auth.service.js';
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
  createRegistrationTicket,
  getPendingRegistration,
  savePendingRegistration,
  verifyAndConsumePasswordResetToken,
  verifyAndConsumeRegistrationCode,
  verifyRegistrationTicket,
} from '../services/verification.service.js';
import {
  createUser,
  findUserByEmail,
  findUserById,
  findUserDuplicates,
  getEnrichedUserById,
  getUserAppProfile,
  getUserPreferences,
  updateUserLastLogin,
  updateUserPassword,
  verifyAndConsumeBackupCode,
} from '../services/user.service.js';
import {
  ensureUserAppEnrollment,
  getAllPermissions,
  getAllRoles,
  getConfiguredAppCode,
  getUserPermissions,
  getUserRoles,
} from '../services/role.service.js';
import { getClientIp } from '../utils/ip.util.js';
import { getCurrentUser, getLinkedAccounts, getValidatedCurrentUser, resetAuthStatusCache } from '../middlewares/auth.middleware.js';
import { getRedisClient } from '../config/redis.config.js';
import { localizeServerPath, resolveRequestLanguage } from '../utils/i18n.util.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import { sanitizeUser } from '../utils/user.util.js';
import { sendError, sendSuccess } from '../utils/response.util.js';
import { sendPasswordResetEmail, sendVerificationCodeEmail } from '../services/mail.service.js';
import { singleflight } from '../utils/cache.util.js';
import { verifyTurnstileToken } from '../services/turnstile.service.js';

function getUserCacheKey(userId: number): string {
  return `user:cache:${getConfiguredAppCode()}:${userId}`;
}

async function cacheUserSessionData(user: ReturnType<typeof sanitizeUser>): Promise<void> {
  try {
    const redis = getRedisClient();
    await redis.set(
      getUserCacheKey(user.id),
      JSON.stringify({
        ai_tokens_balance: user.ai_tokens_balance,
        avatar_url: user.avatar_url,
        email: user.email,
        google_connected: user.google_connected,
        google_email: user.google_email,
        has_password: user.has_password,
        permissions: user.permissions,
        roles: user.roles,
        storage_limit_bytes: user.storage_limit_bytes,
        storage_used_bytes: user.storage_used_bytes,
        subscription_status: user.subscription_status,
        subscription_tier: user.subscription_tier,
        two_factor_enabled: Boolean(user.two_factor_enabled),
        username: user.username,
      }),
      'EX',
      1800
    );
  } catch {}
}

async function validateStage1(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { email, password } = req.body || {};

    if (!email || typeof email !== 'string' || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Valid email address required.' });
      return;
    }

    if (!password || typeof password !== 'string' || password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters long.' });
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    const existing = await findUserByEmail(trimmedEmail);

    if (existing) {
      logger.auth.warn(`[ValidateStage1] Email already exists: ${trimmedEmail} (IP: ${clientIp})`);
      res.status(409).json({ error: 'Email address is already registered.' });
      return;
    }

    const registrationTicket = createRegistrationTicket(trimmedEmail, 600);
    logger.auth.info(`[ValidateStage1] Valid credentials format for registration: ${trimmedEmail} (IP: ${clientIp})`);
    res.status(200).json({ message: 'Valid credentials to proceed.', ok: true, registrationTicket });
  } catch (error) {
    logger.auth.error('[ValidateStage1] Unexpected error:', error);
    res.status(500).json({ error: 'Error processing request. Please try again later.' });
  }
}

async function sendRegistrationCode(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { email, password, registrationTicket, turnstileToken, username } = req.body || {};

    if (!email || typeof email !== 'string' || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Valid email address required.' });
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    const hasValidTicket = typeof registrationTicket === 'string' && verifyRegistrationTicket(registrationTicket, trimmedEmail);
    if (!hasValidTicket && config.turnstile.enabled) {
      if (!turnstileToken || typeof turnstileToken !== 'string') {
        res.status(403).json({ error: 'Security verification required. Please complete step 1 first.' });
        return;
      }
      const turnstileRes = await verifyTurnstileToken(turnstileToken, clientIp);
      if (!turnstileRes.success) {
        res.status(403).json({ error: 'Security challenge failed. Please refresh and try again.' });
        return;
      }
    }

    if (!password || typeof password !== 'string' || password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters long.' });
      return;
    }

    if (!username || typeof username !== 'string' || username.trim().length < 3 || username.trim().length > 30) {
      res.status(400).json({ error: 'Username must be between 3 and 30 characters.' });
      return;
    }

    const trimmedUsername = username.trim();

    if (!/^[a-zA-Z0-9_]+$/.test(trimmedUsername)) {
      res.status(400).json({ error: 'Username can only contain letters, numbers, and underscores.' });
      return;
    }

    const { emailExists, usernameExists } = await findUserDuplicates(trimmedEmail, trimmedUsername);

    if (usernameExists) {
      logger.auth.warn(`[Register] Username already in use: ${trimmedUsername} (IP: ${clientIp})`);
      res.status(409).json({ error: 'Username is already taken.' });
      return;
    }

    if (emailExists) {
      logger.auth.warn(`[Register] Email already in use: ${trimmedEmail} (IP: ${clientIp})`);
      res.status(409).json({ error: 'Email address is already registered.' });
      return;
    }

    const passwordHash = await hashPassword(password);

    const { code: activeCode, reused } = await savePendingRegistration(
      trimmedEmail,
      {
        passwordHash,
        username: trimmedUsername,
      },
      600
    );

    if (!reused) {
      try {
        await sendVerificationCodeEmail(trimmedEmail, trimmedUsername, activeCode, resolveRequestLanguage(req));
        logger.auth.info(`[Register] Verification email sent to ${trimmedEmail} (IP: ${clientIp})`);
      } catch (mailError) {
        logger.auth.error('[Register] Failed to send email via SMTP:', mailError);
      }
    }

    res.status(200).json({
      message: reused
        ? `Active verification code is still valid for ${trimmedEmail}.`
        : `Verification code sent successfully to ${trimmedEmail}.`,
      ok: true,
      reused,
    });
  } catch (error) {
    logger.auth.error('[Register] Error in sendRegistrationCode:', error);
    res.status(500).json({ error: 'Failed to send registration code. Please try again later.' });
  }
}

async function resendRegistrationCode(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { email, registrationTicket, turnstileToken } = req.body || {};

    if (!email || typeof email !== 'string') {
      res.status(400).json({ error: 'Valid email address required.' });
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    const hasValidTicket = typeof registrationTicket === 'string' && verifyRegistrationTicket(registrationTicket, trimmedEmail);
    if (!hasValidTicket && config.turnstile.enabled) {
      if (!turnstileToken || typeof turnstileToken !== 'string') {
        res.status(403).json({ error: 'Security verification required. Please restart registration.' });
        return;
      }
      const turnstileRes = await verifyTurnstileToken(turnstileToken, clientIp);
      if (!turnstileRes.success) {
        res.status(403).json({ error: 'Security challenge failed. Please refresh and try again.' });
        return;
      }
    }

    const pending = await getPendingRegistration(trimmedEmail);

    if (!pending) {
      res.status(400).json({ error: 'No pending registration found for this email address.' });
      return;
    }

    const { code: activeCode, reused } = await savePendingRegistration(
      trimmedEmail,
      {
        passwordHash: pending.passwordHash,
        username: pending.username,
      },
      600
    );

    if (!reused) {
      try {
        await sendVerificationCodeEmail(trimmedEmail, pending.username, activeCode, resolveRequestLanguage(req));
        logger.auth.info(`[ResendCode] Verification email resent to ${trimmedEmail} (IP: ${clientIp})`);
      } catch (mailError) {
        logger.auth.error('[ResendCode] Failed to resend email via SMTP:', mailError);
      }
    }

    res.status(200).json({
      message: reused
        ? 'Active verification code is still valid. Please check your email.'
        : 'New verification code sent successfully.',
      ok: true,
      reused,
    });
  } catch (error) {
    logger.auth.error('[ResendCode] Error in resendRegistrationCode:', error);
    res.status(500).json({ error: 'Failed to resend code. Please try again later.' });
  }
}

async function verifyRegistrationCode(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { code, email } = req.body || {};

    if (!email || !code) {
      res.status(400).json({ error: 'Code and email are required.' });
      return;
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const cleanCode = String(code).trim();

    const verificationResult = await verifyAndConsumeRegistrationCode(trimmedEmail, cleanCode);

    if (!verificationResult.success || !verificationResult.data) {
      logger.auth.warn(`[VerifyCode] Invalid or expired code for ${trimmedEmail} (IP: ${clientIp})`);
      res.status(400).json({ error: verificationResult.error || 'Invalid or expired code.' });
      return;
    }

    const pending = verificationResult.data;

    const newUser = await createUser({
      email: pending.email,
      enrolledVia: 'self_register',
      language: resolveRequestLanguage(req),
      passwordHash: pending.passwordHash,
      registrationIp: clientIp,
      username: pending.username,
    });

    const [roles, permissions] = await Promise.all([
      getUserRoles(newUser.id),
      getUserPermissions(newUser.id),
    ]);

    const userWithRoles = {
      ...newUser,
      permissions,
      roles,
    };

    logger.auth.info(`[UserCreated] User registered successfully: ID ${newUser.id} (${newUser.email}) from IP ${clientIp}`);

    const sanitized = sanitizeUser(userWithRoles);
    await resetAuthStatusCache(sanitized.id);
    const session = await addAccountToSession(res, req, sanitized);
    await cacheUserSessionData(sanitized);

    res.status(201).json({
      accounts: session.accounts.map(sanitizeUser),
      message: 'Account created and verified successfully.',
      ok: true,
      user: sanitized,
    });
  } catch (error) {
    logger.auth.error('[VerifyCode] Error in verifyRegistrationCode:', error);
    res.status(500).json({ error: 'Failed to verify code. Please try again later.' });
  }
}

async function login(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { email, password, tempToken, twoFactorCode } = req.body || {};

    if (tempToken && twoFactorCode) {
      const ticketStr = String(tempToken);
      const userId = verify2FALoginTicket(ticketStr);
      if (!userId || await is2FALoginTicketConsumed(ticketStr)) {
        logger.auth.warn(`[Login2FA] Invalid or expired 2FA login ticket from IP ${clientIp}`);
        res.status(401).json({ error: 'Two-factor session expired. Please log in again.' });
        return;
      }

      const userRow = await findUserById(userId);
      if (!userRow) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      if (userRow.status !== 'active') {
        res.status(403).json({ error: 'This account has been suspended or disabled.' });
        return;
      }

      const cleanCode = String(twoFactorCode).trim();
      let is2faValid = false;

      if (/^\d{6}$/.test(cleanCode) && userRow.two_factor_secret) {
        if (await verifyAndConsumeTotpCode(userRow.id, cleanCode, userRow.two_factor_secret, 1)) {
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
        logger.auth.warn(`[Login2FA] Invalid 2FA code for user ID ${userRow.id} (${userRow.email}) from IP ${clientIp}`);
        res.status(401).json({ error: 'Invalid two-factor authentication code or backup code.' });
        return;
      }

      const consumedUserId = await verifyAndConsume2FALoginTicket(ticketStr);
      if (!consumedUserId || consumedUserId !== userRow.id) {
        logger.auth.warn(`[Login2FA] 2FA ticket replay attempt for user ID ${userRow.id} from IP ${clientIp}`);
        res.status(401).json({ error: 'Two-factor session expired. Please log in again.' });
        return;
      }

      const enrollment = await ensureUserAppEnrollment(userRow.id, getConfiguredAppCode(), 'auto_sso');
      if (!enrollment.allowed) {
        res.status(403).json({ error: 'Access to this application is suspended or restricted.' });
        return;
      }

      const [profile, roles, permissions] = await Promise.all([
        getUserAppProfile(userRow.id),
        getUserRoles(userRow.id, enrollment.appId),
        getUserPermissions(userRow.id, enrollment.appId),
      ]);

      void updateUserLastLogin(userRow.id, clientIp);
      logger.auth.info(`[Login2FA] Successful 2FA login for user ID ${userRow.id} (${userRow.email}) from IP ${clientIp}`);

      const user = sanitizeUser({
        ...userRow,
        ...profile,
        permissions,
        roles,
      });
      await resetAuthStatusCache(user.id);
      const session = await addAccountToSession(res, req, user);
      await cacheUserSessionData(user);

      res.status(200).json({
        accounts: session.accounts.map(sanitizeUser),
        message: 'Login successful.',
        ok: true,
        user,
      });
      return;
    }

    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    if (email.trim().length > 254 || password.length > 128) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const userRow = await findUserByEmail(trimmedEmail);

    if (!userRow || !userRow.password_hash) {
      logger.auth.warn(`[Login] Failed login attempt for ${trimmedEmail} (user not found or no password) from IP ${clientIp}`);
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    const isMatch = await verifyPassword(String(password), userRow.password_hash);
    if (!isMatch) {
      logger.auth.warn(`[Login] Invalid password for user ID ${userRow.id} (${trimmedEmail}) from IP ${clientIp}`);
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    if (userRow.status !== 'active') {
      logger.auth.warn(`[Login] Blocked login for suspended/disabled user ID ${userRow.id} (${trimmedEmail})`);
      res.status(403).json({ error: 'This account has been suspended or disabled.' });
      return;
    }

    if (userRow.two_factor_enabled) {
      const ticket = create2FALoginTicket(userRow.id);
      logger.auth.info(`[Login] 2FA required for user ID ${userRow.id} (${trimmedEmail}) from IP ${clientIp}`);
      res.status(200).json({
        message: 'Two-factor authentication code required.',
        ok: true,
        requires2FA: true,
        tempToken: ticket,
      });
      return;
    }

    const enrollment = await ensureUserAppEnrollment(userRow.id, getConfiguredAppCode(), 'auto_sso');
    if (!enrollment.allowed) {
      res.status(403).json({ error: 'Access to this application is suspended or restricted.' });
      return;
    }

    const [profile, roles, permissions] = await Promise.all([
      getUserAppProfile(userRow.id),
      getUserRoles(userRow.id, enrollment.appId),
      getUserPermissions(userRow.id, enrollment.appId),
    ]);

    void updateUserLastLogin(userRow.id, clientIp);
    logger.auth.info(`[Login] Successful login for user ID ${userRow.id} (${trimmedEmail}) from IP ${clientIp}`);

    const user = sanitizeUser({
      ...userRow,
      ...profile,
      permissions,
      roles,
    });
    await resetAuthStatusCache(user.id);
    const session = await addAccountToSession(res, req, user);
    await cacheUserSessionData(user);

    res.status(200).json({
      accounts: session.accounts.map(sanitizeUser),
      message: 'Login successful.',
      ok: true,
      user,
    });
  } catch (error) {
    logger.auth.error('[Login] Error in login:', error);
    res.status(500).json({ error: 'Error logging in. Please try again later.' });
  }
}

async function forgotPassword(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { email } = req.body || {};

    if (!email || typeof email !== 'string') {
      res.status(400).json({ error: 'Email address is required.' });
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    const user = await findUserByEmail(trimmedEmail);

    if (user) {
      const { reused, token } = await createPasswordResetToken(trimmedEmail, 600);
      if (!reused) {
        const userPrefs = await getUserPreferences(user.id).catch(() => null);
        const mailLang = userPrefs?.language || resolveRequestLanguage(req);
        const baseUrl = (config.appUrl || '').replace(/\/+$/, '');
        const resetUrl = `${baseUrl}${localizeServerPath('/reset-password', mailLang)}?email=${encodeURIComponent(trimmedEmail)}&token=${encodeURIComponent(token)}`;

        try {
          await sendPasswordResetEmail(trimmedEmail, resetUrl, mailLang);
          logger.auth.info(`[ForgotPassword] Password reset email sent to ${trimmedEmail} (IP: ${clientIp})`);
        } catch (mailError) {
          logger.auth.error('[ForgotPassword] Failed to send password reset email via SMTP:', mailError);
        }
      }
    } else {
      logger.auth.info(`[ForgotPassword] Request for non-existent email: ${trimmedEmail} (IP: ${clientIp})`);
    }

    res.status(200).json({
      message: 'If the email is registered, you will receive a password reset link.',
      ok: true,
    });
  } catch (error) {
    logger.auth.error('[ForgotPassword] Error in forgotPassword:', error);
    res.status(500).json({ error: 'Error processing password reset.' });
  }
}

async function resetPassword(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { confirmPassword, email, newPassword, token } = req.body || {};

    if (!email || !token || !newPassword) {
      res.status(400).json({ error: 'Missing required parameters.' });
      return;
    }

    if (confirmPassword && newPassword !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters long.' });
      return;
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanToken = String(token).trim();

    const verification = await verifyAndConsumePasswordResetToken(cleanEmail, cleanToken);
    if (!verification.success) {
      logger.auth.warn(`[ResetPassword] Invalid or expired token for ${cleanEmail} (IP: ${clientIp})`);
      res.status(400).json({ error: verification.error || 'Invalid or expired link.' });
      return;
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user) {
      res.status(400).json({ error: 'User not found.' });
      return;
    }

    const newHash = await hashPassword(newPassword);
    await updateUserPassword(user.id, newHash);

    logger.auth.info(`[ResetPassword] Password reset successfully for user ID ${user.id} (${cleanEmail}) from IP ${clientIp}`);

    res.status(200).json({
      message: 'Password updated successfully. You can now log in.',
      ok: true,
    });
  } catch (error) {
    logger.auth.error('[ResetPassword] Error in resetPassword:', error);
    res.status(500).json({ error: 'Error resetting password. Please try again later.' });
  }
}

async function me(req: Request, res: Response): Promise<void> {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    let user = await getValidatedCurrentUser(req, res);
    const accounts = user ? getLinkedAccounts(req) : [];
    let preferences: Awaited<ReturnType<typeof getUserPreferences>> | null = null;

    if (user && typeof user.id === 'number') {
      let cachedData: any = null;
      try {
        const redis = getRedisClient();
        const cachedRaw = await redis.get(getUserCacheKey(user.id));
        if (cachedRaw) {
          cachedData = JSON.parse(cachedRaw);
        }
      } catch {}

      if (cachedData) {
        user.avatar_url = cachedData.avatar_url ?? null;
        user.email = cachedData.email;
        user.google_connected = Boolean(cachedData.google_connected);
        user.google_email = cachedData.google_email || null;
        user.has_password = Boolean(cachedData.has_password);
        user.subscription_tier = cachedData.subscription_tier || 'free';
        user.storage_limit_bytes = Number(cachedData.storage_limit_bytes) || 5368709120;
        user.storage_used_bytes = Number(cachedData.storage_used_bytes) || 0;
        user.ai_tokens_balance = cachedData.ai_tokens_balance !== undefined ? Number(cachedData.ai_tokens_balance) : 100;
        user.two_factor_enabled = Boolean(cachedData.two_factor_enabled);
        user.username = cachedData.username;
        user.roles = cachedData.roles || [];
        user.permissions = cachedData.permissions || [];
        preferences = await getUserPreferences(user.id);
      } else {
        const userId = user.id;
        const loaded = await singleflight(`user:me:${userId}`, async () => {
          const [dbUser, roles, permissions, prefs] = await Promise.all([
            getEnrichedUserById(userId),
            getUserRoles(userId),
            getUserPermissions(userId),
            getUserPreferences(userId),
          ]);
          return { dbUser, permissions, prefs, roles };
        });

        const { dbUser, permissions, prefs, roles } = loaded;
        if (dbUser && dbUser.status === 'active') {
          user.avatar_url = dbUser.avatar_url ?? null;
          user.email = dbUser.email;
          user.google_connected = Boolean(dbUser.google_id);
          user.google_email = dbUser.google_email || null;
          user.has_password = Boolean(dbUser.password_hash);
          user.subscription_tier = dbUser.subscription_tier || 'free';
          user.storage_limit_bytes = Number(dbUser.storage_limit_bytes) || 5368709120;
          user.storage_used_bytes = Number(dbUser.storage_used_bytes) || 0;
          user.ai_tokens_balance = dbUser.ai_tokens_balance !== undefined ? Number(dbUser.ai_tokens_balance) : 100;
          user.two_factor_enabled = Boolean(dbUser.two_factor_enabled);
          user.username = dbUser.username;
          user.roles = roles;
          user.permissions = permissions;
          preferences = prefs;

          await cacheUserSessionData(sanitizeUser(user));

          updateActiveAccountInSession(res, req, {
            ai_tokens_balance: user.ai_tokens_balance,
            avatar_url: user.avatar_url,
            email: user.email,
            google_connected: user.google_connected,
            google_email: user.google_email,
            has_password: user.has_password,
            permissions: user.permissions,
            roles: user.roles,
            storage_limit_bytes: user.storage_limit_bytes,
            storage_used_bytes: user.storage_used_bytes,
            subscription_tier: user.subscription_tier,
            two_factor_enabled: user.two_factor_enabled,
            username: user.username,
          });
        } else {
          clearSessionCookie(res);
          user = null;
          preferences = null;
        }
      }
    }

    res.status(200).json({
      accounts: user ? accounts.map(sanitizeUser) : [],
      preferences: user ? preferences : null,
      user: user ? sanitizeUser(user) : null,
    });
  } catch (error) {
    logger.auth.error('[Me] Error in me:', error);
    res.status(500).json({ error: 'Error retrieving current session.' });
  }
}

async function switchAccount(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { userId } = req.body || {};
    const targetUserId = Number(userId);

    if (!targetUserId || isNaN(targetUserId)) {
      res.status(400).json({ error: 'Invalid user identifier.' });
      return;
    }

    const session = getMultiAccountSession(req);
    const targetAccount = session?.accounts.find((a) => a.id === targetUserId);
    if (!session || !targetAccount) {
      res.status(403).json({ error: 'Account is not linked to the active session.' });
      return;
    }

    try {
      const redis = getRedisClient();
      const targetIat = typeof targetAccount.iat === 'number' ? targetAccount.iat : session.iat;
      const keys = [`user:session_revoked:${targetUserId}`];
      if (targetAccount.sid) {
        keys.push(`session:revoked:${targetUserId}:${targetAccount.sid}`);
      }
      const values = await redis.mget(...keys);
      const revokedAt = values[0] ? Number(values[0]) : 0;
      const sidRevoked = Boolean(targetAccount.sid && values[1]);
      if (sidRevoked || (revokedAt > 0 && targetIat && targetIat < revokedAt)) {
        res.status(401).json({ error: 'Session for the target account has expired or been revoked.' });
        return;
      }
    } catch {
      res.status(503).json({ error: 'Unable to validate account session state.' });
      return;
    }

    const targetRow = await findUserById(targetUserId);
    if (!targetRow || targetRow.status !== 'active') {
      res.status(403).json({ error: 'This account has been suspended or disabled.' });
      return;
    }

    const result = await switchAccountInSession(res, req, targetUserId);

    if (!result.success || !result.activeUser) {
      res.status(400).json({ error: 'Failed to switch to the specified account.' });
      return;
    }

    logger.auth.info(`[SwitchAccount] Switched to account ID ${targetUserId} from IP ${clientIp}`);

    res.status(200).json({
      accounts: result.accounts.map(sanitizeUser),
      message: 'Account switched successfully.',
      ok: true,
      user: sanitizeUser(result.activeUser),
    });
  } catch (error) {
    logger.auth.error('[SwitchAccount] Error in switchAccount:', error);
    res.status(500).json({ error: 'Error switching account.' });
  }
}

async function logout(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const { userId } = req.body || {};
    const targetUserId = userId ? Number(userId) : undefined;
    const session = getMultiAccountSession(req);
    const removedUserId = targetUserId ?? session?.activeId;
    const removedAccount = removedUserId ? session?.accounts.find((a) => a.id === removedUserId) : undefined;

    const result = await removeAccountFromSession(res, req, targetUserId);

    if (removedUserId) {
      if (removedAccount?.sid) {
        try {
          const redis = getRedisClient();
          await redis.set(`session:revoked:${removedUserId}:${removedAccount.sid}`, '1', 'EX', SESSION_TTL_SECONDS);
        } catch {}
      }
      await resetAuthStatusCache(removedUserId);
    }

    logger.auth.info(`[Logout] User ${targetUserId || 'active'} logged out from IP ${clientIp}`);

    res.status(200).json({
      accounts: result.accounts.map(sanitizeUser),
      ok: true,
      remainingCount: result.remainingCount,
      switched: result.remainingCount > 0,
      user: result.activeUser ? sanitizeUser(result.activeUser) : null,
    });
  } catch (error) {
    logger.auth.error('[Logout] Error in logout:', error);
    res.status(500).json({ error: 'Error logging out.' });
  }
}

async function logoutAll(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const accounts = getLinkedAccounts(req);
    const activeUser = getCurrentUser(req);
    const idsToRevoke = new Set<number>();
    const sidRevocations: Array<{ id: number; sid: string }> = [];
    for (const acc of accounts) {
      if (typeof acc.id === 'number') {
        idsToRevoke.add(acc.id);
        if (acc.sid) {
          sidRevocations.push({ id: acc.id, sid: acc.sid });
        }
      }
    }
    if (activeUser && typeof activeUser.id === 'number') {
      idsToRevoke.add(activeUser.id);
      if (activeUser.sid && !sidRevocations.some((entry) => entry.id === activeUser.id && entry.sid === activeUser.sid)) {
        sidRevocations.push({ id: activeUser.id, sid: activeUser.sid });
      }
    }

    if (idsToRevoke.size > 0 || sidRevocations.length > 0) {
      try {
        const redis = getRedisClient();
        const nowTs = Date.now();
        const pipeline = redis.pipeline();
        for (const id of idsToRevoke) {
          pipeline.set(`user:session_revoked:${id}`, nowTs, 'EX', SESSION_TTL_SECONDS);
        }
        for (const entry of sidRevocations) {
          pipeline.set(`session:revoked:${entry.id}:${entry.sid}`, '1', 'EX', SESSION_TTL_SECONDS);
        }
        await pipeline.exec();
      } catch {}
      await Promise.all(Array.from(idsToRevoke).map((id) => resetAuthStatusCache(id)));
    }
    clearSessionCookie(res);
    logger.auth.info(`[LogoutAll] Cleared all sessions from IP ${clientIp}`);
    res.status(200).json({
      accounts: [],
      message: 'All sessions have been terminated.',
      ok: true,
      user: null,
    });
  } catch (error) {
    logger.auth.error('[LogoutAll] Error in logoutAll:', error);
    res.status(500).json({ error: 'Error terminating all sessions.' });
  }
}

async function getRolesHandler(_req: Request, res: Response): Promise<void> {
  try {
    const roles = await getAllRoles();
    sendSuccess(res, { roles });
  } catch (error) {
    logger.auth.error('[GetRoles] Error fetching roles:', error);
    sendError(res, 'Failed to retrieve roles.', 500);
  }
}

async function getPermissionsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const permissions = await getAllPermissions();
    sendSuccess(res, { permissions });
  } catch (error) {
    logger.auth.error('[GetPermissions] Error fetching permissions:', error);
    sendError(res, 'Failed to retrieve permissions.', 500);
  }
}

export {
  forgotPassword,
  getPermissionsHandler,
  getRolesHandler,
  login,
  logout,
  logoutAll,
  me,
  resendRegistrationCode,
  resetPassword,
  sanitizeUser,
  sendRegistrationCode,
  switchAccount,
  validateStage1,
  verifyRegistrationCode
};
