import { confirmSupportDonationApi, createSupportDonationIntentApi } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup } from '../utils/dom.util.js';
import { getStripeAppearance, loadStripeSdk } from '../services/stripe.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';
import { showToast } from '../services/toast.service.js';

const MAX_DONATION_CENTS = 50000000;
const MIN_DONATION_CENTS = 100;
const PRESET_AMOUNTS_CENTS = [300, 500, 1000, 2500] as const;
const VALID_CANVAS_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseCustomAmountCents(raw: string): number | null {
  const compact = raw.trim().replace(/\$/g, '').replace(/\s+/g, '');
  if (!compact) {
    return null;
  }

  let normalized = compact;
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(compact)) {
    normalized = compact.replace(/,/g, '');
  } else if (/^\d+,\d{1,2}$/.test(compact)) {
    normalized = compact.replace(',', '.');
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }

  const [wholePart, decPart = ''] = normalized.split('.');
  const trimmedWhole = wholePart.replace(/^0+/, '') || '0';
  if (trimmedWhole.length > 6) {
    return null;
  }

  const cents = Number(trimmedWhole) * 100 + Number(decPart.padEnd(2, '0'));
  if (!Number.isInteger(cents) || cents < MIN_DONATION_CENTS || cents > MAX_DONATION_CENTS) {
    return null;
  }
  return cents;
}

function formatUsdFromCents(cents: number): string {
  const formatted = (cents / 100).toLocaleString('en-US', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  });
  return `USD $${formatted}`;
}

async function createSupportView(navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--wide';
  container.setAttribute('data-ref', 'support-container');

  const urlParams = new URLSearchParams(window.location.search);
  const rawFrom = (urlParams.get('from') || '').trim();
  const fromCanvasUuid = VALID_CANVAS_UUID_REGEX.test(rawFrom) ? rawFrom : '';
  const redirectIntentId = (urlParams.get('payment_intent') || '').trim();
  const redirectStatus = (urlParams.get('redirect_status') || '').trim();

  let currentStep: 1 | 2 | 3 = 1;
  let selectedMode: 'preset' | 'custom' = 'preset';
  let selectedPresetCents = 500;
  let customRawValue = '';
  let thanksStatus: 'completed' | 'processing' = 'completed';
  let thanksAmountCents = 500;

  let stripe: any = null;
  let elements: any = null;
  let paymentElement: any = null;
  let currentIntentId = '';
  let initSeq = 0;
  let isDisposed = false;
  let isInitializing = false;
  let isSubmitting = false;

  const presetMeta: Record<number, { descKey: string; titleKey: string }> = {
    300: { descKey: 'support.preset_3_desc', titleKey: 'support.preset_3_title' },
    500: { descKey: 'support.preset_5_desc', titleKey: 'support.preset_5_title' },
    1000: { descKey: 'support.preset_10_desc', titleKey: 'support.preset_10_title' },
    2500: { descKey: 'support.preset_25_desc', titleKey: 'support.preset_25_title' },
  };

  container.innerHTML = `
        <div class="component-empty-state is-hidden" data-ref="support-step-thanks">
          <div class="component-card component-card--status" data-ref="support-thanks-card">
            <div class="component-avatar component-avatar--status component-avatar--status-accent" data-ref="support-thanks-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#favorite"></use></svg>
            </div>
            <h1 class="component-title" data-ref="support-thanks-title">${escapeHtml(i18n.t('support.thanks_title'))}</h1>
            <div class="component-badge--amount" data-ref="support-thanks-badge">USD $5.00</div>
            <p class="component-subtitle" data-ref="support-thanks-desc"></p>
            <div class="component-group component-group--actions" data-ref="support-thanks-actions">
              <button type="button" class="component-button component-button--h55 component-button--black component-button--w-full ${fromCanvasUuid ? '' : 'is-hidden'}" data-ref="btn-support-back-canvas">
                ${escapeHtml(i18n.t('support.back_to_canvas'))}
              </button>
              <button type="button" class="component-button component-button--h55 ${fromCanvasUuid ? 'component-button--secondary' : 'component-button--black'} component-button--w-full" data-ref="btn-support-back-home">
                ${escapeHtml(i18n.t('support.back_to_home'))}
              </button>
              <button type="button" class="component-button component-button--h55 component-button--secondary component-button--w-full" data-ref="btn-support-again">
                ${escapeHtml(i18n.t('support.donate_again'))}
              </button>
            </div>
          </div>
        </div>

        <div class="component-grid component-grid--2-col" data-ref="support-grid">
          <div class="component-main" data-ref="support-main">
            <div class="component-step" data-ref="support-step-1">
              <h1 class="component-title component-title--lg" data-ref="support-step1-title">${escapeHtml(i18n.t('support.title'))}</h1>
              <p class="component-subtitle" data-ref="support-step1-subtitle">${escapeHtml(i18n.t('support.subtitle'))}</p>

              <div class="component-list component-list--benefits" data-ref="support-benefits-list">
                <div class="component-list-item" data-ref="support-benefit-voluntary">
                  <span class="component-list-item__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#check"></use></svg></span>
                  <span>${escapeHtml(i18n.t('support.benefit_voluntary'))}</span>
                </div>
                <div class="component-list-item" data-ref="support-benefit-servers">
                  <span class="component-list-item__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#check"></use></svg></span>
                  <span>${escapeHtml(i18n.t('support.benefit_servers'))}</span>
                </div>
              </div>

              <div class="component-group component-group--options" data-ref="support-options-container"></div>
            </div>

            <div class="component-step is-hidden" data-ref="support-step-2">
              <button type="button" class="component-link component-link--back" data-ref="btn-support-back-step1">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#arrow_back"></use></svg>
                <span data-ref="support-back-text">${escapeHtml(i18n.t('support.change_amount_link'))}</span>
              </button>

              <h1 class="component-title component-title--lg" data-ref="support-step2-title">${escapeHtml(i18n.t('support.step2_title'))}</h1>

              <div class="component-list component-list--benefits" data-ref="support-step2-benefits">
                <div class="component-list-item" data-ref="support-step2-benefit-1">
                  <span class="component-list-item__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#check"></use></svg></span>
                  <span>${escapeHtml(i18n.t('support.benefit_stripe'))}</span>
                </div>
                <div class="component-list-item" data-ref="support-step2-benefit-2">
                  <span class="component-list-item__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#check"></use></svg></span>
                  <span>${escapeHtml(i18n.t('support.benefit_voluntary'))}</span>
                </div>
              </div>

              <div class="component-section" data-ref="support-methods-section">
                <h2 class="component-section__title">${escapeHtml(i18n.t('checkout.available_methods'))}</h2>
                <div class="component-list component-list--methods" data-ref="support-methods-list">
                  <div class="component-card component-card--method is-selected" data-ref="support-method-card">
                    <div class="component-card__header" data-ref="support-method-header">
                      <div class="component-card__left">
                        <div class="component-radio"></div>
                        <div class="component-icon-box">
                          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#credit_card"></use></svg>
                        </div>
                        <span class="component-card__name">${escapeHtml(i18n.t('checkout.credit_card'))}</span>
                      </div>
                    </div>
                    <div class="component-card__body" data-ref="support-method-body">
                      <div class="component-elements-box" data-ref="support-elements-box">
                        <div class="component-elements-loading" data-ref="support-elements-loading">
                          <span>${escapeHtml(i18n.t('checkout.loading_gateway'))}</span>
                        </div>
                        <div data-ref="support-payment-mount-point"></div>
                      </div>
                      <div class="component-badge--secure" data-ref="support-secure-badge">
                        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#verified_user"></use></svg>
                        <span>${escapeHtml(i18n.t('checkout.encrypted_badge'))}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="component-sidebar" data-ref="support-sidebar">
            <div class="component-card component-card--summary" data-ref="support-summary-card">
              <h3 class="component-card__title" data-ref="support-summary-title">${escapeHtml(i18n.t('support.summary_title'))}</h3>
              <div class="component-list component-list--summary" data-ref="support-summary-details">
                <div class="component-summary-row" data-ref="support-summary-row">
                  <span class="component-summary-row__title" data-ref="support-summary-name">${escapeHtml(i18n.t('support.summary_item_title'))}</span>
                  <span class="component-summary-row__price" data-ref="support-summary-amount">USD $5.00</span>
                </div>
                <div class="component-summary-row__meta" data-ref="support-summary-type">${escapeHtml(i18n.t('support.summary_one_time'))}</div>
              </div>
            </div>

            <div class="component-card component-card--summary" data-ref="support-action-card">
              <div class="component-price-row" data-ref="support-price-row">
                <span class="component-price-row__label">${escapeHtml(i18n.t('support.summary_total'))}</span>
                <span class="component-price-row__val" data-ref="support-total-val">USD $5.00</span>
              </div>

              <button type="button" class="component-button component-button--h55 component-button--black component-button--w-full" data-ref="btn-support-next">
                ${escapeHtml(i18n.t('support.continue_btn'))}
              </button>

              <button type="button" class="component-button component-button--h55 component-button--black component-button--w-full is-hidden" data-ref="btn-support-submit" disabled>
                <span data-ref="btn-support-submit-text">USD $5.00</span>
              </button>

              <div class="component-banner component-banner--danger is-hidden component-block--w-full" data-ref="support-error-banner"></div>

              <p class="component-note component-note--legal" data-ref="support-legal-note">
                ${escapeHtml(i18n.t('support.legal_note'))}
              </p>
            </div>
          </div>
        </div>
  `;

  renderIcons(container);

  const gridEl = container.querySelector<HTMLElement>('[data-ref="support-grid"]');
  const step1El = container.querySelector<HTMLElement>('[data-ref="support-step-1"]');
  const step2El = container.querySelector<HTMLElement>('[data-ref="support-step-2"]');
  const thanksStepEl = container.querySelector<HTMLElement>('[data-ref="support-step-thanks"]');
  const thanksTitleEl = container.querySelector<HTMLElement>('[data-ref="support-thanks-title"]');
  const thanksBadgeEl = container.querySelector<HTMLElement>('[data-ref="support-thanks-badge"]');
  const thanksDescEl = container.querySelector<HTMLElement>('[data-ref="support-thanks-desc"]');
  const btnBackCanvas = container.querySelector<HTMLButtonElement>('[data-ref="btn-support-back-canvas"]');
  const btnBackHome = container.querySelector<HTMLButtonElement>('[data-ref="btn-support-back-home"]');
  const btnSupportAgain = container.querySelector<HTMLButtonElement>('[data-ref="btn-support-again"]');
  const optionsContainer = container.querySelector<HTMLElement>('[data-ref="support-options-container"]');
  const summaryAmountEl = container.querySelector<HTMLElement>('[data-ref="support-summary-amount"]');
  const totalValEl = container.querySelector<HTMLElement>('[data-ref="support-total-val"]');
  const btnNext = container.querySelector<HTMLButtonElement>('[data-ref="btn-support-next"]');
  const btnBackStep1 = container.querySelector<HTMLButtonElement>('[data-ref="btn-support-back-step1"]');
  const btnSubmit = container.querySelector<HTMLButtonElement>('[data-ref="btn-support-submit"]');
  const btnSubmitText = container.querySelector<HTMLElement>('[data-ref="btn-support-submit-text"]');
  const errorBanner = container.querySelector<HTMLElement>('[data-ref="support-error-banner"]');
  const mountPoint = container.querySelector<HTMLElement>('[data-ref="support-payment-mount-point"]');
  const loadingEl = container.querySelector<HTMLElement>('[data-ref="support-elements-loading"]');

  const getActiveAmountCents = (): number | null => {
    if (selectedMode === 'preset') {
      return selectedPresetCents;
    }
    return parseCustomAmountCents(customRawValue);
  };

  const invalidateGateway = () => {
    initSeq += 1;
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
    currentIntentId = '';
    isInitializing = false;
    if (btnSubmit) btnSubmit.disabled = true;
    if (loadingEl) loadingEl.classList.remove('is-hidden');
    if (errorBanner) errorBanner.classList.add('is-hidden');
  };

  const updateSummary = () => {
    const activeCents = getActiveAmountCents();
    const formatted = activeCents !== null ? formatUsdFromCents(activeCents) : '--';
    if (summaryAmountEl) summaryAmountEl.textContent = formatted;
    if (totalValEl) totalValEl.textContent = formatted;
    if (btnNext) {
      btnNext.disabled = activeCents === null;
    }
    if (btnSubmitText && !isSubmitting) {
      btnSubmitText.textContent = activeCents !== null
        ? `${i18n.t('support.donate_btn')} (${formatted})`
        : i18n.t('support.donate_btn');
    }
  };

  const renderOptions = () => {
    if (!optionsContainer) return;
    optionsContainer.innerHTML = '';

    for (const cents of PRESET_AMOUNTS_CENTS) {
      const meta = presetMeta[cents];
      const isSelected = selectedMode === 'preset' && selectedPresetCents === cents;
      const card = document.createElement('div');
      card.className = `component-card component-card--selectable ${isSelected ? 'is-selected' : ''}`;
      card.setAttribute('data-ref', `support-option-${cents}`);
      card.innerHTML = `
        <div class="component-card__left">
          <div class="component-radio"></div>
          <div class="component-card__info">
            <div class="component-card__title-row">
              <h3 class="component-card__title">${escapeHtml(i18n.t(meta.titleKey))}</h3>
            </div>
            <p class="component-card__desc">${escapeHtml(i18n.t(meta.descKey))}</p>
          </div>
        </div>
        <div class="component-card__price">${escapeHtml(formatUsdFromCents(cents))}</div>
      `;
      card.addEventListener('click', () => {
        if (selectedMode === 'preset' && selectedPresetCents === cents) return;
        selectedMode = 'preset';
        selectedPresetCents = cents;
        errorBanner?.classList.add('is-hidden');
        renderOptions();
        updateSummary();
        invalidateGateway();
      });
      optionsContainer.appendChild(card);
    }

    const customCard = document.createElement('div');
    const isCustomSelected = selectedMode === 'custom';
    const parsedCustom = parseCustomAmountCents(customRawValue);
    const hasCustomError = isCustomSelected && customRawValue.trim().length > 0 && parsedCustom === null;

    customCard.className = `component-card component-card--selectable component-card--custom-amount ${isCustomSelected ? 'is-selected' : ''}`;
    customCard.setAttribute('data-ref', 'support-option-custom');
    customCard.innerHTML = `
      <div class="component-card--custom-amount__header">
        <div class="component-card__left">
          <div class="component-radio"></div>
          <div class="component-card__info">
            <div class="component-card__title-row">
              <label for="field-support-custom-amount" class="component-card__title">${escapeHtml(i18n.t('support.custom_title'))}</label>
            </div>
            <p class="component-card__desc">${escapeHtml(i18n.t('support.custom_desc'))}</p>
          </div>
        </div>
        <div class="component-card__price" data-ref="support-custom-price">${escapeHtml(parsedCustom !== null ? formatUsdFromCents(parsedCustom) : 'USD')}</div>
      </div>
      <div class="component-input-currency ${hasCustomError ? 'is-invalid' : ''} ${isCustomSelected ? '' : 'is-hidden'}" data-ref="support-custom-input-wrap">
        <span class="component-input-currency__prefix">USD $</span>
        <input
          id="field-support-custom-amount"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          class="component-input-currency__field"
          data-ref="input-support-custom-amount"
          placeholder="${escapeHtml(i18n.t('support.custom_placeholder'))}"
          value="${escapeHtml(customRawValue)}"
        />
      </div>
      <p class="component-input-currency__error ${hasCustomError ? '' : 'is-hidden'}" data-ref="support-custom-error">${escapeHtml(i18n.t('support.custom_range_error'))}</p>
    `;

    const customInputWrap = customCard.querySelector<HTMLElement>('[data-ref="support-custom-input-wrap"]');
    const customInput = customCard.querySelector<HTMLInputElement>('[data-ref="input-support-custom-amount"]');
    const customPriceEl = customCard.querySelector<HTMLElement>('[data-ref="support-custom-price"]');
    const customErrorEl = customCard.querySelector<HTMLElement>('[data-ref="support-custom-error"]');

    customCard.addEventListener('click', (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest('[data-ref="support-custom-input-wrap"]')) {
        return;
      }
      if (selectedMode !== 'custom') {
        selectedMode = 'custom';
        errorBanner?.classList.add('is-hidden');
        renderOptions();
        updateSummary();
        invalidateGateway();
        const freshInput = optionsContainer.querySelector<HTMLInputElement>('[data-ref="input-support-custom-amount"]');
        freshInput?.focus();
      } else {
        customInput?.focus();
      }
    });

    customInput?.addEventListener('input', () => {
      customRawValue = customInput.value;
      const validCents = parseCustomAmountCents(customRawValue);
      const showError = customRawValue.trim().length > 0 && validCents === null;
      customInputWrap?.classList.toggle('is-invalid', showError);
      customErrorEl?.classList.toggle('is-hidden', !showError);
      if (customPriceEl) {
        customPriceEl.textContent = validCents !== null ? formatUsdFromCents(validCents) : 'USD';
      }
      errorBanner?.classList.add('is-hidden');
      updateSummary();
      invalidateGateway();
    });

    optionsContainer.appendChild(customCard);
  };

  const renderThanksState = () => {
    const formattedAmount = formatUsdFromCents(thanksAmountCents);
    if (thanksBadgeEl) {
      thanksBadgeEl.textContent = formattedAmount;
    }
    if (thanksTitleEl) {
      thanksTitleEl.textContent = thanksStatus === 'processing'
        ? i18n.t('support.thanks_processing_title')
        : i18n.t('support.thanks_title');
    }
    if (thanksDescEl) {
      thanksDescEl.textContent = thanksStatus === 'processing'
        ? i18n.t('support.thanks_processing_desc', { amount: formattedAmount })
        : i18n.t('support.thanks_desc', { amount: formattedAmount });
    }
  };

  const goToStep = (step: 1 | 2 | 3) => {
    currentStep = step;
    if (step === 3) {
      renderThanksState();
      gridEl?.classList.add('is-hidden');
      thanksStepEl?.classList.remove('is-hidden');
      renderIcons(container);
      return;
    }

    thanksStepEl?.classList.add('is-hidden');
    gridEl?.classList.remove('is-hidden');

    if (step === 1) {
      step1El?.classList.remove('is-hidden');
      step2El?.classList.add('is-hidden');
      btnNext?.classList.remove('is-hidden');
      btnSubmit?.classList.add('is-hidden');
    } else {
      step1El?.classList.add('is-hidden');
      step2El?.classList.remove('is-hidden');
      btnNext?.classList.add('is-hidden');
      btnSubmit?.classList.remove('is-hidden');
      void initializeGateway();
    }
    renderIcons(container);
  };

  const initializeGateway = async () => {
    const amountCents = getActiveAmountCents();
    if (isDisposed || isInitializing || paymentElement || amountCents === null) return;

    const myInitSeq = ++initSeq;
    isInitializing = true;

    if (btnSubmit) btnSubmit.disabled = true;
    if (loadingEl) loadingEl.classList.remove('is-hidden');
    if (errorBanner) errorBanner.classList.add('is-hidden');

    try {
      const res = await createSupportDonationIntentApi(amountCents);
      if (isDisposed || myInitSeq !== initSeq) return;

      if (!res.success || !res.clientSecret || !res.publishableKey || !res.paymentIntentId) {
        if (errorBanner) {
          errorBanner.textContent = res.error || i18n.t('support.init_error');
          errorBanner.classList.remove('is-hidden');
        }
        if (loadingEl) loadingEl.classList.add('is-hidden');
        return;
      }

      currentIntentId = res.paymentIntentId;
      stripe = await loadStripeSdk(res.publishableKey);
      if (isDisposed || myInitSeq !== initSeq) return;

      elements = stripe.elements({
        appearance: getStripeAppearance(),
        clientSecret: res.clientSecret,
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

      if (isDisposed || myInitSeq !== initSeq) {
        invalidateGateway();
        return;
      }

      if (mountPoint) {
        paymentElement.mount(mountPoint);
        paymentElement.on('ready', () => {
          if (isDisposed || myInitSeq !== initSeq) return;
          if (loadingEl) loadingEl.classList.add('is-hidden');
          if (btnSubmit) btnSubmit.disabled = false;
        });

        paymentElement.on('change', (e: any) => {
          if (isDisposed || myInitSeq !== initSeq) return;
          if (e.empty) {
            if (btnSubmit) btnSubmit.disabled = true;
          } else if (e.complete) {
            if (btnSubmit) btnSubmit.disabled = false;
            errorBanner?.classList.add('is-hidden');
          }
        });
      }
    } catch (err: any) {
      if (loadingEl) loadingEl.classList.add('is-hidden');
      if (errorBanner) {
        errorBanner.textContent = err?.message || i18n.t('support.init_error');
        errorBanner.classList.remove('is-hidden');
      }
    } finally {
      isInitializing = false;
    }
  };

  const handlePaymentSubmit = async () => {
    const amountCents = getActiveAmountCents();
    if (isSubmitting || !stripe || !elements || !currentIntentId || amountCents === null) return;

    isSubmitting = true;
    if (btnSubmit) btnSubmit.disabled = true;
    if (btnSubmitText) btnSubmitText.textContent = i18n.t('common.loading');
    if (errorBanner) errorBanner.classList.add('is-hidden');

    try {
      const userLang = navigator.language || 'es-ES';
      const detectedCountry = (userLang.includes('-') ? userLang.split('-')[1] : 'US').toUpperCase();
      const fallbackCountry = detectedCountry.length === 2 ? detectedCountry : 'US';
      const returnPath = i18n.localizePath('/support', i18n.getLanguage());
      const returnUrl = `${window.location.origin}${returnPath}${fromCanvasUuid ? `?from=${encodeURIComponent(fromCanvasUuid)}` : ''}`;

      const { error, paymentIntent } = await stripe.confirmPayment({
        confirmParams: {
          payment_method_data: {
            billing_details: {
              address: {
                country: fallbackCountry,
              },
            },
          },
          return_url: returnUrl,
        },
        elements,
        redirect: 'if_required',
      });

      if (error) {
        if (errorBanner) {
          errorBanner.textContent = error.message || i18n.t('common.error');
          errorBanner.classList.remove('is-hidden');
        }
        isSubmitting = false;
        if (btnSubmit) btnSubmit.disabled = false;
        updateSummary();
        return;
      }

      if (paymentIntent && paymentIntent.status === 'succeeded') {
        const confirmRes = await confirmSupportDonationApi(paymentIntent.id);
        if (!confirmRes.success) {
          if (errorBanner) {
            errorBanner.textContent = confirmRes.error || i18n.t('support.confirm_error');
            errorBanner.classList.remove('is-hidden');
          }
          isSubmitting = false;
          if (btnSubmit) btnSubmit.disabled = false;
          updateSummary();
          return;
        }

        thanksAmountCents = confirmRes.amountCents || amountCents;
        thanksStatus = confirmRes.status === 'processing' ? 'processing' : 'completed';
        showToast(i18n.t('support.payment_success_toast'), 'success');
        isSubmitting = false;
        invalidateGateway();
        goToStep(3);
      } else if (paymentIntent && paymentIntent.status === 'processing') {
        thanksAmountCents = amountCents;
        thanksStatus = 'processing';
        showToast(i18n.t('support.payment_processing_toast'), 'info');
        isSubmitting = false;
        invalidateGateway();
        goToStep(3);
      } else {
        if (errorBanner) {
          errorBanner.textContent = i18n.t('support.confirm_error');
          errorBanner.classList.remove('is-hidden');
        }
        isSubmitting = false;
        if (btnSubmit) btnSubmit.disabled = false;
        updateSummary();
      }
    } catch (err: any) {
      if (errorBanner) {
        errorBanner.textContent = err?.message || i18n.t('common.error');
        errorBanner.classList.remove('is-hidden');
      }
      isSubmitting = false;
      if (btnSubmit) btnSubmit.disabled = false;
      updateSummary();
    }
  };

  btnNext?.addEventListener('click', () => {
    if (getActiveAmountCents() === null) return;
    errorBanner?.classList.add('is-hidden');
    goToStep(2);
  });

  btnBackStep1?.addEventListener('click', () => {
    invalidateGateway();
    goToStep(1);
  });

  btnSubmit?.addEventListener('click', () => {
    void handlePaymentSubmit();
  });

  btnBackCanvas?.addEventListener('click', () => {
    if (fromCanvasUuid) {
      navigate(`/c/${encodeURIComponent(fromCanvasUuid)}`);
    } else {
      navigate('/');
    }
  });

  btnBackHome?.addEventListener('click', () => {
    navigate('/');
  });

  btnSupportAgain?.addEventListener('click', () => {
    invalidateGateway();
    goToStep(1);
    updateSummary();
  });

  renderOptions();
  updateSummary();

  if (redirectIntentId && redirectStatus) {
    const cleanParams = fromCanvasUuid ? `?from=${encodeURIComponent(fromCanvasUuid)}` : '';
    const cleanUrl = `${window.location.pathname}${cleanParams}`;
    window.history.replaceState({}, '', cleanUrl);

    if (redirectStatus === 'succeeded' || redirectStatus === 'processing') {
      const confirmRes = await confirmSupportDonationApi(redirectIntentId);
      if (!isDisposed && confirmRes.success) {
        thanksAmountCents = confirmRes.amountCents || 500;
        thanksStatus = confirmRes.status === 'processing' || redirectStatus === 'processing' ? 'processing' : 'completed';
        showToast(
          thanksStatus === 'processing'
            ? i18n.t('support.payment_processing_toast')
            : i18n.t('support.payment_success_toast'),
          thanksStatus === 'processing' ? 'info' : 'success'
        );
        goToStep(3);
      } else if (!isDisposed && errorBanner) {
        errorBanner.textContent = confirmRes.error || i18n.t('support.confirm_error');
        errorBanner.classList.remove('is-hidden');
      }
    } else if (redirectStatus === 'failed' && errorBanner) {
      errorBanner.textContent = i18n.t('support.confirm_error');
      errorBanner.classList.remove('is-hidden');
    }
  }

  registerViewCleanup(container, () => {
    isDisposed = true;
    invalidateGateway();
  });

  return container;
}

export {
  createSupportView
};
