import {
  DEFAULT_FALLBACK_IMAGES,
  type ImageFallbackKind,
  type ImageLoaderConfig,
  type ManagedImageOptions,
  type ManagedImageState,
  attachImageLoader,
  createManagedImage,
  getFallbackImageUrl,
  hydrateManagedImages,
  initImageLoader,
  setManagedImageSrc,
} from '@boardstack/shared/client';

export {
  DEFAULT_FALLBACK_IMAGES,
  attachImageLoader,
  createManagedImage,
  getFallbackImageUrl,
  hydrateManagedImages,
  initImageLoader,
  setManagedImageSrc
};

export type {
  ImageFallbackKind,
  ImageLoaderConfig,
  ManagedImageOptions,
  ManagedImageState
};
