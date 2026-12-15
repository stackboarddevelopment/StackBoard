import {
  AVATAR_GRADIENT_PALETTES,
  type AvatarUserLike,
  generateAvatarSvg,
  getAvatarDataUri,
  getUserAvatarUrl,
} from '../avatar.js';
import {
  type MountedStripePaymentHandle,
  type StripePaymentElementMountOptions,
  confirmStripePaymentElement,
  extractRedirectPaymentIntentId,
  getCountryCodeFromNavigator,
  mountStripePaymentElement,
} from './checkout.js';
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
} from './image-loader.js';

export {
  AVATAR_GRADIENT_PALETTES,
  DEFAULT_FALLBACK_IMAGES,
  attachImageLoader,
  confirmStripePaymentElement,
  createManagedImage,
  extractRedirectPaymentIntentId,
  generateAvatarSvg,
  getAvatarDataUri,
  getCountryCodeFromNavigator,
  getFallbackImageUrl,
  getUserAvatarUrl,
  hydrateManagedImages,
  initImageLoader,
  mountStripePaymentElement,
  setManagedImageSrc
};

export type {
  AvatarUserLike,
  ImageFallbackKind,
  ImageLoaderConfig,
  ManagedImageOptions,
  ManagedImageState,
  MountedStripePaymentHandle,
  StripePaymentElementMountOptions
};
