import { config } from '../config/env.config.js';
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
  !config.appUrl.startsWith('http://localhost') &&
  !config.appUrl.startsWith('http://127.0.0.1');

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  `img-src 'self' data: blob: https:${s3Origin ? ` ${s3Origin}` : ''}`,
  `connect-src 'self' https://challenges.cloudflare.com${s3Origin ? ` ${s3Origin}` : ''}`,
  "frame-src 'self' https://challenges.cloudflare.com",
].join('; ');

function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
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
