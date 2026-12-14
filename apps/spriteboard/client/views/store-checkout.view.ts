import {
  type CoinPackage,
  confirmCoinPayment,
  createCoinPaymentIntent,
  getCoinPackages,
} from '../services/coins.service.js';
import { currentUser, linkedAccounts, setAuthState } from '../services/api.service.js';
import { escapeHtml } from '../utils/dom.util.js';
import { getStripeAppearance, loadStripeSdk } from '../services/stripe.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';
import { showToast } from '../services/toast.service.js';

async function createStoreCheckoutView(navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-wrapper component-wrapper--full';
  container.setAttribute('data-ref', 'store-checkout-wrapper');

  if (!currentUser) {
    showToast(i18n.t('checkout.login_required'), 'info');
    navigate('/login');
    return container;
  }

  const urlParams = new URLSearchParams(window.location.search);
  const rawPackId = urlParams.get('pack') || 'creator';

  let selectedPack: CoinPackage | null = null;
  try {
    const pkgRes = await getCoinPackages();
    if (pkgRes && pkgRes.ok && Array.isArray(pkgRes.packages)) {
      selectedPack = pkgRes.packages.find((p) => p.id === rawPackId) || pkgRes.packages[0] || null;
    }
  } catch {}

  if (!selectedPack) {
    showToast(i18n.t('store.checkout_invalid_pack'), 'error');
    navigate('/?openShop=coins');
    return container;
  }

  const packName = i18n.t(`store.pack_${selectedPack.id}_name`);
  const formattedPrice = `$${selectedPack.priceUsd.toFixed(2)}`;
  const coinsLabel = i18n.t('store.coins_amount', {
    count: selectedPack.totalCoins.toLocaleString(),
  });
  const payText = i18n.t('store.checkout_pay_btn', {
    currency: selectedPack.currency,
    price: formattedPrice,
  });

  container.innerHTML = `
    <div class="component-body component-body--scrollable" data-ref="store-checkout-scrollable">
      <div class="component-container component-container--wide" data-ref="store-checkout-container">
        <div class="component-grid component-grid--2-col" data-ref="store-checkout-grid">
          <div class="component-main" data-ref="store-checkout-main">
            <div class="component-step" data-ref="store-checkout-step">
              <button type="button" class="component-link component-link--back" data-ref="btn-back-to-store">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#arrow_back"></use></svg>
                <span>${escapeHtml(i18n.t('store.checkout_back'))}</span>
              </button>

              <h1 class="component-title component-title--lg" data-ref="store-checkout-title">${escapeHtml(i18n.t('store.checkout_title'))}</h1>

              <div class="component-list component-list--benefits">
                <div class="component-list-item">
                  <span class="component-list-item__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#check"></use></svg></span>
                  <span>${escapeHtml(i18n.t('store.checkout_benefit_instant'))}</span>
                </div>
                <div class="component-list-item">
                  <span class="component-list-item__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#check"></use></svg></span>
                  <span>${escapeHtml(i18n.t('store.checkout_benefit_stripe'))}</span>
                </div>
              </div>

              <div class="component-section">
                <h2 class="component-section__title">${escapeHtml(i18n.t('checkout.available_methods'))}</h2>
                <div class="component-list component-list--methods">
                  <div class="component-card component-card--method is-selected">
                    <div class="component-card__header">
                      <div class="component-card__left">
                        <div class="component-radio"></div>
                        <div class="component-icon-box">
                          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#credit_card"></use></svg>
                        </div>
                        <span class="component-card__name">${escapeHtml(i18n.t('checkout.credit_card'))}</span>
                      </div>
                    </div>
                    <div class="component-card__body">
                      <div class="component-elements-box">
                        <div class="component-elements-loading" data-ref="store-elements-loading">
                          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#sync"></use></svg>
                          <span>${escapeHtml(i18n.t('checkout.loading_gateway'))}</span>
                        </div>
                        <div data-ref="store-payment-mount-point"></div>
                      </div>
                      <div class="component-badge--secure">
                        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#verified_user"></use></svg>
                        <span>${escapeHtml(i18n.t('checkout.encrypted_badge'))}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="component-sidebar" data-ref="store-checkout-sidebar">
            <div class="component-card component-card--summary">
              <h3 class="component-card__title">${escapeHtml(i18n.t('store.checkout_summary_title'))}</h3>
              <div class="component-list component-list--summary">
                <div class="component-summary-row">
                  <span class="component-summary-row__title">${escapeHtml(packName)}</span>
                  <span class="component-summary-row__price">${escapeHtml(selectedPack.currency)} ${escapeHtml(formattedPrice)}</span>
                </div>
                <div class="component-summary-row__meta">${escapeHtml(coinsLabel)}</div>
                <div class="component-summary-row__meta">${escapeHtml(i18n.t('store.one_time_note'))}</div>
              </div>
            </div>

            <div class="component-card component-card--summary">
              <div class="component-price-row">
                <span class="component-price-row__label">${escapeHtml(i18n.t('checkout.total_due'))}</span>
                <span class="component-price-row__val">${escapeHtml(selectedPack.currency)} ${escapeHtml(formattedPrice)}</span>
              </div>

              <button type="button" class="component-button component-button--h55 component-button--black component-button--w-full" data-ref="btn-store-submit" disabled>
                <span data-ref="btn-store-submit-text">${escapeHtml(payText)}</span>
              </button>

              <div class="component-banner component-banner--danger is-hidden" data-ref="store-checkout-error"></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  renderIcons(container);

  const btnBack = container.querySelector<HTMLElement>('[data-ref="btn-back-to-store"]');
  const loadingEl = container.querySelector<HTMLElement>('[data-ref="store-elements-loading"]');
  const mountPoint = container.querySelector<HTMLElement>('[data-ref="store-payment-mount-point"]');
  const btnSubmit = container.querySelector<HTMLButtonElement>('[data-ref="btn-store-submit"]');
  const btnSubmitText = container.querySelector<HTMLElement>('[data-ref="btn-store-submit-text"]');
  const errorBanner = container.querySelector<HTMLElement>('[data-ref="store-checkout-error"]');

  let stripe: any = null;
  let elements: any = null;
  let paymentElement: any = null;
  let isSubmitting = false;

  btnBack?.addEventListener('click', () => {
    navigate('/?openShop=coins');
  });

  const initializeGateway = async (): Promise<void> => {
    try {
      const intentRes = await createCoinPaymentIntent(selectedPack!.id);
      if (!intentRes.ok || !intentRes.clientSecret || !intentRes.publishableKey) {
        if (errorBanner) {
          errorBanner.textContent = intentRes.error || i18n.t('common.error');
          errorBanner.classList.remove('is-hidden');
        }
        if (loadingEl) loadingEl.classList.add('is-hidden');
        return;
      }

      stripe = await loadStripeSdk(intentRes.publishableKey);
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

      if (mountPoint) {
        paymentElement.mount(mountPoint);
        paymentElement.on('ready', () => {
          if (loadingEl) loadingEl.classList.add('is-hidden');
          if (btnSubmit) btnSubmit.disabled = false;
        });
        paymentElement.on('change', (e: any) => {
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
        errorBanner.textContent = err?.message || i18n.t('common.error');
        errorBanner.classList.remove('is-hidden');
      }
    }
  };

  btnSubmit?.addEventListener('click', async () => {
    if (isSubmitting || !stripe || !elements) return;
    isSubmitting = true;
    if (btnSubmit) btnSubmit.disabled = true;
    if (btnSubmitText) btnSubmitText.textContent = i18n.t('common.loading');
    errorBanner?.classList.add('is-hidden');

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
          return_url: `${window.location.origin}/`,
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
        if (btnSubmitText) btnSubmitText.textContent = payText;
        return;
      }

      if (paymentIntent && (paymentIntent.status === 'succeeded' || paymentIntent.status === 'processing')) {
        const confirmRes = await confirmCoinPayment(paymentIntent.id);
        if (!confirmRes.ok) {
          if (errorBanner) {
            errorBanner.textContent = confirmRes.error || i18n.t('common.error');
            errorBanner.classList.remove('is-hidden');
          }
          isSubmitting = false;
          if (btnSubmit) btnSubmit.disabled = false;
          if (btnSubmitText) btnSubmitText.textContent = payText;
          return;
        }

        const nextCoins = Number(confirmRes.coinsBalance ?? 0);
        if (currentUser) {
          currentUser.coins_balance = nextCoins;
          setAuthState({ ...currentUser, coins_balance: nextCoins }, linkedAccounts);
        }

        showToast(
          i18n.t('store.checkout_success', {
            coins: selectedPack!.totalCoins.toLocaleString(),
          }),
          'success'
        );
        setTimeout(() => {
          navigate('/');
        }, 1200);
      } else {
        showToast(i18n.t('common.loading'), 'info');
        navigate('/');
      }
    } catch (err: any) {
      if (errorBanner) {
        errorBanner.textContent = err?.message || i18n.t('common.error');
        errorBanner.classList.remove('is-hidden');
      }
      isSubmitting = false;
      if (btnSubmit) btnSubmit.disabled = false;
      if (btnSubmitText) btnSubmitText.textContent = payText;
    }
  });

  void initializeGateway();

  return container;
}

export {
  createStoreCheckoutView,
};
