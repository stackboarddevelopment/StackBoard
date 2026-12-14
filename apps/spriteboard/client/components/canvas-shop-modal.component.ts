import {
  buyPixelLimitPack,
  type CoinPackage,
  type CoinShopResponse,
  getCoinPackages,
  getCoinShop,
  type PixelLimitPack,
  type PixelLimitPackId,
} from '../services/coins.service.js';
import { currentUser, linkedAccounts, setAuthState } from '../services/api.service.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from './modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

type CanvasShopTab = 'coins' | 'upgrades';

interface CanvasShopPurchaseResult {
  availablePixels: number;
  bonusPixelBatch: number;
  coinsBalance: number;
  maxBatch: number;
}

interface CanvasShopModalOptions {
  currentMaxBatch?: number;
  initialTab?: CanvasShopTab;
  navigate?: (path: string) => void;
  onPurchased?: (result: CanvasShopPurchaseResult) => void;
}

function renderCoinPackCard(pkg: CoinPackage): string {
  const isFeatured = pkg.badgeType === 'popular' || pkg.badgeType === 'best_value';
  const badgeHtml =
    pkg.badgeType === 'popular'
      ? `<span class="component-badge component-badge--sm component-badge--info">${escapeHtml(i18n.t('store.badge_popular'))}</span>`
      : pkg.badgeType === 'best_value'
        ? `<span class="component-badge component-badge--sm component-badge--success">${escapeHtml(i18n.t('store.badge_best_value'))}</span>`
        : '';

  const bonusHtml =
    pkg.bonusCoins > 0
      ? `<span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('store.bonus_badge', { percent: pkg.bonusPercent }))}</span>`
      : '';

  const breakdownText =
    pkg.bonusCoins > 0
      ? i18n.t('store.bonus_breakdown', {
          base: pkg.baseCoins.toLocaleString(),
          bonus: pkg.bonusCoins.toLocaleString(),
        })
      : i18n.t('store.no_bonus');

  return `
    <div class="component-card component-card--plan component-card--store-pack ${isFeatured ? 'component-card--featured' : ''}" data-ref="coin-pack-card-${escapeHtml(pkg.id)}" data-pack-id="${escapeHtml(pkg.id)}">
      <div>
        <div class="component-card-section component-card-section--header">
          <div class="component-list-row__title">
            <h2 class="component-card-title">${escapeHtml(i18n.t(`store.pack_${pkg.id}_name`))}</h2>
            ${badgeHtml}
          </div>
          <p class="component-card-desc">${escapeHtml(i18n.t(`store.pack_${pkg.id}_desc`))}</p>
          <span class="component-card-storage-badge">
            <span class="component-icon">diamond</span>
            <span>${escapeHtml(i18n.t('store.coins_amount', { count: pkg.totalCoins.toLocaleString() }))}</span>
            ${bonusHtml}
          </span>
        </div>

        <div class="component-card-section component-card-section--price">
          <div class="component-card-price-label">${escapeHtml(breakdownText)}</div>
          <div class="component-card-price-container">
            <span class="component-card-price">$${pkg.priceUsd.toFixed(2)}</span>
            <span class="component-card-period">${escapeHtml(i18n.t('store.one_time_note'))}</span>
          </div>
        </div>
      </div>

      <div class="component-card-section component-card-section--action">
        <button type="button" class="component-card-button" data-action="buy-coin-pack" data-pack-id="${escapeHtml(pkg.id)}">
          ${escapeHtml(i18n.t('store.buy_button'))}
        </button>
      </div>
    </div>
  `;
}

function openCanvasShopModal(options: CanvasShopModalOptions = {}): void {
  const modal = openModal({
    bodyHtml: '<div class="component-explorer" data-ref="canvas-shop-root"></div>',
    description: i18n.t('shop.subtitle'),
    showCancel: false,
    showConfirm: false,
    size: 'explorer',
    title: i18n.t('shop.title'),
  });

  const root = modal.body.querySelector<HTMLElement>('[data-ref="canvas-shop-root"]');
  if (!root) {
    return;
  }

  let activeTab: CanvasShopTab = options.initialTab === 'coins' ? 'coins' : 'upgrades';
  let isLoading = true;
  let loadError = '';
  let buyingPackId: PixelLimitPackId | null = null;
  let shopData: CoinShopResponse | null = null;
  let coinPackages: CoinPackage[] = [];
  let coinsBalance = Number(currentUser?.coins_balance ?? 0);
  let bonusPixelBatch = 0;
  let maxBatch = Number(options.currentMaxBatch ?? 10);
  let maxBonusPixelBatch = 200;

  const renderUpgradesTab = (loggedIn: boolean): string => {
    const packs: PixelLimitPack[] = shopData?.pixelPacks || [];
    const packsHtml = packs
      .map((pack) => {
        const exceedsMax = bonusPixelBatch + pack.extraPixels > maxBonusPixelBatch;
        const canAfford = !loggedIn || coinsBalance >= pack.coinCost;
        const isBuying = buyingPackId === pack.id;
        const isDisabled = !loggedIn || exceedsMax || !canAfford || buyingPackId !== null;

        let badgeClass = 'component-badge--neutral';
        if (loggedIn && canAfford && !exceedsMax) {
          badgeClass = 'component-badge--warning';
        }

        const btnLabel = isBuying
          ? i18n.t('shop.buying_btn')
          : exceedsMax
            ? i18n.t('shop.max_reached_badge')
            : i18n.t('shop.buy_btn');

        return `
          <div class="component-list-row" data-ref="shop-pack-row-${escapeHtml(pack.id)}">
            <div class="component-list-row__main">
              <div class="component-list-row__title">
                <span class="component-icon">bolt</span>
                <span>${escapeHtml(i18n.t('shop.pack_title', { count: pack.extraPixels }))}</span>
                <span class="component-badge component-badge--sm ${badgeClass}">
                  ${escapeHtml(i18n.t('shop.pack_cost', { cost: pack.coinCost.toLocaleString() }))}
                </span>
              </div>
              <div class="component-list-row__meta">
                <span>${escapeHtml(i18n.t('shop.pack_desc', { count: pack.extraPixels }))}</span>
              </div>
            </div>
            <div class="component-list-row__actions">
              <button
                type="button"
                class="component-button component-button--h34 component-button--black"
                data-action="buy-pixel-pack"
                data-pack-id="${escapeHtml(pack.id)}"
                ${isDisabled ? 'disabled' : ''}
              >
                ${escapeHtml(btnLabel)}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="component-stats-grid" data-ref="shop-stats-grid">
        <div class="component-stat-card">
          <span class="component-stat-card__label">${escapeHtml(i18n.t('shop.balance_label'))}</span>
          <span class="component-stat-card__value" data-ref="shop-balance-value">${escapeHtml(coinsBalance.toLocaleString())}</span>
        </div>
        <div class="component-stat-card">
          <span class="component-stat-card__label">${escapeHtml(i18n.t('shop.current_limit_label'))}</span>
          <span class="component-stat-card__value" data-ref="shop-limit-value">${escapeHtml(i18n.t('shop.pixels_unit', { count: maxBatch }))}</span>
        </div>
        <div class="component-stat-card">
          <span class="component-stat-card__label">${escapeHtml(i18n.t('shop.bonus_progress_label'))}</span>
          <span class="component-stat-card__value" data-ref="shop-bonus-value">${escapeHtml(i18n.t('shop.bonus_ratio', { bonus: bonusPixelBatch, max: maxBonusPixelBatch }))}</span>
        </div>
      </div>

      ${
        !loggedIn
          ? `<div class="component-banner component-banner--neutral" data-ref="shop-guest-notice">${escapeHtml(i18n.t('shop.login_required'))}</div>`
          : ''
      }

      <div class="component-list" data-ref="shop-packs-list">${packsHtml}</div>
    `;
  };

  const renderCoinsTab = (loggedIn: boolean): string => {
    const cardsHtml = coinPackages.map((pkg) => renderCoinPackCard(pkg)).join('');

    return `
      ${
        !loggedIn
          ? `<div class="component-banner component-banner--neutral" data-ref="shop-coins-guest-notice">${escapeHtml(i18n.t('shop.login_required'))}</div>`
          : ''
      }

      <div class="component-grid--store" data-ref="store-packs-grid">
        ${cardsHtml}
      </div>

      <div class="component-group component-group--legal" data-ref="store-legal-group">
        <div class="component-item component-item--stacked">
          <div class="component-item__content">
            <div class="component-item__text">
              <h3 class="component-item__title">${escapeHtml(i18n.t('store.legal_title'))}</h3>
              <p class="component-item__desc">${escapeHtml(i18n.t('store.legal_note'))}</p>
            </div>
          </div>
        </div>
      </div>
    `;
  };

  const render = (): void => {
    const loggedIn = Boolean(currentUser);
    const topTitle = activeTab === 'upgrades' ? i18n.t('shop.section_pixel_upgrades') : i18n.t('shop.buy_coins_btn');
    const topActionHtml =
      activeTab === 'upgrades'
        ? `<button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="shop-buy-coins-btn" data-action="shop-tab-coins">
             <span class="component-icon">diamond</span>
             <span>${escapeHtml(i18n.t('shop.buy_coins_btn'))}</span>
           </button>`
        : `<span class="component-badge component-badge--sm component-badge--neutral">${escapeHtml(i18n.t('store.one_time_note'))}</span>`;

    const bottomHtml = isLoading
      ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('common.loading'))}</div></div>`
      : loadError
        ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(loadError)}</div></div>`
        : activeTab === 'upgrades'
          ? renderUpgradesTab(loggedIn)
          : renderCoinsTab(loggedIn);

    root.innerHTML = `
      <aside class="component-explorer__sidebar" data-ref="shop-sidebar">
        <div class="component-explorer__sidebar-top">
          <div class="component-explorer__heading">
            <h2 class="component-explorer__title">${escapeHtml(i18n.t('shop.title'))}</h2>
            <p class="component-explorer__subtitle">${escapeHtml(i18n.t('shop.subtitle'))}</p>
          </div>
          <nav class="component-explorer__nav" data-ref="shop-sidebar-nav">
            <button
              type="button"
              class="component-menu__item ${activeTab === 'upgrades' ? 'is-active' : ''}"
              data-action="shop-tab-upgrades"
            >
              <span class="component-menu__item-icon">
                <span class="component-icon">bolt</span>
              </span>
              <span class="component-menu__item-text">${escapeHtml(i18n.t('shop.section_pixel_upgrades'))}</span>
            </button>
            <button
              type="button"
              class="component-menu__item ${activeTab === 'coins' ? 'is-active' : ''}"
              data-action="shop-tab-coins"
            >
              <span class="component-menu__item-icon">
                <span class="component-icon">diamond</span>
              </span>
              <span class="component-menu__item-text">${escapeHtml(i18n.t('shop.buy_coins_btn'))}</span>
            </button>
          </nav>
        </div>
        ${
          loggedIn
            ? `<div class="component-explorer__sidebar-footer">
                 <div class="component-store-balance" data-ref="shop-sidebar-balance">
                   <span class="component-icon">diamond</span>
                   <span>${escapeHtml(i18n.t('store.balance_label', { count: coinsBalance.toLocaleString() }))}</span>
                 </div>
               </div>`
            : ''
        }
      </aside>
      <section class="component-explorer__main" data-ref="shop-main">
        <div class="component-explorer__top" data-ref="shop-explorer-top">
          <h3 class="component-explorer__top-title" data-ref="shop-top-title">${escapeHtml(topTitle)}</h3>
          ${topActionHtml}
        </div>
        <div class="component-explorer__bottom" data-ref="shop-explorer-bottom">
          ${bottomHtml}
        </div>
      </section>
    `;

    renderIcons(root);

    root.querySelectorAll<HTMLElement>('[data-action="shop-tab-upgrades"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (activeTab !== 'upgrades') {
          activeTab = 'upgrades';
          render();
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-action="shop-tab-coins"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (activeTab !== 'coins') {
          activeTab = 'coins';
          render();
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="buy-coin-pack"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const packId = btn.getAttribute('data-pack-id') || '';
        if (!packId) return;
        modal.close();
        if (!currentUser) {
          options.navigate?.('/login');
          return;
        }
        options.navigate?.(`/store/checkout?pack=${encodeURIComponent(packId)}`);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="buy-pixel-pack"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const packId = btn.getAttribute('data-pack-id') as PixelLimitPackId | null;
        if (!packId || buyingPackId !== null) {
          return;
        }
        if (!currentUser) {
          toast.info(i18n.t('shop.login_required'));
          return;
        }
        const packs = shopData?.pixelPacks || [];
        const pack = packs.find((p) => p.id === packId);
        if (!pack) {
          return;
        }
        if (coinsBalance < pack.coinCost) {
          toast.error(i18n.t('shop.insufficient_coins', { cost: pack.coinCost }));
          return;
        }

        buyingPackId = packId;
        render();

        try {
          const res = await buyPixelLimitPack(packId);
          if (!res.ok) {
            toast.error(res.error || i18n.t('common.error'));
            buyingPackId = null;
            render();
            return;
          }

          coinsBalance = Number(res.coinsBalance ?? res.coins_balance ?? coinsBalance);
          bonusPixelBatch = Number(res.bonusPixelBatch ?? bonusPixelBatch);
          maxBatch = Number(res.maxBatch ?? maxBatch);
          maxBonusPixelBatch = Number(res.maxBonusPixelBatch ?? maxBonusPixelBatch);

          if (currentUser) {
            setAuthState({ ...currentUser, coins_balance: coinsBalance }, linkedAccounts);
          }

          options.onPurchased?.({
            availablePixels: Number(res.availablePixels ?? maxBatch),
            bonusPixelBatch,
            coinsBalance,
            maxBatch,
          });

          toast.success(i18n.t('shop.purchase_success', { maxBatch }));
        } catch (err) {
          toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
        } finally {
          buyingPackId = null;
          render();
        }
      });
    });
  };

  render();

  void (async () => {
    try {
      const [data, packagesRes] = await Promise.all([
        getCoinShop(),
        getCoinPackages(),
      ]);
      if (!data.ok) {
        loadError = data.error || i18n.t('common.error');
      } else {
        shopData = data;
        maxBonusPixelBatch = Number(data.maxBonusPixelBatch ?? 200);
        if (typeof data.coinsBalance === 'number') {
          coinsBalance = data.coinsBalance;
        }
        if (typeof data.bonusPixelBatch === 'number') {
          bonusPixelBatch = data.bonusPixelBatch;
        }
        if (typeof data.maxBatch === 'number') {
          maxBatch = data.maxBatch;
        }
      }
      if (packagesRes && packagesRes.ok && Array.isArray(packagesRes.packages)) {
        coinPackages = packagesRes.packages;
      }
    } catch (err) {
      loadError = err instanceof Error ? err.message : i18n.t('common.error');
    } finally {
      isLoading = false;
      render();
    }
  })();
}

export { openCanvasShopModal };

export type {
  CanvasShopModalOptions,
  CanvasShopPurchaseResult,
  CanvasShopTab,
};
