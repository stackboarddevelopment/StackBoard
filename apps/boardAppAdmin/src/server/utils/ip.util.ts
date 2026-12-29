import type { Request } from 'express';

function getClientIp(req: Request): string {
  if (process.env.TRUST_CLOUDFLARE === 'true') {
    const cfConnectingIp = req.headers['cf-connecting-ip'];
    if (typeof cfConnectingIp === 'string' && cfConnectingIp.trim().length > 0) {
      return cfConnectingIp.trim();
    }
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

export {
  getClientIp
};
