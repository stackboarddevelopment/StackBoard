import {
  confirmStripePaymentElement,
  extractRedirectPaymentIntentId,
  mountStripePaymentElement,
  type MountedStripePaymentHandle,
} from '@boardstack/shared/client';
import { ANONYMOUS_COUNTRY_CODE, COUNTRIES, getCountryName } from '../utils/countries.util.js';
import { currentUser, getApi, postApi } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup, setupDropdown } from '../utils/dom.util.js';
import { getStripeAppearance, loadStripeSdk } from '../services/stripe.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface ActiveCanvasPayload {
  completed_at: string | null;
  created_at: string;
  height: number;
  id: number;
  is_active: boolean;
  is_completed: boolean;
  latest_snapshot_uuid: string | null;
  name: string;
  pixel_price_cents: number;
  template_image: string | null;
  updated_at: string;
  uuid: string;
  width: number;
}

interface PaintedPixelPayload {
  author_name: string | null;
  canvas_id: number;
  color: string;
  country: string;
  created_at: string;
  id: number;
  is_anonymous: boolean;
  message: string;
  title: string;
  x: number;
  y: number;
}

interface ActiveCanvasApiResponse {
  canvas?: ActiveCanvasPayload | null;
  error?: string;
  ok?: boolean;
  pixels?: PaintedPixelPayload[];
  publishableKey?: string;
  wsUrl?: string;
}

interface PaymentIntentApiResponse {
  canvasId?: number;
  clientSecret?: string;
  currency?: string;
  error?: string;
  ok?: boolean;
  paymentIntentId?: string;
  priceCents?: number;
  publishableKey?: string;
  x?: number;
  y?: number;
}

interface ConfirmPixelApiResponse {
  error?: string;
  ok?: boolean;
  pixel?: PaintedPixelPayload;
}

interface WsCanvasEvent {
  action?: string;
  activeCanvas?: ActiveCanvasPayload | null;
  canvasId?: number;
  event?: string;
  pixel?: PaintedPixelPayload;
}

const GRID_MIN_SCALE = 6;
const MAX_MESSAGE_LENGTH = 500;
const MAX_ZOOM_SCALE = 64;
const RANDOM_FOCUS_MIN_SCALE = 18;

function pixelKey(x: number, y: number): string {
  return `${x},${y}`;
}

function formatUsdPrice(cents: number): string {
  return `$${(Number(cents || 100) / 100).toFixed(2)}`;
}

function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

async function createHomeView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container';
  container.setAttribute('data-ref', 'home-layout');

  container.innerHTML = `
    <div class="component-stage" data-ref="pixel-stage">
      <canvas class="component-stage__canvas" data-ref="stage-canvas"></canvas>

      <div class="component-stage__hud-top" data-ref="stage-hud-top">
        <div class="component-stage__hud-left" data-ref="stage-hud-left">
          <div class="component-badge component-badge--sm component-badge--dark-glass is-hidden" data-ref="canvas-info-pill">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#grid_view"></use></svg>
            <span data-ref="canvas-name"></span>
          </div>
          <div class="component-badge component-badge--sm component-badge--dark-glass is-hidden" data-ref="canvas-completed-pill">
            <span data-ref="canvas-completed-label">${escapeHtml(i18n.t('canvas.completed_readonly_badge'))}</span>
          </div>
          <button type="button" class="component-button component-button--h28 component-button--dark-glass is-hidden" data-ref="btn-open-latest-snapshot">
            <span data-ref="btn-open-latest-snapshot-label">${escapeHtml(i18n.t('canvas.view_snapshot'))}</span>
          </button>
        </div>

        <div class="component-stage__hud-right is-hidden" data-ref="stage-hud-right">
          <div class="component-badge component-badge--sm component-badge--dark-glass" data-ref="coords-pill">
            <span data-ref="hover-coords"></span>
          </div>
          <div class="component-stage__controls" data-ref="stage-controls">
            <button type="button" class="component-button component-button--h28 component-button--icon-only component-button--dark-glass" data-ref="btn-random-secret" data-tooltip="${escapeHtml(i18n.t('canvas.random_secret'))}" aria-label="${escapeHtml(i18n.t('canvas.random_secret'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#auto_awesome"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h28 component-button--icon-only component-button--dark-glass" data-ref="btn-zoom-out" data-tooltip="${escapeHtml(i18n.t('canvas.zoom_out'))}" aria-label="${escapeHtml(i18n.t('canvas.zoom_out'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#remove"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h28 component-button--icon-only component-button--dark-glass" data-ref="btn-zoom-in" data-tooltip="${escapeHtml(i18n.t('canvas.zoom_in'))}" aria-label="${escapeHtml(i18n.t('canvas.zoom_in'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h28 component-button--icon-only component-button--dark-glass" data-ref="btn-reset-view" data-tooltip="${escapeHtml(i18n.t('canvas.reset_view'))}" aria-label="${escapeHtml(i18n.t('canvas.reset_view'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#center_focus_strong"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-stage__hud-bottom is-hidden" data-ref="stage-hud-bottom">
        <button type="button" class="component-button component-button--h40 component-button--icon-only component-button--round component-button--black component-button--soft-disabled" data-ref="btn-add-secret" data-tooltip="${escapeHtml(i18n.t('canvas.select_pixel_tooltip'))}" data-tooltip-placement="left" aria-label="${escapeHtml(i18n.t('canvas.select_pixel_tooltip'))}" aria-disabled="true">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
        </button>
      </div>

      <div class="component-stage__tooltip is-hidden" data-ref="pixel-hover-tooltip">
        <div class="component-stage__tooltip-header">
          <span class="component-stage__tooltip-title" data-ref="tooltip-title"></span>
          <span class="component-badge component-badge--sm" data-ref="tooltip-coords"></span>
        </div>
        <div class="component-stage__tooltip-message" data-ref="tooltip-message"></div>
        <div class="component-stage__tooltip-meta">
          <span data-ref="tooltip-author"></span>
          <span data-ref="tooltip-country"></span>
        </div>
        <div class="component-stage__tooltip-hint" data-ref="tooltip-hint">${escapeHtml(i18n.t('canvas.tooltip_click_hint'))}</div>
      </div>

      <div class="component-stage__overlay" data-ref="stage-overlay">
        <div class="component-stage__overlay-card component-empty-state" data-ref="stage-overlay-card"></div>
      </div>
    </div>
  `;

  renderIcons(container);

  const stageEl = container.querySelector<HTMLElement>('[data-ref="pixel-stage"]');
  const canvasEl = container.querySelector<HTMLCanvasElement>('[data-ref="stage-canvas"]');
  const infoPill = container.querySelector<HTMLElement>('[data-ref="canvas-info-pill"]');
  const canvasNameEl = container.querySelector<HTMLElement>('[data-ref="canvas-name"]');
  const completedPill = container.querySelector<HTMLElement>('[data-ref="canvas-completed-pill"]');
  const completedLabelEl = container.querySelector<HTMLElement>('[data-ref="canvas-completed-label"]');
  const btnOpenLatestSnapshot = container.querySelector<HTMLButtonElement>('[data-ref="btn-open-latest-snapshot"]');
  const btnOpenLatestSnapshotLabel = container.querySelector<HTMLElement>('[data-ref="btn-open-latest-snapshot-label"]');
  const hudRightEl = container.querySelector<HTMLElement>('[data-ref="stage-hud-right"]');
  const hoverCoordsEl = container.querySelector<HTMLElement>('[data-ref="hover-coords"]');
  const btnRandomSecret = container.querySelector<HTMLButtonElement>('[data-ref="btn-random-secret"]');
  const btnZoomIn = container.querySelector<HTMLButtonElement>('[data-ref="btn-zoom-in"]');
  const btnZoomOut = container.querySelector<HTMLButtonElement>('[data-ref="btn-zoom-out"]');
  const btnResetView = container.querySelector<HTMLButtonElement>('[data-ref="btn-reset-view"]');
  const hudBottomEl = container.querySelector<HTMLElement>('[data-ref="stage-hud-bottom"]');
  const btnAddSecret = container.querySelector<HTMLButtonElement>('[data-ref="btn-add-secret"]');
  const tooltipEl = container.querySelector<HTMLElement>('[data-ref="pixel-hover-tooltip"]');
  const tooltipTitleEl = container.querySelector<HTMLElement>('[data-ref="tooltip-title"]');
  const tooltipCoordsEl = container.querySelector<HTMLElement>('[data-ref="tooltip-coords"]');
  const tooltipMessageEl = container.querySelector<HTMLElement>('[data-ref="tooltip-message"]');
  const tooltipAuthorEl = container.querySelector<HTMLElement>('[data-ref="tooltip-author"]');
  const tooltipCountryEl = container.querySelector<HTMLElement>('[data-ref="tooltip-country"]');
  const overlayEl = container.querySelector<HTMLElement>('[data-ref="stage-overlay"]');
  const overlayCardEl = container.querySelector<HTMLElement>('[data-ref="stage-overlay-card"]');

  let activeCanvas: ActiveCanvasPayload | null = null;
  const paintedPixels = new Map<string, PaintedPixelPayload>();
  const ownPurchasedPixelKeys = new Set<string>();
  let publishableKey = '';
  let wsUrl = '';
  let ws: WebSocket | null = null;
  let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let wsReconnectAttempt = 0;
  let isDisposed = false;
  let hasInitialFit = false;
  let isLoading = true;
  let isLiveRefreshInFlight = false;
  let isWizardModalOpen = false;
  let activeWizardModal: ReturnType<typeof openModal> | null = null;
  let loadError = '';

  let viewportWidth = 0;
  let viewportHeight = 0;
  let fitScale = 1;
  let minZoomScale = 0.1;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let hoveredPixel: { x: number; y: number } | null = null;
  let selectedPixel: { x: number; y: number } | null = null;
  let lastRandomPixelId: number | null = null;

  let isDragging = false;
  let activePointerId: number | null = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerMovedDuringPress = false;
  let dragLastX = 0;
  let dragLastY = 0;
  let lastLocalX = 0;
  let lastLocalY = 0;
  let rafId: number | null = null;

  const draft = {
    authorName: currentUser?.username || '',
    country: '',
    isAnonymous: false,
    isAnonymousCountry: false,
    message: '',
    title: '',
  };

  const resetDraftAndSelection = (): void => {
    draft.title = '';
    draft.message = '';
    selectedPixel = null;
    updateHud();
    scheduleDraw();
  };

  const openPixelDetailModal = (pixel: PaintedPixelPayload): void => {
    const authorText = pixel.is_anonymous || !pixel.author_name
      ? i18n.t('canvas.anonymous_user')
      : pixel.author_name;
    const countryText = getCountryName(pixel.country);
    const createdDate = new Date(pixel.created_at);
    const formattedDate = Number.isNaN(createdDate.getTime())
      ? pixel.created_at
      : createdDate.toLocaleString(i18n.getLanguage());

    const bodyHtml = `
      <div class="component-secret-detail" data-ref="secret-detail-body">
        <div class="component-secret-detail__message">
          <h3 class="component-secret-detail__title">${escapeHtml(pixel.title)}</h3>
          <p class="component-secret-detail__text">${escapeHtml(pixel.message)}</p>
        </div>
        <div class="component-secret-detail__badges">
          <span class="component-badge component-badge--sm">
            <span class="component-secret-detail__swatch" style="background-color: ${escapeHtml(pixel.color)}"></span>
            <span>${escapeHtml(i18n.t('canvas.coords', { x: pixel.x, y: pixel.y }))}</span>
          </span>
          <span class="component-badge component-badge--sm">${escapeHtml(`${i18n.t('canvas.detail_label_author')}: ${authorText}`)}</span>
          <span class="component-badge component-badge--sm">${escapeHtml(`${i18n.t('canvas.detail_label_country')}: ${countryText}`)}</span>
          <span class="component-badge component-badge--sm">${escapeHtml(`${i18n.t('canvas.detail_label_date')}: ${formattedDate}`)}</span>
        </div>
      </div>
    `;

    openModal({
      bodyHtml,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('common.close'),
      showCancel: false,
      showConfirm: true,
      size: 'sm',
      title: i18n.t('canvas.detail_modal_title', { x: pixel.x, y: pixel.y }),
    });
  };

  const openSecretWizardModal = (): void => {
    if (isWizardModalOpen || !activeCanvas || activeCanvas.is_completed) return;

    if (!selectedPixel) {
      toast.warning(i18n.t('canvas.err_select_pixel'));
      return;
    }

    isWizardModalOpen = true;

    const targetPixel = { ...selectedPixel };
    const targetCanvas = activeCanvas;
    const priceText = formatUsdPrice(targetCanvas.pixel_price_cents);

    let stage: 1 | 2 | 3 = 1;
    let countryDropdownCtrl: { close: () => void; destroy: () => void } | null = null;
    let stripeInstance: any = null;
    let mountedHandle: MountedStripePaymentHandle | null = null;
    let activePaymentIntentId = '';
    let isPaymentReady = false;
    let isSubmittingPayment = false;
    let paymentMountSeq = 0;

    const isStage1Valid = (): boolean => (
      draft.title.trim().length >= 1 &&
      draft.title.trim().length <= 120 &&
      draft.message.trim().length >= 1 &&
      draft.message.trim().length <= MAX_MESSAGE_LENGTH
    );

    const isStage2Valid = (): boolean => (
      (draft.isAnonymousCountry || draft.country.trim().length >= 2) &&
      (draft.isAnonymous || draft.authorName.trim().length >= 1)
    );

    const modal = openModal({
      bodyHtml: `
        <div class="component-wizard" data-ref="secret-wizard-modal">
          <div class="component-wizard__meta">
            <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('canvas.coords', { x: targetPixel.x, y: targetPixel.y }))}</span>
            <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('canvas.price_usd', { price: priceText }))}</span>
          </div>

          <div class="component-wizard__stage" data-ref="wizard-stage-1">
            <div class="component-wizard__field">
              <label class="component-field-label" for="field-secret-title">${escapeHtml(i18n.t('canvas.field_title'))}</label>
              <input id="field-secret-title" class="component-form-input" data-ref="input-secret-title" type="text" maxlength="120" value="${escapeHtml(draft.title)}" placeholder="${escapeHtml(i18n.t('canvas.field_title_placeholder'))}" />
            </div>

            <div class="component-wizard__field">
              <div class="component-field-label-row">
                <label class="component-field-label" for="field-secret-message">${escapeHtml(i18n.t('canvas.field_message'))}</label>
                <span class="component-form-hint" data-ref="wizard-char-counter"></span>
              </div>
              <textarea id="field-secret-message" class="component-form-textarea" data-ref="input-secret-message" maxlength="${MAX_MESSAGE_LENGTH}" placeholder="${escapeHtml(i18n.t('canvas.field_message_placeholder'))}">${escapeHtml(draft.message)}</textarea>
            </div>
          </div>

          <div class="component-wizard__stage is-hidden" data-ref="wizard-stage-2">
            <div class="component-wizard__field" data-ref="wizard-country-field">
              <span class="component-field-label">${escapeHtml(i18n.t('canvas.field_country'))}</span>
              <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-wrapper-country">
                <button type="button" class="component-dropdown__trigger component-dropdown__trigger--w-full" data-ref="btn-trigger-country" aria-label="${escapeHtml(i18n.t('canvas.field_country'))}">
                  <div class="component-dropdown__trigger-left">
                    <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#language"></use></svg>
                    <span class="component-dropdown__trigger-text" data-ref="country-selected-text">${escapeHtml(draft.country ? getCountryName(draft.country) : i18n.t('canvas.field_country_placeholder'))}</span>
                  </div>
                  <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
                </button>
                <div class="component-menu-backdrop" data-ref="dropdown-backdrop-country">
                  <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-country">
                    <div class="component-menu__search" data-ref="search-wrapper-country">
                      <svg class="component-icon component-menu__search-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
                      <input class="component-menu__search-input" data-ref="input-search-country" placeholder="${escapeHtml(i18n.t('canvas.search_country_placeholder'))}" type="text" maxlength="60" autocomplete="off" />
                    </div>
                    <div class="component-menu__list component-menu__list--scrollable" data-ref="list-countries"></div>
                    <div class="component-menu__empty is-hidden" data-ref="empty-countries">${escapeHtml(i18n.t('canvas.empty_country'))}</div>
                  </div>
                </div>
              </div>
            </div>

            <label class="component-checkbox-row" for="field-secret-anon-country" data-ref="row-secret-anon-country">
              <input id="field-secret-anon-country" class="component-checkbox" data-ref="input-secret-anon-country" type="checkbox"${draft.isAnonymousCountry ? ' checked' : ''} />
              <div class="component-checkbox-row__content">
                <span class="component-checkbox-row__title">${escapeHtml(i18n.t('canvas.country_anon_title'))}</span>
                <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('canvas.country_anon_desc'))}</span>
              </div>
            </label>

            <div class="component-wizard__field" data-ref="wizard-author-field">
              <label class="component-field-label" for="field-secret-author">${escapeHtml(i18n.t('canvas.field_author_name'))}</label>
              <input id="field-secret-author" class="component-form-input" data-ref="input-secret-author" type="text" maxlength="80" value="${escapeHtml(draft.authorName)}" placeholder="${escapeHtml(i18n.t('canvas.field_author_placeholder'))}" />
            </div>

            <label class="component-checkbox-row" for="field-secret-anonymous" data-ref="row-secret-anonymous">
              <input id="field-secret-anonymous" class="component-checkbox" data-ref="input-secret-anonymous" type="checkbox"${draft.isAnonymous ? ' checked' : ''} />
              <div class="component-checkbox-row__content">
                <span class="component-checkbox-row__title">${escapeHtml(i18n.t('canvas.identity_anon_title'))}</span>
                <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('canvas.identity_anon_desc'))}</span>
              </div>
            </label>
          </div>

          <div class="component-wizard__stage is-hidden" data-ref="wizard-stage-3">
            <div class="component-payment-modal" data-ref="pixel-payment-modal">
              <div class="component-payment-modal__summary">
                <div class="component-wizard__summary-info">
                  <span class="component-wizard__summary-title" data-ref="wizard-payment-summary-title"></span>
                  <span class="component-wizard__summary-meta" data-ref="wizard-payment-summary-meta"></span>
                </div>
                <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('canvas.price_usd', { price: priceText }))}</span>
              </div>
              <div id="stripe-pixel-payment-element" class="component-payment-modal__element" data-ref="stripe-pixel-mount">
                <div class="component-payment-modal__loading">${escapeHtml(i18n.t('canvas.payment_loading'))}</div>
              </div>
            </div>
          </div>
        </div>
      `,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('common.continue'),
      description: i18n.t('canvas.wizard_stage_1_desc'),
      onClose: () => {
        isWizardModalOpen = false;
        activeWizardModal = null;
        paymentMountSeq += 1;
        countryDropdownCtrl?.destroy();
        countryDropdownCtrl = null;
        if (mountedHandle) {
          mountedHandle.unmount();
          mountedHandle = null;
        }
      },
      onConfirm: async (inst) => {
        if (stage === 1) {
          if (draft.title.trim().length < 1 || draft.title.trim().length > 120) {
            inst.showError(i18n.t('canvas.err_title_required'));
            return false;
          }
          if (draft.message.trim().length < 1 || draft.message.trim().length > MAX_MESSAGE_LENGTH) {
            inst.showError(i18n.t('canvas.err_message_required'));
            return false;
          }
          goToStage(2);
          return false;
        }

        if (stage === 2) {
          if (!draft.isAnonymousCountry && draft.country.trim().length < 2) {
            inst.showError(i18n.t('canvas.err_country_required'));
            return false;
          }
          if (!draft.isAnonymous && draft.authorName.trim().length < 1) {
            inst.showError(i18n.t('canvas.err_author_required'));
            return false;
          }
          void enterPaymentStage();
          return false;
        }

        if (isSubmittingPayment) return false;
        if (!stripeInstance || !mountedHandle || !activePaymentIntentId) {
          inst.showError(i18n.t('canvas.payment_loading'));
          return false;
        }

        const key = pixelKey(targetPixel.x, targetPixel.y);
        ownPurchasedPixelKeys.add(key);
        isSubmittingPayment = true;
        if (secondaryBtn) {
          secondaryBtn.disabled = true;
        }
        inst.clearError();
        inst.setConfirmLoading(true, i18n.t('canvas.payment_processing'));

        try {
          const confirmRes = await confirmStripePaymentElement({
            elements: mountedHandle.elements,
            returnUrl: `${window.location.origin}${window.location.pathname}`,
            stripe: stripeInstance,
          });

          if (confirmRes.error) {
            ownPurchasedPixelKeys.delete(key);
            inst.showError(confirmRes.error.message || i18n.t('common.error'));
            return false;
          }

          const resolvedPiId = confirmRes.paymentIntent?.id || activePaymentIntentId;
          const serverRes = await postApi<ConfirmPixelApiResponse>('/api/canvas/pixels/confirm', {
            paymentIntentId: resolvedPiId,
          });

          if (!serverRes.ok || !serverRes.pixel) {
            ownPurchasedPixelKeys.delete(key);
            inst.showError(serverRes.error || i18n.t('common.error'));
            return false;
          }

          setTimeout(() => {
            ownPurchasedPixelKeys.delete(key);
          }, 15000);

          paintedPixels.set(pixelKey(serverRes.pixel.x, serverRes.pixel.y), serverRes.pixel);
          resetDraftAndSelection();
          toast.success(i18n.t('canvas.pixel_painted_success', { x: serverRes.pixel.x, y: serverRes.pixel.y }));
          return true;
        } catch (err: any) {
          ownPurchasedPixelKeys.delete(key);
          inst.showError(err?.message || i18n.t('common.error'));
          return false;
        } finally {
          isSubmittingPayment = false;
          if (secondaryBtn) {
            secondaryBtn.disabled = false;
          }
          inst.setConfirmLoading(false);
        }
      },
      showCancel: false,
      showConfirm: true,
      size: 'md',
      title: i18n.t('canvas.drawer_title'),
    });

    activeWizardModal = modal;

    const wizardRoot = modal.body.querySelector<HTMLElement>('[data-ref="secret-wizard-modal"]');
    const stage1El = wizardRoot?.querySelector<HTMLElement>('[data-ref="wizard-stage-1"]');
    const stage2El = wizardRoot?.querySelector<HTMLElement>('[data-ref="wizard-stage-2"]');
    const stage3El = wizardRoot?.querySelector<HTMLElement>('[data-ref="wizard-stage-3"]');
    const titleInput = wizardRoot?.querySelector<HTMLInputElement>('[data-ref="input-secret-title"]');
    const messageInput = wizardRoot?.querySelector<HTMLTextAreaElement>('[data-ref="input-secret-message"]');
    const charCounterEl = wizardRoot?.querySelector<HTMLElement>('[data-ref="wizard-char-counter"]');
    const countryFieldEl = wizardRoot?.querySelector<HTMLElement>('[data-ref="wizard-country-field"]');
    const countryWrapper = wizardRoot?.querySelector<HTMLElement>('[data-ref="dropdown-wrapper-country"]') || null;
    const countrySearch = wizardRoot?.querySelector<HTMLInputElement>('[data-ref="input-search-country"]');
    const countryListEl = wizardRoot?.querySelector<HTMLElement>('[data-ref="list-countries"]');
    const countryEmptyEl = wizardRoot?.querySelector<HTMLElement>('[data-ref="empty-countries"]');
    const countrySelectedText = wizardRoot?.querySelector<HTMLElement>('[data-ref="country-selected-text"]');
    const anonCountryCheckbox = wizardRoot?.querySelector<HTMLInputElement>('[data-ref="input-secret-anon-country"]');
    const authorFieldEl = wizardRoot?.querySelector<HTMLElement>('[data-ref="wizard-author-field"]');
    const authorInput = wizardRoot?.querySelector<HTMLInputElement>('[data-ref="input-secret-author"]');
    const anonCheckbox = wizardRoot?.querySelector<HTMLInputElement>('[data-ref="input-secret-anonymous"]');
    const summaryTitleEl = wizardRoot?.querySelector<HTMLElement>('[data-ref="wizard-payment-summary-title"]');
    const summaryMetaEl = wizardRoot?.querySelector<HTMLElement>('[data-ref="wizard-payment-summary-meta"]');

    const modalActions = modal.backdrop.querySelector<HTMLElement>('[data-ref="modal-actions"]');
    let secondaryBtn: HTMLButtonElement | null = null;
    if (modalActions) {
      secondaryBtn = document.createElement('button');
      secondaryBtn.type = 'button';
      secondaryBtn.className = 'component-button component-button--h34';
      secondaryBtn.setAttribute('data-ref', 'btn-wizard-secondary');
      if (modal.confirmBtn && modal.confirmBtn.parentElement === modalActions) {
        modalActions.insertBefore(secondaryBtn, modal.confirmBtn);
      } else {
        modalActions.appendChild(secondaryBtn);
      }
    }

    const syncWizardUi = (): void => {
      stage1El?.classList.toggle('is-hidden', stage !== 1);
      stage2El?.classList.toggle('is-hidden', stage !== 2);
      stage3El?.classList.toggle('is-hidden', stage !== 3);

      if (stage === 1) {
        modal.setDescription(escapeHtml(i18n.t('canvas.wizard_stage_1_desc')));
      } else if (stage === 2) {
        modal.setDescription(escapeHtml(i18n.t('canvas.wizard_stage_2_desc')));
      } else {
        modal.setDescription(escapeHtml(i18n.t('canvas.wizard_stage_3_desc', { x: targetPixel.x, y: targetPixel.y })));
      }

      if (charCounterEl) {
        charCounterEl.textContent = i18n.t('canvas.char_count', {
          count: draft.message.length,
          max: MAX_MESSAGE_LENGTH,
        });
      }

      if (countryFieldEl) {
        countryFieldEl.classList.toggle('is-hidden', draft.isAnonymousCountry);
      }

      if (countrySelectedText) {
        countrySelectedText.textContent = draft.country
          ? getCountryName(draft.country)
          : i18n.t('canvas.field_country_placeholder');
      }

      if (authorFieldEl) {
        authorFieldEl.classList.toggle('is-hidden', draft.isAnonymous);
      }

      if (secondaryBtn) {
        secondaryBtn.textContent = stage === 1 ? i18n.t('common.cancel') : i18n.t('common.back');
      }

      if (stage === 1) {
        const valid = isStage1Valid();
        modal.setConfirmVisible(true);
        modal.setConfirmText(i18n.t('common.continue'));
        if (modal.confirmBtn) {
          modal.confirmBtn.disabled = !valid;
          modal.confirmBtn.classList.toggle('is-disabled', !valid);
        }
      } else if (stage === 2) {
        const valid = isStage2Valid();
        modal.setConfirmVisible(true);
        modal.setConfirmText(i18n.t('common.continue'));
        if (modal.confirmBtn) {
          modal.confirmBtn.disabled = !valid;
          modal.confirmBtn.classList.toggle('is-disabled', !valid);
        }
      } else {
        modal.setConfirmVisible(isPaymentReady);
        modal.setConfirmText(i18n.t('canvas.payment_confirm_btn', { price: priceText }));
        if (modal.confirmBtn) {
          const disabled = !isPaymentReady || isSubmittingPayment;
          modal.confirmBtn.disabled = disabled;
          modal.confirmBtn.classList.toggle('is-disabled', disabled);
        }
      }
    };

    const goToStage = (nextStage: 1 | 2 | 3): void => {
      modal.clearError();
      stage = nextStage;
      syncWizardUi();
      if (nextStage === 1) {
        requestAnimationFrame(() => {
          titleInput?.focus();
        });
      }
    };

    const enterPaymentStage = async (): Promise<void> => {
      modal.clearError();
      stage = 3;
      isPaymentReady = false;
      activePaymentIntentId = '';
      stripeInstance = null;
      const currentSeq = ++paymentMountSeq;
      if (mountedHandle) {
        mountedHandle.unmount();
        mountedHandle = null;
      }

      const resolvedCountry = draft.isAnonymousCountry ? ANONYMOUS_COUNTRY_CODE : draft.country;
      const authorLabel = draft.isAnonymous ? i18n.t('canvas.anonymous_user') : draft.authorName.trim();
      const countryLabel = getCountryName(resolvedCountry);
      if (summaryTitleEl) {
        summaryTitleEl.textContent = draft.title.trim();
      }
      if (summaryMetaEl) {
        summaryMetaEl.textContent = `${authorLabel} · ${countryLabel}`;
      }

      const mountPoint = modal.backdrop.querySelector<HTMLElement>('[data-ref="stripe-pixel-mount"]');
      if (mountPoint) {
        mountPoint.innerHTML = `<div class="component-payment-modal__loading">${escapeHtml(i18n.t('canvas.payment_loading'))}</div>`;
      }

      syncWizardUi();

      try {
        const intentRes = await postApi<PaymentIntentApiResponse>('/api/canvas/pixels/payment-intent', {
          authorName: draft.isAnonymous ? null : draft.authorName.trim(),
          canvasId: targetCanvas.id,
          country: resolvedCountry,
          isAnonymous: draft.isAnonymous,
          message: draft.message.trim(),
          title: draft.title.trim(),
          x: targetPixel.x,
          y: targetPixel.y,
        });

        if (currentSeq !== paymentMountSeq || stage !== 3 || !document.body.contains(modal.backdrop)) {
          return;
        }

        if (!intentRes.ok || !intentRes.clientSecret || !intentRes.paymentIntentId) {
          modal.showError(intentRes.error || i18n.t('common.error'));
          return;
        }

        const keyToUse = intentRes.publishableKey || publishableKey;
        if (!keyToUse) {
          modal.showError(i18n.t('canvas.payment_gateway_missing'));
          return;
        }

        activePaymentIntentId = intentRes.paymentIntentId;
        const sdk = await loadStripeSdk(keyToUse);

        if (currentSeq !== paymentMountSeq || stage !== 3 || !document.body.contains(modal.backdrop)) {
          return;
        }

        const activeMountPoint = modal.backdrop.querySelector<HTMLElement>('[data-ref="stripe-pixel-mount"]');
        if (!activeMountPoint) {
          return;
        }

        stripeInstance = sdk;
        activeMountPoint.innerHTML = '';
        mountedHandle = mountStripePaymentElement({
          appearance: getStripeAppearance(),
          clientSecret: intentRes.clientSecret,
          mountPoint: activeMountPoint,
          onReady: () => {
            if (currentSeq !== paymentMountSeq || stage !== 3) return;
            isPaymentReady = true;
            syncWizardUi();
          },
          stripe: stripeInstance,
        });
      } catch (err: any) {
        if (currentSeq !== paymentMountSeq || stage !== 3 || !document.body.contains(modal.backdrop)) {
          return;
        }
        modal.showError(err?.message || i18n.t('common.error'));
      }
    };

    const renderCountryOptions = (filter = ''): void => {
      if (!countryListEl) return;
      const needle = normalizeSearchText(filter);
      const filtered = COUNTRIES.filter((country) => {
        if (!needle) return true;
        return (
          normalizeSearchText(country.name).includes(needle) ||
          normalizeSearchText(country.code).includes(needle)
        );
      });

      if (countryEmptyEl) {
        countryEmptyEl.classList.toggle('is-hidden', filtered.length > 0);
      }

      countryListEl.innerHTML = filtered
        .map((country) => {
          const isActive = draft.country.toUpperCase() === country.code.toUpperCase();
          return `
            <button type="button" class="component-menu__item component-menu__item--bordered${isActive ? ' is-active' : ''}" data-value="${escapeHtml(country.code)}">
              <span class="component-menu__item-text">${escapeHtml(country.name)}</span>
            </button>
          `;
        })
        .join('');
    };

    renderCountryOptions('');

    countrySearch?.addEventListener('input', (e) => {
      renderCountryOptions((e.target as HTMLInputElement).value);
    });

    countryDropdownCtrl = setupDropdown(countryWrapper, {
      onClose: () => {
        if (countrySearch) {
          countrySearch.value = '';
        }
        renderCountryOptions('');
      },
      onSelect: (code) => {
        if (!code || code === draft.country) return;
        draft.country = code;
        modal.clearError();
        syncWizardUi();
      },
    });

    titleInput?.addEventListener('input', () => {
      draft.title = titleInput.value;
      modal.clearError();
      syncWizardUi();
    });

    messageInput?.addEventListener('input', () => {
      draft.message = messageInput.value;
      modal.clearError();
      syncWizardUi();
    });

    authorInput?.addEventListener('input', () => {
      draft.authorName = authorInput.value;
      modal.clearError();
      syncWizardUi();
    });

    anonCountryCheckbox?.addEventListener('change', () => {
      draft.isAnonymousCountry = Boolean(anonCountryCheckbox.checked);
      if (draft.isAnonymousCountry) {
        countryDropdownCtrl?.close();
      }
      modal.clearError();
      syncWizardUi();
    });

    anonCheckbox?.addEventListener('change', () => {
      draft.isAnonymous = Boolean(anonCheckbox.checked);
      if (!draft.isAnonymous && !draft.authorName && currentUser?.username) {
        draft.authorName = currentUser.username;
        if (authorInput) {
          authorInput.value = draft.authorName;
        }
      }
      modal.clearError();
      syncWizardUi();
    });

    secondaryBtn?.addEventListener('click', () => {
      if (isSubmittingPayment) return;
      if (stage === 1) {
        modal.close();
        return;
      }
      if (stage === 2) {
        countryDropdownCtrl?.close();
        goToStage(1);
        return;
      }
      paymentMountSeq += 1;
      if (mountedHandle) {
        mountedHandle.unmount();
        mountedHandle = null;
      }
      stripeInstance = null;
      activePaymentIntentId = '';
      isPaymentReady = false;
      goToStage(2);
    });

    syncWizardUi();
  };

  const scheduleDraw = (): void => {
    if (isDisposed || rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      drawCanvas();
    });
  };

  const clampOffsets = (): void => {
    if (!activeCanvas || viewportWidth <= 0 || viewportHeight <= 0) return;
    const boardW = activeCanvas.width * scale;
    const boardH = activeCanvas.height * scale;
    const minVisibleX = Math.min(boardW * 0.5, Math.min(120, viewportWidth * 0.35));
    const minVisibleY = Math.min(boardH * 0.5, Math.min(120, viewportHeight * 0.35));
    const minOffsetX = minVisibleX - boardW;
    const maxOffsetX = viewportWidth - minVisibleX;
    const minOffsetY = minVisibleY - boardH;
    const maxOffsetY = viewportHeight - minVisibleY;
    offsetX = Math.max(minOffsetX, Math.min(maxOffsetX, offsetX));
    offsetY = Math.max(minOffsetY, Math.min(maxOffsetY, offsetY));
  };

  const updateTooltip = (localX: number, localY: number): void => {
    if (!tooltipEl || !activeCanvas || !hoveredPixel || isDragging) {
      tooltipEl?.classList.add('is-hidden');
      return;
    }

    const painted = paintedPixels.get(pixelKey(hoveredPixel.x, hoveredPixel.y));
    if (!painted) {
      tooltipEl.classList.add('is-hidden');
      return;
    }

    if (tooltipTitleEl) tooltipTitleEl.textContent = painted.title;
    if (tooltipCoordsEl) tooltipCoordsEl.textContent = `(${painted.x}, ${painted.y})`;
    if (tooltipMessageEl) tooltipMessageEl.textContent = painted.message;
    if (tooltipAuthorEl) {
      tooltipAuthorEl.textContent = painted.is_anonymous || !painted.author_name
        ? i18n.t('canvas.anonymous_user')
        : painted.author_name;
    }
    if (tooltipCountryEl) {
      tooltipCountryEl.textContent = getCountryName(painted.country);
    }

    tooltipEl.classList.remove('is-hidden');
    const tipWidth = tooltipEl.offsetWidth || 240;
    const tipHeight = tooltipEl.offsetHeight || 110;
    const margin = 14;
    let left = localX + margin;
    let top = localY + margin;

    if (left + tipWidth > viewportWidth - 12) {
      left = Math.max(12, localX - tipWidth - margin);
    }
    if (top + tipHeight > viewportHeight - 12) {
      top = Math.max(12, localY - tipHeight - margin);
    }
    tooltipEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  };

  const updateHud = (): void => {
    if (completedLabelEl) {
      completedLabelEl.textContent = i18n.t('canvas.completed_readonly_badge');
    }
    if (btnOpenLatestSnapshotLabel) {
      btnOpenLatestSnapshotLabel.textContent = i18n.t('canvas.view_snapshot');
    }
    if (hudBottomEl) {
      hudBottomEl.classList.toggle('is-hidden', !activeCanvas || activeCanvas.is_completed);
    }
    if (btnAddSecret) {
      const hasPixel = Boolean(selectedPixel);
      const tooltipText = hasPixel ? i18n.t('canvas.add_secret') : i18n.t('canvas.select_pixel_tooltip');
      btnAddSecret.classList.toggle('component-button--soft-disabled', !hasPixel);
      btnAddSecret.setAttribute('aria-disabled', hasPixel ? 'false' : 'true');
      btnAddSecret.setAttribute('data-tooltip', tooltipText);
      btnAddSecret.setAttribute('aria-label', tooltipText);
    }

    if (activeCanvas) {
      infoPill?.classList.remove('is-hidden');
      hudRightEl?.classList.remove('is-hidden');
      if (canvasNameEl) {
        canvasNameEl.textContent = activeCanvas.name;
      }
      completedPill?.classList.toggle('is-hidden', !activeCanvas.is_completed);
      btnOpenLatestSnapshot?.classList.toggle(
        'is-hidden',
        !activeCanvas.is_completed || !activeCanvas.latest_snapshot_uuid
      );
    } else {
      infoPill?.classList.add('is-hidden');
      completedPill?.classList.add('is-hidden');
      btnOpenLatestSnapshot?.classList.add('is-hidden');
      hudRightEl?.classList.add('is-hidden');
    }

    if (hoverCoordsEl) {
      hoverCoordsEl.textContent = hoveredPixel
        ? i18n.t('canvas.coords', { x: hoveredPixel.x, y: hoveredPixel.y })
        : i18n.t('canvas.coords_empty');
    }

    if (!overlayEl || !overlayCardEl) return;

    if (isLoading) {
      overlayEl.classList.remove('is-hidden');
      overlayCardEl.innerHTML = `<div class="component-empty-state-title">${escapeHtml(i18n.t('canvas.loading'))}</div>`;
    } else if (loadError) {
      overlayEl.classList.remove('is-hidden');
      overlayCardEl.innerHTML = `
        <div class="component-empty-state-title">${escapeHtml(loadError)}</div>
        <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-retry-canvas">${escapeHtml(i18n.t('canvas.retry'))}</button>
      `;
      overlayCardEl.querySelector('[data-ref="btn-retry-canvas"]')?.addEventListener('click', () => {
        void loadActiveCanvas();
      });
    } else if (!activeCanvas) {
      overlayEl.classList.remove('is-hidden');
      overlayCardEl.innerHTML = `
        <div class="component-empty-state-title">${escapeHtml(i18n.t('canvas.no_active_title'))}</div>
        <div class="component-empty-state-desc">${escapeHtml(i18n.t('canvas.no_active_desc'))}</div>
      `;
    } else {
      overlayEl.classList.add('is-hidden');
    }
  };

  const syncCanvasResolution = (): void => {
    if (!stageEl || !canvasEl) return;
    const width = stageEl.clientWidth;
    const height = stageEl.clientHeight;
    if (width <= 0 || height <= 0) return;

    const prevWidth = viewportWidth;
    const prevHeight = viewportHeight;
    viewportWidth = width;
    viewportHeight = height;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(viewportWidth * dpr);
    const targetH = Math.round(viewportHeight * dpr);
    if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
      canvasEl.width = targetW;
      canvasEl.height = targetH;
    }

    if (prevWidth > 0 && prevHeight > 0 && activeCanvas) {
      offsetX += (viewportWidth - prevWidth) / 2;
      offsetY += (viewportHeight - prevHeight) / 2;
      clampOffsets();
    }
  };

  const fitCanvasToViewport = (): void => {
    if (!activeCanvas || viewportWidth <= 0 || viewportHeight <= 0) return;
    const padding = 96;
    const availW = Math.max(120, viewportWidth - padding);
    const availH = Math.max(120, viewportHeight - padding);
    const rawFit = Math.min(availW / activeCanvas.width, availH / activeCanvas.height);
    fitScale = Math.max(0.05, Math.min(MAX_ZOOM_SCALE, rawFit));
    minZoomScale = Math.max(0.05, Math.min(0.5, fitScale * 0.25));
    scale = fitScale;
    offsetX = (viewportWidth - activeCanvas.width * scale) / 2;
    offsetY = (viewportHeight - activeCanvas.height * scale) / 2;
    clampOffsets();
    hasInitialFit = true;
    hoveredPixel = null;
    updateHud();
    updateTooltip(lastLocalX, lastLocalY);
    scheduleDraw();
  };

  const updateHoverFromClientPoint = (localX: number, localY: number): void => {
    if (!activeCanvas) {
      hoveredPixel = null;
      return;
    }
    const px = Math.floor((localX - offsetX) / scale);
    const py = Math.floor((localY - offsetY) / scale);
    if (px >= 0 && px < activeCanvas.width && py >= 0 && py < activeCanvas.height) {
      hoveredPixel = { x: px, y: py };
    } else {
      hoveredPixel = null;
    }
  };

  const zoomAtPoint = (nextScaleRaw: number, anchorX: number, anchorY: number): void => {
    if (!activeCanvas) return;
    const clampedScale = Math.max(minZoomScale, Math.min(MAX_ZOOM_SCALE, nextScaleRaw));
    if (Math.abs(clampedScale - scale) < 1e-6) return;

    const worldX = (anchorX - offsetX) / scale;
    const worldY = (anchorY - offsetY) / scale;
    scale = clampedScale;
    offsetX = anchorX - worldX * scale;
    offsetY = anchorY - worldY * scale;
    clampOffsets();

    updateHoverFromClientPoint(anchorX, anchorY);
    updateHud();
    updateTooltip(anchorX, anchorY);
    scheduleDraw();
  };

  const focusAndOpenRandomSecret = (): void => {
    if (!activeCanvas) return;
    const pixels = Array.from(paintedPixels.values());
    if (pixels.length === 0) {
      toast.info(i18n.t('canvas.random_secret_empty'));
      return;
    }

    const candidates = pixels.length > 1 && lastRandomPixelId !== null
      ? pixels.filter((px) => px.id !== lastRandomPixelId)
      : pixels;
    const pool = candidates.length > 0 ? candidates : pixels;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    lastRandomPixelId = chosen.id;

    syncCanvasResolution();
    const targetScale = Math.max(scale, Math.min(MAX_ZOOM_SCALE, RANDOM_FOCUS_MIN_SCALE));
    scale = Math.max(minZoomScale, Math.min(MAX_ZOOM_SCALE, targetScale));
    offsetX = viewportWidth / 2 - (chosen.x + 0.5) * scale;
    offsetY = viewportHeight / 2 - (chosen.y + 0.5) * scale;
    clampOffsets();

    hoveredPixel = { x: chosen.x, y: chosen.y };
    tooltipEl?.classList.add('is-hidden');
    updateHud();
    scheduleDraw();
    openPixelDetailModal(chosen);
  };

  const drawCanvas = (): void => {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewportWidth, viewportHeight);

    if (!activeCanvas) {
      return;
    }

    const boardW = activeCanvas.width * scale;
    const boardH = activeCanvas.height * scale;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(offsetX, offsetY, boardW, boardH);

    for (const pixel of paintedPixels.values()) {
      const px = offsetX + pixel.x * scale;
      const py = offsetY + pixel.y * scale;
      if (px + scale < 0 || py + scale < 0 || px > viewportWidth || py > viewportHeight) {
        continue;
      }
      ctx.fillStyle = pixel.color || '#ef4444';
      ctx.fillRect(px, py, Math.max(1, scale), Math.max(1, scale));
    }

    if (scale >= GRID_MIN_SCALE) {
      const startCol = Math.max(0, Math.floor(-offsetX / scale));
      const endCol = Math.min(activeCanvas.width, Math.ceil((viewportWidth - offsetX) / scale));
      const startRow = Math.max(0, Math.floor(-offsetY / scale));
      const endRow = Math.min(activeCanvas.height, Math.ceil((viewportHeight - offsetY) / scale));

      const gridAlpha = Math.min(0.22, 0.06 + (scale - GRID_MIN_SCALE) * 0.01);
      ctx.beginPath();
      ctx.strokeStyle = `rgba(0, 0, 0, ${gridAlpha.toFixed(3)})`;
      ctx.lineWidth = 1 / dpr;

      const topY = Math.max(0, offsetY);
      const bottomY = Math.min(viewportHeight, offsetY + boardH);
      for (let col = startCol; col <= endCol; col++) {
        const x = offsetX + col * scale;
        ctx.moveTo(x, topY);
        ctx.lineTo(x, bottomY);
      }

      const leftX = Math.max(0, offsetX);
      const rightX = Math.min(viewportWidth, offsetX + boardW);
      for (let row = startRow; row <= endRow; row++) {
        const y = offsetY + row * scale;
        ctx.moveTo(leftX, y);
        ctx.lineTo(rightX, y);
      }
      ctx.stroke();
    }

    if (selectedPixel) {
      const sx = offsetX + selectedPixel.x * scale;
      const sy = offsetY + selectedPixel.y * scale;
      const selWidth = Math.max(2, Math.min(4, scale * 0.16));
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = selWidth;
      ctx.strokeRect(sx, sy, scale, scale);
    }

    if (hoveredPixel) {
      const hx = offsetX + hoveredPixel.x * scale;
      const hy = offsetY + hoveredPixel.y * scale;
      const borderWidth = Math.max(1.5, Math.min(3, scale * 0.12));
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = borderWidth;
      ctx.strokeRect(hx, hy, scale, scale);
    }
  };

  const applyCanvasState = (
    nextCanvas: ActiveCanvasPayload | null,
    nextPixels: PaintedPixelPayload[],
    showToast = false
  ): void => {
    const prevKey = activeCanvas ? `${activeCanvas.id}:${activeCanvas.width}x${activeCanvas.height}` : '';
    const prevCompleted = Boolean(activeCanvas?.is_completed);
    const nextKey = nextCanvas ? `${nextCanvas.id}:${nextCanvas.width}x${nextCanvas.height}` : '';
    const nextCompleted = Boolean(nextCanvas?.is_completed);
    activeCanvas = nextCanvas;

    paintedPixels.clear();
    for (const px of nextPixels) {
      paintedPixels.set(pixelKey(px.x, px.y), px);
    }

    if (!nextCanvas || prevKey !== nextKey) {
      selectedPixel = null;
      lastRandomPixelId = null;
      hasInitialFit = false;
      activeWizardModal?.close();
      syncCanvasResolution();
      fitCanvasToViewport();
    } else {
      if (nextCompleted || (selectedPixel && paintedPixels.has(pixelKey(selectedPixel.x, selectedPixel.y)))) {
        selectedPixel = null;
        activeWizardModal?.close();
      }
      updateHud();
      scheduleDraw();
    }

    if (showToast) {
      if (!prevCompleted && nextCompleted) {
        toast.info(i18n.t('canvas.completed_live_notice'));
      } else {
        toast.info(i18n.t('canvas.live_updated'));
      }
    }
  };

  const scheduleWsReconnect = (): void => {
    if (isDisposed || !wsUrl || wsReconnectTimer !== null) return;
    const delayMs = Math.min(10000, 1000 * Math.pow(2, wsReconnectAttempt));
    wsReconnectAttempt = Math.min(wsReconnectAttempt + 1, 5);
    wsReconnectTimer = setTimeout(() => {
      wsReconnectTimer = null;
      connectWebSocket();
    }, delayMs);
  };

  const connectWebSocket = (): void => {
    if (isDisposed || !wsUrl) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      ws = new WebSocket(wsUrl);
    } catch {
      scheduleWsReconnect();
      return;
    }

    ws.addEventListener('open', () => {
      if (isDisposed) {
        ws?.close();
        return;
      }
      wsReconnectAttempt = 0;
    });

    ws.addEventListener('message', (event) => {
      if (isDisposed) return;
      try {
        const payload = JSON.parse(String(event.data)) as WsCanvasEvent;
        if (payload.event === 'canvas:changed') {
          if (!payload.activeCanvas) {
            applyCanvasState(null, [], true);
          } else {
            void loadActiveCanvas(true);
          }
        } else if (payload.event === 'pixel:painted' && payload.pixel) {
          if (activeCanvas && payload.canvasId === activeCanvas.id) {
            const key = pixelKey(payload.pixel.x, payload.pixel.y);
            const existing = paintedPixels.get(key);
            const isDuplicateOrOwn = ownPurchasedPixelKeys.has(key) || existing?.id === payload.pixel.id;

            paintedPixels.set(key, payload.pixel);
            scheduleDraw();
            updateTooltip(lastLocalX, lastLocalY);

            if (isDuplicateOrOwn) {
              return;
            }

            if (
              selectedPixel &&
              selectedPixel.x === payload.pixel.x &&
              selectedPixel.y === payload.pixel.y
            ) {
              selectedPixel = null;
              activeWizardModal?.close();
              updateHud();
              toast.warning(i18n.t('canvas.pixel_taken_notice'));
            } else {
              toast.info(i18n.t('canvas.pixel_live_painted', { x: payload.pixel.x, y: payload.pixel.y }));
            }
          }
        }
      } catch {}
    });

    ws.addEventListener('close', () => {
      ws = null;
      if (isDisposed) return;
      scheduleWsReconnect();
    });

    ws.addEventListener('error', () => {
      ws?.close();
    });
  };

  const loadActiveCanvas = async (isLiveRefresh = false): Promise<void> => {
    if (isLiveRefresh) {
      if (isLiveRefreshInFlight) return;
      isLiveRefreshInFlight = true;
    } else {
      isLoading = true;
      loadError = '';
      updateHud();
    }

    try {
      const res = await getApi<ActiveCanvasApiResponse>('/api/canvas/active');
      if (!res.ok) {
        loadError = res.error || i18n.t('canvas.error_load');
        applyCanvasState(null, [], false);
      } else {
        wsUrl = res.wsUrl || '';
        publishableKey = res.publishableKey || '';
        applyCanvasState(res.canvas ?? null, Array.isArray(res.pixels) ? res.pixels : [], isLiveRefresh);
        if (wsUrl) {
          connectWebSocket();
        }
      }
    } catch {
      loadError = i18n.t('canvas.error_load');
      applyCanvasState(null, [], false);
    } finally {
      if (isLiveRefresh) {
        isLiveRefreshInFlight = false;
      }
      isLoading = false;
      updateHud();
      scheduleDraw();
    }
  };

  const handleWheel = (e: WheelEvent): void => {
    if (!activeCanvas || !canvasEl) return;
    e.preventDefault();
    const rect = canvasEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    lastLocalX = mx;
    lastLocalY = my;
    const factor = Math.exp(-e.deltaY * 0.0015);
    zoomAtPoint(scale * factor, mx, my);
  };

  const handlePointerDown = (e: PointerEvent): void => {
    if (!activeCanvas || !canvasEl || e.button !== 0) return;
    isDragging = true;
    activePointerId = e.pointerId;
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    pointerMovedDuringPress = false;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    try {
      canvasEl.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: PointerEvent): void => {
    if (!activeCanvas || !canvasEl) return;
    const rect = canvasEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    lastLocalX = mx;
    lastLocalY = my;

    if (isDragging && e.pointerId === activePointerId) {
      if (!pointerMovedDuringPress && Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 5) {
        pointerMovedDuringPress = true;
        canvasEl.classList.add('is-dragging');
        tooltipEl?.classList.add('is-hidden');
      }
      const dx = e.clientX - dragLastX;
      const dy = e.clientY - dragLastY;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      offsetX += dx;
      offsetY += dy;
      clampOffsets();
    }

    const prevX = hoveredPixel?.x ?? -1;
    const prevY = hoveredPixel?.y ?? -1;
    updateHoverFromClientPoint(mx, my);
    const nextX = hoveredPixel?.x ?? -1;
    const nextY = hoveredPixel?.y ?? -1;
    if (prevX !== nextX || prevY !== nextY) {
      updateHud();
    }
    updateTooltip(mx, my);
    scheduleDraw();
  };

  const handlePixelClickAt = (localX: number, localY: number): void => {
    if (!activeCanvas) return;
    updateHoverFromClientPoint(localX, localY);
    if (!hoveredPixel) return;

    const existing = paintedPixels.get(pixelKey(hoveredPixel.x, hoveredPixel.y));
    if (existing) {
      openPixelDetailModal(existing);
      return;
    }

    if (activeCanvas.is_completed) {
      return;
    }

    selectedPixel = { x: hoveredPixel.x, y: hoveredPixel.y };
    updateHud();
    scheduleDraw();
  };

  const stopDragging = (e: PointerEvent): void => {
    if (!isDragging || e.pointerId !== activePointerId) return;
    const wasClick = !pointerMovedDuringPress;
    isDragging = false;
    activePointerId = null;
    canvasEl?.classList.remove('is-dragging');
    try {
      canvasEl?.releasePointerCapture(e.pointerId);
    } catch {}

    if (wasClick && canvasEl) {
      const rect = canvasEl.getBoundingClientRect();
      handlePixelClickAt(e.clientX - rect.left, e.clientY - rect.top);
    }
    updateTooltip(lastLocalX, lastLocalY);
  };

  const handlePointerLeave = (): void => {
    tooltipEl?.classList.add('is-hidden');
    if (hoveredPixel) {
      hoveredPixel = null;
      updateHud();
      scheduleDraw();
    }
  };

  canvasEl?.addEventListener('wheel', handleWheel, { passive: false });
  canvasEl?.addEventListener('pointerdown', handlePointerDown);
  canvasEl?.addEventListener('pointermove', handlePointerMove);
  canvasEl?.addEventListener('pointerup', stopDragging);
  canvasEl?.addEventListener('pointercancel', stopDragging);
  canvasEl?.addEventListener('pointerleave', handlePointerLeave);

  btnOpenLatestSnapshot?.addEventListener('click', () => {
    if (activeCanvas?.latest_snapshot_uuid && _navigate) {
      _navigate(`/s/${activeCanvas.latest_snapshot_uuid}`);
    }
  });

  btnRandomSecret?.addEventListener('click', () => {
    focusAndOpenRandomSecret();
  });

  btnZoomIn?.addEventListener('click', () => {
    zoomAtPoint(scale * 1.4, viewportWidth / 2, viewportHeight / 2);
  });

  btnZoomOut?.addEventListener('click', () => {
    zoomAtPoint(scale / 1.4, viewportWidth / 2, viewportHeight / 2);
  });

  btnResetView?.addEventListener('click', () => {
    fitCanvasToViewport();
  });

  btnAddSecret?.addEventListener('click', () => {
    if (!selectedPixel) return;
    openSecretWizardModal();
  });

  const resizeObserver = new ResizeObserver(() => {
    syncCanvasResolution();
    if (activeCanvas && !hasInitialFit && viewportWidth > 0 && viewportHeight > 0) {
      fitCanvasToViewport();
      return;
    }
    scheduleDraw();
  });
  if (stageEl) {
    resizeObserver.observe(stageEl);
  }

  const removeLangListener = i18n.onLanguageChange(() => {
    updateHud();
  });

  registerViewCleanup(container, () => {
    isDisposed = true;
    activeWizardModal?.close();
    activeWizardModal = null;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (wsReconnectTimer !== null) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    if (ws) {
      ws.close();
      ws = null;
    }
    resizeObserver.disconnect();
    removeLangListener();
    canvasEl?.removeEventListener('wheel', handleWheel);
    canvasEl?.removeEventListener('pointerdown', handlePointerDown);
    canvasEl?.removeEventListener('pointermove', handlePointerMove);
    canvasEl?.removeEventListener('pointerup', stopDragging);
    canvasEl?.removeEventListener('pointercancel', stopDragging);
    canvasEl?.removeEventListener('pointerleave', handlePointerLeave);
  });

  syncCanvasResolution();
  updateHud();

  const redirectPiId = extractRedirectPaymentIntentId();
  if (redirectPiId) {
    window.history.replaceState({}, '', window.location.pathname);
    try {
      const confirmRes = await postApi<ConfirmPixelApiResponse>('/api/canvas/pixels/confirm', {
        paymentIntentId: redirectPiId,
      });
      if (confirmRes.ok && confirmRes.pixel) {
        toast.success(i18n.t('canvas.pixel_painted_success', { x: confirmRes.pixel.x, y: confirmRes.pixel.y }));
      }
    } catch {}
  }

  await loadActiveCanvas();

  return container;
}

export {
  createHomeView
};
