import { calculateCanvasPlacementPricing, formatUsdFromCents } from '../utils/canvas-pricing.util.js';
import type {
  CanvasDetailResponse,
  CanvasPixel,
  CanvasPlacementDetailResponse,
  CanvasPlacementPublic,
  CanvasPlacementVoteResponse,
  CanvasSummary,
  PlaceSessionResponse,
} from '../types/canvas.types.js';
import { currentUser, getApi, onAuthChange, postApi } from '../services/api.service.js';
import { type DropdownController, escapeHtml, registerViewCleanup, renderEmptyState, setupDropdown } from '../utils/dom.util.js';
import { getCountryDisplayName } from '../utils/countries.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { layoutNav } from '../components/layout-nav.component.js';
import { openCanvasCheckoutModal, openSecretPixelCheckoutModal } from '../components/canvas-checkout-modal.component.js';
import { openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { showToast } from '../services/toast.service.js';

declare global {
  interface Window {
    __INITIAL_CANVAS_META__?: {
      canvas?: CanvasSummary;
      lang?: string;
      onDemandPlacements?: boolean;
      placements?: CanvasPlacementPublic[];
      placementsCount?: number;
      uuid?: string;
    } | null;
  }
}

type ResizeCorner = 'ne' | 'nw' | 'se' | 'sw';

const CANVAS_CHUNK_CONCURRENCY = 6;
const CANVAS_CHUNK_MAGIC = 0x42534332;
const CANVAS_CHUNK_SIZE = 256;
const HEX_COLOR_REGEX = /^#[0-9A-F]{6}$/i;
const LOGO_GRID_SIZE = 10;
const MAX_PLACEMENT_PIXELS = 100000;
const MAX_SECRET_MESSAGE_LENGTH_FREE = 500;
const MAX_SECRET_MESSAGE_LENGTH_PRO = 2500;
const PLACE_DEFAULT_PALETTE = [
  '#6D001A',
  '#BE0039',
  '#FF4500',
  '#FFA800',
  '#FFD635',
  '#FFF8B8',
  '#00A368',
  '#00CC78',
  '#7EED56',
  '#00756F',
  '#009EAA',
  '#00CCC0',
  '#2450A4',
  '#3690EA',
  '#51E9F4',
  '#493AC1',
  '#6A5CFF',
  '#94B3FF',
  '#811E9F',
  '#B44AC0',
  '#E4ABFF',
  '#DE107F',
  '#FF3881',
  '#FF99AA',
  '#6D482F',
  '#9C6926',
  '#FFB470',
  '#000000',
  '#515252',
  '#898D90',
  '#D4D7D9',
  '#FFFFFF',
];
const PLACE_RING_RADIUS = 17.5;
const PLACE_RING_CIRCUMFERENCE = 2 * Math.PI * PLACE_RING_RADIUS;
const SECRET_TOOLTIP_MAX_PREVIEW = 140;

interface DraftPlacement {
  backgroundColor: string;
  file: File;
  fileName: string;
  hasTransparency: boolean;
  height: number;
  img: HTMLImageElement;
  isInvalidLink: boolean;
  isOutOfBounds: boolean;
  linkUrl: string;
  overlapCount: number;
  pixelCount: number;
  rasterData: Uint8ClampedArray | null;
  title: string;
  width: number;
  x: number;
  y: number;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = (hex || '#FFFFFF').replace('#', '').trim();
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [255, 255, 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function detectImageTransparency(img: HTMLImageElement): boolean {
  const natW = Math.max(1, img.naturalWidth || 32);
  const natH = Math.max(1, img.naturalHeight || 32);
  const maxProbeDim = 512;
  const scaleRatio = Math.min(1, maxProbeDim / Math.max(natW, natH));
  const probeW = Math.max(1, Math.round(natW * scaleRatio));
  const probeH = Math.max(1, Math.round(natH * scaleRatio));
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = probeW;
  probeCanvas.height = probeH;
  const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
  if (!probeCtx) return true;
  try {
    probeCtx.clearRect(0, 0, probeW, probeH);
    probeCtx.drawImage(img, 0, 0, probeW, probeH);
    const data = probeCtx.getImageData(0, 0, probeW, probeH).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

function isValidOptionalWebUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    const hasValidHost = Boolean(parsed.hostname) && (parsed.hostname.includes('.') || parsed.hostname === 'localhost');
    return isHttp && hasValidHost && parsed.href.length <= 512;
  } catch {
    return false;
  }
}

function formatDisplayHost(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return urlStr;
  }
}

function isAdsEnabled(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__APP_ADSENSE__?.enabled);
}

function getSecretMaxMessageLength(): number {
  return currentUser?.subscription_tier === 'pro'
    ? MAX_SECRET_MESSAGE_LENGTH_PRO
    : MAX_SECRET_MESSAGE_LENGTH_FREE;
}

function formatSecretTooltipPreview(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (compact.length <= SECRET_TOOLTIP_MAX_PREVIEW) {
    return compact;
  }
  return `${compact.slice(0, SECRET_TOOLTIP_MAX_PREVIEW - 1).trimEnd()}…`;
}

function formatPlaceCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.className = 'is-sr-only';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

async function createCanvasView(uuid: string, navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--viewport';
  container.setAttribute('data-ref', 'canvas-viewport');

  const loadingEl = document.createElement('div');
  loadingEl.className = 'component-loading-state';
  loadingEl.setAttribute('data-ref', 'canvas-loading');
  loadingEl.textContent = i18n.t('canvas.loading');
  container.appendChild(loadingEl);

  const renderErrorState = (messageKey: string) => {
    container.innerHTML = '';
    renderEmptyState({
      container,
      dataRef: 'canvas-error-state',
      desc: i18n.t(messageKey === 'canvas.not_found' ? 'not_found.description' : 'home.canvases_error_desc'),
      graphicType: messageKey === 'canvas.not_found' ? 'not_found' : 'error',
      title: i18n.t(messageKey),
    });
  };

  let res: CanvasDetailResponse;
  try {
    const lang = i18n.getLanguage();
    const preloadedMeta = typeof window !== 'undefined' ? window.__INITIAL_CANVAS_META__ : null;
    if (
      preloadedMeta &&
      preloadedMeta.canvas &&
      preloadedMeta.uuid === uuid &&
      preloadedMeta.lang === lang
    ) {
      res = {
        canvas: preloadedMeta.canvas,
        ok: true,
        onDemandPlacements: preloadedMeta.onDemandPlacements,
        placements: preloadedMeta.placements || [],
        placementsCount: preloadedMeta.placementsCount,
      };
      window.__INITIAL_CANVAS_META__ = null;
    } else {
      res = await getApi<CanvasDetailResponse>(
        `/api/canvases/${encodeURIComponent(uuid)}?lang=${encodeURIComponent(lang)}&meta=1`
      );
    }
  } catch {
    renderErrorState('canvas.load_error');
    return container;
  }

  if (!res.ok || !res.canvas) {
    renderErrorState('canvas.not_found');
    return container;
  }

  const canvasData = res.canvas;
  const placements = res.placements || [];
  const isSecretCanvas = canvasData.canvas_type === 'secret';
  const isPlaceCanvas = canvasData.canvas_type === 'place';
  const hasSecretImage = Boolean(canvasData.has_secret_image);
  const pricePerPixelCents = isPlaceCanvas
    ? 0
    : (Number(canvasData.price_per_pixel_cents) || (isSecretCanvas ? 100 : 50));
  const bgRgb = parseHexRgb('#FFFFFF');
  document.title = `${canvasData.name} - ${i18n.t('seo.title_suffix')}`;

  container.innerHTML = '';

  const canvasEl = document.createElement('canvas');
  canvasEl.className = 'component-viewport-canvas';
  canvasEl.setAttribute('data-ref', 'pixel-canvas');

  const topBar = document.createElement('div');
  topBar.className = 'component-viewport-topbar';
  topBar.setAttribute('data-ref', 'canvas-top-bar');

  const nameOverlay = document.createElement('div');
  nameOverlay.className = 'component-viewport-topbar__group';
  nameOverlay.setAttribute('data-ref', 'canvas-name-overlay');

  const nameBadge = document.createElement('span');
  nameBadge.className = 'component-badge component-badge--dark-translucent component-badge--truncate';
  nameBadge.setAttribute('data-ref', 'canvas-name-badge');
  nameBadge.title = canvasData.name;
  nameBadge.textContent = canvasData.name;
  nameOverlay.appendChild(nameBadge);

  if (canvasData.is_closed) {
    const closedBadge = document.createElement('span');
    closedBadge.className = 'component-badge component-badge--dark-translucent';
    closedBadge.setAttribute('data-ref', 'canvas-closed-badge');
    closedBadge.textContent = i18n.t('canvas.closed_badge');
    nameOverlay.appendChild(closedBadge);
  }

  let placeLiveBadgeEl: HTMLSpanElement | null = null;
  let placeLiveDotEl: HTMLSpanElement | null = null;
  let placeLiveTextEl: HTMLSpanElement | null = null;
  if (isPlaceCanvas) {
    placeLiveBadgeEl = document.createElement('span');
    placeLiveBadgeEl.className = 'component-badge component-badge--dark-translucent component-badge--live';
    placeLiveBadgeEl.setAttribute('data-ref', 'canvas-place-live-badge');

    placeLiveDotEl = document.createElement('span');
    placeLiveDotEl.className = 'component-badge__live-dot';
    placeLiveDotEl.setAttribute('data-ref', 'canvas-place-live-dot');
    placeLiveDotEl.setAttribute('aria-hidden', 'true');

    placeLiveTextEl = document.createElement('span');
    placeLiveTextEl.setAttribute('data-ref', 'canvas-place-live-text');
    placeLiveTextEl.textContent = i18n.t('canvas.place_connecting');

    placeLiveBadgeEl.appendChild(placeLiveDotEl);
    placeLiveBadgeEl.appendChild(placeLiveTextEl);
    if (canvasData.is_closed) {
      placeLiveBadgeEl.classList.add('is-hidden');
    }
    nameOverlay.appendChild(placeLiveBadgeEl);
  }

  const coordsOverlay = document.createElement('div');
  coordsOverlay.className = 'component-viewport-topbar__group component-viewport-topbar__group--end';
  coordsOverlay.setAttribute('data-ref', 'canvas-coords-overlay');

  const coordsBadge = document.createElement('span');
  coordsBadge.className = 'component-badge component-badge--dark-translucent component-badge--mono';
  coordsBadge.setAttribute('data-ref', 'canvas-coords-badge');
  coordsBadge.textContent = i18n.t('canvas.coords_empty');
  coordsOverlay.appendChild(coordsBadge);

  let randomSecretBtn: HTMLButtonElement | null = null;
  if (isSecretCanvas) {
    randomSecretBtn = document.createElement('button');
    randomSecretBtn.type = 'button';
    randomSecretBtn.className = 'component-badge-btn component-badge-btn--dark-translucent is-hidden';
    randomSecretBtn.setAttribute('data-ref', 'btn-canvas-random-secret');
    randomSecretBtn.setAttribute('data-tooltip', i18n.t('canvas.secret_random_button'));
    randomSecretBtn.setAttribute('aria-label', i18n.t('canvas.secret_random_button'));
    randomSecretBtn.innerHTML = '<svg class="component-icon" aria-hidden="true"><use href="/icons.svg#shuffle"></use></svg>';
    coordsOverlay.appendChild(randomSecretBtn);
  }

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'component-badge-btn component-badge-btn--dark-translucent';
  shareBtn.setAttribute('data-ref', 'btn-canvas-share');
  shareBtn.setAttribute('data-tooltip', i18n.t('canvas.share_button'));
  shareBtn.setAttribute('aria-label', i18n.t('canvas.share_button'));
  shareBtn.innerHTML = '<svg class="component-icon" aria-hidden="true"><use href="/icons.svg#share"></use></svg>';
  coordsOverlay.appendChild(shareBtn);

  const downloadBtn = document.createElement('button');
  downloadBtn.type = 'button';
  downloadBtn.className = 'component-badge-btn component-badge-btn--dark-translucent';
  downloadBtn.setAttribute('data-ref', 'btn-canvas-download');
  downloadBtn.setAttribute('data-tooltip', i18n.t('canvas.download_image'));
  downloadBtn.setAttribute('aria-label', i18n.t('canvas.download_image'));
  downloadBtn.innerHTML = '<svg class="component-icon" aria-hidden="true"><use href="/icons.svg#download"></use></svg>';
  coordsOverlay.appendChild(downloadBtn);
  renderIcons(coordsOverlay);

  const sharePickOverlay = document.createElement('div');
  sharePickOverlay.className = 'component-viewport-topbar__group component-viewport-topbar__group--center is-hidden';
  sharePickOverlay.setAttribute('data-ref', 'canvas-share-pick-overlay');

  const sharePickBadge = document.createElement('span');
  sharePickBadge.className = 'component-badge component-badge--dark-translucent';
  sharePickBadge.setAttribute('data-ref', 'canvas-share-pick-badge');
  sharePickBadge.textContent = i18n.t('canvas.share_pick_banner');
  sharePickOverlay.appendChild(sharePickBadge);

  const cancelSharePickBtn = document.createElement('button');
  cancelSharePickBtn.type = 'button';
  cancelSharePickBtn.className = 'component-badge-btn component-badge-btn--dark-translucent';
  cancelSharePickBtn.setAttribute('data-ref', 'btn-cancel-share-pick');
  cancelSharePickBtn.setAttribute('aria-label', i18n.t('common.cancel'));
  cancelSharePickBtn.innerHTML = '<svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>';
  sharePickOverlay.appendChild(cancelSharePickBtn);
  renderIcons(sharePickOverlay);

  const logoTooltip = document.createElement('div');
  logoTooltip.className = 'component-viewport-tooltip is-hidden';
  logoTooltip.setAttribute('data-ref', 'canvas-logo-tooltip');

  const logoTooltipTitle = document.createElement('span');
  logoTooltipTitle.className = 'component-viewport-tooltip__title';
  logoTooltipTitle.setAttribute('data-ref', 'canvas-logo-tooltip-title');

  const logoTooltipLink = document.createElement('span');
  logoTooltipLink.className = 'component-viewport-tooltip__link';
  logoTooltipLink.setAttribute('data-ref', 'canvas-logo-tooltip-link');

  const logoTooltipVotes = document.createElement('div');
  logoTooltipVotes.className = 'component-viewport-tooltip__votes';
  logoTooltipVotes.setAttribute('data-ref', 'canvas-logo-tooltip-votes');

  const tooltipLikeItem = document.createElement('span');
  tooltipLikeItem.className = 'component-viewport-tooltip__vote';
  tooltipLikeItem.setAttribute('data-ref', 'tooltip-like-item');
  tooltipLikeItem.innerHTML = '<svg class="component-icon" aria-hidden="true"><use href="/icons.svg#thumb_up"></use></svg><span data-ref="tooltip-like-count">0</span>';

  const tooltipDislikeItem = document.createElement('span');
  tooltipDislikeItem.className = 'component-viewport-tooltip__vote';
  tooltipDislikeItem.setAttribute('data-ref', 'tooltip-dislike-item');
  tooltipDislikeItem.innerHTML = '<svg class="component-icon" aria-hidden="true"><use href="/icons.svg#thumb_down"></use></svg><span data-ref="tooltip-dislike-count">0</span>';

  logoTooltipVotes.appendChild(tooltipLikeItem);
  logoTooltipVotes.appendChild(tooltipDislikeItem);

  const tooltipLikeCountEl = tooltipLikeItem.querySelector<HTMLElement>('[data-ref="tooltip-like-count"]');
  const tooltipDislikeCountEl = tooltipDislikeItem.querySelector<HTMLElement>('[data-ref="tooltip-dislike-count"]');

  logoTooltip.appendChild(logoTooltipTitle);
  logoTooltip.appendChild(logoTooltipLink);
  logoTooltip.appendChild(logoTooltipVotes);
  renderIcons(logoTooltip);

  topBar.appendChild(nameOverlay);
  topBar.appendChild(coordsOverlay);
  topBar.appendChild(sharePickOverlay);

  container.appendChild(canvasEl);
  container.appendChild(topBar);
  container.appendChild(logoTooltip);

  const zoomControlsOverlay = document.createElement('div');
  zoomControlsOverlay.className = 'component-viewport-overlay component-viewport-overlay--bottom-right component-zoom-controls';
  zoomControlsOverlay.setAttribute('data-ref', 'canvas-zoom-controls');
  zoomControlsOverlay.innerHTML = `
    <div class="component-zoom-controls__group" data-ref="canvas-zoom-group">
      <button type="button" class="component-zoom-controls__btn" data-ref="btn-canvas-zoom-out" data-tooltip="${escapeHtml(i18n.t('canvas.zoom_out'))}" aria-label="${escapeHtml(i18n.t('canvas.zoom_out'))}">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#remove"></use></svg>
      </button>
      <button type="button" class="component-zoom-controls__btn" data-ref="btn-canvas-zoom-reset" data-tooltip="${escapeHtml(i18n.t('canvas.zoom_reset'))}" aria-label="${escapeHtml(i18n.t('canvas.zoom_reset'))}">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#center_focus_strong"></use></svg>
      </button>
      <button type="button" class="component-zoom-controls__btn" data-ref="btn-canvas-zoom-in" data-tooltip="${escapeHtml(i18n.t('canvas.zoom_in'))}" aria-label="${escapeHtml(i18n.t('canvas.zoom_in'))}">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
      </button>
    </div>
  `;
  renderIcons(zoomControlsOverlay);
  container.appendChild(zoomControlsOverlay);

  const btnZoomOut = zoomControlsOverlay.querySelector<HTMLButtonElement>('[data-ref="btn-canvas-zoom-out"]');
  const btnZoomReset = zoomControlsOverlay.querySelector<HTMLButtonElement>('[data-ref="btn-canvas-zoom-reset"]');
  const btnZoomIn = zoomControlsOverlay.querySelector<HTMLButtonElement>('[data-ref="btn-canvas-zoom-in"]');

  let logoPriceOverlay: HTMLDivElement | null = null;
  let logoPriceBadge: HTMLButtonElement | null = null;
  if (!isPlaceCanvas && !isSecretCanvas && !canvasData.is_closed) {
    logoPriceOverlay = document.createElement('div');
    logoPriceOverlay.className = 'component-viewport-overlay component-viewport-overlay--bottom-center is-hidden';
    logoPriceOverlay.setAttribute('data-ref', 'logo-price-overlay');

    logoPriceBadge = document.createElement('button');
    logoPriceBadge.type = 'button';
    logoPriceBadge.className = 'component-badge component-badge--dark-translucent component-badge--mono component-badge--clickable';
    logoPriceBadge.setAttribute('data-ref', 'logo-price-badge');
    logoPriceBadge.setAttribute('aria-label', i18n.t('canvas.price_label'));
    logoPriceBadge.addEventListener('click', () => {
      layoutNav.setDrawerOpen(true);
    });

    logoPriceOverlay.appendChild(logoPriceBadge);
    container.appendChild(logoPriceOverlay);
  }

  let placeBottomOverlay: HTMLDivElement | null = null;
  let btnPlaceAction: HTMLButtonElement | null = null;
  let btnPlaceClear: HTMLButtonElement | null = null;
  let placeToolbarDot: HTMLSpanElement | null = null;
  let placeToolbarGoogleIcon: SVGSVGElement | null = null;
  let placeActionLabelEl: HTMLSpanElement | null = null;
  let placeChargeRingEl: HTMLDivElement | null = null;
  let placeChargeProgressEl: SVGCircleElement | null = null;
  let placeChargeValueEl: HTMLSpanElement | null = null;
  let btnPlaceRefillAd: HTMLButtonElement | null = null;

  if (isPlaceCanvas && !canvasData.is_closed) {
    placeBottomOverlay = document.createElement('div');
    placeBottomOverlay.className = 'component-viewport-overlay component-viewport-overlay--bottom-center';
    placeBottomOverlay.setAttribute('data-ref', 'place-bottom-overlay');
    placeBottomOverlay.innerHTML = `
      <div class="component-place-dock" data-ref="place-dock">
        <div class="component-place-toolbar" data-ref="place-toolbar">
          <button type="button" class="component-place-toolbar__btn" data-ref="btn-place-action">
            <svg class="component-icon component-icon--colored is-hidden" data-ref="place-toolbar-google-icon" aria-hidden="true"><use href="/icons.svg#google_colored"></use></svg>
            <span class="component-place-toolbar__dot" data-ref="place-toolbar-color-dot"></span>
            <span data-ref="btn-place-action-label">${escapeHtml(i18n.t('canvas.place_select_mode_btn'))}</span>
          </button>
          <button type="button" class="component-place-toolbar__btn component-place-toolbar__btn--icon is-hidden" data-ref="btn-place-clear" data-tooltip="${escapeHtml(i18n.t('common.cancel'))}" aria-label="${escapeHtml(i18n.t('common.cancel'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
          </button>
        </div>
        <div class="component-place-charge-ring" data-ref="place-charge-ring" role="status">
          <svg class="component-place-charge-ring__svg" viewBox="0 0 38 38" aria-hidden="true">
            <circle class="component-place-charge-ring__track" cx="19" cy="19" r="${PLACE_RING_RADIUS}"></circle>
            <circle class="component-place-charge-ring__progress" data-ref="place-charge-ring-progress" cx="19" cy="19" r="${PLACE_RING_RADIUS}"></circle>
          </svg>
          <span class="component-place-charge-ring__value" data-ref="place-charge-ring-value">0</span>
        </div>
        <button type="button" class="component-place-refill-btn is-hidden" data-ref="btn-place-refill-ad" aria-label="${escapeHtml(i18n.t('canvas.place_refill_btn_tooltip'))}" data-tooltip="${escapeHtml(i18n.t('canvas.place_refill_btn_tooltip'))}">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#bolt"></use></svg>
        </button>
      </div>
    `;
    renderIcons(placeBottomOverlay);
    container.appendChild(placeBottomOverlay);

    btnPlaceAction = placeBottomOverlay.querySelector<HTMLButtonElement>('[data-ref="btn-place-action"]');
    btnPlaceClear = placeBottomOverlay.querySelector<HTMLButtonElement>('[data-ref="btn-place-clear"]');
    placeToolbarDot = placeBottomOverlay.querySelector<HTMLSpanElement>('[data-ref="place-toolbar-color-dot"]');
    placeToolbarGoogleIcon = placeBottomOverlay.querySelector<SVGSVGElement>('[data-ref="place-toolbar-google-icon"]');
    placeActionLabelEl = placeBottomOverlay.querySelector<HTMLSpanElement>('[data-ref="btn-place-action-label"]');
    placeChargeRingEl = placeBottomOverlay.querySelector<HTMLDivElement>('[data-ref="place-charge-ring"]');
    placeChargeProgressEl = placeBottomOverlay.querySelector<SVGCircleElement>('[data-ref="place-charge-ring-progress"]');
    placeChargeValueEl = placeBottomOverlay.querySelector<HTMLSpanElement>('[data-ref="place-charge-ring-value"]');
    btnPlaceRefillAd = placeBottomOverlay.querySelector<HTMLButtonElement>('[data-ref="btn-place-refill-ad"]');
  }

  const ctx = canvasEl.getContext('2d');
  if (!ctx) {
    renderErrorState('canvas.load_error');
    return container;
  }

  const boardWidth = Math.max(1, Math.floor(Number(canvasData.width) || 100));
  const boardHeight = Math.max(1, Math.floor(Number(canvasData.height) || 100));

  const isOnDemandPlacements = Boolean(res.onDemandPlacements || isSecretCanvas);
  let totalPlacementsCount = Math.max(placements.length, Number(res.placementsCount) || 0);
  const MAX_CACHED_ON_DEMAND_PLACEMENTS = 2000;
  const placementsById = new Map<number, CanvasPlacementPublic>();
  const placementsByUuid = new Map<string, CanvasPlacementPublic>();
  const placementFetchInFlight = new Map<string, Promise<CanvasPlacementPublic | null>>();

  const cachePlacement = (pl: CanvasPlacementPublic): CanvasPlacementPublic => {
    const normalizedPlacement: CanvasPlacementPublic = {
      ...pl,
      dislikes_count: Number(pl.dislikes_count) || 0,
      likes_count: Number(pl.likes_count) || 0,
      user_vote: pl.user_vote || null,
    };
    if (
      isOnDemandPlacements &&
      placementsById.size >= MAX_CACHED_ON_DEMAND_PLACEMENTS &&
      !placementsById.has(Number(normalizedPlacement.id))
    ) {
      const oldestKey = placementsById.keys().next().value;
      if (oldestKey !== undefined) {
        const oldestItem = placementsById.get(oldestKey);
        placementsById.delete(oldestKey);
        if (oldestItem) {
          placementsByUuid.delete(String(oldestItem.uuid));
        }
      }
    }
    placementsById.set(Number(normalizedPlacement.id), normalizedPlacement);
    placementsByUuid.set(String(normalizedPlacement.uuid), normalizedPlacement);
    return normalizedPlacement;
  };

  for (const pl of placements) {
    cachePlacement(pl);
  }

  const fetchPlacementByIdentifier = async (identifier: number | string): Promise<CanvasPlacementPublic | null> => {
    const cleanId = String(identifier || '').trim();
    if (!cleanId) return null;
    if (/^\d+$/.test(cleanId)) {
      const numId = Number(cleanId);
      const cached = placementsById.get(numId);
      if (cached) return cached;
    } else {
      const cached = placementsByUuid.get(cleanId);
      if (cached) return cached;
    }

    const existingPromise = placementFetchInFlight.get(cleanId);
    if (existingPromise) {
      return existingPromise;
    }

    const requestPromise = (async (): Promise<CanvasPlacementPublic | null> => {
      try {
        const detailRes = await getApi<CanvasPlacementDetailResponse>(
          `/api/canvases/${encodeURIComponent(uuid)}/placements/${encodeURIComponent(cleanId)}`
        );
        if (detailRes.ok && detailRes.placement) {
          return cachePlacement(detailRes.placement);
        }
        return null;
      } catch {
        return null;
      } finally {
        placementFetchInFlight.delete(cleanId);
      }
    })();

    placementFetchInFlight.set(cleanId, requestPromise);
    return requestPromise;
  };

  const syncRandomSecretButton = () => {
    if (!randomSecretBtn) return;
    randomSecretBtn.classList.toggle('is-hidden', totalPlacementsCount === 0);
  };
  syncRandomSecretButton();

  const occupiedGrid = new Uint8Array(boardWidth * boardHeight);
  const placementIdGrid = new Int32Array(boardWidth * boardHeight);
  const offscreenCanvas = document.createElement('canvas');
  offscreenCanvas.width = boardWidth;
  offscreenCanvas.height = boardHeight;
  const offscreenCtx = offscreenCanvas.getContext('2d');

  const CANVAS_DOWNLOAD_COOLDOWN_MS = 2000;
  let isDownloadingCanvas = false;
  let lastCanvasDownloadAt = 0;

  downloadBtn.addEventListener('click', () => {
    const now = Date.now();
    if (isDownloadingCanvas || now - lastCanvasDownloadAt < CANVAS_DOWNLOAD_COOLDOWN_MS) {
      return;
    }

    const maxDim = Math.max(boardWidth, boardHeight);
    const exportScale = Math.max(1, Math.min(20, Math.floor(1200 / maxDim)));
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = boardWidth * exportScale;
    exportCanvas.height = boardHeight * exportScale;
    const exportCtx = exportCanvas.getContext('2d');
    if (!exportCtx) return;

    isDownloadingCanvas = true;
    downloadBtn.disabled = true;

    exportCtx.imageSmoothingEnabled = false;
    exportCtx.fillStyle = '#FFFFFF';
    exportCtx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    exportCtx.drawImage(offscreenCanvas, 0, 0, exportCanvas.width, exportCanvas.height);

    exportCanvas.toBlob((blob) => {
      isDownloadingCanvas = false;
      lastCanvasDownloadAt = Date.now();
      setTimeout(() => {
        downloadBtn.disabled = false;
      }, CANVAS_DOWNLOAD_COOLDOWN_MS);

      if (!blob) return;
      const blobUrl = URL.createObjectURL(blob);
      const safeName = (canvasData.name || i18n.t('seo.canvas_title'))
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/gi, '-')
        .replace(/^-+|-+$/g, '') || 'lienzo';
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = `${safeName}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      showToast(i18n.t('canvas.download_success'), 'success');
    }, 'image/png');
  });

  let isViewDisposed = false;
  let allChunksLoaded = false;
  let previewBackdropReady = false;
  let previewBackdropImg: HTMLImageElement | null = isPlaceCanvas ? null : new Image();
  if (previewBackdropImg) {
    previewBackdropImg.decoding = 'async';
  }
  const previewBackdropCanvas = !isPlaceCanvas ? document.createElement('canvas') : null;
  if (previewBackdropCanvas) {
    previewBackdropCanvas.width = boardWidth;
    previewBackdropCanvas.height = boardHeight;
  }
  const previewBackdropCtx = previewBackdropCanvas ? previewBackdropCanvas.getContext('2d') : null;
  const loadedChunkKeys = new Set<string>();
  let activeChunkAbortController: AbortController | null = null;
  let chunkLoadSeq = 0;
  const livePaintedPixels = new Map<string, [number, number, number]>();
  const recentLivePulses: Array<{ color: string; createdAt: number; x: number; y: number }> = [];

  const rasterCanvas = document.createElement('canvas');
  const rasterCtx = rasterCanvas.getContext('2d', { willReadFrequently: true });
  const draftOffscreenCanvas = document.createElement('canvas');
  const draftOffscreenCtx = draftOffscreenCanvas.getContext('2d');
  const draftOverlapCanvas = document.createElement('canvas');
  const draftOverlapCtx = draftOverlapCanvas.getContext('2d');
  let overlapImageData: ImageData | null = null;

  const maxScale = 64;
  let minScale = 0.2;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let viewportWidth = 0;
  let viewportHeight = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 3);
  let initialized = false;
  let rafId: number | null = null;
  let interactionMode: 'idle' | 'move' | 'pan' | 'pinch' | 'place_select' | 'resize' = 'idle';
  let activePointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;
  const activeTouchPointers = new Map<number, { x: number; y: number }>();
  let pinchLastDist = 0;
  let pinchLastCenterX = 0;
  let pinchLastCenterY = 0;
  let touchGestureHadMulti = false;
  let touchPanStartX = 0;
  let touchPanStartY = 0;
  let touchMoved = false;
  let placeDragAction: 'add' | 'remove' = 'add';
  let placeDragLastPixel: { x: number; y: number } | null = null;
  let placeDragBatchLimitNotified = false;
  let dragStartWorldX = 0;
  let dragStartWorldY = 0;
  let dragOrigX = 0;
  let dragOrigY = 0;
  let resizeCorner: ResizeCorner | null = null;
  let resizeAnchorX = 0;
  let resizeAnchorY = 0;
  let clickCandidate: { clientX: number; clientY: number; pointerId: number } | null = null;
  let hoveredPixel: { x: number; y: number } | null = null;
  let draft: DraftPlacement | null = null;
  let draftNeedsRasterize = false;
  let draftNeedsOverlapCheck = false;
  let draftNeedsDrawerSync = false;
  let isSharePickMode = false;
  let focusedPlacementId: number | null = null;
  let focusedCoord: { x: number; y: number } | null = null;
  let focusClearTimer: ReturnType<typeof setTimeout> | null = null;
  const urlParams = new URLSearchParams(window.location.search);
  const initialDesignUuid = urlParams.get('design')?.trim() || '';
  const rawParamX = urlParams.get('x');
  const rawParamY = urlParams.get('y');
  const parsedParamX = rawParamX !== null && rawParamX !== '' ? Number(rawParamX) : NaN;
  const parsedParamY = rawParamY !== null && rawParamY !== '' ? Number(rawParamY) : NaN;
  const initialCoord: { x: number; y: number } | null =
    Number.isInteger(parsedParamX) &&
    Number.isInteger(parsedParamY) &&
    parsedParamX >= 0 &&
    parsedParamX < boardWidth &&
    parsedParamY >= 0 &&
    parsedParamY < boardHeight
      ? { x: parsedParamX, y: parsedParamY }
      : null;
  let selectedSecretPixel: {
    authorName: string;
    countryCode: string;
    isAnonymous: boolean;
    message: string;
    x: number;
    y: number;
  } | null = null;
  let isPlaceSelectMode = isPlaceCanvas && !canvasData.is_closed;
  let isPlaceDisposed = false;
  let isPlaceConnected = false;
  let hadPlaceReconnect = false;
  let isSubmittingPlaceBatch = false;
  let isRefillingQuota = false;
  let activeRefillAdTimer: ReturnType<typeof setInterval> | null = null;
  const initialPlacePalette = Array.isArray(canvasData.place_palette)
    ? Array.from(
      new Set(
        canvasData.place_palette
          .filter((c): c is string => typeof c === 'string' && HEX_COLOR_REGEX.test(c.trim()))
          .map((c) => c.trim().toUpperCase())
      )
    )
    : [];
  let placePalette: string[] = initialPlacePalette.length >= 2 ? initialPlacePalette : [...PLACE_DEFAULT_PALETTE];
  let selectedPlaceColorIndex = 0;
  const stagedPlacePixels = new Map<string, { color: string; colorIndex: number; x: number; y: number }>();
  let placeQuota = {
    authenticated: Boolean(currentUser),
    available: currentUser?.subscription_tier === 'pro' ? 15 : 5,
    isPro: currentUser?.subscription_tier === 'pro',
    lastTickMs: Date.now(),
    max: currentUser?.subscription_tier === 'pro' ? 15 : 5,
    nextRechargeMs: 0,
    onlineCount: 0,
    rechargeSeconds: currentUser?.subscription_tier === 'pro' ? 15 : 45,
  };
  let placeWs: WebSocket | null = null;
  let placeReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let placeHeartbeatInterval: ReturnType<typeof setInterval> | null = null;
  let placeTimerInterval: ReturnType<typeof setInterval> | null = null;
  let placeRingGainTimer: ReturnType<typeof setTimeout> | null = null;
  let placeReconnectAttempt = 0;
  let placeSessionSeq = 0;
  let lastPlaceAuthKey = currentUser ? `${currentUser.id}:${currentUser.subscription_tier || 'free'}` : 'guest';

  const buildCanvasShareUrl = (designUuid?: string): string => {
    const base = `${window.location.origin}${window.location.pathname}`;
    if (!designUuid) {
      return base;
    }
    const url = new URL(base);
    url.searchParams.set('design', designUuid);
    return url.toString();
  };

  const buildCanvasCoordShareUrl = (wx: number, wy: number): string => {
    const url = new URL(`${window.location.origin}${window.location.pathname}`);
    url.searchParams.set('x', String(wx));
    url.searchParams.set('y', String(wy));
    return url.toString();
  };

  const syncZoomButtons = () => {
    if (btnZoomOut) {
      btnZoomOut.disabled = !initialized || scale <= minScale + 0.001;
    }
    if (btnZoomIn) {
      btnZoomIn.disabled = !initialized || scale >= maxScale - 0.001;
    }
    if (btnZoomReset) {
      btnZoomReset.disabled = !initialized;
    }
  };

  syncZoomButtons();

  const clampViewportOffsets = () => {
    if (viewportWidth <= 0 || viewportHeight <= 0) return;
    const boardPxW = boardWidth * scale;
    const boardPxH = boardHeight * scale;
    const minVisibleX = Math.min(boardPxW * 0.5, Math.max(64, viewportWidth * 0.18));
    const minVisibleY = Math.min(boardPxH * 0.5, Math.max(64, viewportHeight * 0.18));
    const minOffsetX = minVisibleX - boardPxW;
    const maxOffsetX = viewportWidth - minVisibleX;
    const minOffsetY = minVisibleY - boardPxH;
    const maxOffsetY = viewportHeight - minVisibleY;
    offsetX = minOffsetX > maxOffsetX
      ? (viewportWidth - boardPxW) / 2
      : Math.max(minOffsetX, Math.min(maxOffsetX, offsetX));
    offsetY = minOffsetY > maxOffsetY
      ? (viewportHeight - boardPxH) / 2
      : Math.max(minOffsetY, Math.min(maxOffsetY, offsetY));
    syncZoomButtons();
  };

  const focusPlacement = (placement: CanvasPlacementPublic) => {
    if (viewportWidth <= 0 || viewportHeight <= 0) return;
    const targetScale = Math.min(
      (viewportWidth * 0.6) / Math.max(1, placement.width),
      (viewportHeight * 0.6) / Math.max(1, placement.height)
    );
    scale = Math.max(minScale, Math.min(maxScale, targetScale));
    offsetX = viewportWidth / 2 - (placement.x + placement.width / 2) * scale;
    offsetY = viewportHeight / 2 - (placement.y + placement.height / 2) * scale;
    clampViewportOffsets();
    focusedPlacementId = placement.id;
    focusedCoord = null;

    if (focusClearTimer) {
      clearTimeout(focusClearTimer);
      focusClearTimer = null;
    }
    focusClearTimer = setTimeout(() => {
      focusedPlacementId = null;
      scheduleDraw();
    }, 3500);
  };

  const focusCoordinate = (wx: number, wy: number) => {
    if (viewportWidth <= 0 || viewportHeight <= 0) return;
    const preferredScale = Math.max(Math.min(maxScale, 16), Math.min(viewportWidth, viewportHeight) / 36);
    scale = Math.max(minScale, Math.min(maxScale, preferredScale));
    offsetX = viewportWidth / 2 - (wx + 0.5) * scale;
    offsetY = viewportHeight / 2 - (wy + 0.5) * scale;
    clampViewportOffsets();
    focusedCoord = { x: wx, y: wy };
    focusedPlacementId = null;

    if (focusClearTimer) {
      clearTimeout(focusClearTimer);
      focusClearTimer = null;
    }
    focusClearTimer = setTimeout(() => {
      focusedCoord = null;
      scheduleDraw();
    }, 3500);
  };

  const syncDrawerState = () => {
    if (!draft) {
      if (logoPriceOverlay) {
        logoPriceOverlay.classList.add('is-hidden');
      }
      layoutNav.updateCanvasDrawerState(null);
      return;
    }

    const pricing = calculateCanvasPlacementPricing(draft.pixelCount, pricePerPixelCents);
    const isOverPixelLimit = draft.pixelCount > MAX_PLACEMENT_PIXELS;

    if (logoPriceOverlay && logoPriceBadge) {
      logoPriceBadge.textContent = i18n.t('canvas.logo_price_badge', {
        pixels: draft.pixelCount.toLocaleString(),
        price: `USD ${formatUsdFromCents(pricing.amountCents)}`,
      });
      logoPriceOverlay.classList.remove('is-hidden');
    }

    layoutNav.updateCanvasDrawerState({
      amountCents: pricing.amountCents,
      backgroundColor: draft.backgroundColor,
      canBuy: draft.pixelCount > 0 && draft.overlapCount === 0 && !draft.isOutOfBounds && !draft.isInvalidLink && !isOverPixelLimit,
      discountCents: pricing.discountCents,
      discountPercent: pricing.discountPercent,
      effectivePricePerPixelCents: pricing.effectivePricePerPixelCents,
      fileName: draft.fileName,
      hasTransparency: draft.hasTransparency,
      height: draft.height,
      isAuthenticated: Boolean(currentUser),
      isInvalidLink: draft.isInvalidLink,
      isOutOfBounds: draft.isOutOfBounds,
      isOverPixelLimit,
      linkUrl: draft.linkUrl,
      maxPixels: MAX_PLACEMENT_PIXELS,
      overlapCount: draft.overlapCount,
      pixelCount: draft.pixelCount,
      pricePerPixelCents: pricing.pricePerPixelCents,
      subtotalCents: pricing.subtotalCents,
      title: draft.title,
      width: draft.width,
      x: draft.x,
      y: draft.y,
    });
  };

  const computeDraftState = () => {
    if (!draft) {
      draftNeedsOverlapCheck = false;
      draftNeedsDrawerSync = true;
      return;
    }

    const isOutOfBounds =
      draft.x < 0 ||
      draft.y < 0 ||
      draft.x + draft.width > boardWidth ||
      draft.y + draft.height > boardHeight;

    let overlapCount = 0;
    const dw = draft.width;
    const dh = draft.height;
    const rasterData = draft.rasterData;

    if (draftOverlapCtx) {
      if (draftOverlapCanvas.width !== dw || draftOverlapCanvas.height !== dh) {
        draftOverlapCanvas.width = dw;
        draftOverlapCanvas.height = dh;
      }

      if (rasterData) {
        if (!overlapImageData || overlapImageData.width !== dw || overlapImageData.height !== dh) {
          overlapImageData = draftOverlapCtx.createImageData(dw, dh);
        } else {
          overlapImageData.data.fill(0);
        }
        const overlapData = overlapImageData.data;

        for (let py = 0; py < dh; py += 1) {
          const worldY = draft.y + py;
          if (worldY < 0 || worldY >= boardHeight) continue;
          const rowWorldOffset = worldY * boardWidth;
          const rowLocalOffset = py * dw;

          for (let px = 0; px < dw; px += 1) {
            const idx = (rowLocalOffset + px) * 4;
            if (rasterData[idx + 3] !== 255) continue;
            const worldX = draft.x + px;
            if (worldX < 0 || worldX >= boardWidth) continue;
            if (occupiedGrid[rowWorldOffset + worldX] === 1) {
              overlapCount += 1;
              overlapData[idx] = 239;
              overlapData[idx + 1] = 68;
              overlapData[idx + 2] = 68;
              overlapData[idx + 3] = 166;
            }
          }
        }

        if (overlapCount > 0) {
          draftOverlapCtx.putImageData(overlapImageData, 0, 0);
        } else {
          draftOverlapCtx.clearRect(0, 0, dw, dh);
        }
      } else {
        draftOverlapCtx.clearRect(0, 0, dw, dh);
      }
    }

    draft.overlapCount = overlapCount;
    draft.isOutOfBounds = isOutOfBounds;
    draft.isInvalidLink = !isValidOptionalWebUrl(draft.linkUrl);
    draftNeedsOverlapCheck = false;
    draftNeedsDrawerSync = true;
  };

  const rasterizeDraft = () => {
    if (!draft || !rasterCtx) return;

    const dw = draft.width;
    const dh = draft.height;
    if (rasterCanvas.width !== dw || rasterCanvas.height !== dh) {
      rasterCanvas.width = dw;
      rasterCanvas.height = dh;
    }
    rasterCtx.clearRect(0, 0, dw, dh);
    rasterCtx.fillStyle = draft.backgroundColor;
    rasterCtx.fillRect(0, 0, dw, dh);
    rasterCtx.imageSmoothingEnabled = true;
    rasterCtx.imageSmoothingQuality = 'high';
    rasterCtx.drawImage(draft.img, 0, 0, dw, dh);

    const imageData = rasterCtx.getImageData(0, 0, dw, dh);
    const data = imageData.data;

    for (let i = 3; i < data.length; i += 4) {
      data[i] = 255;
    }

    if (draftOffscreenCtx) {
      if (draftOffscreenCanvas.width !== dw || draftOffscreenCanvas.height !== dh) {
        draftOffscreenCanvas.width = dw;
        draftOffscreenCanvas.height = dh;
      }
      draftOffscreenCtx.putImageData(imageData, 0, 0);
    }

    draft.rasterData = data;
    draft.pixelCount = dw * dh;
    draftNeedsRasterize = false;
    computeDraftState();
  };

  const flushPendingDraftWork = () => {
    if (draft !== null) {
      if (draftNeedsRasterize) {
        rasterizeDraft();
      } else if (draftNeedsOverlapCheck) {
        computeDraftState();
      }
      if (draftNeedsDrawerSync) {
        syncDrawerState();
        draftNeedsDrawerSync = false;
      }
    }
  };

  const getDraftHandleHit = (clientX: number, clientY: number, rect?: DOMRect, isTouch = false): ResizeCorner | null => {
    if (!draft) return null;
    const bounds = rect || canvasEl.getBoundingClientRect();
    const px = clientX - bounds.left;
    const py = clientY - bounds.top;

    const left = offsetX + draft.x * scale;
    const top = offsetY + draft.y * scale;
    const right = offsetX + (draft.x + draft.width) * scale;
    const bottom = offsetY + (draft.y + draft.height) * scale;
    const threshold = isTouch ? 24 : 10;

    const corners: Array<{ corner: ResizeCorner; hx: number; hy: number }> = [
      { corner: 'nw', hx: left, hy: top },
      { corner: 'ne', hx: right, hy: top },
      { corner: 'sw', hx: left, hy: bottom },
      { corner: 'se', hx: right, hy: bottom },
    ];

    for (const item of corners) {
      if (Math.abs(px - item.hx) <= threshold && Math.abs(py - item.hy) <= threshold) {
        return item.corner;
      }
    }

    return null;
  };

  const isInsideDraftBox = (clientX: number, clientY: number, rect?: DOMRect): boolean => {
    if (!draft) return false;
    const bounds = rect || canvasEl.getBoundingClientRect();
    const px = clientX - bounds.left;
    const py = clientY - bounds.top;
    const left = offsetX + draft.x * scale;
    const top = offsetY + draft.y * scale;
    const right = offsetX + (draft.x + draft.width) * scale;
    const bottom = offsetY + (draft.y + draft.height) * scale;
    return px >= left && px <= right && py >= top && py <= bottom;
  };

  const getPlacementAtCoords = (x: number, y: number): CanvasPlacementPublic | null => {
    if (x < 0 || x >= boardWidth || y < 0 || y >= boardHeight) return null;
    const placementId = placementIdGrid[y * boardWidth + x];
    if (!placementId) return null;
    return placementsById.get(placementId) || null;
  };

  let lastHoveredPlacementId: number | null = null;
  const lastHoverSentAt = new Map<number, number>();
  const HOVER_THROTTLE_MS = 10000;
  let hoverFetchTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingHoverPid: number | null = null;
  let lastHoverClientX = 0;
  let lastHoverClientY = 0;

  const trackPlacementEvent = (placementUuid: string, type: 'click' | 'hover' | 'redirect') => {
    void postApi(`/api/canvases/placements/${encodeURIComponent(placementUuid)}/event`, { type }).catch(() => {});
  };

  const hideLogoTooltip = () => {
    if (hoverFetchTimer) {
      clearTimeout(hoverFetchTimer);
      hoverFetchTimer = null;
    }
    pendingHoverPid = null;
    logoTooltip.classList.add('is-hidden');
    canvasEl.classList.remove('is-link-ready');
  };

  const renderLogoTooltipForPlacement = (
    placement: CanvasPlacementPublic,
    clientX: number,
    clientY: number
  ) => {
    if (!isSharePickMode && placement.id !== lastHoveredPlacementId) {
      lastHoveredPlacementId = placement.id;
      const now = Date.now();
      const prev = lastHoverSentAt.get(placement.id) || 0;
      if (now - prev >= HOVER_THROTTLE_MS) {
        lastHoverSentAt.set(placement.id, now);
        trackPlacementEvent(placement.uuid, 'hover');
      }
    }

    canvasEl.classList.add('is-link-ready');

    if (isSecretCanvas) {
      const authorLabel = placement.is_anonymous || !placement.author_name
        ? i18n.t('canvas.secret_anonymous')
        : placement.author_name;
      const countryLabel = getCountryDisplayName(placement.country_code, i18n.getLanguage());
      logoTooltipTitle.textContent = placement.title
        ? formatSecretTooltipPreview(placement.title)
        : i18n.t('canvas.untitled_design');
      logoTooltipLink.textContent = `${authorLabel} · ${countryLabel}`;
      logoTooltipLink.classList.remove('is-hidden');
    } else {
      const displayHost = placement.link_url ? formatDisplayHost(placement.link_url) : '';
      logoTooltipTitle.textContent = placement.title || displayHost || i18n.t('canvas.untitled_design');

      if (placement.title && displayHost) {
        logoTooltipLink.textContent = displayHost;
        logoTooltipLink.classList.remove('is-hidden');
      } else {
        logoTooltipLink.textContent = '';
        logoTooltipLink.classList.add('is-hidden');
      }
    }

    if (tooltipLikeCountEl) {
      tooltipLikeCountEl.textContent = String(placement.likes_count || 0);
    }
    if (tooltipDislikeCountEl) {
      tooltipDislikeCountEl.textContent = String(placement.dislikes_count || 0);
    }
    tooltipLikeItem.classList.toggle('is-like-active', placement.user_vote === 'like');
    tooltipDislikeItem.classList.toggle('is-dislike-active', placement.user_vote === 'dislike');

    logoTooltip.classList.remove('is-hidden');

    const containerRect = container.getBoundingClientRect();
    const relX = clientX - containerRect.left;
    const relY = clientY - containerRect.top;
    const tipWidth = logoTooltip.offsetWidth || 160;
    const tipHeight = logoTooltip.offsetHeight || 56;

    const left = Math.max(8, Math.min(viewportWidth - tipWidth - 8, relX + 14));
    const top = relY + tipHeight + 20 > viewportHeight
      ? Math.max(8, relY - tipHeight - 10)
      : Math.max(8, relY + 14);

    logoTooltip.style.left = `${left}px`;
    logoTooltip.style.top = `${top}px`;
  };

  const updateLogoTooltip = (clientX: number, clientY: number, shiftHeld = false, rect?: DOMRect) => {
    if (interactionMode !== 'idle' || shiftHeld || hoveredPixel === null || isInsideDraftBox(clientX, clientY, rect)) {
      lastHoveredPlacementId = null;
      hideLogoTooltip();
      return;
    }

    const pid = placementIdGrid[hoveredPixel.y * boardWidth + hoveredPixel.x];
    if (!pid || pid <= 0) {
      lastHoveredPlacementId = null;
      hideLogoTooltip();
      return;
    }

    lastHoverClientX = clientX;
    lastHoverClientY = clientY;

    const cachedPlacement = placementsById.get(pid) || null;
    if (cachedPlacement) {
      if (hoverFetchTimer) {
        clearTimeout(hoverFetchTimer);
        hoverFetchTimer = null;
      }
      pendingHoverPid = null;
      renderLogoTooltipForPlacement(cachedPlacement, clientX, clientY);
      return;
    }

    if (!isOnDemandPlacements) {
      lastHoveredPlacementId = null;
      hideLogoTooltip();
      return;
    }

    canvasEl.classList.add('is-link-ready');
    logoTooltip.classList.add('is-hidden');

    if (pendingHoverPid === pid) {
      return;
    }
    if (hoverFetchTimer) {
      clearTimeout(hoverFetchTimer);
      hoverFetchTimer = null;
    }
    pendingHoverPid = pid;
    hoverFetchTimer = setTimeout(() => {
      hoverFetchTimer = null;
      void fetchPlacementByIdentifier(pid).then((loaded) => {
        if (pendingHoverPid === pid) {
          pendingHoverPid = null;
        }
        if (
          !loaded ||
          isViewDisposed ||
          interactionMode !== 'idle' ||
          hoveredPixel === null ||
          placementIdGrid[hoveredPixel.y * boardWidth + hoveredPixel.x] !== pid
        ) {
          return;
        }
        renderLogoTooltipForPlacement(loaded, lastHoverClientX, lastHoverClientY);
      });
    }, 120);
  };

  const updateCursorForPointer = (clientX: number, clientY: number, shiftHeld = false, rect?: DOMRect) => {
    canvasEl.classList.remove('is-move-ready', 'is-resize-nwse', 'is-resize-nesw');
    if (interactionMode === 'pan' || shiftHeld) return;

    const corner = getDraftHandleHit(clientX, clientY, rect);
    if (corner === 'nw' || corner === 'se') {
      canvasEl.classList.add('is-resize-nwse');
      return;
    }
    if (corner === 'ne' || corner === 'sw') {
      canvasEl.classList.add('is-resize-nesw');
      return;
    }
    if (isInsideDraftBox(clientX, clientY, rect)) {
      canvasEl.classList.add('is-move-ready');
    }
  };

  const setSharePickMode = (active: boolean) => {
    isSharePickMode = active;
    if (active) {
      sharePickBadge.textContent = i18n.t(
        isPlaceCanvas
          ? 'canvas.share_place_pick_banner'
          : (isSecretCanvas ? 'canvas.share_secret_pick_banner' : 'canvas.share_pick_banner')
      );
    }
    sharePickOverlay.classList.toggle('is-hidden', !active);
    canvasEl.classList.toggle('is-share-pick', active);
    scheduleDraw();
  };

  cancelSharePickBtn.addEventListener('click', () => {
    setSharePickMode(false);
  });

  const openShareModal = () => {
    const secondTitleKey = isPlaceCanvas
      ? 'canvas.share_place_coord_title'
      : (isSecretCanvas ? 'canvas.share_secret_title' : 'canvas.share_design_title');
    const secondDescKey = isPlaceCanvas
      ? 'canvas.share_place_coord_desc'
      : (isSecretCanvas ? 'canvas.share_secret_desc' : 'canvas.share_design_desc');
    const modalDescKey = isPlaceCanvas
      ? 'canvas.share_place_modal_desc'
      : (isSecretCanvas ? 'canvas.share_secret_modal_desc' : 'canvas.share_modal_desc');

    const bodyHtml = `
      <div class="component-share-options" data-ref="canvas-share-options">
        <button type="button" class="component-share-option" data-ref="btn-share-general">
          <span class="component-share-option__icon" aria-hidden="true">
            <svg class="component-icon"><use href="/icons.svg#link"></use></svg>
          </span>
          <span class="component-share-option__text">
            <span class="component-share-option__title">${escapeHtml(i18n.t('canvas.share_general_title'))}</span>
            <span class="component-share-option__desc">${escapeHtml(i18n.t('canvas.share_general_desc'))}</span>
          </span>
        </button>
        <button type="button" class="component-share-option" data-ref="btn-share-design">
          <span class="component-share-option__icon" aria-hidden="true">
            <svg class="component-icon"><use href="/icons.svg#center_focus_strong"></use></svg>
          </span>
          <span class="component-share-option__text">
            <span class="component-share-option__title">${escapeHtml(i18n.t(secondTitleKey))}</span>
            <span class="component-share-option__desc">${escapeHtml(i18n.t(secondDescKey))}</span>
          </span>
        </button>
      </div>
    `;

    const modalInst = openModal({
      bodyHtml,
      cancelText: i18n.t('common.close'),
      description: i18n.t(modalDescKey),
      showCancel: true,
      showConfirm: false,
      size: 'sm',
      title: i18n.t('canvas.share_modal_title'),
    });

    const generalBtn = modalInst.body.querySelector<HTMLButtonElement>('[data-ref="btn-share-general"]');
    const specificBtn = modalInst.body.querySelector<HTMLButtonElement>('[data-ref="btn-share-design"]');

    generalBtn?.addEventListener('click', async () => {
      const ok = await copyTextToClipboard(buildCanvasShareUrl());
      showToast(i18n.t(ok ? 'canvas.share_general_copied' : 'canvas.share_copy_error'), ok ? 'success' : 'error');
      modalInst.close();
    });

    specificBtn?.addEventListener('click', () => {
      modalInst.close();
      if (!isPlaceCanvas && totalPlacementsCount === 0) {
        showToast(i18n.t(isSecretCanvas ? 'canvas.share_secret_no_items' : 'canvas.share_no_designs'), 'info');
        return;
      }
      setSharePickMode(true);
    });
  };

  shareBtn.addEventListener('click', () => {
    if (isSharePickMode) {
      setSharePickMode(false);
    }
    openShareModal();
  });

  let randomSecretBag: number[] = [];
  let lastRandomSecretId: number | null = null;
  let isLoadingRandomSecret = false;

  const fetchRandomSecretPlacement = async (excludeId?: number): Promise<CanvasPlacementPublic | null> => {
    if (isOnDemandPlacements) {
      try {
        const excludeQuery = excludeId && Number.isInteger(excludeId) && excludeId > 0
          ? `?exclude=${excludeId}`
          : '';
        const randomRes = await getApi<CanvasPlacementDetailResponse>(
          `/api/canvases/${encodeURIComponent(uuid)}/random-placement${excludeQuery}`
        );
        if (randomRes.ok && randomRes.placement) {
          return cachePlacement(randomRes.placement);
        }
        return null;
      } catch {
        return null;
      }
    }

    const allIds = Array.from(placementsById.keys());
    if (allIds.length === 0) {
      return null;
    }
    if (allIds.length === 1) {
      const onlyId = allIds[0];
      lastRandomSecretId = onlyId;
      return placementsById.get(onlyId) || null;
    }

    randomSecretBag = randomSecretBag.filter((id) => placementsById.has(id));
    if (randomSecretBag.length === 0) {
      randomSecretBag = [...allIds];
      for (let i = randomSecretBag.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = randomSecretBag[i];
        randomSecretBag[i] = randomSecretBag[j];
        randomSecretBag[j] = tmp;
      }
      const blockedId = excludeId !== undefined ? excludeId : lastRandomSecretId;
      if (blockedId !== null && randomSecretBag[randomSecretBag.length - 1] === blockedId) {
        const lastIdx = randomSecretBag.length - 1;
        const swapVal = randomSecretBag[0];
        randomSecretBag[0] = randomSecretBag[lastIdx];
        randomSecretBag[lastIdx] = swapVal;
      }
    }

    let pickedId = randomSecretBag.pop();
    if (pickedId === excludeId && randomSecretBag.length > 0) {
      const fallbackId = randomSecretBag.pop();
      if (pickedId !== undefined) {
        randomSecretBag.unshift(pickedId);
      }
      pickedId = fallbackId;
    }

    if (pickedId === undefined) {
      return null;
    }

    lastRandomSecretId = pickedId;
    return placementsById.get(pickedId) || null;
  };

  const openPlacementModal = (placement: CanvasPlacementPublic) => {
    let activePlacement = placement;
    const targetUrl = activePlacement.link_url || '';
    const hasValidLink = !isSecretCanvas && /^https?:\/\//i.test(targetUrl);
    const canJumpNextSecret = isSecretCanvas && totalPlacementsCount > 1;
    let isLoadingNextInModal = false;

    const formatPositionValue = (pl: CanvasPlacementPublic) => (
      isSecretCanvas
        ? `(${pl.x}, ${pl.y})`
        : `${pl.width} × ${pl.height} px · (${pl.x}, ${pl.y})`
    );

    const positionValue = formatPositionValue(activePlacement);

    let bodyTopHtml = '';
    if (isSecretCanvas) {
      const authorDisplay = activePlacement.is_anonymous || !activePlacement.author_name
        ? i18n.t('canvas.secret_anonymous')
        : activePlacement.author_name;
      const countryDisplay = getCountryDisplayName(activePlacement.country_code, i18n.getLanguage());
      bodyTopHtml = `
        <div class="component-secret-message-box" data-ref="secret-placement-message">${escapeHtml(activePlacement.title || i18n.t('canvas.untitled_design'))}</div>
        <div class="component-modal-summary" data-ref="external-link-summary">
          <div class="component-modal-summary__row" data-ref="secret-placement-row-author">
            <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.secret_modal_author'))}</span>
            <span class="component-modal-summary__value" data-ref="secret-placement-author-val">${escapeHtml(authorDisplay)}</span>
          </div>
          <div class="component-modal-summary__row" data-ref="secret-placement-row-country">
            <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.secret_modal_country'))}</span>
            <span class="component-modal-summary__value" data-ref="secret-placement-country-val">${escapeHtml(countryDisplay)}</span>
          </div>
          <div class="component-modal-summary__row" data-ref="placement-row-position">
            <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.position_label'))}</span>
            <span class="component-modal-summary__value" data-ref="placement-position-val">${escapeHtml(positionValue)}</span>
          </div>
        </div>
      `;
    } else {
      const titleRow = activePlacement.title
        ? `
          <div class="component-modal-summary__row" data-ref="external-link-row-title">
            <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.title_label'))}</span>
            <span class="component-modal-summary__value">${escapeHtml(activePlacement.title)}</span>
          </div>
        `
        : '';

      const linkRow = hasValidLink
        ? `
          <div class="component-modal-summary__row" data-ref="external-link-row-url">
            <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.external_link_destination'))}</span>
            <span class="component-modal-summary__value component-modal-summary__value--url">${escapeHtml(targetUrl)}</span>
          </div>
        `
        : '';

      bodyTopHtml = `
        <div class="component-modal-summary" data-ref="external-link-summary">
          ${titleRow}
          ${linkRow}
          <div class="component-modal-summary__row" data-ref="placement-row-position">
            <span class="component-modal-summary__label">${escapeHtml(i18n.t('canvas.position_label'))}</span>
            <span class="component-modal-summary__value" data-ref="placement-position-val">${escapeHtml(positionValue)}</span>
          </div>
        </div>
      `;
    }

    const bodyHtml = `
      ${bodyTopHtml}
      <div class="component-vote-bar" data-ref="placement-vote-bar">
        <div class="component-vote-group" data-ref="placement-vote-group">
          <button
            type="button"
            class="component-button component-button--h34 component-vote-btn component-vote-btn--like ${activePlacement.user_vote === 'like' ? 'is-active' : ''}"
            data-ref="btn-vote-like"
            aria-label="${escapeHtml(i18n.t('canvas.vote_like_label'))}"
            aria-pressed="${activePlacement.user_vote === 'like' ? 'true' : 'false'}"
          >
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#thumb_up"></use></svg>
            <span data-ref="vote-like-count">${escapeHtml(String(activePlacement.likes_count || 0))}</span>
          </button>
          <button
            type="button"
            class="component-button component-button--h34 component-vote-btn component-vote-btn--dislike ${activePlacement.user_vote === 'dislike' ? 'is-active' : ''}"
            data-ref="btn-vote-dislike"
            aria-label="${escapeHtml(i18n.t('canvas.vote_dislike_label'))}"
            aria-pressed="${activePlacement.user_vote === 'dislike' ? 'true' : 'false'}"
          >
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#thumb_down"></use></svg>
            <span data-ref="vote-dislike-count">${escapeHtml(String(activePlacement.dislikes_count || 0))}</span>
          </button>
        </div>
        <div class="component-vote-group" data-ref="placement-modal-actions">
          <button
            type="button"
            class="component-button component-button--h34"
            data-ref="btn-modal-copy-design-link"
            data-tooltip="${escapeHtml(i18n.t(isSecretCanvas ? 'canvas.share_copy_secret_link' : 'canvas.share_copy_design_link'))}"
            aria-label="${escapeHtml(i18n.t(isSecretCanvas ? 'canvas.share_copy_secret_link' : 'canvas.share_copy_design_link'))}"
          >
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#share"></use></svg>
          </button>
          <button
            type="button"
            class="component-button component-button--h34"
            data-ref="btn-modal-report-design"
            data-tooltip="${escapeHtml(i18n.t('canvas.report_button'))}"
            aria-label="${escapeHtml(i18n.t('canvas.report_button'))}"
          >
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#flag"></use></svg>
          </button>
        </div>
      </div>
    `;

    let syncVoteUiRef: (() => void) | null = null;

    const modalInst = openModal({
      bodyHtml,
      cancelText: i18n.t(hasValidLink ? 'common.cancel' : 'common.close'),
      confirmClass: 'component-button--black',
      confirmText: i18n.t(canJumpNextSecret ? 'canvas.secret_random_next_btn' : 'canvas.external_link_confirm'),
      description: i18n.t(
        isSecretCanvas
          ? 'canvas.secret_modal_desc'
          : (hasValidLink ? 'canvas.external_link_desc' : 'canvas.design_modal_desc')
      ),
      onConfirm: hasValidLink
        ? () => {
            trackPlacementEvent(activePlacement.uuid, 'redirect');
            window.open(targetUrl, '_blank', 'noopener,noreferrer');
            return true;
          }
        : (canJumpNextSecret
          ? async () => {
              if (isLoadingNextInModal) {
                return false;
              }
              isLoadingNextInModal = true;
              try {
                const next = await fetchRandomSecretPlacement(activePlacement.id);
                if (!next) {
                  return false;
                }
                activePlacement = next;
                const messageEl = modalInst.body.querySelector<HTMLElement>('[data-ref="secret-placement-message"]');
                const authorValEl = modalInst.body.querySelector<HTMLElement>('[data-ref="secret-placement-author-val"]');
                const countryValEl = modalInst.body.querySelector<HTMLElement>('[data-ref="secret-placement-country-val"]');
                const positionValEl = modalInst.body.querySelector<HTMLElement>('[data-ref="placement-position-val"]');
                if (messageEl) {
                  messageEl.textContent = next.title || i18n.t('canvas.untitled_design');
                }
                if (authorValEl) {
                  authorValEl.textContent = next.is_anonymous || !next.author_name
                    ? i18n.t('canvas.secret_anonymous')
                    : next.author_name;
                }
                if (countryValEl) {
                  countryValEl.textContent = getCountryDisplayName(next.country_code, i18n.getLanguage());
                }
                if (positionValEl) {
                  positionValEl.textContent = formatPositionValue(next);
                }
                syncVoteUiRef?.();
                focusCoordinate(next.x, next.y);
                scheduleDraw();
                trackPlacementEvent(next.uuid, 'click');
                return false;
              } finally {
                isLoadingNextInModal = false;
              }
            }
          : null),
      showCancel: true,
      showConfirm: hasValidLink || canJumpNextSecret,
      size: 'sm',
      title: isSecretCanvas
        ? i18n.t('canvas.secret_modal_title')
        : (activePlacement.title || i18n.t(hasValidLink ? 'canvas.external_link_title' : 'canvas.design_modal_title')),
    });

    const likeBtn = modalInst.body.querySelector<HTMLButtonElement>('[data-ref="btn-vote-like"]');
    const dislikeBtn = modalInst.body.querySelector<HTMLButtonElement>('[data-ref="btn-vote-dislike"]');
    const likeCountEl = modalInst.body.querySelector<HTMLElement>('[data-ref="vote-like-count"]');
    const dislikeCountEl = modalInst.body.querySelector<HTMLElement>('[data-ref="vote-dislike-count"]');
    const copyLinkBtn = modalInst.body.querySelector<HTMLButtonElement>('[data-ref="btn-modal-copy-design-link"]');
    const reportBtn = modalInst.body.querySelector<HTMLButtonElement>('[data-ref="btn-modal-report-design"]');

    let isVoting = false;

    const syncVoteUi = () => {
      if (likeCountEl) likeCountEl.textContent = String(activePlacement.likes_count || 0);
      if (dislikeCountEl) dislikeCountEl.textContent = String(activePlacement.dislikes_count || 0);
      likeBtn?.classList.toggle('is-active', activePlacement.user_vote === 'like');
      dislikeBtn?.classList.toggle('is-active', activePlacement.user_vote === 'dislike');
      likeBtn?.setAttribute('aria-pressed', activePlacement.user_vote === 'like' ? 'true' : 'false');
      dislikeBtn?.setAttribute('aria-pressed', activePlacement.user_vote === 'dislike' ? 'true' : 'false');
      if (tooltipLikeCountEl) tooltipLikeCountEl.textContent = String(activePlacement.likes_count || 0);
      if (tooltipDislikeCountEl) tooltipDislikeCountEl.textContent = String(activePlacement.dislikes_count || 0);
      tooltipLikeItem.classList.toggle('is-like-active', activePlacement.user_vote === 'like');
      tooltipDislikeItem.classList.toggle('is-dislike-active', activePlacement.user_vote === 'dislike');
    };
    syncVoteUiRef = syncVoteUi;

    const submitVote = async (vote: 'dislike' | 'like') => {
      if (isVoting) return;
      if (!currentUser) {
        showToast(i18n.t('canvas.vote_login_required'), 'info');
        return;
      }

      isVoting = true;
      if (likeBtn) likeBtn.disabled = true;
      if (dislikeBtn) dislikeBtn.disabled = true;

      try {
        const voteRes = await postApi<CanvasPlacementVoteResponse>(
          `/api/canvases/placements/${encodeURIComponent(activePlacement.uuid)}/vote`,
          { vote }
        );
        if (!voteRes.ok) {
          showToast(voteRes.error || i18n.t('canvas.vote_error'), 'error');
          return;
        }
        activePlacement.likes_count = Number(voteRes.likesCount) || 0;
        activePlacement.dislikes_count = Number(voteRes.dislikesCount) || 0;
        activePlacement.user_vote = voteRes.userVote ?? null;
        syncVoteUi();
      } catch {
        showToast(i18n.t('canvas.vote_error'), 'error');
      } finally {
        isVoting = false;
        if (likeBtn) likeBtn.disabled = false;
        if (dislikeBtn) dislikeBtn.disabled = false;
      }
    };

    likeBtn?.addEventListener('click', () => {
      void submitVote('like');
    });

    dislikeBtn?.addEventListener('click', () => {
      void submitVote('dislike');
    });

    copyLinkBtn?.addEventListener('click', async () => {
      const ok = await copyTextToClipboard(buildCanvasShareUrl(activePlacement.uuid));
      showToast(i18n.t(ok ? (isSecretCanvas ? 'canvas.share_secret_copied' : 'canvas.share_design_copied') : 'canvas.share_copy_error'), ok ? 'success' : 'error');
    });

    reportBtn?.addEventListener('click', () => {
      const targetPlacement = activePlacement;
      const reasonOptions = [
        { labelKey: 'canvas.report_reason_spam', value: 'spam' },
        { labelKey: 'canvas.report_reason_hate', value: 'hate_or_harassment' },
        { labelKey: 'canvas.report_reason_nsfw', value: 'nsfw_or_explicit' },
        { labelKey: 'canvas.report_reason_malicious', value: 'malicious_link' },
        { labelKey: 'canvas.report_reason_copyright', value: 'copyright_or_trademark' },
        { labelKey: 'canvas.report_reason_illegal', value: 'illegal_content' },
        { labelKey: 'canvas.report_reason_other', value: 'other' },
      ];
      let selectedReason = 'spam';

      const reportBodyHtml = `
        <div class="component-form-stack" data-ref="report-placement-form">
          <div class="component-dropdown component-dropdown--full" data-ref="dropdown-wrapper-report-reason">
            <button type="button" class="component-dropdown__trigger" data-ref="btn-trigger-report-reason" aria-label="${escapeHtml(i18n.t('canvas.report_reason_label'))}">
              <div class="component-dropdown__trigger-left">
                <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#flag"></use></svg>
                <span class="component-dropdown__trigger-text" data-ref="report-reason-selected-text">${escapeHtml(i18n.t('canvas.report_reason_spam'))}</span>
              </div>
              <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
            </button>
            <div class="component-menu-backdrop" data-ref="dropdown-backdrop-report-reason">
              <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-report-reason">
                <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                  <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                </div>
                <div class="component-menu__list" data-ref="list-report-reasons">
                  ${reasonOptions.map((opt, idx) => `
                    <button type="button" class="component-menu__item${idx === 0 ? ' is-active' : ''}" data-ref="option-report-${escapeHtml(opt.value)}" data-value="${escapeHtml(opt.value)}">
                      <span class="component-menu__item-text">${escapeHtml(i18n.t(opt.labelKey))}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
            </div>
          </div>
          <textarea
            class="component-textarea"
            data-ref="input-report-details"
            rows="4"
            maxlength="500"
            aria-label="${escapeHtml(i18n.t('canvas.report_details_label'))}"
            placeholder="${escapeHtml(i18n.t('canvas.report_details_placeholder'))}"
          ></textarea>
        </div>
      `;

      let reasonDropdown: DropdownController | null = null;

      const reportModal = openModal({
        bodyHtml: reportBodyHtml,
        cancelText: i18n.t('common.cancel'),
        confirmClass: 'component-button--black',
        confirmText: i18n.t('canvas.report_submit_btn'),
        description: i18n.t('canvas.report_modal_desc'),
        onClose: () => {
          reasonDropdown?.destroy();
          reasonDropdown = null;
        },
        onConfirm: async (modal) => {
          const detailsInput = modal.body.querySelector<HTMLTextAreaElement>('[data-ref="input-report-details"]');
          const details = (detailsInput?.value || '').trim();
          try {
            const res = await postApi<{ code?: string; error?: string; ok?: boolean }>(
              `/api/canvases/placements/${encodeURIComponent(targetPlacement.uuid)}/report`,
              { details, reason: selectedReason }
            );
            if (!res.ok) {
              if (res.code === 'ALREADY_REPORTED') {
                modal.showError(i18n.t('canvas.report_already_submitted'));
              } else if (res.code === 'CANNOT_REPORT_OWN') {
                modal.showError(i18n.t('canvas.report_own_error'));
              } else {
                modal.showError(res.error || i18n.t('canvas.report_error'));
              }
              return false;
            }
            showToast(i18n.t('canvas.report_success'), 'success');
            return true;
          } catch {
            modal.showError(i18n.t('canvas.report_error'));
            return false;
          }
        },
        showCancel: true,
        showConfirm: true,
        size: 'sm',
        title: i18n.t('canvas.report_modal_title'),
      });

      const reasonDropdownWrap = reportModal.body.querySelector<HTMLElement>('[data-ref="dropdown-wrapper-report-reason"]');
      reasonDropdown = setupDropdown(reasonDropdownWrap, {
        onSelect: (value) => {
          if (value) {
            selectedReason = value;
          }
        },
      });
    });
  };

  const jumpToRandomSecret = async (excludeId?: number) => {
    if (isLoadingRandomSecret) return;
    isLoadingRandomSecret = true;
    try {
      const picked = await fetchRandomSecretPlacement(excludeId);
      if (!picked) {
        showToast(i18n.t('canvas.secret_random_empty'), 'info');
        return;
      }
      focusCoordinate(picked.x, picked.y);
      scheduleDraw();
      trackPlacementEvent(picked.uuid, 'click');
      openPlacementModal(picked);
    } finally {
      isLoadingRandomSecret = false;
    }
  };

  randomSecretBtn?.addEventListener('click', () => {
    if (isSharePickMode) {
      setSharePickMode(false);
    }
    void jumpToRandomSecret();
  });

  const draw = () => {
    rafId = null;
    if (viewportWidth <= 0 || viewportHeight <= 0) return;

    flushPendingDraftWork();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

    ctx.imageSmoothingEnabled = false;
    const drawW = boardWidth * scale;
    const drawH = boardHeight * scale;
    const bx = Math.round(offsetX * dpr);
    const by = Math.round(offsetY * dpr);
    const bw = Math.max(1, Math.round((offsetX + drawW) * dpr) - bx);
    const bh = Math.max(1, Math.round((offsetY + drawH) * dpr) - by);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(bx, by, bw, bh);

    if (scale >= 6) {
      const startCol = Math.max(0, Math.floor(-offsetX / scale));
      const endCol = Math.min(boardWidth, Math.ceil((viewportWidth - offsetX) / scale));
      const startRow = Math.max(0, Math.floor(-offsetY / scale));
      const endRow = Math.min(boardHeight, Math.ceil((viewportHeight - offsetY) / scale));

      const minY = Math.max(0, by);
      const maxY = Math.min(canvasEl.height, by + bh);
      const minX = Math.max(0, bx);
      const maxX = Math.min(canvasEl.width, bx + bw);

      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();

      for (let col = startCol; col <= endCol; col += 1) {
        const lineX = Math.round((offsetX + col * scale) * dpr) + 0.5;
        ctx.moveTo(lineX, minY);
        ctx.lineTo(lineX, maxY);
      }

      for (let row = startRow; row <= endRow; row += 1) {
        const lineY = Math.round((offsetY + row * scale) * dpr) + 0.5;
        ctx.moveTo(minX, lineY);
        ctx.lineTo(maxX, lineY);
      }

      ctx.stroke();
    }

    if (!allChunksLoaded && previewBackdropCanvas && previewBackdropReady) {
      ctx.drawImage(previewBackdropCanvas, bx, by, bw, bh);
    }
    ctx.drawImage(offscreenCanvas, bx, by, bw, bh);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx - 0.5, by - 0.5, bw + 1, bh + 1);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (draft !== null) {
      const draftBx = Math.round(offsetX + draft.x * scale);
      const draftBy = Math.round(offsetY + draft.y * scale);
      const draftBx2 = Math.round(offsetX + (draft.x + draft.width) * scale);
      const draftBy2 = Math.round(offsetY + (draft.y + draft.height) * scale);
      const draftBw = Math.max(1, draftBx2 - draftBx);
      const draftBh = Math.max(1, draftBy2 - draftBy);

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(draftOffscreenCanvas, draftBx, draftBy, draftBw, draftBh);

      if (draft.overlapCount > 0) {
        ctx.drawImage(draftOverlapCanvas, draftBx, draftBy, draftBw, draftBh);
      }

      const hasConflict = draft.overlapCount > 0 || draft.isOutOfBounds;
      ctx.strokeStyle = hasConflict ? '#ef4444' : '#000000';
      ctx.lineWidth = 2;
      ctx.strokeRect(draftBx, draftBy, draftBw, draftBh);

      const handleSize = 8;
      const halfHandle = handleSize / 2;
      const corners = [
        [draftBx, draftBy],
        [draftBx2, draftBy],
        [draftBx, draftBy2],
        [draftBx2, draftBy2],
      ];

      for (const [cx, cy] of corners) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx - halfHandle, cy - halfHandle, handleSize, handleSize);
        ctx.strokeStyle = hasConflict ? '#ef4444' : '#000000';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx - halfHandle, cy - halfHandle, handleSize, handleSize);
      }

      const labelText = `${draft.width} × ${draft.height} px · (${draft.x}, ${draft.y})`;
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      const textMetrics = ctx.measureText(labelText);
      const pillW = Math.ceil(textMetrics.width) + 16;
      const pillH = 22;
      const pillX = Math.max(8, Math.min(viewportWidth - pillW - 8, draftBx));
      const pillY = draftBy - pillH - 8 >= 52 ? draftBy - pillH - 8 : draftBy2 + 8;

      ctx.fillStyle = hasConflict ? 'rgba(185, 28, 28, 0.9)' : 'rgba(17, 24, 39, 0.88)';
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 999);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, pillX + 8, pillY + pillH / 2);
    }

    const drawMergedPixelOutline = (
      coords: Iterable<{ x: number; y: number }>,
      coordKeys: Set<string>,
      strokeColor = '#000000'
    ) => {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = scale >= 12 ? 2 : 1;
      ctx.lineCap = 'square';
      const strokeOffset = scale >= 12 ? 0 : 0.5;
      ctx.beginPath();
      for (const px of coords) {
        const px0 = Math.round(offsetX + px.x * scale);
        const py0 = Math.round(offsetY + px.y * scale);
        const px1 = Math.max(px0 + 1, Math.round(offsetX + (px.x + 1) * scale));
        const py1 = Math.max(py0 + 1, Math.round(offsetY + (px.y + 1) * scale));
        if (!coordKeys.has(`${px.x},${px.y - 1}`)) {
          ctx.moveTo(px0, py0 + strokeOffset);
          ctx.lineTo(px1, py0 + strokeOffset);
        }
        if (!coordKeys.has(`${px.x},${px.y + 1}`)) {
          ctx.moveTo(px0, py1 - strokeOffset);
          ctx.lineTo(px1, py1 - strokeOffset);
        }
        if (!coordKeys.has(`${px.x - 1},${px.y}`)) {
          ctx.moveTo(px0 + strokeOffset, py0);
          ctx.lineTo(px0 + strokeOffset, py1);
        }
        if (!coordKeys.has(`${px.x + 1},${px.y}`)) {
          ctx.moveTo(px1 - strokeOffset, py0);
          ctx.lineTo(px1 - strokeOffset, py1);
        }
      }
      ctx.stroke();
    };

    const activeHoverPixel = (interactionMode === 'idle' || interactionMode === 'place_select')
      ? hoveredPixel
      : null;
    const shareHoverPlacement = activeHoverPixel && isSharePickMode
      ? getPlacementAtCoords(activeHoverPixel.x, activeHoverPixel.y)
      : null;

    if (shareHoverPlacement) {
      const px0 = Math.round(offsetX + shareHoverPlacement.x * scale);
      const py0 = Math.round(offsetY + shareHoverPlacement.y * scale);
      const pw = Math.max(2, Math.round(offsetX + (shareHoverPlacement.x + shareHoverPlacement.width) * scale) - px0);
      const ph = Math.max(2, Math.round(offsetY + (shareHoverPlacement.y + shareHoverPlacement.height) * scale) - py0);
      ctx.strokeStyle = '#000000';
      if (scale >= 12) {
        ctx.lineWidth = 2;
        ctx.strokeRect(px0, py0, pw, ph);
      } else {
        ctx.lineWidth = 1;
        ctx.strokeRect(px0 + 0.5, py0 + 0.5, pw, ph);
      }
    }

    if (focusedPlacementId !== null) {
      const focusedPlacement = placementsById.get(focusedPlacementId);
      if (focusedPlacement) {
        const fx0 = Math.round(offsetX + focusedPlacement.x * scale);
        const fy0 = Math.round(offsetY + focusedPlacement.y * scale);
        const fw = Math.max(2, Math.round(offsetX + (focusedPlacement.x + focusedPlacement.width) * scale) - fx0);
        const fh = Math.max(2, Math.round(offsetY + (focusedPlacement.y + focusedPlacement.height) * scale) - fy0);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = scale >= 12 ? 2 : 1.5;
        ctx.strokeRect(fx0, fy0, fw, fh);
      }
    }

    if (focusedCoord !== null) {
      const cx0 = Math.round(offsetX + focusedCoord.x * scale);
      const cy0 = Math.round(offsetY + focusedCoord.y * scale);
      const cw = Math.max(4, Math.round(offsetX + (focusedCoord.x + 1) * scale) - cx0);
      const ch = Math.max(4, Math.round(offsetY + (focusedCoord.y + 1) * scale) - cy0);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = scale >= 12 ? 2 : 1.5;
      ctx.strokeRect(cx0, cy0, cw, ch);
    }

    if (isPlaceCanvas) {
      const mergedPlaceMap = new Map<string, { x: number; y: number }>();
      for (const [k, px] of stagedPlacePixels.entries()) {
        mergedPlaceMap.set(k, { x: px.x, y: px.y });
      }
      if (activeHoverPixel && !shareHoverPlacement) {
        const hoverKey = `${activeHoverPixel.x},${activeHoverPixel.y}`;
        if (!mergedPlaceMap.has(hoverKey)) {
          mergedPlaceMap.set(hoverKey, activeHoverPixel);
        }
      }
      if (mergedPlaceMap.size > 0) {
        drawMergedPixelOutline(mergedPlaceMap.values(), new Set(mergedPlaceMap.keys()), '#000000');
      }
    } else if (isSecretCanvas) {
      const hasSecretConflict = selectedSecretPixel !== null
        && occupiedGrid[selectedSecretPixel.y * boardWidth + selectedSecretPixel.x] === 1;
      if (selectedSecretPixel && hasSecretConflict) {
        const selKey = `${selectedSecretPixel.x},${selectedSecretPixel.y}`;
        drawMergedPixelOutline([selectedSecretPixel], new Set([selKey]), '#ef4444');
        if (
          activeHoverPixel &&
          !shareHoverPlacement &&
          (activeHoverPixel.x !== selectedSecretPixel.x || activeHoverPixel.y !== selectedSecretPixel.y)
        ) {
          const hoverKey = `${activeHoverPixel.x},${activeHoverPixel.y}`;
          drawMergedPixelOutline([activeHoverPixel], new Set([hoverKey]), '#000000');
        }
      } else {
        const mergedSecretMap = new Map<string, { x: number; y: number }>();
        if (selectedSecretPixel) {
          mergedSecretMap.set(`${selectedSecretPixel.x},${selectedSecretPixel.y}`, {
            x: selectedSecretPixel.x,
            y: selectedSecretPixel.y,
          });
        }
        if (activeHoverPixel && !shareHoverPlacement) {
          const hoverKey = `${activeHoverPixel.x},${activeHoverPixel.y}`;
          if (!mergedSecretMap.has(hoverKey)) {
            mergedSecretMap.set(hoverKey, activeHoverPixel);
          }
        }
        if (mergedSecretMap.size > 0) {
          drawMergedPixelOutline(mergedSecretMap.values(), new Set(mergedSecretMap.keys()), '#000000');
        }
      }
    } else if (activeHoverPixel && !shareHoverPlacement) {
      const hoverKey = `${activeHoverPixel.x},${activeHoverPixel.y}`;
      drawMergedPixelOutline([activeHoverPixel], new Set([hoverKey]), '#000000');
    }

    if (isPlaceCanvas && recentLivePulses.length > 0) {
      const now = performance.now();
      let writeIdx = 0;
      for (let i = 0; i < recentLivePulses.length; i += 1) {
        const p = recentLivePulses[i];
        const age = now - p.createdAt;
        if (age < 900) {
          recentLivePulses[writeIdx] = p;
          writeIdx += 1;
          const t = Math.max(0, age / 900);
          const pxCenterX = offsetX + (p.x + 0.5) * scale;
          const pxCenterY = offsetY + (p.y + 0.5) * scale;
          if (
            pxCenterX >= -24 &&
            pxCenterX <= viewportWidth + 24 &&
            pxCenterY >= -24 &&
            pxCenterY <= viewportHeight + 24
          ) {
            const radius = Math.max(3, scale * 0.6) + t * 8;
            const alpha = (1 - t) * 0.75;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(pxCenterX, pxCenterY, radius + 1, 0, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = p.color;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(pxCenterX, pxCenterY, radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
      recentLivePulses.length = writeIdx;
      if (recentLivePulses.length > 0) {
        scheduleDraw();
      }
    }
  };

  const scheduleDraw = () => {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(draw);
  };

  const updateHoveredPixel = (clientX: number, clientY: number, rect?: DOMRect) => {
    if (!initialized) return;
    const bounds = rect || canvasEl.getBoundingClientRect();
    const worldX = Math.floor((clientX - bounds.left - offsetX) / scale);
    const worldY = Math.floor((clientY - bounds.top - offsetY) / scale);
    const isInside = worldX >= 0 && worldX < boardWidth && worldY >= 0 && worldY < boardHeight;
    const nextPixel = isInside ? { x: worldX, y: worldY } : null;

    if (
      (hoveredPixel === null && nextPixel === null) ||
      (hoveredPixel !== null && nextPixel !== null && hoveredPixel.x === nextPixel.x && hoveredPixel.y === nextPixel.y)
    ) {
      return;
    }

    hoveredPixel = nextPixel;
    coordsBadge.textContent = nextPixel
      ? i18n.t('canvas.coords', { x: nextPixel.x, y: nextPixel.y })
      : i18n.t('canvas.coords_empty');
    scheduleDraw();
  };

  const updateViewportSize = () => {
    const rect = container.getBoundingClientRect();
    const nextWidth = Math.floor(rect.width);
    const nextHeight = Math.floor(rect.height);
    if (nextWidth <= 0 || nextHeight <= 0) return;

    dpr = Math.min(window.devicePixelRatio || 1, 3);
    viewportWidth = nextWidth;
    viewportHeight = nextHeight;

    canvasEl.width = Math.max(1, Math.floor(viewportWidth * dpr));
    canvasEl.height = Math.max(1, Math.floor(viewportHeight * dpr));

    const fitScale = Math.min(
      (viewportWidth * 0.85) / boardWidth,
      (viewportHeight * 0.85) / boardHeight
    );
    minScale = Math.max(0.05, Math.min(fitScale * 0.5, 1));

    if (!initialized) {
      const targetPlacement = initialDesignUuid ? placementsByUuid.get(initialDesignUuid) : undefined;
      if (targetPlacement) {
        focusPlacement(targetPlacement);
      } else if (initialCoord !== null) {
        focusCoordinate(initialCoord.x, initialCoord.y);
      } else {
        scale = Math.max(minScale, Math.min(maxScale, fitScale));
        offsetX = (viewportWidth - boardWidth * scale) / 2;
        offsetY = (viewportHeight - boardHeight * scale) / 2;
        clampViewportOffsets();
      }
      initialized = true;
      syncZoomButtons();
    } else {
      scale = Math.max(minScale, Math.min(maxScale, scale));
      clampViewportOffsets();
    }

    scheduleDraw();
  };

  const resizeObserver = new ResizeObserver(() => {
    updateViewportSize();
  });
  resizeObserver.observe(container);

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!initialized) return;

    const rect = canvasEl.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;

    const zoomFactor = Math.exp(-e.deltaY * 0.0015);
    const nextScale = Math.max(minScale, Math.min(maxScale, scale * zoomFactor));
    if (nextScale === scale) return;

    offsetX = cursorX - ((cursorX - offsetX) / scale) * nextScale;
    offsetY = cursorY - ((cursorY - offsetY) / scale) * nextScale;
    scale = nextScale;
    clampViewportOffsets();

    updateHoveredPixel(e.clientX, e.clientY, rect);
    updateCursorForPointer(e.clientX, e.clientY, e.shiftKey, rect);
    updateLogoTooltip(e.clientX, e.clientY, e.shiftKey, rect);
    scheduleDraw();
  };

  const applyViewportZoom = (factor: number) => {
    if (!initialized || viewportWidth <= 0 || viewportHeight <= 0) return;
    const centerX = viewportWidth / 2;
    const centerY = viewportHeight / 2;
    const nextScale = Math.max(minScale, Math.min(maxScale, scale * factor));
    if (nextScale === scale) {
      syncZoomButtons();
      return;
    }
    offsetX = centerX - ((centerX - offsetX) / scale) * nextScale;
    offsetY = centerY - ((centerY - offsetY) / scale) * nextScale;
    scale = nextScale;
    clampViewportOffsets();
    scheduleDraw();
  };

  const resetViewportZoom = () => {
    if (!initialized || viewportWidth <= 0 || viewportHeight <= 0) return;
    const fitScale = Math.min(
      (viewportWidth * 0.85) / boardWidth,
      (viewportHeight * 0.85) / boardHeight
    );
    scale = Math.max(minScale, Math.min(maxScale, fitScale));
    offsetX = (viewportWidth - boardWidth * scale) / 2;
    offsetY = (viewportHeight - boardHeight * scale) / 2;
    clampViewportOffsets();
    scheduleDraw();
  };

  btnZoomOut?.addEventListener('click', () => {
    applyViewportZoom(1 / 1.4);
  });

  btnZoomReset?.addEventListener('click', () => {
    resetViewportZoom();
  });

  btnZoomIn?.addEventListener('click', () => {
    applyViewportZoom(1.4);
  });

  const applyPlacePixelPoint = (wx: number, wy: number): boolean => {
    if (wx < 0 || wx >= boardWidth || wy < 0 || wy >= boardHeight) return false;
    const key = `${wx},${wy}`;
    if (placeDragAction === 'remove') {
      return stagedPlacePixels.delete(key);
    }
    if (stagedPlacePixels.has(key)) {
      return false;
    }
    if (placeQuota.authenticated && placeQuota.available <= 0) {
      if (!placeDragBatchLimitNotified) {
        placeDragBatchLimitNotified = true;
        showToast(i18n.t('canvas.place_no_charges'), 'info');
      }
      return false;
    }
    const batchLimit = placeQuota.authenticated
      ? Math.min(placeQuota.max, placeQuota.available)
      : placeQuota.max;
    if (stagedPlacePixels.size >= batchLimit) {
      if (!placeDragBatchLimitNotified) {
        placeDragBatchLimitNotified = true;
        showToast(i18n.t('canvas.place_batch_full', { max: batchLimit }), 'info');
      }
      return false;
    }
    const activeColor = placePalette[selectedPlaceColorIndex] || PLACE_DEFAULT_PALETTE[0];
    stagedPlacePixels.set(key, {
      color: activeColor,
      colorIndex: selectedPlaceColorIndex,
      x: wx,
      y: wy,
    });
    return true;
  };

  const applyPlacePixelStroke = (fromX: number, fromY: number, toX: number, toY: number) => {
    let x0 = fromX;
    let y0 = fromY;
    const x1 = toX;
    const y1 = toY;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let changed = false;

    while (true) {
      if (applyPlacePixelPoint(x0, y0)) {
        changed = true;
      }
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }

    if (changed) {
      syncPlaceUi();
      scheduleDraw();
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      e.preventDefault();
      activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        canvasEl.setPointerCapture(e.pointerId);
      } catch {}

      if (activeTouchPointers.size >= 2) {
        if (interactionMode === 'move' || interactionMode === 'resize') {
          flushPendingDraftWork();
        }
        clickCandidate = null;
        touchGestureHadMulti = true;
        touchMoved = true;
        interactionMode = 'pinch';
        activePointerId = null;
        resizeCorner = null;
        hideLogoTooltip();
        canvasEl.classList.add('is-panning');
        const [p1, p2] = Array.from(activeTouchPointers.values());
        pinchLastDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        pinchLastCenterX = (p1.x + p2.x) / 2;
        pinchLastCenterY = (p1.y + p2.y) / 2;
        return;
      }

      touchGestureHadMulti = false;
      touchMoved = false;
      touchPanStartX = e.clientX;
      touchPanStartY = e.clientY;

      if (draft !== null) {
        const rect = canvasEl.getBoundingClientRect();
        const hitCorner = getDraftHandleHit(e.clientX, e.clientY, rect, true);
        if (hitCorner) {
          clickCandidate = null;
          interactionMode = 'resize';
          activePointerId = e.pointerId;
          resizeCorner = hitCorner;
          resizeAnchorX = hitCorner === 'nw' || hitCorner === 'sw' ? draft.x + draft.width : draft.x;
          resizeAnchorY = hitCorner === 'nw' || hitCorner === 'ne' ? draft.y + draft.height : draft.y;
          hideLogoTooltip();
          return;
        }
        if (isInsideDraftBox(e.clientX, e.clientY, rect)) {
          clickCandidate = null;
          interactionMode = 'move';
          activePointerId = e.pointerId;
          dragStartWorldX = (e.clientX - rect.left - offsetX) / scale;
          dragStartWorldY = (e.clientY - rect.top - offsetY) / scale;
          dragOrigX = draft.x;
          dragOrigY = draft.y;
          hideLogoTooltip();
          return;
        }
      }

      clickCandidate = {
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
      };
      activePointerId = e.pointerId;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      return;
    }

    const isShiftLeftClick = e.button === 0 && e.shiftKey;
    const isMiddleClick = e.button === 1;

    if (isShiftLeftClick || isMiddleClick) {
      e.preventDefault();
      clickCandidate = null;
      interactionMode = 'pan';
      activePointerId = e.pointerId;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      hideLogoTooltip();
      canvasEl.classList.add('is-panning');
      try {
        canvasEl.setPointerCapture(e.pointerId);
      } catch {}
      return;
    }

    if (e.button === 0 && isPlaceCanvas && !canvasData.is_closed && !isSharePickMode && isPlaceSelectMode) {
      const rect = canvasEl.getBoundingClientRect();
      const wx = Math.floor((e.clientX - rect.left - offsetX) / scale);
      const wy = Math.floor((e.clientY - rect.top - offsetY) / scale);
      if (wx >= 0 && wx < boardWidth && wy >= 0 && wy < boardHeight) {
        e.preventDefault();
        clickCandidate = null;
        interactionMode = 'place_select';
        activePointerId = e.pointerId;
        placeDragBatchLimitNotified = false;
        placeDragAction = stagedPlacePixels.has(`${wx},${wy}`) ? 'remove' : 'add';
        placeDragLastPixel = { x: wx, y: wy };
        hoveredPixel = { x: wx, y: wy };
        coordsBadge.textContent = i18n.t('canvas.coords', { x: wx, y: wy });
        applyPlacePixelStroke(wx, wy, wx, wy);
        scheduleDraw();
        try {
          canvasEl.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }
    }

    if (e.button === 0 && draft !== null) {
      const rect = canvasEl.getBoundingClientRect();
      const hitCorner = getDraftHandleHit(e.clientX, e.clientY, rect);
      if (hitCorner) {
        e.preventDefault();
        clickCandidate = null;
        interactionMode = 'resize';
        activePointerId = e.pointerId;
        resizeCorner = hitCorner;
        resizeAnchorX = hitCorner === 'nw' || hitCorner === 'sw' ? draft.x + draft.width : draft.x;
        resizeAnchorY = hitCorner === 'nw' || hitCorner === 'ne' ? draft.y + draft.height : draft.y;
        hideLogoTooltip();
        try {
          canvasEl.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }

      if (isInsideDraftBox(e.clientX, e.clientY, rect)) {
        e.preventDefault();
        clickCandidate = null;
        interactionMode = 'move';
        activePointerId = e.pointerId;
        dragStartWorldX = (e.clientX - rect.left - offsetX) / scale;
        dragStartWorldY = (e.clientY - rect.top - offsetY) / scale;
        dragOrigX = draft.x;
        dragOrigY = draft.y;
        hideLogoTooltip();
        try {
          canvasEl.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }
    }

    if (e.button === 0) {
      clickCandidate = {
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
      };
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      if (!activeTouchPointers.has(e.pointerId)) {
        return;
      }
      activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (interactionMode === 'pinch' && activeTouchPointers.size >= 2) {
        const [p1, p2] = Array.from(activeTouchPointers.values());
        const currDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const currCenterX = (p1.x + p2.x) / 2;
        const currCenterY = (p1.y + p2.y) / 2;
        const rect = canvasEl.getBoundingClientRect();

        offsetX += currCenterX - pinchLastCenterX;
        offsetY += currCenterY - pinchLastCenterY;

        if (pinchLastDist > 4 && currDist > 4) {
          const nextScale = Math.max(minScale, Math.min(maxScale, scale * (currDist / pinchLastDist)));
          const midX = currCenterX - rect.left;
          const midY = currCenterY - rect.top;
          offsetX = midX - ((midX - offsetX) / scale) * nextScale;
          offsetY = midY - ((midY - offsetY) / scale) * nextScale;
          scale = nextScale;
        }

        pinchLastDist = currDist;
        pinchLastCenterX = currCenterX;
        pinchLastCenterY = currCenterY;
        clampViewportOffsets();
        updateHoveredPixel(currCenterX, currCenterY, rect);
        scheduleDraw();
        return;
      }

      if (interactionMode === 'idle' && clickCandidate && e.pointerId === clickCandidate.pointerId) {
        if (Math.hypot(e.clientX - touchPanStartX, e.clientY - touchPanStartY) >= 8) {
          clickCandidate = null;
          touchMoved = true;
          interactionMode = 'pan';
          activePointerId = e.pointerId;
          hideLogoTooltip();
          canvasEl.classList.add('is-panning');
        } else {
          return;
        }
      }
    }

    if (clickCandidate && e.pointerId === clickCandidate.pointerId) {
      if (Math.hypot(e.clientX - clickCandidate.clientX, e.clientY - clickCandidate.clientY) >= 6) {
        clickCandidate = null;
      }
    }

    const rect = canvasEl.getBoundingClientRect();

    if (interactionMode === 'pan' && e.pointerId === activePointerId) {
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      offsetX += dx;
      offsetY += dy;
      clampViewportOffsets();

      updateHoveredPixel(e.clientX, e.clientY, rect);
      scheduleDraw();
      return;
    }

    if (interactionMode === 'place_select' && e.pointerId === activePointerId) {
      updateHoveredPixel(e.clientX, e.clientY, rect);
      const wx = Math.floor((e.clientX - rect.left - offsetX) / scale);
      const wy = Math.floor((e.clientY - rect.top - offsetY) / scale);
      if (wx >= 0 && wx < boardWidth && wy >= 0 && wy < boardHeight) {
        const prevX = placeDragLastPixel ? placeDragLastPixel.x : wx;
        const prevY = placeDragLastPixel ? placeDragLastPixel.y : wy;
        if (prevX !== wx || prevY !== wy) {
          applyPlacePixelStroke(prevX, prevY, wx, wy);
          placeDragLastPixel = { x: wx, y: wy };
        }
      }
      return;
    }

    if (interactionMode === 'move' && e.pointerId === activePointerId && draft !== null) {
      const maxGridX = Math.max(LOGO_GRID_SIZE, Math.floor(boardWidth / LOGO_GRID_SIZE) * LOGO_GRID_SIZE);
      const maxGridY = Math.max(LOGO_GRID_SIZE, Math.floor(boardHeight / LOGO_GRID_SIZE) * LOGO_GRID_SIZE);
      const currWorldX = (e.clientX - rect.left - offsetX) / scale;
      const currWorldY = (e.clientY - rect.top - offsetY) / scale;
      const deltaX = Math.round((currWorldX - dragStartWorldX) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE;
      const deltaY = Math.round((currWorldY - dragStartWorldY) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE;
      const nextX = Math.max(0, Math.min(maxGridX - draft.width, Math.round((dragOrigX + deltaX) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));
      const nextY = Math.max(0, Math.min(maxGridY - draft.height, Math.round((dragOrigY + deltaY) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));

      if (nextX !== draft.x || nextY !== draft.y) {
        draft.x = nextX;
        draft.y = nextY;
        draftNeedsOverlapCheck = true;
        scheduleDraw();
      }
      updateHoveredPixel(e.clientX, e.clientY, rect);
      return;
    }

    if (interactionMode === 'resize' && e.pointerId === activePointerId && draft !== null && resizeCorner !== null) {
      const maxGridX = Math.max(LOGO_GRID_SIZE, Math.floor(boardWidth / LOGO_GRID_SIZE) * LOGO_GRID_SIZE);
      const maxGridY = Math.max(LOGO_GRID_SIZE, Math.floor(boardHeight / LOGO_GRID_SIZE) * LOGO_GRID_SIZE);
      const snappedX = Math.max(0, Math.min(maxGridX, Math.round(((e.clientX - rect.left - offsetX) / scale) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));
      const snappedY = Math.max(0, Math.min(maxGridY, Math.round(((e.clientY - rect.top - offsetY) / scale) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));

      let nextX = draft.x;
      let nextY = draft.y;
      let nextW = draft.width;
      let nextH = draft.height;

      if (resizeCorner === 'nw' || resizeCorner === 'sw') {
        const clampedLeft = Math.min(snappedX, resizeAnchorX - LOGO_GRID_SIZE);
        nextX = Math.max(0, clampedLeft);
        nextW = resizeAnchorX - nextX;
      } else {
        const clampedRight = Math.max(snappedX, resizeAnchorX + LOGO_GRID_SIZE);
        nextX = resizeAnchorX;
        nextW = Math.min(maxGridX - resizeAnchorX, clampedRight - resizeAnchorX);
      }

      if (resizeCorner === 'nw' || resizeCorner === 'ne') {
        const clampedTop = Math.min(snappedY, resizeAnchorY - LOGO_GRID_SIZE);
        nextY = Math.max(0, clampedTop);
        nextH = resizeAnchorY - nextY;
      } else {
        const clampedBottom = Math.max(snappedY, resizeAnchorY + LOGO_GRID_SIZE);
        nextY = resizeAnchorY;
        nextH = Math.min(maxGridY - resizeAnchorY, clampedBottom - resizeAnchorY);
      }

      if (nextX !== draft.x || nextY !== draft.y || nextW !== draft.width || nextH !== draft.height) {
        draft.x = nextX;
        draft.y = nextY;
        draft.width = Math.max(LOGO_GRID_SIZE, nextW);
        draft.height = Math.max(LOGO_GRID_SIZE, nextH);
        draftNeedsRasterize = true;
        scheduleDraw();
      }
      updateHoveredPixel(e.clientX, e.clientY, rect);
      return;
    }

    if (e.pointerType === 'touch') {
      return;
    }

    updateCursorForPointer(e.clientX, e.clientY, e.shiftKey, rect);
    updateHoveredPixel(e.clientX, e.clientY, rect);
    updateLogoTooltip(e.clientX, e.clientY, e.shiftKey, rect);
  };

  const onPointerLeave = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      return;
    }
    clickCandidate = null;
    if (interactionMode === 'idle' && hoveredPixel !== null) {
      hoveredPixel = null;
      coordsBadge.textContent = i18n.t('canvas.coords_empty');
      scheduleDraw();
    }
    lastHoveredPlacementId = null;
    hideLogoTooltip();
    canvasEl.classList.remove('is-move-ready', 'is-resize-nwse', 'is-resize-nesw');
  };

  const handleCanvasTapAt = async (clientX: number, clientY: number) => {
    const rect = canvasEl.getBoundingClientRect();
    const wx = Math.floor((clientX - rect.left - offsetX) / scale);
    const wy = Math.floor((clientY - rect.top - offsetY) / scale);
    if (wx >= 0 && wx < boardWidth && wy >= 0 && wy < boardHeight) {
      const pid = placementIdGrid[wy * boardWidth + wx];
      let placement = pid > 0 ? (placementsById.get(pid) || null) : null;
      if (!placement && pid > 0 && isOnDemandPlacements) {
        placement = await fetchPlacementByIdentifier(pid);
      }
      if (isSharePickMode) {
        if (isPlaceCanvas) {
          const ok = await copyTextToClipboard(buildCanvasCoordShareUrl(wx, wy));
          showToast(
            ok ? i18n.t('canvas.share_place_coord_copied', { x: wx, y: wy }) : i18n.t('canvas.share_copy_error'),
            ok ? 'success' : 'error'
          );
          setSharePickMode(false);
        } else if (placement) {
          const ok = await copyTextToClipboard(buildCanvasShareUrl(placement.uuid));
          showToast(
            i18n.t(ok ? (isSecretCanvas ? 'canvas.share_secret_copied' : 'canvas.share_design_copied') : 'canvas.share_copy_error'),
            ok ? 'success' : 'error'
          );
          setSharePickMode(false);
        } else {
          showToast(i18n.t(isSecretCanvas ? 'canvas.share_secret_pick_empty' : 'canvas.share_pick_empty'), 'info');
        }
        return;
      }
      if (placement) {
        trackPlacementEvent(placement.uuid, 'click');
        openPlacementModal(placement);
      } else if (isSecretCanvas && !canvasData.is_closed) {
        if (!currentUser) {
          layoutNav.setDrawerOpen(true);
          return;
        }
        const isAlreadyOccupied = occupiedGrid[wy * boardWidth + wx] === 1;
        if (isAlreadyOccupied) {
          showToast(i18n.t('canvas.secret_pixel_occupied'), 'info');
          return;
        }
        selectedSecretPixel = {
          authorName: selectedSecretPixel?.authorName || '',
          countryCode: selectedSecretPixel?.countryCode || '',
          isAnonymous: selectedSecretPixel?.isAnonymous || false,
          message: selectedSecretPixel?.message || '',
          x: wx,
          y: wy,
        };
        syncSecretDrawer();
        layoutNav.setDrawerOpen(true);
        scheduleDraw();
      }
    } else if (isSharePickMode) {
      showToast(
        i18n.t(
          isPlaceCanvas
            ? 'canvas.share_place_pick_empty'
            : (isSecretCanvas ? 'canvas.share_secret_pick_empty' : 'canvas.share_pick_empty')
        ),
        'info'
      );
    }
  };

  const endInteraction = async (e?: PointerEvent) => {
    if (e && e.pointerType === 'touch') {
      activeTouchPointers.delete(e.pointerId);
      try {
        if (canvasEl.hasPointerCapture(e.pointerId)) {
          canvasEl.releasePointerCapture(e.pointerId);
        }
      } catch {}

      if (interactionMode === 'pinch' && activeTouchPointers.size === 1) {
        const [[remId, remPos]] = Array.from(activeTouchPointers.entries());
        interactionMode = 'pan';
        activePointerId = remId;
        lastPointerX = remPos.x;
        lastPointerY = remPos.y;
        clickCandidate = null;
        return;
      }

      if (activeTouchPointers.size >= 2) {
        const [p1, p2] = Array.from(activeTouchPointers.values());
        pinchLastDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        pinchLastCenterX = (p1.x + p2.x) / 2;
        pinchLastCenterY = (p1.y + p2.y) / 2;
        return;
      }

      const isTap =
        e.type === 'pointerup' &&
        interactionMode === 'idle' &&
        !touchGestureHadMulti &&
        !touchMoved &&
        clickCandidate !== null &&
        e.pointerId === clickCandidate.pointerId &&
        Math.hypot(e.clientX - clickCandidate.clientX, e.clientY - clickCandidate.clientY) < 10;

      const tapX = e.clientX;
      const tapY = e.clientY;

      touchGestureHadMulti = false;
      touchMoved = false;
      pinchLastDist = 0;
      clickCandidate = null;
      interactionMode = 'idle';
      activePointerId = null;
      resizeCorner = null;
      placeDragLastPixel = null;
      placeDragBatchLimitNotified = false;
      canvasEl.classList.remove('is-panning');
      flushPendingDraftWork();

      if (isTap && !isInsideDraftBox(tapX, tapY)) {
        const rect = canvasEl.getBoundingClientRect();
        const wx = Math.floor((tapX - rect.left - offsetX) / scale);
        const wy = Math.floor((tapY - rect.top - offsetY) / scale);
        if (isPlaceCanvas && !canvasData.is_closed && !isSharePickMode && isPlaceSelectMode) {
          if (wx >= 0 && wx < boardWidth && wy >= 0 && wy < boardHeight) {
            placeDragBatchLimitNotified = false;
            placeDragAction = stagedPlacePixels.has(`${wx},${wy}`) ? 'remove' : 'add';
            hoveredPixel = { x: wx, y: wy };
            coordsBadge.textContent = i18n.t('canvas.coords', { x: wx, y: wy });
            applyPlacePixelStroke(wx, wy, wx, wy);
          }
        } else {
          await handleCanvasTapAt(tapX, tapY);
        }
      }

      scheduleDraw();
      return;
    }

    if (
      interactionMode === 'idle' &&
      e &&
      e.type === 'pointerup' &&
      clickCandidate &&
      e.pointerId === clickCandidate.pointerId
    ) {
      const dist = Math.hypot(e.clientX - clickCandidate.clientX, e.clientY - clickCandidate.clientY);
      clickCandidate = null;
      if (dist < 6 && !isInsideDraftBox(e.clientX, e.clientY)) {
        await handleCanvasTapAt(e.clientX, e.clientY);
      }
      return;
    }

    clickCandidate = null;
    if (interactionMode === 'idle') return;
    if (e && activePointerId !== null && e.pointerId !== activePointerId) return;

    if (activePointerId !== null) {
      try {
        if (canvasEl.hasPointerCapture(activePointerId)) {
          canvasEl.releasePointerCapture(activePointerId);
        }
      } catch {}
    }

    interactionMode = 'idle';
    activePointerId = null;
    resizeCorner = null;
    placeDragLastPixel = null;
    placeDragBatchLimitNotified = false;
    canvasEl.classList.remove('is-panning');
    flushPendingDraftWork();
    if (e) {
      const rect = canvasEl.getBoundingClientRect();
      updateCursorForPointer(e.clientX, e.clientY, e.shiftKey, rect);
      updateLogoTooltip(e.clientX, e.clientY, e.shiftKey, rect);
    }
    scheduleDraw();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (isSharePickMode) {
        setSharePickMode(false);
      } else if (isPlaceCanvas) {
        if (stagedPlacePixels.size > 0) {
          stagedPlacePixels.clear();
          syncPlaceUi();
          scheduleDraw();
        } else if (isPlaceSelectMode) {
          isPlaceSelectMode = false;
          syncPlaceUi();
        }
      }
    }
    if (e.key === 'Shift') {
      canvasEl.classList.add('is-pan-ready');
      canvasEl.classList.remove('is-move-ready', 'is-resize-nwse', 'is-resize-nesw');
      hideLogoTooltip();
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === 'Shift') {
      canvasEl.classList.remove('is-pan-ready');
    }
  };

  const onWindowBlur = () => {
    activeTouchPointers.clear();
    touchGestureHadMulti = false;
    touchMoved = false;
    pinchLastDist = 0;
    clickCandidate = null;
    canvasEl.classList.remove('is-pan-ready', 'is-move-ready', 'is-resize-nwse', 'is-resize-nesw');
    hideLogoTooltip();
    endInteraction();
  };

  const preventGestureZoom = (e: Event) => {
    e.preventDefault();
  };

  const handleFileSelected = (file: File) => {
    if (canvasData.is_closed) {
      showToast(i18n.t('canvas.closed_error'), 'info');
      return;
    }
    const fileNameLower = (file.name || '').toLowerCase();
    const isValidType =
      file.type === 'image/png' ||
      file.type === 'image/svg+xml' ||
      fileNameLower.endsWith('.png') ||
      fileNameLower.endsWith('.svg');

    if (!isValidType) {
      showToast(i18n.t('canvas.file_invalid_format'), 'error');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      showToast(i18n.t('canvas.file_too_large'), 'error');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      const natW = Math.max(1, img.naturalWidth || 32);
      const natH = Math.max(1, img.naturalHeight || 32);

      const maxGridX = Math.max(LOGO_GRID_SIZE, Math.floor(boardWidth / LOGO_GRID_SIZE) * LOGO_GRID_SIZE);
      const maxGridY = Math.max(LOGO_GRID_SIZE, Math.floor(boardHeight / LOGO_GRID_SIZE) * LOGO_GRID_SIZE);
      const maxInitW = Math.max(LOGO_GRID_SIZE, Math.min(maxGridX, 160, Math.round((boardWidth * 0.35) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));
      const maxInitH = Math.max(LOGO_GRID_SIZE, Math.min(maxGridY, 160, Math.round((boardHeight * 0.35) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));

      let initW = natW;
      let initH = natH;
      if (initW > maxInitW || initH > maxInitH) {
        const ratio = Math.min(maxInitW / initW, maxInitH / initH);
        initW = Math.max(LOGO_GRID_SIZE, Math.round(initW * ratio));
        initH = Math.max(LOGO_GRID_SIZE, Math.round(initH * ratio));
      }

      initW = Math.max(LOGO_GRID_SIZE, Math.min(maxGridX, Math.round(initW / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));
      initH = Math.max(LOGO_GRID_SIZE, Math.min(maxGridY, Math.round(initH / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));

      const viewCenterWorldX = initialized ? Math.round((viewportWidth / 2 - offsetX) / scale) : Math.floor(boardWidth / 2);
      const viewCenterWorldY = initialized ? Math.round((viewportHeight / 2 - offsetY) / scale) : Math.floor(boardHeight / 2);

      const initX = Math.max(0, Math.min(maxGridX - initW, Math.round((viewCenterWorldX - initW / 2) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));
      const initY = Math.max(0, Math.min(maxGridY - initH, Math.round((viewCenterWorldY - initH / 2) / LOGO_GRID_SIZE) * LOGO_GRID_SIZE));
      const hasTransparency = detectImageTransparency(img);

      draft = {
        backgroundColor: '#FFFFFF',
        file,
        fileName: file.name || 'logo',
        hasTransparency,
        height: initH,
        img,
        isInvalidLink: false,
        isOutOfBounds: false,
        linkUrl: '',
        overlapCount: 0,
        pixelCount: 0,
        rasterData: null,
        title: '',
        width: initW,
        x: initX,
        y: initY,
      };

      draftNeedsRasterize = true;
      flushPendingDraftWork();
      scheduleDraw();
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      showToast(i18n.t('canvas.file_load_error'), 'error');
    };

    img.src = objectUrl;
  };

  const handleBackgroundColorChange = (color: string) => {
    if (!draft) return;
    const clean = (color || '').trim().toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(clean)) return;
    if (draft.backgroundColor === clean) return;
    draft.backgroundColor = clean;
    draftNeedsRasterize = true;
    flushPendingDraftWork();
    scheduleDraw();
  };

  const handleMetadataChange = (meta: { linkUrl: string; title: string }) => {
    if (!draft) return;
    draft.title = meta.title;
    draft.linkUrl = meta.linkUrl;
    draft.isInvalidLink = !isValidOptionalWebUrl(meta.linkUrl);
    syncDrawerState();
  };

  const handleClearPlacement = () => {
    draft = null;
    draftNeedsRasterize = false;
    draftNeedsOverlapCheck = false;
    draftNeedsDrawerSync = false;
    syncDrawerState();
    scheduleDraw();
  };

  const handleBuySpace = () => {
    if (canvasData.is_closed) {
      showToast(i18n.t('canvas.closed_error'), 'info');
      return;
    }
    if (!currentUser) {
      showToast(i18n.t('canvas.login_required'), 'info');
      if (navigate) {
        void navigate('/login');
      } else {
        window.location.href = '/login';
      }
      return;
    }

    flushPendingDraftWork();

    if (!draft || !draft.rasterData || draft.pixelCount === 0 || draft.overlapCount > 0 || draft.isOutOfBounds || draft.isInvalidLink || draft.pixelCount > MAX_PLACEMENT_PIXELS) {
      return;
    }

    const activeDraft = draft;
    const rasterData = activeDraft.rasterData;
    if (!rasterData) {
      return;
    }
    const dw = activeDraft.width;
    const dh = activeDraft.height;
    const worldPixels: CanvasPixel[] = [];

    for (let py = 0; py < dh; py += 1) {
      for (let px = 0; px < dw; px += 1) {
        const idx = (py * dw + px) * 4;
        if (rasterData[idx + 3] !== 255) continue;
        worldPixels.push({
          color: rgbToHex(rasterData[idx], rasterData[idx + 1], rasterData[idx + 2]),
          x: activeDraft.x + px,
          y: activeDraft.y + py,
        });
      }
    }

    if (worldPixels.length === 0) {
      return;
    }

    void openCanvasCheckoutModal({
      canvasName: canvasData.name,
      canvasUuid: canvasData.uuid,
      file: activeDraft.file,
      linkUrl: activeDraft.linkUrl,
      onSuccess: (paintedPixels, placedLogo) => {
        if (placedLogo) {
          cachePlacement(placedLogo);
          totalPlacementsCount += 1;
          randomSecretBag = [];
          syncRandomSecretButton();
        }
        if (offscreenCtx) {
          for (const px of paintedPixels) {
            offscreenCtx.fillStyle = px.color;
            offscreenCtx.fillRect(px.x, px.y, 1, 1);
            if (px.x >= 0 && px.x < boardWidth && px.y >= 0 && px.y < boardHeight) {
              const flatIdx = px.y * boardWidth + px.x;
              occupiedGrid[flatIdx] = 1;
              const resolvedId = placedLogo ? placedLogo.id : px.placement_id;
              if (resolvedId) {
                placementIdGrid[flatIdx] = Number(resolvedId);
              }
            }
          }
        }
        draft = null;
        draftNeedsRasterize = false;
        draftNeedsOverlapCheck = false;
        draftNeedsDrawerSync = false;
        syncDrawerState();
        scheduleDraw();
      },
      pixels: worldPixels,
      pricePerPixelCents,
      rect: {
        height: activeDraft.height,
        width: activeDraft.width,
        x: activeDraft.x,
        y: activeDraft.y,
      },
      title: activeDraft.title,
    });
  };

  const syncSecretDrawer = () => {
    if (!isSecretCanvas) {
      layoutNav.updateSecretDrawerState(null);
      return;
    }
    if (!selectedSecretPixel) {
      layoutNav.updateSecretDrawerState(null);
      return;
    }

    const isOccupied = occupiedGrid[selectedSecretPixel.y * boardWidth + selectedSecretPixel.x] === 1;
    const isPro = currentUser?.subscription_tier === 'pro';
    const maxMessageLength = getSecretMaxMessageLength();
    const cleanMsg = selectedSecretPixel.message.trim();
    const canBuy = Boolean(
      !canvasData.is_closed &&
      !isOccupied &&
      cleanMsg.length > 0 &&
      cleanMsg.length <= maxMessageLength
    );

    layoutNav.updateSecretDrawerState({
      amountCents: Math.max(50, pricePerPixelCents),
      authorName: selectedSecretPixel.authorName,
      canBuy,
      countryCode: selectedSecretPixel.countryCode,
      hasSecretImage,
      isAnonymous: selectedSecretPixel.isAnonymous,
      isAuthenticated: Boolean(currentUser),
      isOccupied,
      isPro,
      maxMessageLength,
      message: selectedSecretPixel.message,
      pricePerPixelCents,
      x: selectedSecretPixel.x,
      y: selectedSecretPixel.y,
    });
  };

  const handleSecretFormChange = (data: { authorName: string; countryCode: string; isAnonymous: boolean; message: string }) => {
    if (!selectedSecretPixel) return;
    selectedSecretPixel.authorName = data.authorName;
    selectedSecretPixel.countryCode = data.countryCode;
    selectedSecretPixel.isAnonymous = data.isAnonymous;
    selectedSecretPixel.message = data.message;
    syncSecretDrawer();
  };

  const handleClearSecretSelection = () => {
    selectedSecretPixel = null;
    syncSecretDrawer();
    scheduleDraw();
  };

  const handleBuySecretPixel = () => {
    if (!isSecretCanvas || !selectedSecretPixel) return;
    if (canvasData.is_closed) {
      showToast(i18n.t('canvas.closed_error'), 'info');
      return;
    }
    if (!currentUser) {
      showToast(i18n.t('canvas.login_required'), 'info');
      if (navigate) {
        void navigate('/login');
      } else {
        window.location.href = '/login';
      }
      return;
    }

    const activeSel = selectedSecretPixel;
    const isOccupied = occupiedGrid[activeSel.y * boardWidth + activeSel.x] === 1;
    if (isOccupied) {
      showToast(i18n.t('canvas.secret_pixel_occupied'), 'error');
      syncSecretDrawer();
      return;
    }

    const cleanMsg = activeSel.message.trim();
    const maxMessageLength = getSecretMaxMessageLength();
    if (!cleanMsg || cleanMsg.length > maxMessageLength) {
      showToast(i18n.t('canvas.secret_message_required', { max: maxMessageLength.toLocaleString() }), 'error');
      return;
    }

    void openSecretPixelCheckoutModal({
      authorName: activeSel.authorName,
      canvasName: canvasData.name,
      canvasUuid: canvasData.uuid,
      countryCode: activeSel.countryCode,
      isAnonymous: activeSel.isAnonymous,
      maxMessageLength,
      message: cleanMsg,
      onSuccess: (paintedPixels, placedSecret) => {
        if (placedSecret) {
          cachePlacement(placedSecret);
          totalPlacementsCount += 1;
          randomSecretBag = [];
          syncRandomSecretButton();
        }
        if (offscreenCtx) {
          for (const px of paintedPixels) {
            offscreenCtx.fillStyle = px.color;
            offscreenCtx.fillRect(px.x, px.y, 1, 1);
            if (px.x >= 0 && px.x < boardWidth && px.y >= 0 && px.y < boardHeight) {
              const flatIdx = px.y * boardWidth + px.x;
              occupiedGrid[flatIdx] = 1;
              const resolvedId = placedSecret ? placedSecret.id : px.placement_id;
              if (resolvedId) {
                placementIdGrid[flatIdx] = Number(resolvedId);
              }
            }
          }
        }
        selectedSecretPixel = null;
        syncSecretDrawer();
        scheduleDraw();
      },
      pricePerPixelCents,
      x: activeSel.x,
      y: activeSel.y,
    });
  };

  const syncPlaceUi = () => {
    if (!isPlaceCanvas) return;

    if (placeLiveBadgeEl && placeLiveTextEl) {
      if (canvasData.is_closed) {
        placeLiveBadgeEl.classList.add('is-hidden');
      } else {
        placeLiveBadgeEl.classList.remove('is-hidden');
        placeLiveBadgeEl.classList.toggle('is-live', isPlaceConnected);
        placeLiveBadgeEl.classList.toggle(
          'is-reconnecting',
          !isPlaceConnected && (hadPlaceReconnect || placeReconnectAttempt > 0)
        );
        if (isPlaceConnected && placeQuota.onlineCount > 0) {
          placeLiveTextEl.textContent = i18n.t('canvas.place_live_online', { count: placeQuota.onlineCount });
        } else if (hadPlaceReconnect || placeReconnectAttempt > 0) {
          placeLiveTextEl.textContent = i18n.t('canvas.place_disconnected');
        } else {
          placeLiveTextEl.textContent = i18n.t('canvas.place_connecting');
        }
      }
    }

    const isGuest = !currentUser;
    if (isGuest) {
      isPlaceSelectMode = false;
      if (stagedPlacePixels.size > 0) {
        stagedPlacePixels.clear();
        scheduleDraw();
      }
    }

    canvasEl.classList.toggle('is-place-select', !isGuest && isPlaceSelectMode && !canvasData.is_closed);

    if (placeToolbarDot) {
      const activeColor = placePalette[selectedPlaceColorIndex] || placePalette[0] || PLACE_DEFAULT_PALETTE[0];
      placeToolbarDot.style.backgroundColor = activeColor;
      placeToolbarDot.setAttribute('data-color-hex', activeColor);
      placeToolbarDot.classList.toggle('is-hidden', isGuest);
    }

    if (placeToolbarGoogleIcon) {
      placeToolbarGoogleIcon.classList.toggle('is-hidden', !isGuest);
    }

    if (btnPlaceAction && placeActionLabelEl) {
      if (isGuest) {
        placeActionLabelEl.textContent = i18n.t('auth.continue_google');
        btnPlaceAction.classList.add('component-place-toolbar__btn--primary');
        btnPlaceAction.classList.remove('is-active');
        btnPlaceAction.disabled = Boolean(canvasData.is_closed);
      } else if (stagedPlacePixels.size > 0) {
        placeActionLabelEl.textContent = i18n.t('canvas.place_commit_btn_count', { count: stagedPlacePixels.size });
        btnPlaceAction.classList.add('component-place-toolbar__btn--primary');
        btnPlaceAction.classList.remove('is-active');
        btnPlaceAction.disabled = Boolean(
          canvasData.is_closed ||
          isSubmittingPlaceBatch ||
          (placeQuota.authenticated && placeQuota.available < stagedPlacePixels.size)
        );
      } else {
        placeActionLabelEl.textContent = i18n.t('canvas.place_select_mode_btn');
        btnPlaceAction.classList.remove('component-place-toolbar__btn--primary');
        btnPlaceAction.classList.toggle('is-active', isPlaceSelectMode && !canvasData.is_closed);
        btnPlaceAction.disabled = Boolean(canvasData.is_closed);
      }
    }

    if (btnPlaceClear) {
      btnPlaceClear.classList.toggle('is-hidden', isGuest || stagedPlacePixels.size === 0);
    }

    if (placeChargeRingEl && placeChargeProgressEl && placeChargeValueEl) {
      if (isGuest) {
        placeChargeRingEl.classList.add('is-hidden');
      } else {
        placeChargeRingEl.classList.remove('is-hidden');
        placeChargeProgressEl.style.strokeDasharray = String(PLACE_RING_CIRCUMFERENCE);
        placeChargeRingEl.setAttribute(
          'aria-label',
          i18n.t('canvas.place_charge_ring_aria', { available: placeQuota.available, max: placeQuota.max })
        );
        placeChargeValueEl.textContent = String(placeQuota.available);
        if (placeQuota.available >= placeQuota.max) {
          placeChargeProgressEl.style.strokeDashoffset = '0';
          placeChargeRingEl.setAttribute(
            'data-tooltip',
            i18n.t('canvas.place_timer_ready', {
              available: placeQuota.available,
              max: placeQuota.max,
            })
          );
        } else {
          const rechargeMs = Math.max(1000, placeQuota.rechargeSeconds * 1000);
          const progress = Math.max(0, Math.min(1, 1 - placeQuota.nextRechargeMs / rechargeMs));
          placeChargeProgressEl.style.strokeDashoffset = String(PLACE_RING_CIRCUMFERENCE * (1 - progress));
          placeChargeRingEl.setAttribute(
            'data-tooltip',
            i18n.t('canvas.place_timer_recharging', {
              available: placeQuota.available,
              max: placeQuota.max,
              time: formatPlaceCountdown(placeQuota.nextRechargeMs),
            })
          );
        }
        placeChargeRingEl.classList.toggle('is-empty', placeQuota.available === 0);
      }
    }

    if (btnPlaceRefillAd) {
      const showRefill = isAdsEnabled() && !isGuest && !placeQuota.isPro && !canvasData.is_closed;
      btnPlaceRefillAd.classList.toggle('is-hidden', !showRefill);
      const isFull = placeQuota.available >= placeQuota.max;
      btnPlaceRefillAd.disabled = isFull || isRefillingQuota;
      btnPlaceRefillAd.setAttribute(
        'data-tooltip',
        isFull ? i18n.t('canvas.place_refill_full_tooltip') : i18n.t('canvas.place_refill_btn_tooltip')
      );
    }

    layoutNav.updatePlaceDrawerState({
      available: placeQuota.available,
      isAuthenticated: Boolean(currentUser),
      isClosed: Boolean(canvasData.is_closed),
      isPro: placeQuota.isPro,
      max: placeQuota.max,
      nextRechargeMs: placeQuota.nextRechargeMs,
      onlineCount: placeQuota.onlineCount,
      palette: placePalette,
      rechargeSeconds: placeQuota.rechargeSeconds,
      selectedColor: placePalette[selectedPlaceColorIndex] || placePalette[0] || PLACE_DEFAULT_PALETTE[0],
      selectedColorIndex: selectedPlaceColorIndex,
      selectedCount: stagedPlacePixels.size,
    });
  };

  const applyPlacePalette = (rawPalette: unknown) => {
    if (!Array.isArray(rawPalette)) return;
    const valid = Array.from(
      new Set(
        rawPalette
          .filter((c): c is string => typeof c === 'string' && HEX_COLOR_REGEX.test(c.trim()))
          .map((c) => c.trim().toUpperCase())
      )
    );
    if (valid.length < 2 || valid.length > 32) return;

    const currentHex = placePalette[selectedPlaceColorIndex] || placePalette[0] || '';
    placePalette = valid;
    const preservedIdx = currentHex ? placePalette.indexOf(currentHex) : -1;
    selectedPlaceColorIndex = preservedIdx >= 0 ? preservedIdx : 0;

    if (stagedPlacePixels.size > 0) {
      const allowedSet = new Set(placePalette);
      let stagedChanged = false;
      for (const [key, staged] of stagedPlacePixels.entries()) {
        if (!allowedSet.has(staged.color)) {
          stagedPlacePixels.delete(key);
          stagedChanged = true;
        } else {
          staged.colorIndex = placePalette.indexOf(staged.color);
        }
      }
      if (stagedChanged) {
        scheduleDraw();
      }
    }

    syncPlaceUi();
  };

  const applyPlaceQuotaSnapshot = (snapshot: {
    authenticated?: boolean;
    available?: number;
    max?: number;
    nextRechargeMs?: number;
    rechargeSeconds?: number;
  }) => {
    if (typeof snapshot.authenticated === 'boolean') {
      placeQuota.authenticated = snapshot.authenticated;
    }
    if (typeof snapshot.max === 'number' && snapshot.max > 0) {
      placeQuota.max = snapshot.max;
    }
    if (typeof snapshot.available === 'number' && snapshot.available >= 0) {
      placeQuota.available = Math.min(placeQuota.max, snapshot.available);
    }
    if (typeof snapshot.rechargeSeconds === 'number' && snapshot.rechargeSeconds > 0) {
      placeQuota.rechargeSeconds = snapshot.rechargeSeconds;
    }
    if (typeof snapshot.nextRechargeMs === 'number' && snapshot.nextRechargeMs >= 0) {
      placeQuota.nextRechargeMs = placeQuota.available >= placeQuota.max ? 0 : snapshot.nextRechargeMs;
    }
    placeQuota.lastTickMs = Date.now();
    syncPlaceUi();
  };

  const mapPlaceErrorMessage = (code?: string, fallback?: string): string => {
    switch (code) {
      case 'AUTH_REQUIRED':
        return i18n.t('canvas.place_auth_required');
      case 'CANVAS_CLOSED':
        return i18n.t('canvas.closed_error');
      case 'INSUFFICIENT_CHARGES':
        return i18n.t('canvas.place_insufficient_charges');
      case 'BATCH_TOO_LARGE':
        return i18n.t('canvas.place_batch_full', { max: placeQuota.max });
      case 'INVALID_COLOR':
        return i18n.t('canvas.place_invalid_color');
      default:
        return fallback || i18n.t('common.error');
    }
  };

  const closePlaceSocketSafely = (targetWs: WebSocket | null) => {
    if (placeHeartbeatInterval) {
      clearInterval(placeHeartbeatInterval);
      placeHeartbeatInterval = null;
    }
    if (!targetWs) return;
    if (targetWs.readyState === WebSocket.OPEN) {
      try {
        targetWs.close(1000);
      } catch {}
    } else if (targetWs.readyState === WebSocket.CONNECTING) {
      targetWs.addEventListener(
        'open',
        () => {
          try {
            targetWs.close(1000);
          } catch {}
        },
        { once: true }
      );
    }
  };

  const connectPlaceWebSocket = async () => {
    if (!isPlaceCanvas || isPlaceDisposed) return;

    const seq = ++placeSessionSeq;
    if (placeReconnectTimer) {
      clearTimeout(placeReconnectTimer);
      placeReconnectTimer = null;
    }
    const prevWs = placeWs;
    placeWs = null;
    closePlaceSocketSafely(prevWs);

    isPlaceConnected = false;
    syncPlaceUi();

    let sessionData: PlaceSessionResponse;
    try {
      sessionData = await getApi<PlaceSessionResponse>(
        `/api/canvases/${encodeURIComponent(canvasData.uuid)}/place-session`
      );
    } catch {
      sessionData = { ok: false };
    }

    if (isPlaceDisposed || seq !== placeSessionSeq) return;

    if (!sessionData.ok || !sessionData.wsUrl) {
      hadPlaceReconnect = true;
      const delay = Math.min(10000, 1000 * Math.pow(2, placeReconnectAttempt));
      placeReconnectAttempt += 1;
      placeReconnectTimer = setTimeout(() => {
        void connectPlaceWebSocket();
      }, delay);
      return;
    }

    if (Array.isArray(sessionData.palette)) {
      applyPlacePalette(sessionData.palette);
    }
    placeQuota.authenticated = Boolean(sessionData.authenticated);
    placeQuota.isPro = Boolean(sessionData.isPro);
    placeQuota.max = Number(sessionData.maxBatch) || (placeQuota.isPro ? 15 : 5);
    placeQuota.rechargeSeconds = Number(sessionData.rechargeSeconds) || (placeQuota.isPro ? 15 : 45);
    if (!placeQuota.authenticated) {
      placeQuota.available = placeQuota.max;
      placeQuota.nextRechargeMs = 0;
    }
    syncPlaceUi();

    const baseWs = sessionData.wsUrl.replace(/\/+$/, '');
    const tokenQuery = sessionData.token ? `?token=${encodeURIComponent(sessionData.token)}` : '';
    const socketUrl = `${baseWs}/ws/${encodeURIComponent(canvasData.uuid)}${tokenQuery}`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(socketUrl);
    } catch {
      const delay = Math.min(10000, 1000 * Math.pow(2, placeReconnectAttempt));
      placeReconnectAttempt += 1;
      placeReconnectTimer = setTimeout(() => {
        void connectPlaceWebSocket();
      }, delay);
      return;
    }

    placeWs = ws;

    ws.addEventListener('open', () => {
      if (isPlaceDisposed || ws !== placeWs) return;
      isPlaceConnected = true;
      if (placeHeartbeatInterval) {
        clearInterval(placeHeartbeatInterval);
      }
      placeHeartbeatInterval = setInterval(() => {
        if (!isPlaceDisposed && ws === placeWs && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send('{"type":"ping"}');
          } catch {}
        }
      }, 25000);
      const wasReconnect = hadPlaceReconnect || placeReconnectAttempt > 0;
      hadPlaceReconnect = false;
      placeReconnectAttempt = 0;
      syncPlaceUi();
      if (wasReconnect) {
        livePaintedPixels.clear();
        void loadChunksProgressively();
      }
    });

    ws.addEventListener('message', (event) => {
      if (isPlaceDisposed || ws !== placeWs) return;
      let msg: any;
      try {
        msg = JSON.parse(String(event.data || ''));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'init') {
        if (Array.isArray(msg.palette)) {
          applyPlacePalette(msg.palette);
        }
        if (typeof msg.onlineCount === 'number') {
          placeQuota.onlineCount = Math.max(1, msg.onlineCount);
        }
        if (msg.quota && typeof msg.quota === 'object') {
          applyPlaceQuotaSnapshot({
            authenticated: Boolean(msg.authenticated),
            available: msg.quota.available,
            max: msg.quota.max,
            nextRechargeMs: msg.quota.nextRechargeMs,
            rechargeSeconds: msg.quota.rechargeSeconds,
          });
        } else {
          syncPlaceUi();
        }
        return;
      }

      if (msg.type === 'palette_update') {
        if (Array.isArray(msg.palette)) {
          applyPlacePalette(msg.palette);
        }
        return;
      }

      if (msg.type === 'canvas_status') {
        const nextClosed = Boolean(msg.isClosed);
        if (canvasData.is_closed !== nextClosed) {
          canvasData.is_closed = nextClosed;
          if (nextClosed) {
            isPlaceSelectMode = false;
            showToast(i18n.t('canvas.closed_error'), 'info');
          }
          layoutNav.setCanvasClosed(nextClosed);
          syncPlaceUi();
        }
        return;
      }

      if (msg.type === 'resync_required') {
        livePaintedPixels.clear();
        void loadChunksProgressively();
        return;
      }

      if (msg.type === 'online_count') {
        if (typeof msg.count === 'number') {
          placeQuota.onlineCount = Math.max(0, msg.count);
          syncPlaceUi();
        }
        return;
      }

      if (msg.type === 'quota') {
        const q = msg.quota && typeof msg.quota === 'object' ? msg.quota : msg;
        applyPlaceQuotaSnapshot({
          available: q.available,
          max: q.max,
          nextRechargeMs: q.nextRechargeMs,
          rechargeSeconds: q.rechargeSeconds,
        });
        return;
      }

      if (msg.type === 'place_ack') {
        isSubmittingPlaceBatch = false;
        showToast(i18n.t('canvas.place_placed_success', { count: Number(msg.count) || 1 }), 'success');
        syncPlaceUi();
        return;
      }

      if (msg.type === 'pixel_batch') {
        const incomingPixels = Array.isArray(msg.pixels) ? msg.pixels : [];
        if (offscreenCtx && incomingPixels.length > 0) {
          const pulseNow = performance.now();
          for (const px of incomingPixels) {
            const pxX = Number(px.x);
            const pxY = Number(px.y);
            const pxColor = String(px.color || '#000000');
            if (!Number.isInteger(pxX) || !Number.isInteger(pxY)) continue;
            if (pxX < 0 || pxX >= boardWidth || pxY < 0 || pxY >= boardHeight) continue;
            livePaintedPixels.set(`${pxX},${pxY}`, parseHexRgb(pxColor));
            recentLivePulses.push({ color: pxColor, createdAt: pulseNow, x: pxX, y: pxY });
            offscreenCtx.fillStyle = pxColor;
            offscreenCtx.fillRect(pxX, pxY, 1, 1);
            occupiedGrid[pxY * boardWidth + pxX] = 1;
            stagedPlacePixels.delete(`${pxX},${pxY}`);
          }
          if (recentLivePulses.length > 60) {
            recentLivePulses.splice(0, recentLivePulses.length - 60);
          }
          scheduleDraw();
        }
        syncPlaceUi();
        return;
      }

      if (msg.type === 'error') {
        isSubmittingPlaceBatch = false;
        showToast(mapPlaceErrorMessage(msg.code, msg.message), 'error');
        syncPlaceUi();
      }
    });

    ws.addEventListener('close', () => {
      if (isPlaceDisposed || ws !== placeWs) return;
      if (placeHeartbeatInterval) {
        clearInterval(placeHeartbeatInterval);
        placeHeartbeatInterval = null;
      }
      isPlaceConnected = false;
      isSubmittingPlaceBatch = false;
      hadPlaceReconnect = true;
      syncPlaceUi();
      const delay = Math.min(10000, 1000 * Math.pow(2, placeReconnectAttempt));
      placeReconnectAttempt += 1;
      placeReconnectTimer = setTimeout(() => {
        void connectPlaceWebSocket();
      }, delay);
    });
  };

  if (isPlaceCanvas) {
    btnPlaceAction?.addEventListener('click', () => {
      if (canvasData.is_closed) {
        showToast(i18n.t('canvas.closed_error'), 'info');
        return;
      }
      if (!currentUser) {
        window.location.href = '/api/auth/google';
        return;
      }
      if (stagedPlacePixels.size === 0) {
        isPlaceSelectMode = !isPlaceSelectMode;
        if (isPlaceSelectMode) {
          layoutNav.setDrawerOpen(true);
        }
        syncPlaceUi();
        return;
      }
      if (!currentUser) {
        showToast(i18n.t('canvas.place_auth_required'), 'info');
        if (navigate) {
          void navigate('/login');
        } else {
          window.location.href = '/login';
        }
        return;
      }
      if (isSubmittingPlaceBatch) return;
      if (!placeWs || placeWs.readyState !== WebSocket.OPEN) {
        showToast(i18n.t('canvas.place_disconnected'), 'info');
        void connectPlaceWebSocket();
        return;
      }
      const activeColor = placePalette[selectedPlaceColorIndex] || PLACE_DEFAULT_PALETTE[0];
      isSubmittingPlaceBatch = true;
      syncPlaceUi();
      placeWs.send(
        JSON.stringify({
          pixels: Array.from(stagedPlacePixels.values()).map((px) => ({
            color: activeColor,
            x: px.x,
            y: px.y,
          })),
          type: 'place_batch',
        })
      );
    });

    btnPlaceClear?.addEventListener('click', () => {
      if (stagedPlacePixels.size > 0) {
        stagedPlacePixels.clear();
      } else {
        isPlaceSelectMode = false;
      }
      syncPlaceUi();
      scheduleDraw();
    });

    const claimQuotaRefill = async (onDone?: () => void) => {
      if (isRefillingQuota) return;
      isRefillingQuota = true;
      syncPlaceUi();
      try {
        const refillRes = await postApi<{
          code?: string;
          ok?: boolean;
          quota?: {
            available: number;
            max: number;
            nextRechargeMs: number;
            rechargeSeconds: number;
          };
          retryAfterSeconds?: number;
        }>(`/api/canvases/${encodeURIComponent(canvasData.uuid)}/place-quota/refill`, {});

        if (refillRes.ok && refillRes.quota) {
          applyPlaceQuotaSnapshot({
            available: refillRes.quota.available,
            max: refillRes.quota.max,
            nextRechargeMs: refillRes.quota.nextRechargeMs,
            rechargeSeconds: refillRes.quota.rechargeSeconds,
          });
          if (placeWs && placeWs.readyState === WebSocket.OPEN) {
            try {
              placeWs.send('{"type":"sync_quota"}');
            } catch {}
          }
          if (placeChargeRingEl) {
            placeChargeRingEl.classList.remove('is-gained');
            void placeChargeRingEl.offsetWidth;
            placeChargeRingEl.classList.add('is-gained');
          }
          showToast(i18n.t('canvas.place_refill_success'), 'success');
        } else if (refillRes.code === 'REFILL_COOLDOWN') {
          showToast(
            i18n.t('canvas.place_refill_cooldown', {
              seconds: Number(refillRes.retryAfterSeconds) || 120,
            }),
            'info'
          );
        } else if (refillRes.code === 'REFILL_DAILY_LIMIT') {
          showToast(i18n.t('canvas.place_refill_daily_limit'), 'info');
        } else {
          showToast(i18n.t('canvas.place_refill_error'), 'error');
        }
      } catch {
        showToast(i18n.t('canvas.place_refill_error'), 'error');
      } finally {
        isRefillingQuota = false;
        syncPlaceUi();
        if (onDone) {
          onDone();
        }
      }
    };

    const startVideoAdFlow = () => {
      if (isPlaceDisposed || isRefillingQuota || !isAdsEnabled()) return;
      const adConfig = typeof window !== 'undefined' ? window.__APP_ADSENSE__ : undefined;
      if (adConfig?.h5GamesEnabled && typeof window.adBreak === 'function') {
        window.adBreak({
          adDismissed: () => {
            showToast(i18n.t('canvas.place_refill_video_cancel_warning'), 'info');
          },
          adViewed: () => {
            void claimQuotaRefill();
          },
          beforeReward: (showAdFn: () => void) => {
            showAdFn();
          },
          name: 'place_quota_refill',
          type: 'reward',
        });
        return;
      }

      const adDurationMs = 15000;
      const startedAt = Date.now();
      let completed = false;
      const videoBodyHtml = `
        <div class="component-ad-video-stage" data-ref="ad-video-stage">
          <div class="component-ad-video-stage__screen" data-ref="ad-video-screen">
            <div class="component-ad-video-stage__top">
              <span class="component-ad-video-stage__badge" data-ref="ad-video-badge">${escapeHtml(i18n.t('canvas.place_refill_video_badge'))}</span>
              <span class="component-ad-video-stage__timer" data-ref="ad-video-timer">${escapeHtml(i18n.t('canvas.place_refill_video_remaining', { seconds: 15 }))}</span>
            </div>
            <div class="component-ad-video-stage__content">
              <h3 class="component-ad-video-stage__title" data-ref="ad-video-promo-title">${escapeHtml(i18n.t('canvas.place_refill_video_promo_title'))}</h3>
              <p class="component-ad-video-stage__desc" data-ref="ad-video-promo-desc">${escapeHtml(i18n.t('canvas.place_refill_video_promo_desc'))}</p>
            </div>
            <div class="component-ad-video-stage__track">
              <div class="component-ad-video-stage__progress" data-ref="ad-video-progress"></div>
            </div>
          </div>
          <p class="component-ad-video-stage__hint" data-ref="ad-video-hint">${escapeHtml(i18n.t('canvas.place_refill_video_cancel_warning'))}</p>
        </div>
      `;

      if (activeRefillAdTimer) {
        clearInterval(activeRefillAdTimer);
        activeRefillAdTimer = null;
      }

      const videoModal = openModal({
        bodyHtml: videoBodyHtml,
        cancelText: i18n.t('common.close'),
        onClose: () => {
          if (activeRefillAdTimer) {
            clearInterval(activeRefillAdTimer);
            activeRefillAdTimer = null;
          }
          if (!completed && !isPlaceDisposed) {
            showToast(i18n.t('canvas.place_refill_video_cancel_warning'), 'info');
          }
        },
        showCancel: true,
        showConfirm: false,
        size: 'md',
        title: i18n.t('canvas.place_refill_video_title'),
      });

      const timerEl = videoModal.body.querySelector<HTMLElement>('[data-ref="ad-video-timer"]');
      const progressEl = videoModal.body.querySelector<HTMLElement>('[data-ref="ad-video-progress"]');

      activeRefillAdTimer = setInterval(() => {
        if (isPlaceDisposed) {
          if (activeRefillAdTimer) {
            clearInterval(activeRefillAdTimer);
            activeRefillAdTimer = null;
          }
          return;
        }
        const elapsed = Date.now() - startedAt;
        const pct = Math.min(100, Math.round((elapsed / adDurationMs) * 100));
        if (progressEl) {
          progressEl.style.width = `${pct}%`;
        }
        const remainingSec = Math.max(0, Math.ceil((adDurationMs - elapsed) / 1000));
        if (remainingSec > 0) {
          if (timerEl) {
            timerEl.textContent = i18n.t('canvas.place_refill_video_remaining', { seconds: remainingSec });
          }
          return;
        }
        completed = true;
        if (activeRefillAdTimer) {
          clearInterval(activeRefillAdTimer);
          activeRefillAdTimer = null;
        }
        if (timerEl) {
          timerEl.textContent = i18n.t('canvas.place_refill_video_claiming');
        }
        void claimQuotaRefill(() => {
          videoModal.close();
        });
      }, 250);
    };

    btnPlaceRefillAd?.addEventListener('click', () => {
      if (
        !isAdsEnabled() ||
        !currentUser ||
        placeQuota.isPro ||
        canvasData.is_closed ||
        isRefillingQuota ||
        placeQuota.available >= placeQuota.max
      ) {
        return;
      }
      openModal({
        cancelText: i18n.t('common.cancel'),
        confirmClass: 'component-button--black',
        confirmText: i18n.t('canvas.place_refill_modal_confirm'),
        description: i18n.t('canvas.place_refill_modal_desc'),
        onConfirm: () => {
          startVideoAdFlow();
          return true;
        },
        showCancel: true,
        showConfirm: true,
        size: 'sm',
        title: i18n.t('canvas.place_refill_modal_title'),
      });
    });

    placeTimerInterval = setInterval(() => {
      if (isPlaceDisposed || !placeQuota.authenticated) return;
      const now = Date.now();
      const elapsed = Math.max(0, now - placeQuota.lastTickMs);
      placeQuota.lastTickMs = now;
      if (placeQuota.available < placeQuota.max) {
        const prevAvailable = placeQuota.available;
        const rechargeMs = Math.max(1000, placeQuota.rechargeSeconds * 1000);
        let remaining = placeQuota.nextRechargeMs - elapsed;
        while (remaining <= 0 && placeQuota.available < placeQuota.max) {
          placeQuota.available += 1;
          if (placeQuota.available >= placeQuota.max) {
            remaining = 0;
          } else {
            remaining += rechargeMs;
          }
        }
        placeQuota.nextRechargeMs = placeQuota.available >= placeQuota.max ? 0 : Math.max(0, remaining);
        if (placeQuota.available > prevAvailable && placeChargeRingEl) {
          placeChargeRingEl.classList.remove('is-gained');
          void placeChargeRingEl.offsetWidth;
          placeChargeRingEl.classList.add('is-gained');
          if (placeRingGainTimer) {
            clearTimeout(placeRingGainTimer);
          }
          placeRingGainTimer = setTimeout(() => {
            placeRingGainTimer = null;
            placeChargeRingEl?.classList.remove('is-gained');
          }, 320);
        }
        syncPlaceUi();
      }
    }, 100);
  }

  layoutNav.setCanvasClosed(Boolean(canvasData.is_closed));
  layoutNav.setCanvasMode(isPlaceCanvas ? 'place' : (isSecretCanvas ? 'secret' : 'logo'));
  layoutNav.setCanvasDrawerHandlers({
    onBackgroundColorChange: handleBackgroundColorChange,
    onBuySpace: handleBuySpace,
    onClearPlacement: handleClearPlacement,
    onFileSelected: handleFileSelected,
    onMetadataChange: handleMetadataChange,
  });
  layoutNav.setSecretDrawerHandlers({
    onBuySecretPixel: handleBuySecretPixel,
    onClearSelection: handleClearSecretSelection,
    onSecretFormChange: handleSecretFormChange,
  });
  layoutNav.setPlaceDrawerHandlers({
    onClearSelection: () => {
      stagedPlacePixels.clear();
      syncPlaceUi();
      scheduleDraw();
    },
    onSelectColor: (index: number) => {
      if (!currentUser) return;
      if (index < 0 || index >= placePalette.length) return;
      selectedPlaceColorIndex = index;
      if (!canvasData.is_closed) {
        isPlaceSelectMode = true;
      }
      syncPlaceUi();
    },
  });
  const unsubscribeAuth = onAuthChange(() => {
    syncDrawerState();
    syncSecretDrawer();
    if (isPlaceCanvas) {
      const nextAuthKey = currentUser ? `${currentUser.id}:${currentUser.subscription_tier || 'free'}` : 'guest';
      placeQuota.authenticated = Boolean(currentUser);
      if (nextAuthKey !== lastPlaceAuthKey) {
        lastPlaceAuthKey = nextAuthKey;
        if (!currentUser) {
          isPlaceSelectMode = false;
        }
        stagedPlacePixels.clear();
        syncPlaceUi();
        scheduleDraw();
        void connectPlaceWebSocket();
      } else {
        syncPlaceUi();
      }
    }
  });
  const loadChunksProgressively = async () => {
    const runSeq = ++chunkLoadSeq;
    activeChunkAbortController?.abort();
    const runAbortController = new AbortController();
    activeChunkAbortController = runAbortController;

    const chunkCols = Math.ceil(boardWidth / CANVAS_CHUNK_SIZE);
    const chunkRows = Math.ceil(boardHeight / CANVAS_CHUNK_SIZE);
    const targetPlacement = initialDesignUuid ? placementsByUuid.get(initialDesignUuid) : undefined;
    const focusChunkX = targetPlacement
      ? (targetPlacement.x + targetPlacement.width / 2) / CANVAS_CHUNK_SIZE - 0.5
      : (initialCoord !== null
        ? initialCoord.x / CANVAS_CHUNK_SIZE - 0.5
        : (chunkCols - 1) / 2);
    const focusChunkY = targetPlacement
      ? (targetPlacement.y + targetPlacement.height / 2) / CANVAS_CHUNK_SIZE - 0.5
      : (initialCoord !== null
        ? initialCoord.y / CANVAS_CHUNK_SIZE - 0.5
        : (chunkRows - 1) / 2);

    const queue: Array<{ cx: number; cy: number; dist: number }> = [];
    for (let cy = 0; cy < chunkRows; cy += 1) {
      for (let cx = 0; cx < chunkCols; cx += 1) {
        const dx = cx - focusChunkX;
        const dy = cy - focusChunkY;
        queue.push({ cx, cy, dist: dx * dx + dy * dy });
      }
    }
    queue.sort((a, b) => a.dist - b.dist);

    let nextIdx = 0;
    const chunkVersion = !isPlaceCanvas && canvasData.updated_at
      ? `?v=${encodeURIComponent(String(canvasData.updated_at))}`
      : '';

    const clearPreviewBackdropChunk = (chunkX: number, chunkY: number) => {
      if (!previewBackdropCtx) return;
      const rectStartX = chunkX * CANVAS_CHUNK_SIZE;
      const rectStartY = chunkY * CANVAS_CHUNK_SIZE;
      const rectW = Math.min(CANVAS_CHUNK_SIZE, boardWidth - rectStartX);
      const rectH = Math.min(CANVAS_CHUNK_SIZE, boardHeight - rectStartY);
      if (rectW > 0 && rectH > 0) {
        previewBackdropCtx.clearRect(rectStartX, rectStartY, rectW, rectH);
      }
    };

    const runWorker = async () => {
      while (!isViewDisposed && runSeq === chunkLoadSeq) {
        const idx = nextIdx;
        nextIdx += 1;
        if (idx >= queue.length) return;
        const { cx, cy } = queue[idx];
        const rectStartX = cx * CANVAS_CHUNK_SIZE;
        const rectStartY = cy * CANVAS_CHUNK_SIZE;
        const rectW = Math.min(CANVAS_CHUNK_SIZE, boardWidth - rectStartX);
        const rectH = Math.min(CANVAS_CHUNK_SIZE, boardHeight - rectStartY);

        let buf: ArrayBuffer | null = null;
        let isEmptyChunk = false;
        let fetchSucceeded = false;

        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (isViewDisposed || runSeq !== chunkLoadSeq || runAbortController.signal.aborted) {
            return;
          }
          try {
            const chunkRes = await fetch(
              `/api/canvases/${encodeURIComponent(uuid)}/chunks/${cx}/${cy}${chunkVersion}`,
              {
                credentials: 'same-origin',
                headers: { Accept: 'application/octet-stream' },
                signal: runAbortController.signal,
              }
            );
            if (isViewDisposed || runSeq !== chunkLoadSeq) return;
            if (chunkRes.status === 204) {
              isEmptyChunk = true;
              fetchSucceeded = true;
              break;
            }
            if (chunkRes.ok) {
              buf = await chunkRes.arrayBuffer();
              fetchSucceeded = true;
              break;
            }
          } catch {
            if (isViewDisposed || runSeq !== chunkLoadSeq || runAbortController.signal.aborted) {
              return;
            }
          }
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        }

        if (!fetchSucceeded || isViewDisposed || runSeq !== chunkLoadSeq) {
          continue;
        }

        if (isEmptyChunk) {
          loadedChunkKeys.add(`${cx},${cy}`);
          clearPreviewBackdropChunk(cx, cy);
          if (offscreenCtx && rectW > 0 && rectH > 0) {
            if (livePaintedPixels.size === 0) {
              offscreenCtx.clearRect(rectStartX, rectStartY, rectW, rectH);
            } else {
              const buf204 = new Uint8ClampedArray(rectW * rectH * 4);
              for (let ly = 0; ly < rectH; ly += 1) {
                const wy = rectStartY + ly;
                for (let lx = 0; lx < rectW; lx += 1) {
                  const wx = rectStartX + lx;
                  const liveRgb = livePaintedPixels.get(`${wx},${wy}`);
                  if (liveRgb) {
                    const o = (ly * rectW + lx) * 4;
                    buf204[o] = liveRgb[0];
                    buf204[o + 1] = liveRgb[1];
                    buf204[o + 2] = liveRgb[2];
                    buf204[o + 3] = 255;
                    occupiedGrid[wy * boardWidth + wx] = 1;
                  }
                }
              }
              offscreenCtx.putImageData(new ImageData(buf204, rectW, rectH), rectStartX, rectStartY);
            }
          }
          scheduleDraw();
          continue;
        }

        if (!buf || buf.byteLength < 28) continue;
        const view = new DataView(buf);
        if (view.getUint32(0, true) !== CANVAS_CHUNK_MAGIC) continue;
        if (view.getUint32(4, true) !== cx || view.getUint32(8, true) !== cy) continue;
        const startX = view.getUint32(12, true);
        const startY = view.getUint32(16, true);
        const chunkW = view.getUint32(20, true);
        const chunkH = view.getUint32(24, true);
        const chunkTotal = chunkW * chunkH;
        if (
          chunkW === 0 ||
          chunkH === 0 ||
          startX + chunkW > boardWidth ||
          startY + chunkH > boardHeight ||
          buf.byteLength < 28 + chunkTotal * 8
        ) {
          continue;
        }

        const chunkRgba = new Uint8ClampedArray(buf, 28, chunkTotal * 4);
        const chunkIds = new Int32Array(buf, 28 + chunkTotal * 4, chunkTotal);

        if (offscreenCtx) {
          const hasLivePainted = livePaintedPixels.size > 0;
          const copyRgba = hasLivePainted ? new Uint8ClampedArray(chunkRgba) : chunkRgba;
          for (let ly = 0; ly < chunkH; ly += 1) {
            const wy = startY + ly;
            const rowWorld = wy * boardWidth;
            const rowLocal = ly * chunkW;
            for (let lx = 0; lx < chunkW; lx += 1) {
              const wx = startX + lx;
              const localIdx = rowLocal + lx;
              const worldIdx = rowWorld + wx;
              if (hasLivePainted) {
                const liveRgb = livePaintedPixels.get(`${wx},${wy}`);
                if (liveRgb) {
                  const o = localIdx * 4;
                  copyRgba[o] = liveRgb[0];
                  copyRgba[o + 1] = liveRgb[1];
                  copyRgba[o + 2] = liveRgb[2];
                  copyRgba[o + 3] = 255;
                  occupiedGrid[worldIdx] = 1;
                  continue;
                }
              }
              const pid = chunkIds[localIdx];
              const isOpaque = chunkRgba[localIdx * 4 + 3] === 255;
              if (pid > 0) {
                occupiedGrid[worldIdx] = 1;
                placementIdGrid[worldIdx] = pid;
              } else if (pid === -1 || isOpaque) {
                occupiedGrid[worldIdx] = 1;
              }
            }
          }
          offscreenCtx.putImageData(new ImageData(copyRgba, chunkW, chunkH), startX, startY);
        }

        loadedChunkKeys.add(`${cx},${cy}`);
        clearPreviewBackdropChunk(cx, cy);
        scheduleDraw();
      }
    };

    const workerCount = Math.min(CANVAS_CHUNK_CONCURRENCY, queue.length);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    if (!isViewDisposed && runSeq === chunkLoadSeq) {
      allChunksLoaded = true;
      previewBackdropReady = false;
      previewBackdropImg = null;
      scheduleDraw();
    }
  };

  if (previewBackdropImg && previewBackdropCtx) {
    previewBackdropImg.onload = () => {
      if (isViewDisposed || allChunksLoaded || !previewBackdropImg) return;
      previewBackdropCtx.imageSmoothingEnabled = false;
      previewBackdropCtx.clearRect(0, 0, boardWidth, boardHeight);
      previewBackdropCtx.drawImage(previewBackdropImg, 0, 0, boardWidth, boardHeight);
      for (const key of loadedChunkKeys) {
        const [rawCx, rawCy] = key.split(',');
        const cx = Number(rawCx);
        const cy = Number(rawCy);
        const sx = cx * CANVAS_CHUNK_SIZE;
        const sy = cy * CANVAS_CHUNK_SIZE;
        const cw = Math.min(CANVAS_CHUNK_SIZE, boardWidth - sx);
        const ch = Math.min(CANVAS_CHUNK_SIZE, boardHeight - sy);
        if (cw > 0 && ch > 0) {
          previewBackdropCtx.clearRect(sx, sy, cw, ch);
        }
      }
      previewBackdropReady = true;
      scheduleDraw();
    };
    previewBackdropImg.onerror = () => {
      previewBackdropImg = null;
    };
    previewBackdropImg.src = `/api/canvases/${encodeURIComponent(uuid)}/preview?v=${encodeURIComponent(String(canvasData.updated_at || ''))}`;
  }

  syncDrawerState();
  syncSecretDrawer();
  if (isPlaceCanvas) {
    syncPlaceUi();
    void connectPlaceWebSocket();
  }
  if (initialDesignUuid && isOnDemandPlacements && !placementsByUuid.has(initialDesignUuid)) {
    await fetchPlacementByIdentifier(initialDesignUuid);
  }
  void loadChunksProgressively();

  canvasEl.addEventListener('wheel', onWheel, { passive: false });
  canvasEl.addEventListener('pointerdown', onPointerDown);
  canvasEl.addEventListener('pointermove', onPointerMove);
  canvasEl.addEventListener('pointerleave', onPointerLeave);
  canvasEl.addEventListener('pointerup', endInteraction);
  canvasEl.addEventListener('pointercancel', endInteraction);
  canvasEl.addEventListener('lostpointercapture', endInteraction);
  canvasEl.addEventListener('gesturestart', preventGestureZoom, { passive: false });
  canvasEl.addEventListener('gesturechange', preventGestureZoom, { passive: false });
  canvasEl.addEventListener('gestureend', preventGestureZoom, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);

  registerViewCleanup(container, () => {
    isViewDisposed = true;
    if (hoverFetchTimer) {
      clearTimeout(hoverFetchTimer);
      hoverFetchTimer = null;
    }
    activeChunkAbortController?.abort();
    activeChunkAbortController = null;
    if (previewBackdropImg) {
      previewBackdropImg.onload = null;
      previewBackdropImg.onerror = null;
      previewBackdropImg = null;
    }
    if (previewBackdropCanvas) {
      previewBackdropCanvas.width = 0;
      previewBackdropCanvas.height = 0;
    }
    isPlaceDisposed = true;
    unsubscribeAuth();
    if (placeReconnectTimer) {
      clearTimeout(placeReconnectTimer);
      placeReconnectTimer = null;
    }
    if (placeTimerInterval) {
      clearInterval(placeTimerInterval);
      placeTimerInterval = null;
    }
    if (placeRingGainTimer) {
      clearTimeout(placeRingGainTimer);
      placeRingGainTimer = null;
    }
    if (activeRefillAdTimer) {
      clearInterval(activeRefillAdTimer);
      activeRefillAdTimer = null;
    }
    const activeWs = placeWs;
    placeWs = null;
    closePlaceSocketSafely(activeWs);
    layoutNav.setCanvasClosed(false);
    layoutNav.setCanvasMode(null);
    layoutNav.setCanvasDrawerHandlers(null);
    layoutNav.setSecretDrawerHandlers(null);
    layoutNav.setPlaceDrawerHandlers(null);
    layoutNav.updateCanvasDrawerState(null);
    layoutNav.updateSecretDrawerState(null);
    layoutNav.updatePlaceDrawerState(null);
    resizeObserver.disconnect();
    if (focusClearTimer) {
      clearTimeout(focusClearTimer);
      focusClearTimer = null;
    }
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    canvasEl.removeEventListener('wheel', onWheel);
    canvasEl.removeEventListener('pointerdown', onPointerDown);
    canvasEl.removeEventListener('pointermove', onPointerMove);
    canvasEl.removeEventListener('pointerleave', onPointerLeave);
    canvasEl.removeEventListener('pointerup', endInteraction);
    canvasEl.removeEventListener('pointercancel', endInteraction);
    canvasEl.removeEventListener('lostpointercapture', endInteraction);
    canvasEl.removeEventListener('gesturestart', preventGestureZoom);
    canvasEl.removeEventListener('gesturechange', preventGestureZoom);
    canvasEl.removeEventListener('gestureend', preventGestureZoom);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
  });

  window.requestAnimationFrame(updateViewportSize);

  return container;
}

export {
  createCanvasView
};
