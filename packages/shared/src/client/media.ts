type ImageLoadErrorCode = 'INVALID_DIMENSIONS' | 'DECODE_FAILED';

class ImageLoadError extends Error {
  public readonly code: ImageLoadErrorCode;

  constructor(code: ImageLoadErrorCode) {
    super(code);
    this.code = code;
  }
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        reject(new ImageLoadError('INVALID_DIMENSIONS'));
        return;
      }
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new ImageLoadError('DECODE_FAILED'));
    };
    img.src = objectUrl;
  });
}

export {
  ImageLoadError,
  loadImageFromFile
};

export type {
  ImageLoadErrorCode
};
