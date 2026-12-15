import type { Request } from 'express';

interface ClientIpOptions {
  trustCloudflare?: boolean;
}

function getClientIp(req: Request, options?: ClientIpOptions): string {
  const trustCf = options?.trustCloudflare ?? process.env.TRUST_CLOUDFLARE === 'true';
  if (trustCf) {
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

export type {
  ClientIpOptions
};
