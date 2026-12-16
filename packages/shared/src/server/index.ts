import {
  AVATAR_GRADIENT_PALETTES,
  type AvatarUserLike,
  generateAvatarSvg,
  getAvatarDataUri,
  getUserAvatarUrl,
} from '../avatar.js';
import {
  type BuiltCanvasSnapshotArtifacts,
  type CanvasSnapshotCanvasMeta,
  type CanvasSnapshotHeaderLine,
  type CanvasSnapshotPixelInput,
  type CanvasSnapshotPixelTuple,
  type CanvasSnapshotTriggerType,
  SNAPSHOT_PREVIEW_MAX_DIMENSION,
  buildCanvasSnapshotArtifacts,
} from './canvas-snapshots.js';
import {
  CANVAS_SIZE_PRESETS,
  CANVAS_TEMPLATE_CATALOG,
  type CanvasSizePreset,
  type CanvasTemplateItem,
  findCanvasSizePreset,
  findCanvasTemplate,
  getCanvasTemplatePixelColor,
  getCanvasTemplatesRootDir,
  isValidCanvasTemplateForSize,
  listCanvasTemplatesBySize,
  resolveCanvasTemplateFilePath,
} from './canvas-templates.js';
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
  CANVAS_SIZE_PRESETS,
  CANVAS_TEMPLATE_CATALOG,
  LoggerService,
  SNAPSHOT_PREVIEW_MAX_DIMENSION,
  acquireDistributedLock,
  asyncHandler,
  buildCanvasSnapshotArtifacts,
  closeLogger,
  createCsrfMiddleware,
  createMemoryImageUpload,
  createMonitoredPool,
  createSharedRateLimiter,
  createTurnstileMiddleware,
  escapeHtml,
  escapeXml,
  findCanvasSizePreset,
  findCanvasTemplate,
  generateAvatarSvg,
  getAvatarDataUri,
  getCanvasTemplatePixelColor,
  getCanvasTemplatesRootDir,
  getClientIp,
  getSharedStripeClient,
  getUserAvatarUrl,
  isValidCanvasTemplateForSize,
  listCanvasTemplatesBySize,
  logger,
  parseDbPoolLimit,
  pingPool,
  releaseDistributedLock,
  resolveCanvasTemplateFilePath,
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
  BuiltCanvasSnapshotArtifacts,
  CanvasSizePreset,
  CanvasSnapshotCanvasMeta,
  CanvasSnapshotHeaderLine,
  CanvasSnapshotPixelInput,
  CanvasSnapshotPixelTuple,
  CanvasSnapshotTriggerType,
  CanvasTemplateItem,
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
