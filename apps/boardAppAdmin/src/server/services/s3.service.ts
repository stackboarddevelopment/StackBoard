import { config } from '../config/env.config.js';
import {
  CreateBucketCommand,
  DeleteBucketPolicyCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import type { FileCategory, SanitizedFile } from '../utils/sanitizer.util.js';
import { logger } from '../utils/logger.js';
import { s3Client } from '../config/s3.config.js';
import { sanitizeUploadedFile } from '../utils/sanitizer.util.js';

interface UploadS3Params {
  body: Buffer | Uint8Array | string;
  cacheControl?: string;
  contentType: string;
  key: string;
}

interface UploadS3Result {
  bucket: string;
  key: string;
  url: string;
}

interface SanitizeAndUploadParams {
  allowedCategories?: FileCategory[];
  allowedMimeTypes?: string[];
  body: Buffer;
  cacheControl?: string;
  folder?: string;
  maxSizeBytes?: number;
  minSizeBytes?: number;
  originalName: string;
  prefix?: string;
}

interface SanitizeAndUploadResult extends UploadS3Result {
  sanitized: SanitizedFile;
}

function cleanS3Key(keyOrUrl: string): string {
  const bucket = config.awsS3.bucket;
  let key = keyOrUrl.trim();

  if (key.startsWith('http://') || key.startsWith('https://')) {
    try {
      const urlObj = new URL(key);
      const publicBase = config.awsS3.publicUrl ? new URL(config.awsS3.publicUrl) : null;
      const endpoint = config.awsS3.endpoint ? new URL(config.awsS3.endpoint) : null;
      const isKnownHost =
        (publicBase && urlObj.host === publicBase.host) ||
        (endpoint && urlObj.host === endpoint.host) ||
        urlObj.host.endsWith('.amazonaws.com');
      if (!isKnownHost) {
        return '';
      }
      key = urlObj.pathname;
    } catch {
      return '';
    }
  }

  if (key.startsWith(`/${bucket}/`)) {
    key = key.substring(bucket.length + 2);
  } else if (key.startsWith(`${bucket}/`)) {
    key = key.substring(bucket.length + 1);
  }

  key = key.replace(/^\/+/, '').replace(/\.\.+/g, '');

  return key;
}

function getS3PublicUrl(keyOrUrl: string): string {
  const key = cleanS3Key(keyOrUrl);
  const base = config.awsS3.publicUrl.replace(/\/+$/, '');
  return `${base}/${key}`;
}

async function ensureBucketExists(bucketName: string, label: string): Promise<void> {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await s3Client.send(new HeadBucketCommand({ Bucket: bucketName }));
      logger.system.info(`${label} "${bucketName}" is ready.`);
      return;
    } catch {
      try {
        if (attempt === 1) {
          logger.system.info(`${label} "${bucketName}" not found. Creating it...`);
        }
        await s3Client.send(new CreateBucketCommand({ Bucket: bucketName }));
        logger.system.info(`${label} "${bucketName}" created successfully.`);
        return;
      } catch (createErr: any) {
        const errName = createErr?.name || createErr?.Code || '';
        const statusCode = createErr?.$metadata?.httpStatusCode;
        if (errName === 'BucketAlreadyOwnedByYou' || errName === 'BucketAlreadyExists' || statusCode === 409) {
          logger.system.info(`${label} "${bucketName}" is ready.`);
          return;
        }
        if (attempt === maxAttempts) {
          throw createErr;
        }
        await new Promise((resolve) => setTimeout(resolve, 300 * Math.pow(2, attempt - 1)));
      }
    }
  }
}

async function initS3Bucket(): Promise<boolean> {
  const bucketName = config.awsS3.bucket;
  try {
    await ensureBucketExists(bucketName, 'AWS S3 bucket');

    try {
      const publicPolicy = {
        Statement: [
          {
            Action: ['s3:GetObject'],
            Effect: 'Allow',
            Principal: '*',
            Resource: [
              `arn:aws:s3:::${bucketName}/avatars/*`,
              `arn:aws:s3:::${bucketName}/canvases/*`,
            ],
            Sid: 'PublicReadGetObject',
          },
        ],
        Version: '2012-10-17',
      };

      await s3Client.send(
        new PutBucketPolicyCommand({
          Bucket: bucketName,
          Policy: JSON.stringify(publicPolicy),
        })
      );
      logger.system.info(`AWS S3 bucket "${bucketName}" public read policy applied.`);
    } catch (policyErr) {
      logger.system.warn(`Could not set AWS S3 public bucket policy:`, policyErr);
    }

    return true;
  } catch (error) {
    logger.system.error(`Failed to initialize AWS S3 bucket "${bucketName}":`, error);
    return false;
  }
}

async function uploadToS3(params: UploadS3Params): Promise<UploadS3Result> {
  const key = cleanS3Key(params.key);
  const bucket = config.awsS3.bucket;

  await s3Client.send(
    new PutObjectCommand({
      Body: params.body,
      Bucket: bucket,
      CacheControl: params.cacheControl || 'public, max-age=31536000, immutable',
      ContentDisposition: params.contentType === 'image/svg+xml' ? 'attachment' : undefined,
      ContentType: params.contentType,
      Key: key,
    })
  );

  const url = getS3PublicUrl(key);
  if (key.startsWith('secret-canvases/')) {
    logger.app.info(`File uploaded to AWS S3: ${key}`);
  } else {
    logger.app.info(`File uploaded to AWS S3: ${key} -> ${url}`);
  }

  return {
    bucket,
    key,
    url,
  };
}

async function sanitizeAndUploadToS3(params: SanitizeAndUploadParams): Promise<SanitizeAndUploadResult> {
  const sanitized = sanitizeUploadedFile(
    params.body,
    {
      allowedCategories: params.allowedCategories,
      allowedMimeTypes: params.allowedMimeTypes,
      maxSizeBytes: params.maxSizeBytes,
      minSizeBytes: params.minSizeBytes,
      originalName: params.originalName,
    },
    params.prefix
  );

  const folder = params.folder ? params.folder.replace(/^\/+|\/+$/g, '') : '';
  const key = folder ? `${folder}/${sanitized.safeFilename}` : sanitized.safeFilename;

  const uploadResult = await uploadToS3({
    body: sanitized.buffer,
    cacheControl: params.cacheControl,
    contentType: sanitized.detectedMimeType,
    key,
  });

  return {
    ...uploadResult,
    sanitized,
  };
}

async function deleteFromS3(keyOrUrl: string): Promise<boolean> {
  const key = cleanS3Key(keyOrUrl);
  if (!key) return false;

  try {
    await s3Client.send(
      new DeleteObjectCommand({
        Bucket: config.awsS3.bucket,
        Key: key,
      })
    );
    logger.app.info(`File deleted from AWS S3: ${key}`);
    return true;
  } catch (error) {
    logger.app.error(`Failed to delete file from AWS S3 (${key}):`, error);
    return false;
  }
}

async function getS3Object(keyOrUrl: string) {
  const key = cleanS3Key(keyOrUrl);
  return await s3Client.send(
    new GetObjectCommand({
      Bucket: config.awsS3.bucket,
      Key: key,
    })
  );
}

async function initPrivateBackupsBucket(): Promise<boolean> {
  const bucketName = config.awsS3.backupsBucket;
  if (!bucketName) {
    logger.system.warn('AWS_S3_BACKUPS_BUCKET is not configured.');
    return false;
  }

  try {
    await ensureBucketExists(bucketName, 'AWS S3 private backups bucket');

    if (bucketName !== config.awsS3.bucket) {
      try {
        await s3Client.send(new DeleteBucketPolicyCommand({ Bucket: bucketName }));
      } catch {}
    }

    return true;
  } catch (error) {
    logger.system.error(`Failed to initialize AWS S3 private backups bucket "${bucketName}":`, error);
    return false;
  }
}

async function uploadPrivateBackupToS3(params: {
  body: Buffer;
  contentType: string;
  key: string;
  metadata?: Record<string, string>;
}): Promise<{ bucket: string; key: string }> {
  const bucket = config.awsS3.backupsBucket;
  if (!bucket) {
    throw new Error('AWS_S3_BACKUPS_BUCKET is not configured.');
  }

  const key = params.key.trim().replace(/^\/+/, '').replace(/\.{2,}/g, '');
  if (!key) {
    throw new Error('Invalid S3 backup object key.');
  }

  await s3Client.send(
    new PutObjectCommand({
      Body: params.body,
      Bucket: bucket,
      CacheControl: 'no-store',
      ContentType: params.contentType,
      Key: key,
      Metadata: params.metadata,
    })
  );

  logger.system.info(`Encrypted backup uploaded to private AWS S3 bucket "${bucket}": ${key}`);

  return {
    bucket,
    key,
  };
}

async function getPrivateBackupBufferFromS3(key: string, bucketOverride?: string): Promise<Buffer> {
  const bucket = (bucketOverride || config.awsS3.backupsBucket || '').trim();
  if (!bucket) {
    throw new Error('AWS_S3_BACKUPS_BUCKET is not configured.');
  }

  const cleanKey = key.trim().replace(/^\/+/, '').replace(/\.{2,}/g, '');
  const response = await s3Client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: cleanKey,
    })
  );

  if (!response.Body) {
    throw new Error('Backup object body is empty in S3.');
  }

  const chunks: Buffer[] = [];
  for await (const chunk of response.Body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
  }

  return Buffer.concat(chunks);
}

async function deletePrivateBackupFromS3(key: string, bucketOverride?: string): Promise<boolean> {
  const bucket = (bucketOverride || config.awsS3.backupsBucket || '').trim();
  const cleanKey = key.trim().replace(/^\/+/, '').replace(/\.{2,}/g, '');
  if (!bucket || !cleanKey) {
    return false;
  }

  try {
    await s3Client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: cleanKey,
      })
    );
    logger.system.info(`Deleted backup from private AWS S3 bucket "${bucket}": ${cleanKey}`);
    return true;
  } catch (error) {
    logger.system.error(`Failed to delete backup from AWS S3 (${cleanKey}):`, error);
    return false;
  }
}

export {
  cleanS3Key,
  deleteFromS3,
  deletePrivateBackupFromS3,
  getPrivateBackupBufferFromS3,
  getS3Object,
  getS3PublicUrl,
  initPrivateBackupsBucket,
  initS3Bucket,
  sanitizeAndUploadToS3,
  uploadPrivateBackupToS3,
  uploadToS3
};

export type {
  SanitizeAndUploadParams,
  SanitizeAndUploadResult,
  UploadS3Params,
  UploadS3Result
};
