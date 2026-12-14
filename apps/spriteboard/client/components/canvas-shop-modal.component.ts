import {
  type CoinShopResponse,
  type PixelLimitPack,
  type PixelLimitPackId,
  buyPixelLimitPack,
  getCoinShop,
} from '../services/coins.service.js';
import { currentUser, linkedAccounts, setAuthState } from '../services/api.service.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from './modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface CanvasShopPurchaseResult {
  availablePixels: number;
  bonusPixelBatch: number;
  coinsBalance: number;
  maxBatch: number;
}

interface CanvasShopModalOptions {
  currentMaxBatch?: number;
  navigate?: (path: string) => void;
  onPurchased?: (result: CanvasShopPurchaseResult) => void;
}

function openCanvasShopModal(options: CanvasShopModalOptions = {}): void {
  const modal = openModal({
    bodyHtml: '<div class="component-stack" data-ref="canvas-shop-root"></div>',
    description: i18n.t('shop.subtitle'),
    showCancel: false,
    showConfirm: false,
    size: 'lg',
    title: i18n.t('shop.title'),
  });

  const root = modal.body.querySelector<HTMLElement>('[data-ref="canvas-shop-root"]');
  if (!root) {
    return;
  }

  let isLoading = true;
  let loadError = '';
  let buyingPackId: PixelLimitPackId | null = null;
  let shopData: CoinShopResponse | null = null;
  let coinsBalance = Number(currentUser?.coins_balance ?? 0);
  let bonusPixelBatch = 0;
  let maxBatch = Number(options.currentMaxBatch ?? 10);
  let maxBonusPixelBatch = 200;

  const render = (): void => {
    if (isLoading) {
      root.innerHTML = `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('common.loading'))}</div></div>`;
      return;
    }

    if (loadError) {
      root.innerHTML = `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(loadError)}</div></div>`;
      return;
    }

    const packs: PixelLimitPack[] = shopData?.pixelPacks || [];
    const loggedIn = Boolean(currentUser);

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

    root.innerHTML = `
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
          ? `<div class="component-list-row" data-ref="shop-guest-notice">
               <div class="component-list-row__main">
                 <div class="component-list-row__meta">${escapeHtml(i18n.t('shop.login_required'))}</div>
               </div>
             </div>`
          : ''
      }

      <div class="component-toolbar-row">
        <div class="component-list-row__main">
          <div class="component-list-row__title">${escapeHtml(i18n.t('shop.section_pixel_upgrades'))}</div>
        </div>
        <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="shop-buy-coins-btn">
          <span class="component-icon">diamond</span>
          <span>${escapeHtml(i18n.t('shop.buy_coins_btn'))}</span>
        </button>
      </div>

      <div class="component-list" data-ref="shop-packs-list">${packsHtml}</div>
    `;

    renderIcons(root);

    root.querySelector<HTMLElement>('[data-ref="shop-buy-coins-btn"]')?.addEventListener('click', () => {
      modal.close();
      if (options.navigate) {
        options.navigate('/store');
      }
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
        const pack = packs.find((p) => p.id === packId);
        if (!pack) {
          return;
        }
        if (coinsBalance < pack.coinCost) {
          toast.error(i18n.t('shop.insufficient_coins', { cost: pack.coinCost }));
          return;
        }

        buyingPackId = packId;
        modal.clearError();
        render();

        try {
          const res = await buyPixelLimitPack(packId);
          if (!res.ok) {
            modal.showError(res.error || i18n.t('common.error'));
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
          modal.showError(err instanceof Error ? err.message : i18n.t('common.error'));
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
      const data = await getCoinShop();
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
    } catch (err) {
      loadError = err instanceof Error ? err.message : i18n.t('common.error');
    } finally {
      isLoading = false;
      render();
    }
  })();
}

export { openCanvasShopModal };

export type { CanvasShopModalOptions, CanvasShopPurchaseResult };
