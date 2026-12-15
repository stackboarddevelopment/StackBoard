import {
  type MountedStripePaymentHandle,
  type StripePaymentElementMountOptions,
  confirmStripePaymentElement,
  extractRedirectPaymentIntentId,
  getCountryCodeFromNavigator,
  mountStripePaymentElement,
} from './checkout.js';

export {
  confirmStripePaymentElement,
  extractRedirectPaymentIntentId,
  getCountryCodeFromNavigator,
  mountStripePaymentElement
};

export type {
  MountedStripePaymentHandle,
  StripePaymentElementMountOptions
};
