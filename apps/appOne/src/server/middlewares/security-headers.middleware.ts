import { config } from '../config/env.config.js';
import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

function parseOrigin(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).origin;
  } catch {
    return '';
  }
}

const s3Origin = parseOrigin(config.awsS3.publicUrl);
const isProdHttps =
  config.nodeEnv === 'production' &&
  Boolean(config.appUrl) &&
  config.appUrl.startsWith('https://');

function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  const cspNonce = crypto.randomBytes(16).toString('base64');
  res.locals.cspNonce = cspNonce;
  const turnstileSrc = config.turnstile.enabled ? ' https://challenges.cloudflare.com' : '';
  const contentSecurityPolicy = [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    `script-src 'self' 'nonce-${cspNonce}'${turnstileSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    `img-src 'self' data: blob: https:${s3Origin ? ` ${s3Origin}` : ''}`,
    `connect-src 'self'${s3Origin ? ` ${s3Origin}` : ''}${turnstileSrc}`,
    `frame-src 'self'${s3Origin ? ` ${s3Origin}` : ''}${turnstileSrc}`,
  ].join('; ');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', contentSecurityPolicy);
  if (isProdHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

export {
  securityHeadersMiddleware
};
