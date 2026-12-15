import { config } from '../config/env.config.js';
import { verifyTurnstileToken as verifySharedTurnstileToken } from '@boardstack/shared/server';

async function verifyTurnstileToken(
  token: string,
  remoteIp?: string
): Promise<{ error?: string; success: boolean }> {
  return verifySharedTurnstileToken(token, {
    appUrl: config.appUrl,
    enabled: config.turnstile.enabled,
    remoteIp,
    secretKey: config.turnstile.secretKey,
  });
}

export {
  verifyTurnstileToken
};
