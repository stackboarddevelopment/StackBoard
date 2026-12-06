import { calculateCanvasPlacementPricing, formatUnitUsdFromCents, formatUsdFromCents } from '../utils/canvas-pricing.util.js';
import type {
  CanvasPixel,
  CanvasPlacementConfirmResponse,
  CanvasPlacementIntentResponse,
  CanvasPlacementPublic,
} from '../types/canvas.types.js';
import { escapeHtml } from '../utils/dom.util.js';
import { getCountryDisplayName } from '../utils/countries.util.js';
import { getStripeAppearance, loadStripeSdk } from '../services/stripe.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from './modal.component.js';
import { postApi, postFormApi } from '../services/api.service.js';
import { showToast } from '../services/toast.service.js';

interface CanvasCheckoutModalParams {
  canvasName: string;
  canvasUuid: string;
  file: File;
  linkUrl: string;
  onSuccess: (pixels: CanvasPixel[], placement?: CanvasPlacementPublic) => void;
  pixels: CanvasPixel[];
  pricePerPixelCents: number;
  rect: { height: number; width: number; x: number; y: number };
  title: string;
}

interface SecretPixelCheckoutModalParams {
  authorName: string;
  canvasName: string;
  canvasUuid: string;
  countryCode: string;
  isAnonymous: boolean;
  maxMessageLength?: number;
  message: string;
  onSuccess: (pixels: CanvasPixel[], placement?: CanvasPlacementPublic) => void;
  pricePerPixelCents: number;
  x: number;
  y: number;
}

async function openCanvasCheckoutModal(params: CanvasCheckoutModalParams): Promise<void> {
  const pricing = calculateCanvasPlacementPricing(params.pixels.length, Number(params.pricePerPixelCents) || 50);
  const unitPriceText = formatUnitUsdFromCents(pricing.effectivePricePerPixelCents).replace(/^\$/, '');
  const subtotalText = formatUsdFromCents(pricing.subtotalCents);
  const discountText = formatUsdFromCents(pricing.discountCents);
  const totalAmountNumberText = formatUsdFromCents(pricing.amountCents).replace(/^\$/, '');
  const cleanTitle = params.title.trim();
  const cleanLinkUrl = params.linkUrl.trim();

  const titleRowHtml = cleanTitle
    ? `
      <div class="component-modal-summary__row" data-ref="canvas-checkout-row-title">
        <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.title_label'))}</span>
        <span class="component-modal-summary__value">${escapeHtml(cleanTitle)}</span>
      </div>
    `
    : '';

  const linkRowHtml = cleanLinkUrl
    ? `
      <div class="component-modal-summary__row" data-ref="canvas-checkout-row-link">
        <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.link_label'))}</span>
        <span class="component-modal-summary__value component-modal-summary__value--url">${escapeHtml(cleanLinkUrl)}</span>
      </div>
    `
    : '';

  const discountRowHtml = pricing.discountPercent > 0
    ? `
      <div class="component-modal-summary__row" data-ref="canvas-checkout-row-subtotal">
        <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.subtotal_label'))}</span>
        <span class="component-modal-summary__value component-modal-summary__value--strike">USD ${escapeHtml(subtotalText)}</span>
      </div>
      <div class="component-modal-summary__row" data-ref="canvas-checkout-row-discount">
        <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.discount_label', { percent: pricing.discountPercent }))}</span>
        <span class="component-modal-summary__value">-USD ${escapeHtml(discountText)}</span>
      </div>
    `
    : '';

  const bodyHtml = `
    <div class="component-modal-summary" data-ref="canvas-checkout-summary">
      <div class="component-modal-summary__row" data-ref="canvas-checkout-row-name">
        <span class="component-modal-summary__label">${escapeHtml(params.canvasName)}</span>
        <span class="component-modal-summary__value">${escapeHtml(i18n.t('canvas.checkout_dimensions', { height: params.rect.height, width: params.rect.width, x: params.rect.x, y: params.rect.y }))}</span>
      </div>
      ${titleRowHtml}
      ${linkRowHtml}
      <div class="component-modal-summary__row" data-ref="canvas-checkout-row-pixels">
        <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.pixels_label'))}</span>
        <span class="component-modal-summary__value">${escapeHtml(i18n.t('canvas.checkout_pixels_summary', { count: pricing.pixelCount, unitPrice: unitPriceText }))}</span>
      </div>
      ${discountRowHtml}
      <div class="component-modal-summary__row component-modal-summary__row--total" data-ref="canvas-checkout-row-total">
        <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.checkout_total_label'))}</span>
        <span class="component-modal-summary__value">USD $${escapeHtml(totalAmountNumberText)}</span>
      </div>
    </div>

    <div class="component-elements-box" data-ref="canvas-stripe-elements-box">
      <div class="component-elements-loading" data-ref="canvas-stripe-loading">
        <span data-ref="canvas-stripe-loading-text">${escapeHtml(i18n.t('canvas.checkout_verifying'))}</span>
      </div>
      <div data-ref="canvas-stripe-mount-point"></div>
    </div>

    <div class="component-badge--secure" data-ref="canvas-stripe-secure-badge">
      <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#verified_user"></use></svg>
      <span>${escapeHtml(i18n.t('checkout.encrypted_badge'))}</span>
    </div>
  `;

  let stripe: any = null;
  let elements: any = null;
  let paymentElement: any = null;
  let mountPoint: HTMLElement | null = null;
  let placementUuid = '';
  let isReady = false;
  let isSubmitting = false;
  let isClosed = false;
  let paymentSucceeded = false;

  const cleanupPaymentElement = () => {
    if (paymentElement) {
      try {
        paymentElement.unmount();
      } catch {}
      try {
        paymentElement.destroy();
      } catch {}
      paymentElement = null;
    }
    elements = null;
    if (mountPoint) {
      mountPoint.innerHTML = '';
    }
  };

  const modal = openModal({
    bodyHtml,
    cancelText: i18n.t('common.cancel'),
    confirmClass: 'component-button--black',
    confirmText: i18n.t('canvas.checkout_confirm_pay', { amount: totalAmountNumberText }),
    description: i18n.t('canvas.checkout_modal_desc'),
    onClose: () => {
      isClosed = true;
      cleanupPaymentElement();
      if (!paymentSucceeded && placementUuid) {
        void postApi(
          `/api/canvases/${encodeURIComponent(params.canvasUuid)}/placements/${encodeURIComponent(placementUuid)}/cancel`,
          {}
        ).catch(() => {});
      }
    },
    onConfirm: async () => {
      if (isSubmitting || !isReady || !stripe || !elements || !placementUuid) {
        return false;
      }

      isSubmitting = true;
      modal.clearError();
      modal.setConfirmLoading(true, i18n.t('canvas.checkout_processing'));

      try {
        const userLang = navigator.language || 'es-ES';
        const detectedCountry = (userLang.includes('-') ? userLang.split('-')[1] : 'US').toUpperCase();
        const fallbackCountry = detectedCountry.length === 2 ? detectedCountry : 'US';

        const { error, paymentIntent } = await stripe.confirmPayment({
          confirmParams: {
            payment_method_data: {
              billing_details: {
                address: {
                  country: fallbackCountry,
                },
              },
            },
            return_url: window.location.href,
          },
          elements,
          redirect: 'if_required',
        });

        if (error) {
          modal.showError(error.message || i18n.t('common.error'));
          isSubmitting = false;
          modal.setConfirmLoading(false);
          return false;
        }

        if (paymentIntent && paymentIntent.status === 'succeeded') {
          const confirmRes = await postApi<CanvasPlacementConfirmResponse>(
            `/api/canvases/${encodeURIComponent(params.canvasUuid)}/placements/confirm`,
            {
              paymentIntentId: paymentIntent.id,
              placementUuid,
            }
          );

          if (!confirmRes.ok) {
            modal.showError(mapCheckoutIntentError(confirmRes.code, confirmRes.error));
            isSubmitting = false;
            modal.setConfirmLoading(false);
            return false;
          }

          paymentSucceeded = true;
          cleanupPaymentElement();
          params.onSuccess(confirmRes.pixels || params.pixels, confirmRes.placement);
          showToast(i18n.t('canvas.purchase_success'), 'success');
          return true;
        }

        if (paymentIntent && paymentIntent.status === 'processing') {
          paymentSucceeded = true;
          cleanupPaymentElement();
          showToast(i18n.t('checkout.payment_processing_wait'), 'info');
          return true;
        }

        modal.showError(i18n.t('common.error'));
        isSubmitting = false;
        modal.setConfirmLoading(false);
        return false;
      } catch (err: any) {
        modal.showError(err?.message || i18n.t('common.error'));
        isSubmitting = false;
        modal.setConfirmLoading(false);
        return false;
      }
    },
    showCancel: true,
    showConfirm: true,
    size: 'md',
    title: i18n.t('canvas.checkout_modal_title'),
  });

  if (modal.confirmBtn) {
    modal.confirmBtn.disabled = true;
  }

  const loadingEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="canvas-stripe-loading"]');
  const loadingTextEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="canvas-stripe-loading-text"]');
  mountPoint = modal.backdrop.querySelector<HTMLElement>('[data-ref="canvas-stripe-mount-point"]');

  const mapCheckoutIntentError = (code?: string, fallback?: string): string => {
    switch (code) {
      case 'PIXELS_RESERVED':
        return i18n.t('canvas.pixels_reserved_error');
      case 'CONTENT_POLICY_VIOLATION':
        return i18n.t('canvas.moderation_rejected_error');
      case 'MODERATION_RATE_LIMITED':
        return i18n.t('canvas.moderation_rate_limit_error');
      case 'MODERATION_COOLDOWN':
        return i18n.t('canvas.moderation_cooldown_error');
      case 'MODERATION_UNAVAILABLE':
        return i18n.t('canvas.moderation_unavailable_error');
      case 'PIXEL_LIMIT_EXCEEDED':
      case 'LIMIT_FIELD_VALUE':
        return i18n.t('canvas.pixel_limit_error', { max: '100,000' });
      case 'CANVAS_CLOSED':
        return i18n.t('canvas.closed_error');
      case 'CANVAS_CLOSED_REFUNDED':
        return i18n.t('canvas.closed_refunded_error');
      default:
        return fallback || i18n.t('common.error');
    }
  };

  try {
    const compactPixels = params.pixels.map((p) => [p.x, p.y, p.color]);
    const formData = new FormData();
    formData.append('logo', params.file);
    formData.append('x', String(params.rect.x));
    formData.append('y', String(params.rect.y));
    formData.append('width', String(params.rect.width));
    formData.append('height', String(params.rect.height));
    formData.append('title', cleanTitle);
    formData.append('linkUrl', cleanLinkUrl);
    formData.append('pixels', JSON.stringify(compactPixels));

    const intentRes = await postFormApi<CanvasPlacementIntentResponse>(
      `/api/canvases/${encodeURIComponent(params.canvasUuid)}/placements/create-intent`,
      formData
    );

    if (isClosed) return;

    if (!intentRes.ok || !intentRes.clientSecret || !intentRes.publishableKey || !intentRes.placementUuid) {
      if (loadingEl) loadingEl.classList.add('is-hidden');
      modal.showError(mapCheckoutIntentError(intentRes.code, intentRes.error));
      return;
    }

    if (loadingTextEl) {
      loadingTextEl.textContent = i18n.t('checkout.loading_gateway');
    }

    placementUuid = intentRes.placementUuid;
    stripe = await loadStripeSdk(intentRes.publishableKey);

    if (isClosed) return;

    elements = stripe.elements({
      appearance: getStripeAppearance(),
      clientSecret: intentRes.clientSecret,
    });

    paymentElement = elements.create('payment', {
      fields: {
        billingDetails: {
          address: { country: 'never' },
        },
      },
      terms: { card: 'never' },
      wallets: {
        applePay: 'never',
        googlePay: 'never',
        link: 'never',
      },
    });

    if (isClosed) {
      cleanupPaymentElement();
      return;
    }

    if (mountPoint) {
      paymentElement.mount(mountPoint);
      paymentElement.on('ready', () => {
        if (isClosed) return;
        isReady = true;
        if (loadingEl) loadingEl.classList.add('is-hidden');
        if (modal.confirmBtn) modal.confirmBtn.disabled = false;
      });
      paymentElement.on('change', (e: any) => {
        if (!modal.confirmBtn || isSubmitting) return;
        if (e.empty) {
          modal.confirmBtn.disabled = true;
        } else if (e.complete && isReady) {
          modal.confirmBtn.disabled = false;
          modal.clearError();
        }
      });
    }
  } catch (err: any) {
    if (isClosed) return;
    if (loadingEl) loadingEl.classList.add('is-hidden');
    modal.showError(err?.message || i18n.t('common.error'));
  }
}

async function openSecretPixelCheckoutModal(params: SecretPixelCheckoutModalParams): Promise<void> {
  const unitCents = Math.max(50, Number(params.pricePerPixelCents) || 100);
  const pricing = calculateCanvasPlacementPricing(1, unitCents);
  const totalAmountNumberText = formatUsdFromCents(pricing.amountCents).replace(/^\$/, '');
  const cleanMessage = params.message.trim();
  const cleanAuthor = params.isAnonymous || !params.authorName.trim()
    ? i18n.t('canvas.secret_anonymous')
    : params.authorName.trim();
  const cleanCountry = getCountryDisplayName(params.countryCode, i18n.getLanguage());

  const bodyHtml = `
    <div class="component-secret-message-box component-secret-message-box--preview" data-ref="secret-checkout-message-preview">${escapeHtml(cleanMessage)}</div>
    <div class="component-modal-summary" data-ref="secret-checkout-summary">
      <div class="component-modal-summary__row" data-ref="secret-checkout-row-name">
        <span class="component-modal-summary__label">${escapeHtml(params.canvasName)}</span>
        <span class="component-modal-summary__value">(${escapeHtml(String(params.x))}, ${escapeHtml(String(params.y))})</span>
      </div>
      <div class="component-modal-summary__row" data-ref="secret-checkout-row-author">
        <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.secret_modal_author'))}</span>
        <span class="component-modal-summary__value">${escapeHtml(cleanAuthor)}</span>
      </div>
      <div class="component-modal-summary__row" data-ref="secret-checkout-row-country">
        <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.secret_modal_country'))}</span>
        <span class="component-modal-summary__value">${escapeHtml(cleanCountry)}</span>
      </div>
      <div class="component-modal-summary__row component-modal-summary__row--total" data-ref="secret-checkout-row-total">
        <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.checkout_total_label'))}</span>
        <span class="component-modal-summary__value">USD $${escapeHtml(totalAmountNumberText)}</span>
      </div>
    </div>

    <div class="component-elements-box" data-ref="canvas-stripe-elements-box">
      <div class="component-elements-loading" data-ref="canvas-stripe-loading">
        <span data-ref="canvas-stripe-loading-text">${escapeHtml(i18n.t('canvas.secret_checkout_verifying'))}</span>
      </div>
      <div data-ref="canvas-stripe-mount-point"></div>
    </div>

    <div class="component-badge--secure" data-ref="canvas-stripe-secure-badge">
      <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#verified_user"></use></svg>
      <span>${escapeHtml(i18n.t('checkout.encrypted_badge'))}</span>
    </div>
  `;

  let stripe: any = null;
  let elements: any = null;
  let paymentElement: any = null;
  let mountPoint: HTMLElement | null = null;
  let placementUuid = '';
  let isReady = false;
  let isSubmitting = false;
  let isClosed = false;
  let paymentSucceeded = false;

  const cleanupPaymentElement = () => {
    if (paymentElement) {
      try {
        paymentElement.unmount();
      } catch {}
      try {
        paymentElement.destroy();
      } catch {}
      paymentElement = null;
    }
    elements = null;
    if (mountPoint) {
      mountPoint.innerHTML = '';
    }
  };

  const mapSecretIntentError = (code?: string, fallback?: string): string => {
    switch (code) {
      case 'PIXEL_ALREADY_OCCUPIED':
        return i18n.t('canvas.secret_pixel_occupied');
      case 'PIXELS_RESERVED':
        return i18n.t('canvas.pixels_reserved_error');
      case 'CONTENT_POLICY_VIOLATION':
        return i18n.t('canvas.moderation_rejected_error');
      case 'MODERATION_RATE_LIMITED':
        return i18n.t('canvas.moderation_rate_limit_error');
      case 'MODERATION_COOLDOWN':
        return i18n.t('canvas.moderation_cooldown_error');
      case 'MODERATION_UNAVAILABLE':
        return i18n.t('canvas.moderation_unavailable_error');
      case 'SECRET_IMAGE_NOT_CONFIGURED':
        return i18n.t('canvas.secret_no_image_error');
      case 'MESSAGE_REQUIRED':
      case 'MESSAGE_TOO_LONG':
        return i18n.t('canvas.secret_message_required', {
          max: (params.maxMessageLength || 500).toLocaleString(),
        });
      case 'CANVAS_CLOSED':
        return i18n.t('canvas.closed_error');
      case 'CANVAS_CLOSED_REFUNDED':
        return i18n.t('canvas.closed_refunded_error');
      default:
        return fallback || i18n.t('common.error');
    }
  };

  const modal = openModal({
    bodyHtml,
    cancelText: i18n.t('common.cancel'),
    confirmClass: 'component-button--black',
    confirmText: i18n.t('canvas.checkout_confirm_pay', { amount: totalAmountNumberText }),
    description: i18n.t('canvas.secret_checkout_desc'),
    onClose: () => {
      isClosed = true;
      cleanupPaymentElement();
      if (!paymentSucceeded && placementUuid) {
        void postApi(
          `/api/canvases/${encodeURIComponent(params.canvasUuid)}/placements/${encodeURIComponent(placementUuid)}/cancel`,
          {}
        ).catch(() => {});
      }
    },
    onConfirm: async () => {
      if (isSubmitting || !isReady || !stripe || !elements || !placementUuid) {
        return false;
      }

      isSubmitting = true;
      modal.clearError();
      modal.setConfirmLoading(true, i18n.t('canvas.checkout_processing'));

      try {
        const userLang = navigator.language || 'es-ES';
        const detectedCountry = (userLang.includes('-') ? userLang.split('-')[1] : 'US').toUpperCase();
        const fallbackCountry = detectedCountry.length === 2 ? detectedCountry : 'US';

        const { error, paymentIntent } = await stripe.confirmPayment({
          confirmParams: {
            payment_method_data: {
              billing_details: {
                address: {
                  country: fallbackCountry,
                },
              },
            },
            return_url: window.location.href,
          },
          elements,
          redirect: 'if_required',
        });

        if (error) {
          modal.showError(error.message || i18n.t('common.error'));
          isSubmitting = false;
          modal.setConfirmLoading(false);
          return false;
        }

        if (paymentIntent && paymentIntent.status === 'succeeded') {
          const confirmRes = await postApi<CanvasPlacementConfirmResponse>(
            `/api/canvases/${encodeURIComponent(params.canvasUuid)}/placements/confirm`,
            {
              paymentIntentId: paymentIntent.id,
              placementUuid,
            }
          );

          if (!confirmRes.ok) {
            modal.showError(mapSecretIntentError(confirmRes.code, confirmRes.error));
            isSubmitting = false;
            modal.setConfirmLoading(false);
            return false;
          }

          paymentSucceeded = true;
          cleanupPaymentElement();
          params.onSuccess(confirmRes.pixels || [], confirmRes.placement);
          showToast(i18n.t('canvas.secret_unlock_success'), 'success');
          return true;
        }

        if (paymentIntent && paymentIntent.status === 'processing') {
          paymentSucceeded = true;
          cleanupPaymentElement();
          showToast(i18n.t('checkout.payment_processing_wait'), 'info');
          return true;
        }

        modal.showError(i18n.t('common.error'));
        isSubmitting = false;
        modal.setConfirmLoading(false);
        return false;
      } catch (err: any) {
        modal.showError(err?.message || i18n.t('common.error'));
        isSubmitting = false;
        modal.setConfirmLoading(false);
        return false;
      }
    },
    showCancel: true,
    showConfirm: true,
    size: 'md',
    title: i18n.t('canvas.secret_checkout_title'),
  });

  if (modal.confirmBtn) {
    modal.confirmBtn.disabled = true;
  }

  const loadingEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="canvas-stripe-loading"]');
  const loadingTextEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="canvas-stripe-loading-text"]');
  mountPoint = modal.backdrop.querySelector<HTMLElement>('[data-ref="canvas-stripe-mount-point"]');

  try {
    const intentRes = await postApi<CanvasPlacementIntentResponse>(
      `/api/canvases/${encodeURIComponent(params.canvasUuid)}/placements/create-secret-intent`,
      {
        authorName: params.authorName.trim(),
        countryCode: params.countryCode || '',
        isAnonymous: params.isAnonymous,
        message: cleanMessage,
        x: params.x,
        y: params.y,
      }
    );

    if (isClosed) return;

    if (!intentRes.ok || !intentRes.clientSecret || !intentRes.publishableKey || !intentRes.placementUuid) {
      if (loadingEl) loadingEl.classList.add('is-hidden');
      modal.showError(mapSecretIntentError(intentRes.code, intentRes.error));
      return;
    }

    if (loadingTextEl) {
      loadingTextEl.textContent = i18n.t('checkout.loading_gateway');
    }

    placementUuid = intentRes.placementUuid;
    stripe = await loadStripeSdk(intentRes.publishableKey);

    if (isClosed) return;

    elements = stripe.elements({
      appearance: getStripeAppearance(),
      clientSecret: intentRes.clientSecret,
    });

    paymentElement = elements.create('payment', {
      fields: {
        billingDetails: {
          address: { country: 'never' },
        },
      },
      terms: { card: 'never' },
      wallets: {
        applePay: 'never',
        googlePay: 'never',
        link: 'never',
      },
    });

    if (isClosed) {
      cleanupPaymentElement();
      return;
    }

    if (mountPoint) {
      paymentElement.mount(mountPoint);
      paymentElement.on('ready', () => {
        if (isClosed) return;
        isReady = true;
        if (loadingEl) loadingEl.classList.add('is-hidden');
        if (modal.confirmBtn) modal.confirmBtn.disabled = false;
      });
      paymentElement.on('change', (e: any) => {
        if (!modal.confirmBtn || isSubmitting) return;
        if (e.empty) {
          modal.confirmBtn.disabled = true;
        } else if (e.complete && isReady) {
          modal.confirmBtn.disabled = false;
          modal.clearError();
        }
      });
    }
  } catch (err: any) {
    if (isClosed) return;
    if (loadingEl) loadingEl.classList.add('is-hidden');
    modal.showError(err?.message || i18n.t('common.error'));
  }
}

export {
  openCanvasCheckoutModal,
  openSecretPixelCheckoutModal
};
