import { acquireDistributedLock, releaseDistributedLock } from './redis-lock.js';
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
import { type MemoryImageUploadOptions, type UploadFilterCallback, type UploadedMemoryFile, createMemoryImageUpload } from './upload.js';
import {
  type MonitoredPoolOptions,
  createMonitoredPool,
  parseDbPoolLimit,
  pingPool,
  silentPingPool,
} from './database.js';
import { type SharedRateLimitOptions, createSharedRateLimiter } from './rate-limit.js';
import { getSharedStripeClient } from './stripe.js';

export {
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
  getClientIp,
  getSharedStripeClient,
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
