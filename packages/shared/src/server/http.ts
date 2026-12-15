import { getClientIp } from './ip.js';
import { logger } from './logger.js';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

type AsyncRequestHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

interface SendErrorOptions {
  code?: string;
  details?: unknown;
}

interface TurnstileVerificationResponse {
  action?: string;
  cdata?: string;
  challenge_ts?: string;
  'error-codes'?: string[];
  hostname?: string;
  messages?: string[];
  success: boolean;
}

interface TurnstileVerifyOptions {
  appUrl?: string;
  enabled: boolean;
  remoteIp?: string;
  secretKey: string;
}

interface TurnstileMiddlewareOptions {
  appUrl?: string;
  enabled: boolean;
  is2FALoginTicketValid?: (ticket: string) => Promise<boolean>;
  secretKey: string;
  trustCloudflare?: boolean;
}

function asyncHandler(fn: AsyncRequestHandler): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sendSuccess<T extends object>(
  res: Response,
  payload: T = {} as T,
  status = 200
): void {
  res.status(status).json({
    ok: true,
    success: true,
    ...payload,
  });
}

function sendError(
  res: Response,
  message: string,
  status = 400,
  options?: SendErrorOptions
): void {
  const responsePayload: Record<string, unknown> = {
    error: message,
    message,
    ok: false,
    success: false,
  };
  if (options?.code) {
    responsePayload.code = options.code;
  }
  if (options?.details !== undefined) {
    responsePayload.details = options.details;
  }
  res.status(status).json(responsePayload);
}

function createCsrfMiddleware(): RequestHandler {
  return function csrfProtectionMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (!['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
      next();
      return;
    }

    if (req.path === '/api/subscription/webhook' || req.originalUrl.startsWith('/api/subscription/webhook')) {
      next();
      return;
    }

    const origin = req.headers.origin;
    const referer = req.headers.referer;
    const host = req.headers.host;
    const secFetchSite = req.headers['sec-fetch-site'];

    if (secFetchSite === 'cross-site') {
      res.status(403).json({ error: 'Cross-origin request blocked.', ok: false });
      return;
    }

    if (Boolean(req.headers.cookie) && !origin && !referer && secFetchSite !== 'same-origin') {
      res.status(403).json({ error: 'Missing origin header for authenticated request.', ok: false });
      return;
    }

    if (origin) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          res.status(403).json({ error: 'Cross-origin request blocked.', ok: false });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid origin header.', ok: false });
        return;
      }
    }

    if (referer) {
      try {
        const refererHost = new URL(referer).host;
        if (refererHost !== host) {
          res.status(403).json({ error: 'Cross-origin referer blocked.', ok: false });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid referer header.', ok: false });
        return;
      }
    }

    next();
  };
}

async function verifyTurnstileToken(
  token: string,
  options: TurnstileVerifyOptions
): Promise<{ error?: string; success: boolean }> {
  if (!options.enabled) {
    return { success: true };
  }

  if (!token || typeof token !== 'string' || token.trim().length === 0) {
    logger.auth.warn(`[Turnstile] Missing turnstile token from IP ${options.remoteIp || 'unknown'}`);
    return {
      error: 'Security verification required before continuing.',
      success: false,
    };
  }

  try {
    const formData = new URLSearchParams();
    formData.append('secret', options.secretKey);
    formData.append('response', token.trim());
    if (options.remoteIp) {
      formData.append('remoteip', options.remoteIp);
    }

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      body: formData.toString(),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      method: 'POST',
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      logger.system.error(`[Turnstile] Cloudflare siteverify HTTP error: ${res.status} ${res.statusText}`);
      return {
        error: 'Unable to connect to security verification service.',
        success: false,
      };
    }

    const data = (await res.json()) as TurnstileVerificationResponse;

    if (data.success) {
      let expectedHost = '';
      if (options.appUrl) {
        try {
          expectedHost = new URL(options.appUrl).hostname.toLowerCase();
        } catch {}
      }
      if (
        expectedHost &&
        expectedHost !== 'localhost' &&
        expectedHost !== '127.0.0.1' &&
        data.hostname &&
        data.hostname.toLowerCase() !== expectedHost
      ) {
        logger.auth.warn(
          `[Turnstile] Hostname mismatch for IP ${options.remoteIp || 'unknown'}: expected ${expectedHost}, got ${data.hostname}`
        );
        return {
          error: 'Security verification hostname mismatch.',
          success: false,
        };
      }
      logger.auth.info(
        `[Turnstile] Verification passed for IP ${options.remoteIp || 'unknown'} (hostname: ${data.hostname || 'n/a'})`
      );
      return { success: true };
    }

    const errorCodes = data['error-codes']?.join(', ') || 'invalid-token';
    logger.auth.warn(`[Turnstile] Verification failed for IP ${options.remoteIp || 'unknown'} - Codes: ${errorCodes}`);

    return {
      error: 'Security verification invalid or expired. Please refresh and try again.',
      success: false,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    logger.system.error(`[Turnstile] Unexpected error verifying token with Cloudflare: ${errMsg}`, { error: err });
    return {
      error: 'Error processing security verification. Please try again later.',
      success: false,
    };
  }
}

function createTurnstileMiddleware(options: TurnstileMiddlewareOptions): RequestHandler {
  return async function requireTurnstile(req: Request, res: Response, next: NextFunction): Promise<void> {
    if (!options.enabled) {
      next();
      return;
    }

    if (req.body?.tempToken && req.body?.twoFactorCode && options.is2FALoginTicketValid) {
      const ticketStr = String(req.body.tempToken);
      if (await options.is2FALoginTicketValid(ticketStr)) {
        next();
        return;
      }
    }

    const token =
      req.body?.turnstileToken ||
      req.headers['cf-turnstile-response'] ||
      req.headers['x-turnstile-token'];

    const clientIp = getClientIp(req, { trustCloudflare: options.trustCloudflare });
    const result = await verifyTurnstileToken(typeof token === 'string' ? token : '', {
      appUrl: options.appUrl,
      enabled: options.enabled,
      remoteIp: clientIp,
      secretKey: options.secretKey,
    });

    if (!result.success) {
      logger.auth.warn(`[Turnstile] Request blocked to ${req.originalUrl} from IP ${clientIp}: ${result.error}`);
      res.status(403).json({
        error: result.error || 'Security verification required.',
        ok: false,
      });
      return;
    }

    next();
  };
}

export {
  asyncHandler,
  createCsrfMiddleware,
  createTurnstileMiddleware,
  escapeHtml,
  escapeXml,
  sendError,
  sendSuccess,
  verifyTurnstileToken
};

export type {
  AsyncRequestHandler,
  SendErrorOptions,
  TurnstileMiddlewareOptions,
  TurnstileVerifyOptions
};
