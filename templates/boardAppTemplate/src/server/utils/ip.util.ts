import { config } from '../config/env.config.js';
import { getClientIp as getSharedClientIp } from '@boardstack/shared/server';
import type { Request } from 'express';

function getClientIp(req: Request): string {
  return getSharedClientIp(req, { trustCloudflare: config.trustCloudflare });
}

export {
  getClientIp
};
