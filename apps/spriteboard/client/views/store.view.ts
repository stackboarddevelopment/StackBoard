import { type CoinPackage, getCoinPackages, getCoinsBalance } from '../services/coins.service.js';
import { currentUser } from '../services/api.service.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';

function renderPackageCard(pkg: CoinPackage): string {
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
    <div class="component-card component-card--plan component-card--store-pack ${isFeatured ? 'component-card--featured' : ''}" data-ref="coin-pack-card-${pkg.id}" data-pack-id="${pkg.id}">
      <div>
        <div class="component-card-section component-card-section--header">
          <div class="component-list-row__title">
            <h2 class="component-card-title">${escapeHtml(i18n.t(`store.pack_${pkg.id}_name`))}</h2>
            ${badgeHtml}
          </div>
          <p class="component-card-desc">${escapeHtml(i18n.t(`store.pack_${pkg.id}_desc`))}</p>
          <span class="component-card-storage-badge">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#diamond"></use></svg>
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
        <button type="button" class="component-card-button" data-action="buy-coin-pack" data-pack-id="${pkg.id}">
          ${escapeHtml(i18n.t('store.buy_button'))}
        </button>
      </div>
    </div>
  `;
}

async function createStoreView(navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--pricing component-container--store';
  container.setAttribute('data-ref', 'store-container');

  let packages: CoinPackage[] = [];
  let balance = currentUser?.coins_balance ?? 0;

  try {
    const [pkgRes, balRes] = await Promise.all([
      getCoinPackages(),
      currentUser ? getCoinsBalance().catch(() => null) : Promise.resolve(null),
    ]);
    if (pkgRes && pkgRes.ok && Array.isArray(pkgRes.packages)) {
      packages = pkgRes.packages;
    }
    if (balRes && balRes.ok) {
      balance = Number(balRes.coinsBalance ?? balRes.coins_balance ?? balance);
    }
  } catch {}

  const cardsHtml = packages.map((pkg) => renderPackageCard(pkg)).join('');

  container.innerHTML = `
    <div class="component-header" data-ref="store-header-block">
      <h1 class="component-title" data-ref="store-title">${escapeHtml(i18n.t('store.title'))}</h1>
      <p class="component-subtitle" data-ref="store-subtitle">${escapeHtml(i18n.t('store.subtitle'))}</p>
    </div>

    ${
      currentUser
        ? `<div class="component-bar--center">
             <div class="component-store-balance" data-ref="store-balance-pill">
               <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#diamond"></use></svg>
               <span data-ref="store-balance-text">${escapeHtml(i18n.t('store.balance_label', { count: balance.toLocaleString() }))}</span>
             </div>
           </div>`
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

  renderIcons(container);

  container.querySelectorAll<HTMLButtonElement>('[data-action="buy-coin-pack"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const packId = btn.getAttribute('data-pack-id') || '';
      if (!packId) return;
      if (!currentUser) {
        navigate('/login');
        return;
      }
      navigate(`/store/checkout?pack=${encodeURIComponent(packId)}`);
    });
  });

  return container;
}

export {
  createStoreView,
};
