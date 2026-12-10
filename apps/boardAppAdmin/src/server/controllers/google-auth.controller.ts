import { addAccountToSession } from '../services/auth.service.js';
import { config } from '../config/env.config.js';
import { create2FALoginTicket } from '../services/two-factor.service.js';
import { createSecurityActionTicket } from '../services/verification.service.js';
import crypto from 'crypto';
import { escapeHtml } from '../utils/html.util.js';
import {
  findUserByEmail,
  findUserByGoogleId,
  findUserById,
  linkGoogleAccount,
  updateUserLastLogin,
} from '../services/user.service.js';
import { getAdminAccessSummary, recordAdminAuditLog } from '../services/admin-rbac.service.js';
import { getClientIp } from '../utils/ip.util.js';
import { getValidatedAdminSession } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import { sanitizeUser } from '../utils/user.util.js';

interface GoogleAuthStatePayload {
  mode?: 'login' | 'verify';
  nonce: string;
  redirect: string;
  timestamp: number;
  userId?: number;
}

function isValidRedirect(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.includes('\\');
}

function sendGoogleVerifyPopupResponse(
  res: Response,
  payload: { code?: string; error?: string; ok: boolean; securityTicket?: string }
): void {
  const message = payload.ok
    ? 'Verification complete. You may close this window.'
    : payload.error || 'Google verification failed. You may close this window.';
  const serializedPayload = JSON.stringify({
    ...payload,
    ts: Date.now(),
    type: 'BOARDSTACK_GOOGLE_VERIFY',
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  const cspNonce = escapeHtml(String(res.locals.cspNonce || ''));

  res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Google Verification</title>
  <link rel="stylesheet" href="/css/root.css" />
  <link rel="stylesheet" href="/css/components.css" />
</head>
<body>
  <div class="component-container component-container--auth" data-ref="google-verify-popup">
    <div class="component-card component-card--status" data-ref="google-verify-card">
      <p class="component-subtitle" data-ref="google-verify-status">${escapeHtml(message)}</p>
    </div>
  </div>
  <script nonce="${cspNonce}">
    (function () {
      var data = ${serializedPayload};
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          var ch = new BroadcastChannel('boardstack_google_verify');
          ch.postMessage(data);
          ch.close();
        }
      } catch (e) {}
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, window.location.origin);
        }
      } catch (e) {}
      try {
        window.close();
      } catch (e) {}
    })();
  </script>
</body>
</html>`);
}

function parseVerifiedState(state: unknown): GoogleAuthStatePayload | null {
  if (!state || typeof state !== 'string') return null;
  const [serialized, signature] = state.split('.');
  if (!serialized || !signature) return null;

  const expectedSignature = crypto.createHmac('sha256', config.sessionSecret).update(serialized).digest('hex');
  if (
    signature.length !== expectedSignature.length ||
    !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))
  ) {
    logger.auth.warn('[AdminGoogleAuth] Invalid state signature');
    return null;
  }

  try {
    return JSON.parse(Buffer.from(serialized, 'base64url').toString('utf8')) as GoogleAuthStatePayload;
  } catch {
    return null;
  }
}

function isSecureOAuthCookie(): boolean {
  return config.nodeEnv === 'production' && Boolean(config.appUrl) && config.appUrl.startsWith('https://');
}

function getOAuthNonceCookieName(): string {
  return isSecureOAuthCookie() ? '__Host-boardstack_oauth_nonce' : 'boardstack_oauth_nonce';
}

async function initiateGoogleAuth(req: Request, res: Response): Promise<void> {
  const mode = req.query.mode === 'verify' ? 'verify' : 'login';
  try {
    let verifyUserId: number | undefined;
    if (mode === 'verify') {
      const validated = await getValidatedAdminSession(req);
      if (!validated) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'UNAUTHORIZED',
          error: 'Invalid or expired session.',
          ok: false,
        });
        return;
      }
      verifyUserId = validated.user.id;
    }

    const redirect = isValidRedirect(req.query.redirect) ? req.query.redirect : '/';
    const statePayload: GoogleAuthStatePayload = {
      mode,
      nonce: crypto.randomBytes(16).toString('hex'),
      redirect,
      timestamp: Date.now(),
      userId: verifyUserId,
    };
    const serialized = Buffer.from(JSON.stringify(statePayload)).toString('base64url');
    const signature = crypto.createHmac('sha256', config.sessionSecret).update(serialized).digest('hex');
    const state = `${serialized}.${signature}`;

    res.cookie(getOAuthNonceCookieName(), statePayload.nonce, {
      httpOnly: true,
      maxAge: 15 * 60 * 1000,
      path: '/',
      sameSite: 'lax',
      secure: isSecureOAuthCookie(),
    });

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', config.googleOAuth.clientId);
    authUrl.searchParams.set('redirect_uri', config.googleOAuth.callbackUrl);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('prompt', 'select_account');
    authUrl.searchParams.set('state', state);

    res.redirect(authUrl.toString());
  } catch (err) {
    logger.auth.error('[AdminGoogleAuth] Error initiating Google OAuth:', err);
    if (mode === 'verify') {
      sendGoogleVerifyPopupResponse(res, {
        code: 'GOOGLE_FAILED',
        error: 'Failed to start Google verification.',
        ok: false,
      });
      return;
    }
    res.redirect('/login?error=google_failed');
  }
}

async function handleGoogleCallback(req: Request, res: Response): Promise<void> {
  let isVerifyMode = false;
  try {
    const { code, state } = req.query;
    const nonceCookieName = getOAuthNonceCookieName();
    const cookieNonce = typeof req.cookies?.[nonceCookieName] === 'string' ? req.cookies[nonceCookieName] : '';
    res.clearCookie(nonceCookieName, {
      httpOnly: true,
      path: '/',
      sameSite: 'lax',
      secure: isSecureOAuthCookie(),
    });

    const statePayload = parseVerifiedState(state);
    isVerifyMode = statePayload?.mode === 'verify';

    if (req.query.error) {
      if (isVerifyMode) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'GOOGLE_CANCELLED',
          error: 'Google verification was cancelled.',
          ok: false,
        });
        return;
      }
      res.redirect('/login?error=google_denied');
      return;
    }

    const hasValidNonce =
      Boolean(statePayload?.nonce) &&
      cookieNonce.length > 0 &&
      cookieNonce.length === statePayload!.nonce.length &&
      crypto.timingSafeEqual(Buffer.from(cookieNonce), Buffer.from(statePayload!.nonce));

    if (!statePayload || !hasValidNonce || !code || typeof code !== 'string') {
      if (isVerifyMode) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'INVALID_OAUTH',
          error: 'Invalid Google verification response.',
          ok: false,
        });
        return;
      }
      res.redirect('/login?error=invalid_oauth');
      return;
    }

    if (Date.now() - statePayload.timestamp > 15 * 60 * 1000) {
      if (isVerifyMode) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'OAUTH_TIMEOUT',
          error: 'Google verification timed out. Please try again.',
          ok: false,
        });
        return;
      }
      res.redirect('/login?error=oauth_timeout');
      return;
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      body: new URLSearchParams({
        client_id: config.googleOAuth.clientId,
        client_secret: config.googleOAuth.clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: config.googleOAuth.callbackUrl,
      }),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      method: 'POST',
    });

    if (!tokenRes.ok) {
      if (isVerifyMode) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'GOOGLE_FAILED',
          error: 'Failed to verify Google account.',
          ok: false,
        });
        return;
      }
      res.redirect('/login?error=google_token_failed');
      return;
    }

    const tokens = (await tokenRes.json()) as { access_token?: string };
    if (!tokens.access_token) {
      if (isVerifyMode) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'GOOGLE_FAILED',
          error: 'Failed to verify Google account.',
          ok: false,
        });
        return;
      }
      res.redirect('/login?error=google_token_failed');
      return;
    }

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });

    if (!profileRes.ok) {
      if (isVerifyMode) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'GOOGLE_FAILED',
          error: 'Unable to retrieve Google profile.',
          ok: false,
        });
        return;
      }
      res.redirect('/login?error=google_failed');
      return;
    }

    const profile = (await profileRes.json()) as {
      email?: string;
      email_verified?: boolean;
      sub?: string;
    };

    if (!profile.sub || !profile.email || profile.email_verified !== true) {
      if (isVerifyMode) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'GOOGLE_FAILED',
          error: 'Google account email could not be verified.',
          ok: false,
        });
        return;
      }
      res.redirect('/login?error=google_failed');
      return;
    }

    const googleId = String(profile.sub);
    const googleEmail = profile.email.toLowerCase().trim();
    const clientIp = getClientIp(req);

    if (isVerifyMode) {
      const targetUserId = statePayload.userId;
      if (!targetUserId) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'UNAUTHORIZED',
          error: 'Session verification context missing.',
          ok: false,
        });
        return;
      }

      const targetUser = await findUserById(targetUserId);
      if (!targetUser || targetUser.status !== 'active') {
        sendGoogleVerifyPopupResponse(res, {
          code: 'UNAUTHORIZED',
          error: 'User account not found or inactive.',
          ok: false,
        });
        return;
      }

      const matchesLinkedGoogle = Boolean(targetUser.google_id && targetUser.google_id === googleId);
      const matchesPrimaryEmail = !targetUser.google_id && targetUser.email.toLowerCase() === googleEmail;

      if (!matchesLinkedGoogle && !matchesPrimaryEmail) {
        sendGoogleVerifyPopupResponse(res, {
          code: 'ACCOUNT_MISMATCH',
          error: 'The selected Google account does not match your current account.',
          ok: false,
        });
        return;
      }

      if (!targetUser.google_id && matchesPrimaryEmail) {
        const existingGoogleOwner = await findUserByGoogleId(googleId);
        if (existingGoogleOwner && existingGoogleOwner.id !== targetUser.id) {
          sendGoogleVerifyPopupResponse(res, {
            code: 'ACCOUNT_MISMATCH',
            error: 'This Google account is already linked to another user.',
            ok: false,
          });
          return;
        }
        await linkGoogleAccount(targetUser.id, googleId, googleEmail);
      }

      const securityTicket = createSecurityActionTicket(targetUser.id);
      sendGoogleVerifyPopupResponse(res, { ok: true, securityTicket });
      return;
    }

    let userRow = await findUserByGoogleId(googleId);
    if (!userRow) {
      userRow = await findUserByEmail(googleEmail);
      if (userRow) {
        if (!userRow.google_id) {
          await linkGoogleAccount(userRow.id, googleId, googleEmail);
          userRow.google_id = googleId;
          userRow.google_email = googleEmail;
        } else if (userRow.google_id !== googleId) {
          res.redirect('/login?error=oauth_conflict');
          return;
        }
      }
    }

    if (!userRow || userRow.status !== 'active') {
      res.redirect('/login?error=admin_access_denied');
      return;
    }

    const adminContext = await getAdminAccessSummary(userRow.id, true);
    if (!adminContext.hasAdminAccess) {
      logger.auth.warn(`[AdminGoogleAuth] Denied non-admin Google login for user ID ${userRow.id}`);
      res.redirect('/login?error=admin_access_denied');
      return;
    }

    if (userRow.two_factor_enabled) {
      const ticket = create2FALoginTicket(userRow.id);
      res.redirect(`/login?requires2FA=true&tempToken=${encodeURIComponent(ticket)}`);
      return;
    }

    const roles = Array.from(new Set(adminContext.accessibleScopes.flatMap((s) => s.roles))).sort();
    const permissions = Array.from(new Set(adminContext.accessibleScopes.flatMap((s) => s.permissions))).sort();
    const user = sanitizeUser({ ...userRow, permissions, roles });

    void updateUserLastLogin(user.id, clientIp);
    await recordAdminAuditLog({
      action: 'admin.login',
      actorUserId: user.id,
      details: { method: 'google_oauth' },
      ipAddress: clientIp,
      resourceId: String(user.id),
      resourceType: 'session',
      targetUserId: user.id,
    });
    await addAccountToSession(res, req, user);

    const target = isValidRedirect(statePayload.redirect) ? statePayload.redirect : '/';
    res.redirect(target);
  } catch (err) {
    logger.auth.error('[AdminGoogleAuth] Error in callback handler:', err);
    if (isVerifyMode) {
      sendGoogleVerifyPopupResponse(res, {
        code: 'GOOGLE_FAILED',
        error: 'Google verification failed.',
        ok: false,
      });
      return;
    }
    res.redirect('/login?error=google_failed');
  }
}

export {
  handleGoogleCallback,
  initiateGoogleAuth
};
