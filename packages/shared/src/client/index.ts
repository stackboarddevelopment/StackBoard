import {
  type MountedStripePaymentHandle,
  type StripePaymentElementMountOptions,
  confirmStripePaymentElement,
  extractRedirectPaymentIntentId,
  getCountryCodeFromNavigator,
  mountStripePaymentElement,
} from './checkout.js';
import {
  ImageLoadError,
  type ImageLoadErrorCode,
  loadImageFromFile,
} from './media.js';
import { clamp, rectsOverlap } from './geometry.js';
import { decodeBase64Bytes, encodeUint8ToBase64 } from './encoding.js';
import {
  hexToRgb,
  hsvToHex,
  hsvToRgb,
  normalizeHexColor,
  rgbToHex,
  rgbToHsv,
} from './color.js';

export {
  ImageLoadError,
  clamp,
  confirmStripePaymentElement,
  decodeBase64Bytes,
  encodeUint8ToBase64,
  extractRedirectPaymentIntentId,
  getCountryCodeFromNavigator,
  hexToRgb,
  hsvToHex,
  hsvToRgb,
  loadImageFromFile,
  mountStripePaymentElement,
  normalizeHexColor,
  rectsOverlap,
  rgbToHex,
  rgbToHsv
};

export type {
  ImageLoadErrorCode,
  MountedStripePaymentHandle,
  StripePaymentElementMountOptions
};
