import {
  type ActiveHqShield,
  buyContentPack,
  buyGadgetPack,
  buyHqShield,
  buyPixelLimitPack,
  type CoinPackage,
  type CoinPackageId,
  type CoinShopResponse,
  type ContentPack,
  type ContentPackId,
  type GadgetId,
  type GadgetPack,
  getCoinPackages,
  getCoinShop,
  type PixelLimitPack,
  type PixelLimitPackId,
} from '../services/coins.service.js';
import { currentUser, linkedAccounts, setAuthState } from '../services/api.service.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openConfirmModal, openModal } from './modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

type CanvasShopTab = 'coins' | 'content';

interface CanvasShopPurchaseResult {
  availablePixels: number;
  bonusPixelBatch: number;
  coinsBalance: number;
  maxBatch: number;
}

interface CanvasContentPurchaseResult {
  coinsBalance: number;
  packId: ContentPackId;
  unlockedItems: string[];
}

interface CanvasGadgetPurchaseResult {
  coinsBalance: number;
  gadgetId: GadgetId;
  gadgets: Record<string, number>;
}

interface CanvasShieldActivatedResult {
  coinsBalance: number;
  shield: ActiveHqShield;
}

interface CanvasShopModalOptions {
  currentMaxBatch?: number;
  initialTab?: CanvasShopTab;
  navigate?: (path: string) => void;
  onContentPurchased?: (result: CanvasContentPurchaseResult) => void;
  onGadgetPurchased?: (result: CanvasGadgetPurchaseResult) => void;
  onPurchased?: (result: CanvasShopPurchaseResult) => void;
  onShieldActivated?: (result: CanvasShieldActivatedResult) => void;
}

interface ShopCardTag {
  icon?: string;
  label: string;
}

interface ShopMediaCardConfig {
  action:
    | 'buy-coin-pack'
    | 'buy-content-pack'
    | 'buy-gadget-pack'
    | 'buy-hq-shield'
    | 'buy-pixel-pack';
  disabled?: boolean;
  imageUrl: string;
  packId: string;
  priceIcon?: string;
  priceLabel: string;
  priceState?: 'default' | 'disabled' | 'owned';
  refName: string;
  tags: ShopCardTag[];
  title: string;
}

const CONTENT_PACK_IMAGES: Record<ContentPackId, string> = {
  palette_expanded_16: '/images/shop/palette-expanded-16.svg',
};

const GADGET_IMAGES: Record<GadgetId, string> = {
  grenade: '/images/shop/gadget-grenade.svg',
  missile_barrage: '/images/shop/gadget-missile-barrage.svg',
  nuclear_bomb: '/images/shop/gadget-nuclear-bomb.svg',
  orbital_laser: '/images/shop/gadget-orbital-laser.svg',
  tactical_missile: '/images/shop/gadget-tactical-missile.svg',
};

const HQ_SHIELD_IMAGE = '/images/shop/hq-shield-24h.svg';

const PIXEL_PACK_IMAGES: Record<PixelLimitPackId, string> = {
  pixels_15: '/images/shop/pixels-15.svg',
  pixels_35: '/images/shop/pixels-35.svg',
  pixels_5: '/images/shop/pixels-5.svg',
  pixels_75: '/images/shop/pixels-75.svg',
};

const COIN_PACK_IMAGES: Record<CoinPackageId, string> = {
  alliance: '/images/shop/coins-alliance.svg',
  builder: '/images/shop/coins-builder.svg',
  creator: '/images/shop/coins-creator.svg',
  legend: '/images/shop/coins-legend.svg',
  starter: '/images/shop/coins-starter.svg',
};

function renderShopMediaCard(card: ShopMediaCardConfig): string {
  let priceModifier = 'component-card--shop-item__badge--price';
  if (card.priceState === 'owned') {
    priceModifier = 'component-card--shop-item__badge--owned';
  } else if (card.priceState === 'disabled') {
    priceModifier = 'component-card--shop-item__badge--disabled';
  }

  const tagsHtml = card.tags
    .map(
      (tag) => `
        <span class="component-card--shop-item__tag">
          ${tag.icon ? `<span class="component-icon">${escapeHtml(tag.icon)}</span>` : ''}
          <span>${escapeHtml(tag.label)}</span>
        </span>
      `
    )
    .join('');

  return `
    <button
      type="button"
      class="component-card--shop-item"
      data-ref="${escapeHtml(card.refName)}"
      data-action="${escapeHtml(card.action)}"
      data-pack-id="${escapeHtml(card.packId)}"
      aria-label="${escapeHtml(card.title)}"
      ${card.disabled ? 'disabled' : ''}
    >
      <img
        class="component-card--shop-item__img"
        src="${escapeHtml(card.imageUrl)}"
        alt="${escapeHtml(card.title)}"
        loading="lazy"
      />
      <div class="component-card--shop-item__scrim" aria-hidden="true"></div>
      <div class="component-card--shop-item__top">
        <span class="component-card--shop-item__badge">${escapeHtml(card.title)}</span>
        <span class="component-card--shop-item__badge ${priceModifier}">
          ${card.priceIcon ? `<span class="component-icon">${escapeHtml(card.priceIcon)}</span>` : ''}
          <span>${escapeHtml(card.priceLabel)}</span>
        </span>
      </div>
      <div class="component-card--shop-item__bottom">
        ${tagsHtml}
      </div>
    </button>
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

  let activeTab: CanvasShopTab = options.initialTab === 'coins' ? 'coins' : 'content';
  let isLoading = true;
  let loadError = '';
  let buyingPackId: PixelLimitPackId | null = null;
  let buyingContentId: ContentPackId | null = null;
  let buyingGadgetId: GadgetId | null = null;
  let buyingShield = false;
  let shopData: CoinShopResponse | null = null;
  let coinPackages: CoinPackage[] = [];
  let unlockedItems = new Set<string>();
  let gadgets: Record<string, number> = {};
  let myAllianceHasHq = false;
  let myAllianceShield: ActiveHqShield | null = null;
  let coinsBalance = Number(currentUser?.coins_balance ?? 0);
  let bonusPixelBatch = 0;
  let maxBatch = Number(options.currentMaxBatch ?? 10);
  let maxBonusPixelBatch = 200;

  const isBusy = (): boolean =>
    buyingPackId !== null || buyingContentId !== null || buyingGadgetId !== null || buyingShield;

  const renderContentTab = (loggedIn: boolean): string => {
    const contentPacks: ContentPack[] = shopData?.contentPacks || [];
    const gadgetPacks: GadgetPack[] = shopData?.gadgetPacks || [];
    const hqShieldPack = shopData?.hqShieldPack || null;
    const pixelPacks: PixelLimitPack[] = shopData?.pixelPacks || [];

    const contentCardsHtml = contentPacks
      .map((pack) => {
        const isOwned = loggedIn && unlockedItems.has(pack.id);
        const canAfford = !loggedIn || coinsBalance >= pack.coinCost;
        const isBuying = buyingContentId === pack.id;

        const tags: ShopCardTag[] = [
          {
            icon: 'palette',
            label: i18n.t('shop.badge_colors_short', { count: pack.colors.length }),
          },
        ];
        if (pack.features?.includes('eyedropper')) {
          tags.push({
            icon: 'colorize',
            label: i18n.t('shop.badge_eyedropper_short'),
          });
        }
        if (pack.features?.includes('hex_picker')) {
          tags.push({
            icon: 'tune',
            label: i18n.t('shop.badge_hex_picker_short'),
          });
        }

        const priceLabel = isOwned
          ? i18n.t('shop.already_owned_btn')
          : isBuying
            ? i18n.t('shop.buying_btn')
            : pack.coinCost.toLocaleString();

        return renderShopMediaCard({
          action: 'buy-content-pack',
          disabled: isOwned || isBusy(),
          imageUrl: CONTENT_PACK_IMAGES[pack.id] || '/images/shop/palette-expanded-16.svg',
          packId: pack.id,
          priceIcon: isOwned || isBuying ? undefined : 'diamond',
          priceLabel,
          priceState: isOwned ? 'owned' : !canAfford && loggedIn ? 'disabled' : 'default',
          refName: `content-pack-card-${pack.id}`,
          tags,
          title: i18n.t(`shop.content_pack_${pack.id}_name`),
        });
      })
      .join('');

    const gadgetCardsHtml = gadgetPacks
      .map((pack) => {
        const ownedQty = loggedIn ? Number(gadgets[pack.id] || 0) : 0;
        const maxReached = ownedQty + pack.quantity > pack.maxStack;
        const canAfford = !loggedIn || coinsBalance >= pack.coinCost;
        const isBuying = buyingGadgetId === pack.id;

        const qtyTag =
          pack.quantity > 1
            ? i18n.t('shop.badge_gadget_pack', { qty: pack.quantity })
            : i18n.t('shop.badge_gadget_single');

        const tags: ShopCardTag[] = [
          {
            icon: 'rocket_launch',
            label: qtyTag,
          },
          {
            label: i18n.t('shop.badge_gadget_cd', { seconds: pack.cooldownSeconds }),
          },
        ];
        if (ownedQty > 0) {
          tags.push({
            label: i18n.t('shop.badge_gadget_owned', { count: ownedQty }),
          });
        }

        const priceLabel = maxReached
          ? i18n.t('shop.max_reached_badge')
          : isBuying
            ? i18n.t('shop.buying_btn')
            : pack.coinCost.toLocaleString();

        return renderShopMediaCard({
          action: 'buy-gadget-pack',
          disabled: maxReached || isBusy(),
          imageUrl: GADGET_IMAGES[pack.id] || '/images/shop/gadget-grenade.svg',
          packId: pack.id,
          priceIcon: maxReached || isBuying ? undefined : 'diamond',
          priceLabel,
          priceState: maxReached || (!canAfford && loggedIn) ? 'disabled' : 'default',
          refName: `gadget-pack-card-${pack.id}`,
          tags,
          title: i18n.t(`shop.gadget_${pack.id}_name`),
        });
      })
      .join('');

    const shieldCardHtml = hqShieldPack
      ? (() => {
          const isShielded = Boolean(loggedIn && myAllianceShield);
          const canAfford = !loggedIn || coinsBalance >= hqShieldPack.coinCost;
          const priceLabel = isShielded
            ? i18n.t('shop.shield_active_badge')
            : buyingShield
              ? i18n.t('shop.buying_btn')
              : hqShieldPack.coinCost.toLocaleString();

          return renderShopMediaCard({
            action: 'buy-hq-shield',
            disabled: isShielded || isBusy(),
            imageUrl: HQ_SHIELD_IMAGE,
            packId: hqShieldPack.id,
            priceIcon: isShielded || buyingShield ? undefined : 'diamond',
            priceLabel,
            priceState: isShielded
              ? 'owned'
              : (!canAfford || !myAllianceHasHq) && loggedIn
                ? 'disabled'
                : 'default',
            refName: 'hq-shield-pack-card',
            tags: [
              {
                icon: 'shield',
                label: i18n.t('shop.badge_shield_24h'),
              },
            ],
            title: i18n.t('shop.hq_shield_24h_name'),
          });
        })()
      : '';

    const pixelCardsHtml = pixelPacks
      .map((pack) => {
        const exceedsMax = bonusPixelBatch + pack.extraPixels > maxBonusPixelBatch;
        const canAfford = !loggedIn || coinsBalance >= pack.coinCost;
        const isBuying = buyingPackId === pack.id;

        const priceLabel = exceedsMax
          ? i18n.t('shop.max_reached_badge')
          : isBuying
            ? i18n.t('shop.buying_btn')
            : pack.coinCost.toLocaleString();

        return renderShopMediaCard({
          action: 'buy-pixel-pack',
          disabled: exceedsMax || isBusy(),
          imageUrl: PIXEL_PACK_IMAGES[pack.id] || '/images/shop/pixels-5.svg',
          packId: pack.id,
          priceIcon: exceedsMax || isBuying ? undefined : 'diamond',
          priceLabel,
          priceState: exceedsMax || (!canAfford && loggedIn) ? 'disabled' : 'default',
          refName: `shop-pack-card-${pack.id}`,
          tags: [
            {
              icon: 'bolt',
              label: i18n.t('shop.badge_pixel_boost', { count: pack.extraPixels }),
            },
          ],
          title: i18n.t('shop.pack_title', { count: pack.extraPixels }),
        });
      })
      .join('');

    return `
      <div class="component-grid--shop" data-ref="shop-content-grid">
        ${contentCardsHtml}
        ${gadgetCardsHtml}
        ${shieldCardHtml}
        ${pixelCardsHtml}
      </div>
    `;
  };

  const renderCoinsTab = (): string => {
    const cardsHtml = coinPackages
      .map((pkg) => {
        const tags: ShopCardTag[] = [
          {
            icon: 'diamond',
            label: i18n.t('store.coins_amount', { count: pkg.totalCoins.toLocaleString() }),
          },
        ];
        if (pkg.bonusCoins > 0) {
          tags.push({
            label: i18n.t('shop.badge_bonus_coins', { bonus: pkg.bonusCoins.toLocaleString() }),
          });
        }

        return renderShopMediaCard({
          action: 'buy-coin-pack',
          imageUrl: COIN_PACK_IMAGES[pkg.id] || '/images/shop/coins-starter.svg',
          packId: pkg.id,
          priceLabel: `$${pkg.priceUsd.toFixed(2)}`,
          priceState: 'default',
          refName: `coin-pack-card-${pkg.id}`,
          tags,
          title: i18n.t(`store.pack_${pkg.id}_name`),
        });
      })
      .join('');

    return `
      <div class="component-grid--shop" data-ref="shop-coins-grid">
        ${cardsHtml}
      </div>
    `;
  };

  const render = (): void => {
    const loggedIn = Boolean(currentUser);
    const topTitle =
      activeTab === 'content'
        ? i18n.t('shop.section_content_title')
        : i18n.t('shop.section_coins');

    const topActionHtml = loggedIn
      ? `<button
           type="button"
           class="component-button component-button--h34 component-button--secondary component-button--balance"
           data-ref="shop-top-balance"
           data-action="shop-tab-coins"
           data-tooltip="${escapeHtml(i18n.t('store.balance_label', { count: coinsBalance.toLocaleString() }))}"
           data-tooltip-placement="bottom"
           aria-label="${escapeHtml(i18n.t('store.balance_label', { count: coinsBalance.toLocaleString() }))}"
         >
           <span class="component-icon">diamond</span>
           <span>${escapeHtml(coinsBalance.toLocaleString())}</span>
         </button>`
      : '';

    const bottomHtml = isLoading
      ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('common.loading'))}</div></div>`
      : loadError
        ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(loadError)}</div></div>`
        : activeTab === 'content'
          ? renderContentTab(loggedIn)
          : renderCoinsTab();

    root.innerHTML = `
      <aside class="component-explorer__sidebar" data-ref="shop-sidebar">
        <div class="component-explorer__top" data-ref="shop-sidebar-top">
          <div class="component-title-badge" data-ref="shop-sidebar-title-badge">
            <span class="component-title-badge__text" data-ref="shop-sidebar-title">${escapeHtml(i18n.t('shop.title'))}</span>
          </div>
        </div>
        <div class="component-explorer__bottom component-explorer__bottom--sidebar" data-ref="shop-sidebar-bottom">
          <nav class="component-explorer__nav" data-ref="shop-sidebar-nav">
            <button
              type="button"
              class="component-menu__item ${activeTab === 'content' ? 'is-active' : ''}"
              data-action="shop-tab-content"
            >
              <span class="component-menu__item-icon">
                <span class="component-icon">apps</span>
              </span>
              <span class="component-menu__item-text">${escapeHtml(i18n.t('shop.section_content'))}</span>
            </button>
            <button
              type="button"
              class="component-menu__item ${activeTab === 'coins' ? 'is-active' : ''}"
              data-action="shop-tab-coins"
            >
              <span class="component-menu__item-icon">
                <span class="component-icon">diamond</span>
              </span>
              <span class="component-menu__item-text">${escapeHtml(i18n.t('shop.section_coins'))}</span>
            </button>
          </nav>
        </div>
      </aside>
      <section class="component-explorer__main" data-ref="shop-main">
        <div class="component-explorer__top" data-ref="shop-explorer-top">
          <div class="component-title-badge" data-ref="shop-top-title-badge">
            <span class="component-title-badge__text" data-ref="shop-top-title">${escapeHtml(topTitle)}</span>
          </div>
          <div class="component-explorer__top-spacer"></div>
          ${topActionHtml}
        </div>
        <div class="component-explorer__bottom" data-ref="shop-explorer-bottom">
          ${bottomHtml}
        </div>
      </section>
    `;

    renderIcons(root);

    root.querySelectorAll<HTMLElement>('[data-action="shop-tab-content"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (activeTab !== 'content') {
          activeTab = 'content';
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
      btn.addEventListener('click', () => {
        const packId = btn.getAttribute('data-pack-id') as PixelLimitPackId | null;
        if (!packId || isBusy()) {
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
        if (bonusPixelBatch + pack.extraPixels > maxBonusPixelBatch) {
          return;
        }
        if (coinsBalance < pack.coinCost) {
          toast.error(i18n.t('shop.insufficient_coins', { cost: pack.coinCost }));
          return;
        }

        const title = i18n.t('shop.pack_title', { count: pack.extraPixels });
        const desc = i18n.t('shop.pack_desc', { count: pack.extraPixels });

        openConfirmModal({
          confirmText: i18n.t('shop.confirm_buy_btn', {
            cost: i18n.t('shop.pack_cost', { cost: pack.coinCost.toLocaleString() }),
          }),
          description: `${title}: ${desc}`,
          title: i18n.t('shop.confirm_buy_title'),
          async onConfirm() {
            buyingPackId = packId;
            render();
            try {
              const res = await buyPixelLimitPack(packId);
              if (!res.ok) {
                toast.error(res.error || i18n.t('common.error'));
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
          },
        });
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="buy-content-pack"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const packId = btn.getAttribute('data-pack-id') as ContentPackId | null;
        if (!packId || isBusy()) {
          return;
        }
        if (!currentUser) {
          toast.info(i18n.t('shop.login_required'));
          return;
        }
        if (unlockedItems.has(packId)) {
          return;
        }
        const contentPacks = shopData?.contentPacks || [];
        const pack = contentPacks.find((p) => p.id === packId);
        if (!pack) {
          return;
        }
        if (coinsBalance < pack.coinCost) {
          toast.error(i18n.t('shop.insufficient_coins', { cost: pack.coinCost }));
          return;
        }

        const title = i18n.t(`shop.content_pack_${pack.id}_name`);
        const desc = i18n.t(`shop.content_pack_${pack.id}_desc`);

        openConfirmModal({
          confirmText: i18n.t('shop.confirm_buy_btn', {
            cost: i18n.t('shop.pack_cost', { cost: pack.coinCost.toLocaleString() }),
          }),
          description: `${title}: ${desc}`,
          title: i18n.t('shop.confirm_buy_title'),
          async onConfirm() {
            buyingContentId = packId;
            render();
            try {
              const res = await buyContentPack(packId);
              if (!res.ok) {
                toast.error(res.error || i18n.t('common.error'));
                return;
              }

              coinsBalance = Number(res.coinsBalance ?? res.coins_balance ?? coinsBalance);
              const nextUnlocked = Array.isArray(res.unlockedItems)
                ? res.unlockedItems
                : [...unlockedItems, packId];
              unlockedItems = new Set<string>(nextUnlocked);

              if (currentUser) {
                setAuthState({ ...currentUser, coins_balance: coinsBalance }, linkedAccounts);
              }

              options.onContentPurchased?.({
                coinsBalance,
                packId,
                unlockedItems: nextUnlocked,
              });

              toast.success(i18n.t('shop.content_purchased_success'));
            } catch (err) {
              toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
            } finally {
              buyingContentId = null;
              render();
            }
          },
        });
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="buy-gadget-pack"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gadgetId = btn.getAttribute('data-pack-id') as GadgetId | null;
        if (!gadgetId || isBusy()) {
          return;
        }
        if (!currentUser) {
          toast.info(i18n.t('shop.login_required'));
          return;
        }
        const pack = (shopData?.gadgetPacks || []).find((g) => g.id === gadgetId);
        if (!pack) {
          return;
        }
        const ownedQty = Number(gadgets[pack.id] || 0);
        if (ownedQty + pack.quantity > pack.maxStack) {
          return;
        }
        if (coinsBalance < pack.coinCost) {
          toast.error(i18n.t('shop.insufficient_coins', { cost: pack.coinCost }));
          return;
        }

        const title = i18n.t(`shop.gadget_${pack.id}_name`);
        const desc = i18n.t(`shop.gadget_${pack.id}_desc`);

        openConfirmModal({
          confirmText: i18n.t('shop.confirm_buy_btn', {
            cost: i18n.t('shop.pack_cost', { cost: pack.coinCost.toLocaleString() }),
          }),
          description: `${title}: ${desc}`,
          title: i18n.t('shop.confirm_buy_title'),
          async onConfirm() {
            buyingGadgetId = gadgetId;
            render();
            try {
              const res = await buyGadgetPack(gadgetId);
              if (!res.ok) {
                toast.error(res.error || i18n.t('common.error'));
                return;
              }

              coinsBalance = Number(res.coinsBalance ?? res.coins_balance ?? coinsBalance);
              gadgets = res.gadgets || { ...gadgets, [gadgetId]: ownedQty + pack.quantity };

              if (currentUser) {
                setAuthState({ ...currentUser, coins_balance: coinsBalance }, linkedAccounts);
              }

              options.onGadgetPurchased?.({
                coinsBalance,
                gadgetId,
                gadgets,
              });

              toast.success(i18n.t('shop.gadget_purchased_success'));
            } catch (err) {
              toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
            } finally {
              buyingGadgetId = null;
              render();
            }
          },
        });
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="buy-hq-shield"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isBusy()) {
          return;
        }
        if (!currentUser) {
          toast.info(i18n.t('shop.login_required'));
          return;
        }
        if (myAllianceShield) {
          toast.warning(i18n.t('shop.shield_already_active'));
          return;
        }
        if (!myAllianceHasHq) {
          toast.warning(i18n.t('shop.shield_no_alliance'));
          return;
        }
        const pack = shopData?.hqShieldPack;
        if (!pack) {
          return;
        }
        if (coinsBalance < pack.coinCost) {
          toast.error(i18n.t('shop.insufficient_coins', { cost: pack.coinCost }));
          return;
        }

        const title = i18n.t('shop.hq_shield_24h_name');
        const desc = i18n.t('shop.hq_shield_24h_desc');

        openConfirmModal({
          confirmText: i18n.t('shop.confirm_buy_btn', {
            cost: i18n.t('shop.pack_cost', { cost: pack.coinCost.toLocaleString() }),
          }),
          description: `${title}: ${desc}`,
          title: i18n.t('shop.confirm_buy_title'),
          async onConfirm() {
            buyingShield = true;
            render();
            try {
              const res = await buyHqShield();
              if (!res.ok || !res.shield) {
                toast.error(res.error || i18n.t('common.error'));
                return;
              }

              coinsBalance = Number(res.coinsBalance ?? res.coins_balance ?? coinsBalance);
              myAllianceShield = res.shield;

              if (currentUser) {
                setAuthState({ ...currentUser, coins_balance: coinsBalance }, linkedAccounts);
              }

              options.onShieldActivated?.({
                coinsBalance,
                shield: res.shield,
              });

              toast.success(i18n.t('shop.shield_activated_success'));
            } catch (err) {
              toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
            } finally {
              buyingShield = false;
              render();
            }
          },
        });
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
        if (Array.isArray(data.unlockedItems)) {
          unlockedItems = new Set<string>(data.unlockedItems);
        }
        if (data.gadgets) {
          gadgets = { ...data.gadgets };
        }
        myAllianceHasHq = Boolean(data.myAllianceHasHq);
        myAllianceShield = data.myAllianceShield || null;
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
  CanvasContentPurchaseResult,
  CanvasGadgetPurchaseResult,
  CanvasShieldActivatedResult,
  CanvasShopModalOptions,
  CanvasShopPurchaseResult,
  CanvasShopTab,
};
