import type { Request } from 'express';

function getClientIp(req: Request): string {
  const isTrustedProxy = Boolean(process.env.TRUST_PROXY === 'true' || req.app?.get('trust proxy'));
  if (isTrustedProxy) {
    const cfConnectingIp = req.headers['cf-connecting-ip'];
    if (typeof cfConnectingIp === 'string' && cfConnectingIp.trim().length > 0) {
      return cfConnectingIp.trim();
    }
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim().length > 0) {
      return realIp.trim();
    }
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
      return forwarded.split(',')[0].trim();
    }
    if (Array.isArray(forwarded) && forwarded.length > 0) {
      return forwarded[0].trim();
    }
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

export {
  getClientIp
};
