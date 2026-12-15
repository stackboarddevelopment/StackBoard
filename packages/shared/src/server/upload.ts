import multer, { type FileFilterCallback } from 'multer';
import type { NextFunction, Request, Response } from 'express';

type UploadedMemoryFile = Express.Multer.File;
type UploadFilterCallback = FileFilterCallback;

interface MemoryImageUploadField {
  maxCount: number;
  name: string;
}

interface MemoryImageUploadOptions {
  allowedMimeTypes?: string[];
  fieldName?: string;
  fields?: MemoryImageUploadField[];
  invalidFormatMessage?: string;
  invalidUploadMessage?: string;
  maxSizeBytes: number;
  maxSizeMessage?: string;
}

const DEFAULT_ALLOWED_IMAGE_MIMES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
];

function createMemoryImageUpload(options: MemoryImageUploadOptions) {
  const allowed = options.allowedMimeTypes || DEFAULT_ALLOWED_IMAGE_MIMES;
  const formatMsg = options.invalidFormatMessage || 'Unsupported image format.';
  const fieldName = options.fieldName || 'image';
  const maxMb = Math.max(1, Math.round(options.maxSizeBytes / (1024 * 1024)));
  const sizeMsg = options.maxSizeMessage || `Image size exceeds the allowed ${maxMb}MB limit.`;
  const invalidMsg = options.invalidUploadMessage || 'Invalid image file upload.';

  const uploader = multer({
    fileFilter: (_req, file, cb) => {
      if (allowed.includes(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error(formatMsg));
      }
    },
    limits: {
      fileSize: options.maxSizeBytes,
    },
    storage: multer.memoryStorage(),
  });

  const middleware =
    options.fields && options.fields.length > 0
      ? uploader.fields(options.fields)
      : uploader.single(fieldName);

  return function handleImageUpload(req: Request, res: Response, next: NextFunction): void {
    middleware(req, res, (err: unknown) => {
      if (err) {
        const errObj = err as { code?: string; message?: string };
        if (errObj.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            code: 'LIMIT_FILE_SIZE',
            error: sizeMsg,
            message: sizeMsg,
            ok: false,
            success: false,
          });
          return;
        }
        res.status(400).json({
          code: errObj.code || 'INVALID_FILE_UPLOAD',
          error: errObj.message || invalidMsg,
          message: errObj.message || invalidMsg,
          ok: false,
          success: false,
        });
        return;
      }
      next();
    });
  };
}

export {
  createMemoryImageUpload
};

export type {
  MemoryImageUploadField,
  MemoryImageUploadOptions,
  UploadFilterCallback,
  UploadedMemoryFile
};
