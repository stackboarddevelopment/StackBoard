import {
  AVATAR_GRADIENT_PALETTES,
  type AvatarUserLike,
  generateAvatarSvg,
  getAvatarDataUri,
  getUserAvatarUrl,
} from '../avatar.js';
import {
  type MonitoredPoolOptions,
  createMonitoredPool,
  parseDbPoolLimit,
  pingPool,
  silentPingPool,
} from './database.js';
import {
  type AsyncRequestHandler,
  type SendErrorOptions,
  asyncHandler,
  createCsrfMiddleware,
  createTurnstileMiddleware,
  escapeHtml,
  escapeXml,
  sendError,
  sendSuccess,
  verifyTurnstileToken,
} from './http.js';
import { type ClientIpOptions, getClientIp } from './ip.js';
import {
  type LogChannel,
  type LogLevel,
  LoggerService,
  closeLogger,
  logger,
  sanitizeLogUrl,
  sanitizeObject,
} from './logger.js';
import { type SharedRateLimitOptions, createSharedRateLimiter } from './rate-limit.js';
import { acquireDistributedLock, releaseDistributedLock } from './redis-lock.js';
import { getSharedStripeClient } from './stripe.js';
import { type MemoryImageUploadOptions, type UploadFilterCallback, type UploadedMemoryFile, createMemoryImageUpload } from './upload.js';

export {
  AVATAR_GRADIENT_PALETTES,
  LoggerService,
  acquireDistributedLock,
  asyncHandler,
  closeLogger,
  createCsrfMiddleware,
  createMemoryImageUpload,
  createMonitoredPool,
  createSharedRateLimiter,
  createTurnstileMiddleware,
  escapeHtml,
  escapeXml,
  generateAvatarSvg,
  getAvatarDataUri,
  getClientIp,
  getSharedStripeClient,
  getUserAvatarUrl,
  logger,
  parseDbPoolLimit,
  pingPool,
  releaseDistributedLock,
  sanitizeLogUrl,
  sanitizeObject,
  sendError,
  sendSuccess,
  silentPingPool,
  verifyTurnstileToken
};

export type {
  AsyncRequestHandler,
  AvatarUserLike,
  ClientIpOptions,
  LogChannel,
  LogLevel,
  MemoryImageUploadOptions,
  MonitoredPoolOptions,
  SendErrorOptions,
  SharedRateLimitOptions,
  UploadFilterCallback,
  UploadedMemoryFile
};
