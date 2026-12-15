import { config } from '../config/env.config.js';
import { createSharedRateLimiter } from '@boardstack/shared/server';
import { getClientIp } from '../utils/ip.util.js';
import { getCurrentUser } from './auth.middleware.js';
import { getRedisClient } from '../config/redis.config.js';
import type { Request } from 'express';

interface RateLimitOptions {
  keyGenerator?: (req: Request) => string;
  keyPrefix: string;
  maxRequests: number;
  message?: string;
  windowSeconds: number;
}

function createRateLimiter(options: RateLimitOptions) {
  return createSharedRateLimiter({
    appCode: config.appCode || 'template',
    getRedisClient: () => getRedisClient() as any,
    keyGenerator: options.keyGenerator,
    keyPrefix: options.keyPrefix.replace(/^rl:/, ''),
    maxRequests: options.maxRequests,
    message: options.message,
    trustCloudflare: config.trustCloudflare,
    windowSeconds: options.windowSeconds,
  });
}

const getUserOrIpKey = (req: Request): string => {
  const user = getCurrentUser(req);
  return user ? `user:${user.id}` : getClientIp(req);
};

const authLoginRateLimiter = createRateLimiter({
  keyPrefix: 'auth:login',
  maxRequests: 5,
  message: 'Too many failed login attempts. For security, please wait 15 minutes before trying again.',
  windowSeconds: 900,
});

const authRegisterStage1RateLimiter = createRateLimiter({
  keyPrefix: 'auth:reg-stage1',
  maxRequests: 10,
  message: 'Too many registration attempts. Please wait 15 minutes.',
  windowSeconds: 900,
});

const authRegisterSendCodeRateLimiter = createRateLimiter({
  keyPrefix: 'auth:send-code',
  maxRequests: 5,
  message: 'Verification code request limit reached. Please wait 15 minutes.',
  windowSeconds: 900,
});

const authRegisterVerifyRateLimiter = createRateLimiter({
  keyPrefix: 'auth:verify-code',
  maxRequests: 5,
  message: 'Too many incorrect verification attempts. Please wait 10 minutes.',
  windowSeconds: 600,
});

const authResendCodeRateLimiter = createRateLimiter({
  keyPrefix: 'auth:resend-code',
  maxRequests: 3,
  message: 'Resend code limit reached. Please wait 10 minutes.',
  windowSeconds: 600,
});

const authForgotPasswordRateLimiter = createRateLimiter({
  keyPrefix: 'auth:forgot-pwd',
  maxRequests: 4,
  message: 'Too many password reset requests. Please wait 15 minutes.',
  windowSeconds: 900,
});

const authResetPasswordRateLimiter = createRateLimiter({
  keyPrefix: 'auth:reset-pwd',
  maxRequests: 5,
  message: 'Too many password reset attempts. Please wait 15 minutes.',
  windowSeconds: 900,
});

const generalAuthRateLimiter = createRateLimiter({
  keyPrefix: 'auth:general',
  maxRequests: 60,
  windowSeconds: 60,
});

const settingsPreferencesRateLimiter = createRateLimiter({
  keyGenerator: getUserOrIpKey,
  keyPrefix: 'settings:prefs',
  maxRequests: 30,
  message: 'Too many preference updates. Please slow down and try again shortly.',
  windowSeconds: 60,
});

const settingsAvatarRateLimiter = createRateLimiter({
  keyGenerator: getUserOrIpKey,
  keyPrefix: 'settings:avatar',
  maxRequests: 10,
  message: 'Too many avatar upload attempts. Please wait 10 minutes before uploading again.',
  windowSeconds: 600,
});

const settingsPasswordVerifyRateLimiter = createRateLimiter({
  keyGenerator: getUserOrIpKey,
  keyPrefix: 'settings:pwd-verify',
  maxRequests: 5,
  message: 'Too many password verification attempts. For security, please wait 15 minutes.',
  windowSeconds: 900,
});

const settingsSecurityRateLimiter = createRateLimiter({
  keyGenerator: getUserOrIpKey,
  keyPrefix: 'settings:security',
  maxRequests: 10,
  message: 'Too many security action attempts. Please wait 10 minutes before trying again.',
  windowSeconds: 600,
});

const settingsGeneralRateLimiter = createRateLimiter({
  keyGenerator: getUserOrIpKey,
  keyPrefix: 'settings:general',
  maxRequests: 40,
  message: 'Too many settings requests. Please wait a moment before trying again.',
  windowSeconds: 60,
});

const subscriptionRateLimiter = createRateLimiter({
  keyGenerator: getUserOrIpKey,
  keyPrefix: 'sub:actions',
  maxRequests: 10,
  message: 'Too many subscription requests. Please wait a few minutes before trying again.',
  windowSeconds: 600,
});

const subscriptionReadRateLimiter = createRateLimiter({
  keyGenerator: getUserOrIpKey,
  keyPrefix: 'sub:read',
  maxRequests: 30,
  message: 'Too many subscription requests. Please wait a moment before trying again.',
  windowSeconds: 60,
});

export {
  authForgotPasswordRateLimiter,
  authLoginRateLimiter,
  authRegisterSendCodeRateLimiter,
  authRegisterStage1RateLimiter,
  authRegisterVerifyRateLimiter,
  authResendCodeRateLimiter,
  authResetPasswordRateLimiter,
  createRateLimiter,
  generalAuthRateLimiter,
  settingsAvatarRateLimiter,
  settingsGeneralRateLimiter,
  settingsPasswordVerifyRateLimiter,
  settingsPreferencesRateLimiter,
  settingsSecurityRateLimiter,
  subscriptionRateLimiter,
  subscriptionReadRateLimiter
};
