import {
  type AllianceHqItem,
  type AllianceSummary,
  getMyAlliance,
  listCanvasHqs,
  setAllianceHq,
  uploadOverlayImage,
} from '../services/alliance.service.js';
import { applyImageStamp, getStampConfig } from '../services/stamp.service.js';
import {
  STAMP_MAX_DIMENSION,
  STAMP_MIN_DIMENSION,
  STAMP_TRANSPARENT_BYTE,
  calculateStampCoinCost,
  encodeUint8ToBase64,
  quantizeImageToPalette,
} from '../utils/image-stamp.util.js';
import {
  type ActiveHqShield,
  type GadgetId,
  getCoinsBalance,
} from '../services/coins.service.js';
import {
  CanvasWsClient,
  type WsActiveShield,
  type WsCanvasMeta,
  type WsGadgetSubTarget,
  type WsOverlayRoom,
  type WsQuotaInfo,
  type WsServerMessage,
} from '../services/canvas-ws.service.js';
import { type ChatDrawerController, createChatDrawerController } from '../components/chat-drawer.component.js';
import { currentUser, getApi, linkedAccounts, onAuthChange, setAuthState } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup } from '../utils/dom.util.js';
import {
  hexToRgb,
  hsvToHex,
  hsvToRgb,
  normalizeHexColor,
  rgbToHex,
  rgbToHsv,
} from '../utils/color.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openAlliancesModal } from '../components/alliance-modal.component.js';
import { openCanvasShopModal } from '../components/canvas-shop-modal.component.js';
import { openConfirmModal } from '../components/modal.component.js';
import { openStampPickerModal } from '../components/stamp-modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

type InteractiveBoxDragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se';

interface StampPlacementState {
  coinCost: number;
  dither: boolean;
  file: File;
  height: number;
  img: HTMLImageElement;
  indices: Uint8Array;
  isSubmitting: boolean;
  previewCanvas: HTMLCanvasElement;
  visiblePixels: number;
  width: number;
  x: number;
  y: number;
}

interface ActiveCanvasApiResponse {
  activeShields?: ActiveHqShield[];
  canvas: WsCanvasMeta | null;
  chunkSize: number;
  gadgets?: Record<string, number>;
  ok: boolean;
  unlockedItems?: string[];
  wsUrl: string;
}

interface ActiveGadgetLaunchEffect {
  fuseMs: number;
  gadgetId: string;
  launchId: string;
  orientation: string;
  startedAt: number;
  subTargets: WsGadgetSubTarget[];
  x: number;
  y: number;
}

interface ActiveGadgetImpactEffect {
  blockedCount: number;
  gadgetId: string;
  orientation: string;
  startedAt: number;
  x: number;
  y: number;
}

interface PixelInfoApiResponse {
  ok: boolean;
  painted: boolean;
  pixel: {
    alliance: {
      avatarUrl: string | null;
      name: string;
      role: string;
      uuid: string;
    } | null;
    author: {
      avatarUrl: string | null;
      id: number;
      username: string;
    } | null;
    colorIndex: number;
    colorName: string | null;
    hexColor: string;
    updatedAt: string;
    x: number;
    y: number;
  } | null;
}

interface HoveredPixel {
  x: number;
  y: number;
}

interface LivePixelOverride {
  hexColor: string;
  revision: number;
}

const COLOR_TOOLS_PACK_ID = 'palette_expanded_16';
const COOLDOWN_RING_RADIUS = 16;
const COOLDOWN_RING_CIRCUMFERENCE = 2 * Math.PI * COOLDOWN_RING_RADIUS;
const CUSTOM_COLOR_INDEX = 254;
const GADGET_ICON_MAP: Record<GadgetId, string> = {
  grenade: 'warning',
  missile_barrage: 'grid_view',
  nuclear_bomb: 'star',
  orbital_laser: 'bolt',
  tactical_missile: 'center_focus_strong',
};
const GADGET_IDS: GadgetId[] = [
  'grenade',
  'tactical_missile',
  'missile_barrage',
  'orbital_laser',
  'nuclear_bomb',
];
const HQ_SIZE = 2000;
const IMPACT_EFFECT_DURATION_MS = 750;
const MAX_RECENT_CUSTOM_COLORS = 8;
const MAX_COORD = 1_000_000;
const MAX_OVERLAY_SIZE = 2000;
const MAX_SYNCED_CHUNK_KEYS = 20000;
const MAX_VIEWPORT_CACHE_AREA = 2500;
const MAX_ZOOM = 64;
const MIN_OVERLAY_SIZE = 8;
const MIN_ZOOM = 0.25;
const OVERLAY_HANDLE_RADIUS = 12;
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function createSvgIcon(iconName: string, className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', '0 0 24 24');
  const use = document.createElementNS(SVG_NS, 'use');
  const href = `/icons.svg#${iconName}`;
  use.setAttribute('href', href);
  use.setAttributeNS(XLINK_NS, 'xlink:href', href);
  svg.appendChild(use);
  return svg;
}

function decodeBase64Bytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
    : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) {
    return [255, 255, 255];
  }
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function getShieldExpiryMs(shield: WsActiveShield): number {
  if (typeof shield.expiresAtMs === 'number' && shield.expiresAtMs > 0) {
    return shield.expiresAtMs;
  }
  const parsed = Date.parse(shield.expiresAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatShieldRemaining(expiresAtMs: number): string {
  const diffSec = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
  if (diffSec >= 3600) {
    const h = Math.floor(diffSec / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    return `${h}h ${m}m`;
  }
  if (diffSec >= 60) {
    return `${Math.ceil(diffSec / 60)}m`;
  }
  return `${diffSec}s`;
}

function pixelKey(x: number, y: number): string {
  return `${x},${y}`;
}

function getEffectiveRechargeSeconds(baseSeconds: number): number {
  if (currentUser?.subscription_tier === 'pro' && baseSeconds > 0) {
    return Math.max(1, Math.floor(baseSeconds / 2));
  }
  return baseSeconds;
}

async function createHomeView(navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'home-canvas-container');

  const stage = document.createElement('div');
  stage.className = 'component-stage';
  stage.setAttribute('data-ref', 'canvas-stage');

  const hudEl = document.createElement('div');
  hudEl.className = 'component-stage__hud';
  hudEl.setAttribute('data-ref', 'canvas-hud');

  const hudLeftEl = document.createElement('div');
  hudLeftEl.className = 'component-stage__hud-stack';
  hudLeftEl.setAttribute('data-ref', 'canvas-hud-left');

  const namePill = document.createElement('div');
  namePill.className = 'component-stage__pill component-stage__pill--sm';
  namePill.setAttribute('data-ref', 'canvas-name-pill');
  namePill.style.display = 'none';

  const nameText = document.createElement('span');
  nameText.setAttribute('data-ref', 'canvas-name-text');
  namePill.appendChild(nameText);

  const multiSelectPill = document.createElement('div');
  multiSelectPill.className = 'component-stage__pill component-stage__pill--sm';
  multiSelectPill.setAttribute('data-ref', 'canvas-multiselect-pill');
  multiSelectPill.style.display = 'none';
  multiSelectPill.appendChild(createSvgIcon('brush', 'component-stage__pill-icon'));
  const multiSelectText = document.createElement('span');
  multiSelectText.textContent = i18n.t('canvas.multi_select_badge');
  multiSelectPill.appendChild(multiSelectText);

  const eyedropperPill = document.createElement('div');
  eyedropperPill.className = 'component-stage__pill component-stage__pill--sm';
  eyedropperPill.setAttribute('data-ref', 'canvas-eyedropper-pill');
  eyedropperPill.style.display = 'none';
  const eyedropperHoverDot = document.createElement('span');
  eyedropperHoverDot.className = 'component-stage__eyedropper-dot';
  eyedropperHoverDot.setAttribute('data-ref', 'eyedropper-hover-dot');
  eyedropperPill.appendChild(eyedropperHoverDot);
  eyedropperPill.appendChild(createSvgIcon('colorize', 'component-stage__pill-icon'));
  const eyedropperText = document.createElement('span');
  eyedropperText.textContent = i18n.t('canvas.eyedropper_active_badge');
  eyedropperPill.appendChild(eyedropperText);
  const eyedropperHoverHex = document.createElement('span');
  eyedropperHoverHex.className = 'component-stage__eyedropper-hex';
  eyedropperHoverHex.setAttribute('data-ref', 'eyedropper-hover-hex');
  eyedropperHoverHex.textContent = '#FFFFFF';
  eyedropperPill.appendChild(eyedropperHoverHex);

  const armedGadgetPill = document.createElement('div');
  armedGadgetPill.className = 'component-stage__pill component-stage__pill--sm component-stage__pill--warning';
  armedGadgetPill.setAttribute('data-ref', 'canvas-gadget-pill');
  armedGadgetPill.style.display = 'none';
  armedGadgetPill.appendChild(createSvgIcon('rocket_launch', 'component-stage__pill-icon'));
  const armedGadgetText = document.createElement('span');
  armedGadgetText.setAttribute('data-ref', 'canvas-gadget-pill-text');
  armedGadgetPill.appendChild(armedGadgetText);

  const readOnlyPill = document.createElement('div');
  readOnlyPill.className = 'component-stage__pill component-stage__pill--sm component-stage__pill--warning';
  readOnlyPill.setAttribute('data-ref', 'canvas-readonly-pill');
  readOnlyPill.style.display = 'none';
  readOnlyPill.textContent = i18n.t('canvas.read_only_badge');

  const coinsPill = document.createElement('button');
  coinsPill.type = 'button';
  coinsPill.className = 'component-stage__pill component-stage__pill--sm component-stage__pill--interactive component-stage__pill--coins';
  coinsPill.setAttribute('data-ref', 'canvas-coins-pill');
  coinsPill.setAttribute('data-tooltip-placement', 'bottom');
  coinsPill.style.display = 'none';
  coinsPill.appendChild(createSvgIcon('diamond', 'component-stage__pill-icon'));
  const coinsText = document.createElement('span');
  coinsText.setAttribute('data-ref', 'canvas-coins-text');
  coinsText.textContent = '0';
  coinsPill.appendChild(coinsText);

  const coordsPill = document.createElement('div');
  coordsPill.className = 'component-stage__pill component-stage__pill--sm';
  coordsPill.setAttribute('data-ref', 'canvas-coords-pill');
  const coordsText = document.createElement('span');
  coordsText.className = 'component-stage__coords';
  coordsText.setAttribute('data-ref', 'canvas-coords-text');
  coordsText.textContent = '0, 0';
  coordsPill.appendChild(coordsText);

  const zoomOutBtn = document.createElement('button');
  zoomOutBtn.type = 'button';
  zoomOutBtn.className = 'component-stage__pill component-stage__pill--interactive component-stage__pill--icon';
  zoomOutBtn.setAttribute('data-ref', 'btn-zoom-out');
  zoomOutBtn.setAttribute('aria-label', i18n.t('canvas.zoom_out'));
  zoomOutBtn.setAttribute('data-tooltip', i18n.t('canvas.zoom_out'));
  zoomOutBtn.setAttribute('data-tooltip-placement', 'bottom');
  zoomOutBtn.appendChild(createSvgIcon('remove', 'component-stage__pill-icon'));

  const zoomInBtn = document.createElement('button');
  zoomInBtn.type = 'button';
  zoomInBtn.className = 'component-stage__pill component-stage__pill--interactive component-stage__pill--icon';
  zoomInBtn.setAttribute('data-ref', 'btn-zoom-in');
  zoomInBtn.setAttribute('aria-label', i18n.t('canvas.zoom_in'));
  zoomInBtn.setAttribute('data-tooltip', i18n.t('canvas.zoom_in'));
  zoomInBtn.setAttribute('data-tooltip-placement', 'bottom');
  zoomInBtn.appendChild(createSvgIcon('add', 'component-stage__pill-icon'));

  const hudRightColEl = document.createElement('div');
  hudRightColEl.className = 'component-stage__hud-right-col';
  hudRightColEl.setAttribute('data-ref', 'canvas-hud-right-col');

  const hudRightEl = document.createElement('div');
  hudRightEl.className = 'component-stage__pill-group';
  hudRightEl.setAttribute('data-ref', 'canvas-hud-right');

  const hudRightRailEl = document.createElement('div');
  hudRightRailEl.className = 'component-stage__hud-rail';
  hudRightRailEl.setAttribute('data-ref', 'canvas-hud-rail');
  hudRightRailEl.style.display = 'none';

  const alliancesBtn = document.createElement('button');
  alliancesBtn.type = 'button';
  alliancesBtn.className = 'component-stage__pill component-stage__pill--interactive component-stage__pill--icon';
  alliancesBtn.setAttribute('data-ref', 'btn-open-alliances');
  alliancesBtn.setAttribute('aria-label', i18n.t('alliances.title'));
  alliancesBtn.setAttribute('data-tooltip', i18n.t('alliances.title'));
  alliancesBtn.setAttribute('data-tooltip-placement', 'left');
  alliancesBtn.appendChild(createSvgIcon('groups', 'component-stage__pill-icon'));

  const goHqBtn = document.createElement('button');
  goHqBtn.type = 'button';
  goHqBtn.className = 'component-stage__pill component-stage__pill--interactive component-stage__pill--icon';
  goHqBtn.setAttribute('data-ref', 'btn-go-alliance-hq');
  goHqBtn.setAttribute('aria-label', i18n.t('alliances.go_hq_btn'));
  goHqBtn.setAttribute('data-tooltip', i18n.t('alliances.go_hq_btn'));
  goHqBtn.setAttribute('data-tooltip-placement', 'left');
  goHqBtn.style.display = 'none';
  goHqBtn.appendChild(createSvgIcon('center_focus_strong', 'component-stage__pill-icon'));

  const defineHqBtn = document.createElement('button');
  defineHqBtn.type = 'button';
  defineHqBtn.className = 'component-stage__pill component-stage__pill--interactive component-stage__pill--icon';
  defineHqBtn.setAttribute('data-ref', 'btn-define-alliance-hq');
  defineHqBtn.setAttribute('aria-label', i18n.t('alliances.define_hq_btn'));
  defineHqBtn.setAttribute('data-tooltip', i18n.t('alliances.define_hq_btn'));
  defineHqBtn.setAttribute('data-tooltip-placement', 'left');
  defineHqBtn.style.display = 'none';
  defineHqBtn.appendChild(createSvgIcon('crop_square', 'component-stage__pill-icon'));

  const shopBtn = document.createElement('button');
  shopBtn.type = 'button';
  shopBtn.className = 'component-stage__pill component-stage__pill--interactive component-stage__pill--icon';
  shopBtn.setAttribute('data-ref', 'btn-open-canvas-shop');
  shopBtn.setAttribute('aria-label', i18n.t('shop.hud_btn'));
  shopBtn.setAttribute('data-tooltip', i18n.t('shop.hud_btn'));
  shopBtn.setAttribute('data-tooltip-placement', 'left');
  shopBtn.appendChild(createSvgIcon('shopping_cart', 'component-stage__pill-icon'));

  const stampBtn = document.createElement('button');
  stampBtn.type = 'button';
  stampBtn.className = 'component-stage__pill component-stage__pill--interactive component-stage__pill--icon';
  stampBtn.setAttribute('data-ref', 'btn-open-stamp');
  stampBtn.setAttribute('aria-label', i18n.t('stamp.hud_btn'));
  stampBtn.setAttribute('data-tooltip', i18n.t('stamp.hud_btn'));
  stampBtn.setAttribute('data-tooltip-placement', 'left');
  stampBtn.appendChild(createSvgIcon('photo_library', 'component-stage__pill-icon'));

  const gadgetsBtn = document.createElement('button');
  gadgetsBtn.type = 'button';
  gadgetsBtn.className = 'component-stage__pill component-stage__pill--interactive component-stage__pill--icon';
  gadgetsBtn.setAttribute('data-ref', 'btn-open-gadgets');
  gadgetsBtn.setAttribute('aria-label', i18n.t('gadgets.hud_btn'));
  gadgetsBtn.setAttribute('data-tooltip', i18n.t('gadgets.hud_btn'));
  gadgetsBtn.setAttribute('data-tooltip-placement', 'left');
  gadgetsBtn.setAttribute('aria-expanded', 'false');
  gadgetsBtn.appendChild(createSvgIcon('rocket_launch', 'component-stage__pill-icon'));

  const chatBtn = document.createElement('button');
  chatBtn.type = 'button';
  chatBtn.className = 'component-stage__pill component-stage__pill--interactive component-stage__pill--icon';
  chatBtn.setAttribute('data-ref', 'btn-open-chat');
  chatBtn.setAttribute('aria-label', i18n.t('chat.title'));
  chatBtn.setAttribute('data-tooltip', i18n.t('chat.title'));
  chatBtn.setAttribute('data-tooltip-placement', 'left');
  chatBtn.appendChild(createSvgIcon('chat', 'component-stage__pill-icon'));
  const chatUnreadDot = document.createElement('span');
  chatUnreadDot.className = 'component-stage__pill-dot is-hidden';
  chatUnreadDot.setAttribute('data-ref', 'canvas-chat-unread-dot');
  chatBtn.appendChild(chatUnreadDot);

  hudRightRailEl.appendChild(alliancesBtn);
  hudRightRailEl.appendChild(shopBtn);
  hudRightRailEl.appendChild(stampBtn);
  hudRightRailEl.appendChild(gadgetsBtn);
  hudRightRailEl.appendChild(chatBtn);
  hudRightRailEl.appendChild(goHqBtn);
  hudRightRailEl.appendChild(defineHqBtn);

  const hqBannerEl = document.createElement('div');
  hqBannerEl.className = 'component-stage__banner';
  hqBannerEl.setAttribute('data-ref', 'alliance-hq-banner');
  hqBannerEl.style.display = 'none';
  const hqBannerTextEl = document.createElement('span');
  hqBannerTextEl.setAttribute('data-ref', 'alliance-hq-banner-text');
  const hqBannerCancelBtn = document.createElement('button');
  hqBannerCancelBtn.type = 'button';
  hqBannerCancelBtn.className = 'component-button component-button--h34 component-button--secondary';
  hqBannerCancelBtn.setAttribute('data-ref', 'btn-cancel-hq-mode');
  hqBannerCancelBtn.textContent = i18n.t('common.cancel');
  hqBannerEl.appendChild(hqBannerTextEl);
  hqBannerEl.appendChild(hqBannerCancelBtn);

  hudLeftEl.appendChild(namePill);
  hudLeftEl.appendChild(multiSelectPill);
  hudLeftEl.appendChild(eyedropperPill);
  hudLeftEl.appendChild(armedGadgetPill);
  hudRightEl.appendChild(readOnlyPill);
  hudRightEl.appendChild(coinsPill);
  hudRightEl.appendChild(coordsPill);
  hudRightEl.appendChild(zoomOutBtn);
  hudRightEl.appendChild(zoomInBtn);
  hudRightColEl.appendChild(hudRightEl);
  hudRightColEl.appendChild(hudRightRailEl);
  hudEl.appendChild(hudLeftEl);
  hudEl.appendChild(hudRightColEl);
  stage.appendChild(hudEl);
  stage.appendChild(hqBannerEl);

  const toolbarWrapEl = document.createElement('div');
  toolbarWrapEl.className = 'component-stage__toolbar-wrap is-hidden';
  toolbarWrapEl.setAttribute('data-ref', 'canvas-toolbar-wrap');

  const paletteBarEl = document.createElement('div');
  paletteBarEl.className = 'component-stage__palette-bar is-hidden';
  paletteBarEl.setAttribute('data-ref', 'canvas-palette');

  const colorPickerBarEl = document.createElement('div');
  colorPickerBarEl.className = 'component-stage__picker-bar is-hidden';
  colorPickerBarEl.setAttribute('data-ref', 'canvas-color-picker-bar');

  const pickerHeadEl = document.createElement('div');
  pickerHeadEl.className = 'component-stage__picker-head';

  const pickerTitleWrap = document.createElement('div');
  pickerTitleWrap.className = 'component-stage__picker-title-wrap';

  const pickerBackBtn = document.createElement('button');
  pickerBackBtn.type = 'button';
  pickerBackBtn.className = 'component-stage__picker-icon-btn';
  pickerBackBtn.setAttribute('data-ref', 'btn-picker-back');
  pickerBackBtn.setAttribute('aria-label', i18n.t('canvas.color_picker_back'));
  pickerBackBtn.setAttribute('data-tooltip', i18n.t('canvas.color_picker_back'));
  pickerBackBtn.setAttribute('data-tooltip-placement', 'top');
  pickerBackBtn.appendChild(createSvgIcon('arrow_back', 'component-stage__picker-icon'));

  const pickerTitleEl = document.createElement('span');
  pickerTitleEl.className = 'component-stage__picker-title';
  pickerTitleEl.textContent = i18n.t('canvas.color_picker_title');

  pickerTitleWrap.appendChild(pickerBackBtn);
  pickerTitleWrap.appendChild(pickerTitleEl);

  const pickerHeadActions = document.createElement('div');
  pickerHeadActions.className = 'component-stage__picker-head-actions';

  const pickerEyedropperBtn = document.createElement('button');
  pickerEyedropperBtn.type = 'button';
  pickerEyedropperBtn.className = 'component-stage__picker-icon-btn';
  pickerEyedropperBtn.setAttribute('data-ref', 'btn-picker-eyedropper');
  pickerEyedropperBtn.setAttribute('aria-label', i18n.t('canvas.eyedropper_btn'));
  pickerEyedropperBtn.setAttribute('data-tooltip', i18n.t('canvas.eyedropper_btn'));
  pickerEyedropperBtn.setAttribute('data-tooltip-placement', 'top');
  pickerEyedropperBtn.appendChild(createSvgIcon('colorize', 'component-stage__picker-icon'));

  const pickerCloseBtn = document.createElement('button');
  pickerCloseBtn.type = 'button';
  pickerCloseBtn.className = 'component-stage__picker-icon-btn';
  pickerCloseBtn.setAttribute('data-ref', 'btn-picker-close');
  pickerCloseBtn.setAttribute('aria-label', i18n.t('common.close'));
  pickerCloseBtn.setAttribute('data-tooltip', i18n.t('common.close'));
  pickerCloseBtn.setAttribute('data-tooltip-placement', 'top');
  pickerCloseBtn.appendChild(createSvgIcon('close', 'component-stage__picker-icon'));

  pickerHeadActions.appendChild(pickerEyedropperBtn);
  pickerHeadActions.appendChild(pickerCloseBtn);
  pickerHeadEl.appendChild(pickerTitleWrap);
  pickerHeadEl.appendChild(pickerHeadActions);

  const pickerSvEl = document.createElement('div');
  pickerSvEl.className = 'component-stage__picker-sv';
  pickerSvEl.setAttribute('data-ref', 'color-picker-sv');
  const pickerSvWhite = document.createElement('div');
  pickerSvWhite.className = 'component-stage__picker-sv-white';
  const pickerSvBlack = document.createElement('div');
  pickerSvBlack.className = 'component-stage__picker-sv-black';
  const pickerSvThumb = document.createElement('div');
  pickerSvThumb.className = 'component-stage__picker-sv-thumb';
  pickerSvThumb.setAttribute('data-ref', 'color-picker-sv-thumb');
  pickerSvEl.appendChild(pickerSvWhite);
  pickerSvEl.appendChild(pickerSvBlack);
  pickerSvEl.appendChild(pickerSvThumb);

  const pickerHueEl = document.createElement('div');
  pickerHueEl.className = 'component-stage__picker-hue';
  pickerHueEl.setAttribute('data-ref', 'color-picker-hue');
  const pickerHueThumb = document.createElement('div');
  pickerHueThumb.className = 'component-stage__picker-hue-thumb';
  pickerHueThumb.setAttribute('data-ref', 'color-picker-hue-thumb');
  pickerHueEl.appendChild(pickerHueThumb);

  const pickerFooterEl = document.createElement('div');
  pickerFooterEl.className = 'component-stage__picker-footer';

  const pickerPreviewEl = document.createElement('span');
  pickerPreviewEl.className = 'component-stage__picker-preview';
  pickerPreviewEl.setAttribute('data-ref', 'color-picker-preview');

  const pickerHexInput = document.createElement('input');
  pickerHexInput.type = 'text';
  pickerHexInput.className = 'component-stage__picker-hex';
  pickerHexInput.setAttribute('data-ref', 'color-picker-hex-input');
  pickerHexInput.setAttribute('maxlength', '7');
  pickerHexInput.setAttribute('autocomplete', 'off');
  pickerHexInput.setAttribute('spellcheck', 'false');
  pickerHexInput.setAttribute('aria-label', i18n.t('canvas.color_picker_hex_label'));
  pickerHexInput.placeholder = '#000000';

  const pickerApplyBtn = document.createElement('button');
  pickerApplyBtn.type = 'button';
  pickerApplyBtn.className = 'component-stage__picker-apply';
  pickerApplyBtn.setAttribute('data-ref', 'btn-picker-apply');
  pickerApplyBtn.appendChild(createSvgIcon('check', 'component-stage__picker-icon'));
  const pickerApplyLabel = document.createElement('span');
  pickerApplyLabel.textContent = i18n.t('canvas.color_picker_apply');
  pickerApplyBtn.appendChild(pickerApplyLabel);

  pickerFooterEl.appendChild(pickerPreviewEl);
  pickerFooterEl.appendChild(pickerHexInput);
  pickerFooterEl.appendChild(pickerApplyBtn);

  const pickerRecentsWrapEl = document.createElement('div');
  pickerRecentsWrapEl.className = 'component-stage__picker-recents-wrap is-hidden';
  pickerRecentsWrapEl.setAttribute('data-ref', 'color-picker-recents-wrap');
  const pickerRecentsLabelEl = document.createElement('span');
  pickerRecentsLabelEl.className = 'component-stage__picker-recents-label';
  pickerRecentsLabelEl.textContent = i18n.t('canvas.color_picker_recent');
  const pickerRecentsListEl = document.createElement('div');
  pickerRecentsListEl.className = 'component-stage__picker-recents';
  pickerRecentsListEl.setAttribute('data-ref', 'color-picker-recents');
  pickerRecentsWrapEl.appendChild(pickerRecentsLabelEl);
  pickerRecentsWrapEl.appendChild(pickerRecentsListEl);

  colorPickerBarEl.appendChild(pickerHeadEl);
  colorPickerBarEl.appendChild(pickerSvEl);
  colorPickerBarEl.appendChild(pickerHueEl);
  colorPickerBarEl.appendChild(pickerFooterEl);
  colorPickerBarEl.appendChild(pickerRecentsWrapEl);

  const pixelInfoBarEl = document.createElement('div');
  pixelInfoBarEl.className = 'component-stage__info-bar is-hidden';
  pixelInfoBarEl.setAttribute('data-ref', 'canvas-pixel-info-bar');

  const gadgetsBarEl = document.createElement('div');
  gadgetsBarEl.className = 'component-stage__gadgets-bar is-hidden';
  gadgetsBarEl.setAttribute('data-ref', 'canvas-gadgets-bar');

  const dockEl = document.createElement('div');
  dockEl.className = 'component-stage__dock';
  dockEl.setAttribute('data-ref', 'canvas-dock');

  const colorTriggerBtn = document.createElement('button');
  colorTriggerBtn.type = 'button';
  colorTriggerBtn.className = 'component-stage__color-trigger';
  colorTriggerBtn.setAttribute('data-ref', 'btn-toggle-palette');
  colorTriggerBtn.setAttribute('aria-label', i18n.t('canvas.colors_btn'));
  colorTriggerBtn.setAttribute('data-tooltip', i18n.t('canvas.colors_btn'));
  colorTriggerBtn.setAttribute('data-tooltip-placement', 'top');

  const colorDotEl = document.createElement('span');
  colorDotEl.className = 'component-stage__color-dot';
  colorDotEl.setAttribute('data-ref', 'canvas-active-color-dot');
  colorTriggerBtn.appendChild(colorDotEl);

  const actionBtn = document.createElement('button');
  actionBtn.type = 'button';
  actionBtn.className = 'component-stage__main-btn';
  actionBtn.setAttribute('data-ref', 'btn-canvas-action');
  actionBtn.setAttribute('data-tooltip', i18n.t('canvas.multi_select_hint'));
  actionBtn.setAttribute('data-tooltip-placement', 'top');

  const pixelInfoBtn = document.createElement('button');
  pixelInfoBtn.type = 'button';
  pixelInfoBtn.className = 'component-stage__clear-btn is-hidden';
  pixelInfoBtn.setAttribute('data-ref', 'btn-pixel-info');
  pixelInfoBtn.setAttribute('aria-label', i18n.t('canvas.pixel_info_btn'));
  pixelInfoBtn.setAttribute('data-tooltip', i18n.t('canvas.pixel_info_btn'));
  pixelInfoBtn.setAttribute('data-tooltip-placement', 'top');
  pixelInfoBtn.setAttribute('aria-expanded', 'false');
  pixelInfoBtn.appendChild(createSvgIcon('info', 'component-stage__clear-icon'));

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'component-stage__clear-btn is-hidden';
  clearBtn.setAttribute('data-ref', 'btn-canvas-clear');
  clearBtn.setAttribute('aria-label', i18n.t('canvas.clear_selection'));
  clearBtn.setAttribute('data-tooltip', i18n.t('canvas.clear_selection'));
  clearBtn.setAttribute('data-tooltip-placement', 'top');
  clearBtn.appendChild(createSvgIcon('close', 'component-stage__clear-icon'));

  const cooldownBtn = document.createElement('button');
  cooldownBtn.type = 'button';
  cooldownBtn.className = 'component-stage__cooldown';
  cooldownBtn.setAttribute('data-ref', 'btn-canvas-cooldown');
  cooldownBtn.setAttribute('aria-label', i18n.t('canvas.cooldown_ready'));
  cooldownBtn.setAttribute('data-tooltip', i18n.t('canvas.cooldown_ready'));
  cooldownBtn.setAttribute('data-tooltip-placement', 'top');

  const cooldownSvg = document.createElementNS(SVG_NS, 'svg');
  cooldownSvg.setAttribute('class', 'component-stage__cooldown-svg');
  cooldownSvg.setAttribute('viewBox', '0 0 38 38');
  cooldownSvg.setAttribute('aria-hidden', 'true');

  const trackCircle = document.createElementNS(SVG_NS, 'circle');
  trackCircle.setAttribute('class', 'component-stage__cooldown-track');
  trackCircle.setAttribute('cx', '19');
  trackCircle.setAttribute('cy', '19');
  trackCircle.setAttribute('r', String(COOLDOWN_RING_RADIUS));

  const progressCircle = document.createElementNS(SVG_NS, 'circle');
  progressCircle.setAttribute('class', 'component-stage__cooldown-progress');
  progressCircle.setAttribute('cx', '19');
  progressCircle.setAttribute('cy', '19');
  progressCircle.setAttribute('r', String(COOLDOWN_RING_RADIUS));
  progressCircle.style.strokeDasharray = String(COOLDOWN_RING_CIRCUMFERENCE);
  progressCircle.style.strokeDashoffset = '0';

  cooldownSvg.appendChild(trackCircle);
  cooldownSvg.appendChild(progressCircle);

  const cooldownLabelEl = document.createElement('span');
  cooldownLabelEl.className = 'component-stage__cooldown-label';
  cooldownLabelEl.setAttribute('data-ref', 'canvas-cooldown-label');

  cooldownBtn.appendChild(cooldownSvg);
  cooldownBtn.appendChild(cooldownLabelEl);

  dockEl.appendChild(colorTriggerBtn);
  dockEl.appendChild(actionBtn);
  dockEl.appendChild(pixelInfoBtn);
  dockEl.appendChild(clearBtn);
  dockEl.appendChild(cooldownBtn);

  const guestDockEl = document.createElement('div');
  guestDockEl.className = 'component-stage__dock is-hidden';
  guestDockEl.setAttribute('data-ref', 'canvas-guest-dock');

  const guestGoogleBtn = document.createElement('button');
  guestGoogleBtn.type = 'button';
  guestGoogleBtn.className = 'component-stage__main-btn component-stage__main-btn--google';
  guestGoogleBtn.setAttribute('data-ref', 'btn-canvas-google-login');
  guestGoogleBtn.appendChild(createSvgIcon('google_colored', 'component-stage__google-icon'));
  const guestGoogleLabel = document.createElement('span');
  guestGoogleLabel.textContent = i18n.t('auth.continue_google');
  guestGoogleBtn.appendChild(guestGoogleLabel);
  guestDockEl.appendChild(guestGoogleBtn);

  toolbarWrapEl.appendChild(paletteBarEl);
  toolbarWrapEl.appendChild(colorPickerBarEl);
  toolbarWrapEl.appendChild(pixelInfoBarEl);
  toolbarWrapEl.appendChild(gadgetsBarEl);
  toolbarWrapEl.appendChild(dockEl);
  toolbarWrapEl.appendChild(guestDockEl);
  stage.appendChild(toolbarWrapEl);

  let board: WsCanvasMeta | null = null;
  let chunkSize = 64;
  let wsUrl = '';
  let unlockedItems = new Set<string>();
  let userGadgets: Record<string, number> = {};
  let activeShields: WsActiveShield[] = [];
  let loadFailed = false;

  try {
    const res = await getApi<ActiveCanvasApiResponse>('/api/canvas/active');
    if (res && res.ok) {
      board = res.canvas;
      chunkSize = res.chunkSize || 64;
      wsUrl = res.wsUrl || '';
      unlockedItems = new Set<string>(res.unlockedItems || []);
      userGadgets = { ...(res.gadgets || {}) };
      activeShields = [...(res.activeShields || [])];
    }
  } catch {
    loadFailed = true;
  }

  if (!board) {
    hudEl.style.display = 'none';
    const empty = document.createElement('div');
    empty.className = 'component-stage__empty';
    empty.setAttribute('data-ref', 'canvas-empty-state');

    const title = document.createElement('h2');
    title.className = 'component-stage__empty-title';
    title.textContent = loadFailed ? i18n.t('canvas.load_error') : i18n.t('canvas.empty_title');

    const desc = document.createElement('p');
    desc.className = 'component-stage__empty-desc';
    desc.textContent = loadFailed ? i18n.t('canvas.load_error') : i18n.t('canvas.empty_desc');

    empty.appendChild(title);
    empty.appendChild(desc);
    stage.appendChild(empty);
    container.appendChild(stage);
    return container;
  }

  const canvasEl = document.createElement('canvas');
  canvasEl.className = 'component-stage__canvas';
  canvasEl.setAttribute('data-ref', 'canvas-surface');
  stage.insertBefore(canvasEl, hudEl);

  container.appendChild(stage);

  const rawCtx = canvasEl.getContext('2d');
  if (!rawCtx) {
    return container;
  }
  const ctx: CanvasRenderingContext2D = rawCtx;

  const chunkCanvases = new Map<string, { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }>();
  const syncedChunks = new Set<string>();
  const liveOverrides = new Map<string, LivePixelOverride>();
  const selectedPixels = new Map<string, HoveredPixel>();
  let inFlightViewportKey = '';
  let lastSyncedViewportKey = '';
  let selectedColorIndex = board.palette.length > 0 ? board.palette[0].colorIndex : 0;
  let selectedCustomHex: string | null = null;
  let isPaletteOpen = false;
  let isColorPickerOpen = false;
  let isEyedropperActive = false;
  let isGadgetsBarOpen = false;
  let armedGadgetId: GadgetId | null = null;
  let armedLaserOrientation: 'horizontal' | 'vertical' = 'horizontal';
  let gadgetCooldownUntilMs: Record<string, number> = {};
  let lastGadgetBarRenderSec = -1;
  const activeLaunchEffects = new Map<string, ActiveGadgetLaunchEffect>();
  const activeImpactEffects: ActiveGadgetImpactEffect[] = [];
  let pickerHue = 195;
  let pickerSat = 0.85;
  let pickerVal = 0.92;
  const recentCustomColors: string[] = [];
  let isSubmitting = false;
  let quota: WsQuotaInfo = {
    available: board.pixelBatchLimit,
    blockedUntil: null,
    isBlocked: false,
    maxBatch: board.pixelBatchLimit,
    nextRechargeSeconds: 0,
    rechargeSeconds: getEffectiveRechargeSeconds(board.pixelRechargeSeconds)
  };
  let quotaSyncedAt = performance.now();
  let quotaNextRechargeMs = 0;

  let viewportWidth = 0;
  let viewportHeight = 0;
  let zoom = 1;
  let minZoom = MIN_ZOOM;
  let maxZoom = MAX_ZOOM;
  let panX = 0;
  let panY = 0;
  let hoveredPixel: HoveredPixel | null = null;
  let isDragging = false;
  let didDrag = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartPanX = 0;
  let dragStartPanY = 0;
  let activePointerId: number | null = null;
  let rafId = 0;
  let chunkFetchTimer = 0;
  let isShiftHeld = false;
  let brushSelectMode: 'select' | 'deselect' | null = null;
  let brushLastPixel: HoveredPixel | null = null;
  let brushQuotaToastShown = false;
  const overlayPanelEl = document.createElement('div');
  overlayPanelEl.className = 'component-stage__overlay-panel';
  overlayPanelEl.setAttribute('data-ref', 'overlay-control-panel');
  overlayPanelEl.style.display = 'none';
  overlayPanelEl.innerHTML = `
    <div class="component-overlay-controls__header">
      <div class="component-overlay-controls__title">
        <span class="component-live-dot" data-ref="overlay-panel-dot"></span>
        <span data-ref="overlay-panel-title"></span>
      </div>
      <span class="component-overlay-controls__meta" data-ref="overlay-panel-members"></span>
    </div>
    <div class="component-overlay-controls__meta" data-ref="overlay-panel-status" style="display: none;"></div>
    <div class="component-overlay-controls__row">
      <button type="button" class="component-stage__overlay-btn" data-ref="btn-overlay-center">
        <span class="component-icon">center_focus_strong</span>
        <span>${escapeHtml(i18n.t('overlays.center_btn'))}</span>
      </button>
      <button type="button" class="component-stage__overlay-btn" data-ref="btn-overlay-visibility">
        <span class="component-icon" data-ref="overlay-vis-icon">visibility</span>
        <span data-ref="overlay-vis-label">${escapeHtml(i18n.t('overlays.hide_btn'))}</span>
      </button>
      <button type="button" class="component-stage__overlay-btn component-stage__overlay-btn--danger" data-ref="btn-overlay-exit">
        <span class="component-icon">close</span>
        <span data-ref="overlay-exit-label">${escapeHtml(i18n.t('overlays.leave_room_btn'))}</span>
      </button>
    </div>
    <div class="component-field-group">
      <div class="component-overlay-controls__meta" data-ref="overlay-opacity-label"></div>
      <input type="range" min="5" max="100" value="75" class="component-range" data-ref="overlay-opacity-range" />
    </div>
    <div class="component-stack" data-ref="overlay-host-controls" style="display: none;">
      <div class="component-overlay-controls__row">
        <button type="button" class="component-stage__overlay-btn" data-ref="btn-overlay-upload">
          <span class="component-icon">upload</span>
          <span>${escapeHtml(i18n.t('overlays.change_image_btn'))}</span>
        </button>
        <button type="button" class="component-stage__overlay-btn" data-ref="btn-overlay-lock">
          <span class="component-icon" data-ref="overlay-lock-icon">lock_open</span>
          <span data-ref="overlay-lock-label">${escapeHtml(i18n.t('overlays.lock_btn'))}</span>
        </button>
        <button type="button" class="component-stage__overlay-btn" data-ref="btn-overlay-pixelated">
          <span class="component-icon">grid_view</span>
          <span>${escapeHtml(i18n.t('overlays.pixelated_btn'))}</span>
        </button>
      </div>
      <div class="component-overlay-controls__grid">
        <div class="component-overlay-controls__cell">
          <span class="component-overlay-controls__label">${escapeHtml(i18n.t('overlays.field_x'))}</span>
          <input type="number" class="component-input component-input--xs" data-ref="overlay-input-x" />
        </div>
        <div class="component-overlay-controls__cell">
          <span class="component-overlay-controls__label">${escapeHtml(i18n.t('overlays.field_y'))}</span>
          <input type="number" class="component-input component-input--xs" data-ref="overlay-input-y" />
        </div>
        <div class="component-overlay-controls__cell">
          <span class="component-overlay-controls__label">${escapeHtml(i18n.t('overlays.field_width'))}</span>
          <input type="number" class="component-input component-input--xs" min="8" max="2000" data-ref="overlay-input-w" />
        </div>
        <div class="component-overlay-controls__cell">
          <span class="component-overlay-controls__label">${escapeHtml(i18n.t('overlays.field_height'))}</span>
          <input type="number" class="component-input component-input--xs" min="8" max="2000" data-ref="overlay-input-h" />
        </div>
      </div>
      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" style="display: none;" data-ref="overlay-panel-file-input" />
    </div>
  `;
  renderIcons(overlayPanelEl);
  stage.appendChild(overlayPanelEl);

  const panelDotEl = overlayPanelEl.querySelector<HTMLElement>('[data-ref="overlay-panel-dot"]')!;
  const panelTitleEl = overlayPanelEl.querySelector<HTMLElement>('[data-ref="overlay-panel-title"]')!;
  const panelMembersEl = overlayPanelEl.querySelector<HTMLElement>('[data-ref="overlay-panel-members"]')!;
  const panelStatusEl = overlayPanelEl.querySelector<HTMLElement>('[data-ref="overlay-panel-status"]')!;
  const panelCenterBtn = overlayPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-overlay-center"]')!;
  const panelVisBtn = overlayPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-overlay-visibility"]')!;
  const panelVisLabel = overlayPanelEl.querySelector<HTMLElement>('[data-ref="overlay-vis-label"]')!;
  const panelExitBtn = overlayPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-overlay-exit"]')!;
  const panelExitLabel = overlayPanelEl.querySelector<HTMLElement>('[data-ref="overlay-exit-label"]')!;
  const panelOpacityLabel = overlayPanelEl.querySelector<HTMLElement>('[data-ref="overlay-opacity-label"]')!;
  const panelOpacityRange = overlayPanelEl.querySelector<HTMLInputElement>('[data-ref="overlay-opacity-range"]')!;
  const panelHostControls = overlayPanelEl.querySelector<HTMLElement>('[data-ref="overlay-host-controls"]')!;
  const panelUploadBtn = overlayPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-overlay-upload"]')!;
  const panelFileInput = overlayPanelEl.querySelector<HTMLInputElement>('[data-ref="overlay-panel-file-input"]')!;
  const panelLockBtn = overlayPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-overlay-lock"]')!;
  const panelLockLabel = overlayPanelEl.querySelector<HTMLElement>('[data-ref="overlay-lock-label"]')!;
  const panelPixelatedBtn = overlayPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-overlay-pixelated"]')!;
  const panelInputX = overlayPanelEl.querySelector<HTMLInputElement>('[data-ref="overlay-input-x"]')!;
  const panelInputY = overlayPanelEl.querySelector<HTMLInputElement>('[data-ref="overlay-input-y"]')!;
  const panelInputW = overlayPanelEl.querySelector<HTMLInputElement>('[data-ref="overlay-input-w"]')!;
  const panelInputH = overlayPanelEl.querySelector<HTMLInputElement>('[data-ref="overlay-input-h"]')!;

  let myAlliance: AllianceSummary | null = null;
  let canvasHqs: AllianceHqItem[] = [];
  let isPlacingHqFor: AllianceSummary | null = null;
  let activeOverlayRoom: WsOverlayRoom | null = null;
  let activeOverlayIsHost = false;
  let overlayHiddenLocally = false;
  let viewerLocalOpacity: number | null = null;
  let overlayImageEl: HTMLImageElement | null = null;
  let overlayImageSrc = '';
  let overlayDragMode: InteractiveBoxDragMode | null = null;
  let overlayDragStartClientX = 0;
  let overlayDragStartClientY = 0;
  let overlayDragOrigin = { height: 128, width: 128, x: 0, y: 0 };
  let overlaySyncTimer = 0;
  let coinsBalance = currentUser?.coins_balance ?? 0;

  let stampState: StampPlacementState | null = null;
  let stampDragMode: InteractiveBoxDragMode | null = null;
  let stampDragStartClientX = 0;
  let stampDragStartClientY = 0;
  let stampDragOrigin = { height: 32, width: 32, x: 0, y: 0 };
  let stampCooldownUntilMs = 0;

  const stampPanelEl = document.createElement('div');
  stampPanelEl.className = 'component-stage__overlay-panel';
  stampPanelEl.setAttribute('data-ref', 'stamp-control-panel');
  stampPanelEl.style.display = 'none';
  stampPanelEl.innerHTML = `
    <div class="component-overlay-controls__header">
      <div class="component-overlay-controls__title">
        <span class="component-icon">photo_library</span>
        <span>${escapeHtml(i18n.t('stamp.panel_title'))}</span>
      </div>
      <span class="component-overlay-controls__meta" data-ref="stamp-size-meta"></span>
    </div>
    <div class="component-overlay-controls__header">
      <span class="component-overlay-controls__meta" data-ref="stamp-pixels-meta"></span>
      <span class="component-overlay-controls__meta" data-ref="stamp-cost-meta"></span>
    </div>
    <div class="component-overlay-controls__row" data-ref="stamp-preset-row">
      <button type="button" class="component-stage__overlay-btn" data-action="stamp-preset" data-size="32">32px</button>
      <button type="button" class="component-stage__overlay-btn" data-action="stamp-preset" data-size="64">64px</button>
      <button type="button" class="component-stage__overlay-btn" data-action="stamp-preset" data-size="128">128px</button>
      <button type="button" class="component-stage__overlay-btn" data-action="stamp-preset" data-size="256">256px</button>
    </div>
    <div class="component-overlay-controls__row">
      <button type="button" class="component-stage__overlay-btn" data-ref="btn-stamp-dither">
        <span class="component-icon">grid_view</span>
        <span data-ref="stamp-dither-label">${escapeHtml(i18n.t('stamp.dither_off'))}</span>
      </button>
      <button type="button" class="component-stage__overlay-btn" data-ref="btn-stamp-buy-coins" style="display: none;">
        <span class="component-icon">diamond</span>
        <span>${escapeHtml(i18n.t('stamp.buy_coins_btn'))}</span>
      </button>
    </div>
    <div class="component-overlay-controls__grid">
      <div class="component-overlay-controls__cell">
        <span class="component-overlay-controls__label">${escapeHtml(i18n.t('stamp.field_x'))}</span>
        <input type="number" class="component-input component-input--xs" data-ref="stamp-input-x" />
      </div>
      <div class="component-overlay-controls__cell">
        <span class="component-overlay-controls__label">${escapeHtml(i18n.t('stamp.field_y'))}</span>
        <input type="number" class="component-input component-input--xs" data-ref="stamp-input-y" />
      </div>
      <div class="component-overlay-controls__cell">
        <span class="component-overlay-controls__label">${escapeHtml(i18n.t('stamp.field_width'))}</span>
        <input type="number" class="component-input component-input--xs" min="${STAMP_MIN_DIMENSION}" max="${STAMP_MAX_DIMENSION}" data-ref="stamp-input-w" />
      </div>
      <div class="component-overlay-controls__cell">
        <span class="component-overlay-controls__label">${escapeHtml(i18n.t('stamp.field_height'))}</span>
        <input type="number" class="component-input component-input--xs" min="${STAMP_MIN_DIMENSION}" max="${STAMP_MAX_DIMENSION}" data-ref="stamp-input-h" />
      </div>
    </div>
    <div class="component-overlay-controls__meta" data-ref="stamp-warning" style="display: none; color: #ef4444;"></div>
    <div class="component-overlay-controls__row">
      <button type="button" class="component-stage__overlay-btn component-stage__overlay-btn--danger" data-ref="btn-stamp-cancel">
        <span class="component-icon">close</span>
        <span>${escapeHtml(i18n.t('common.cancel'))}</span>
      </button>
      <button type="button" class="component-stage__overlay-btn is-active" data-ref="btn-stamp-confirm">
        <span class="component-icon">check</span>
        <span data-ref="stamp-confirm-label"></span>
      </button>
    </div>
  `;
  renderIcons(stampPanelEl);
  stage.appendChild(stampPanelEl);

  const stampSizeMetaEl = stampPanelEl.querySelector<HTMLElement>('[data-ref="stamp-size-meta"]')!;
  const stampPixelsMetaEl = stampPanelEl.querySelector<HTMLElement>('[data-ref="stamp-pixels-meta"]')!;
  const stampCostMetaEl = stampPanelEl.querySelector<HTMLElement>('[data-ref="stamp-cost-meta"]')!;
  const stampDitherBtn = stampPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-stamp-dither"]')!;
  const stampDitherLabelEl = stampPanelEl.querySelector<HTMLElement>('[data-ref="stamp-dither-label"]')!;
  const stampBuyCoinsBtn = stampPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-stamp-buy-coins"]')!;
  const stampInputX = stampPanelEl.querySelector<HTMLInputElement>('[data-ref="stamp-input-x"]')!;
  const stampInputY = stampPanelEl.querySelector<HTMLInputElement>('[data-ref="stamp-input-y"]')!;
  const stampInputW = stampPanelEl.querySelector<HTMLInputElement>('[data-ref="stamp-input-w"]')!;
  const stampInputH = stampPanelEl.querySelector<HTMLInputElement>('[data-ref="stamp-input-h"]')!;
  const stampWarningEl = stampPanelEl.querySelector<HTMLElement>('[data-ref="stamp-warning"]')!;
  const stampCancelBtn = stampPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-stamp-cancel"]')!;
  const stampConfirmBtn = stampPanelEl.querySelector<HTMLButtonElement>('[data-ref="btn-stamp-confirm"]')!;
  const stampConfirmLabelEl = stampPanelEl.querySelector<HTMLElement>('[data-ref="stamp-confirm-label"]')!;

  function renderCoinsHud(): void {
    if (!currentUser) {
      coinsPill.style.display = 'none';
      return;
    }
    const formatted = Number(coinsBalance || 0).toLocaleString();
    coinsText.textContent = formatted;
    coinsPill.setAttribute('data-tooltip', i18n.t('store.coins_pill_tooltip', { count: formatted }));
    coinsPill.setAttribute('aria-label', i18n.t('store.coins_pill_tooltip', { count: formatted }));
    coinsPill.style.display = '';
  }

  async function refreshCoinsBalance(): Promise<void> {
    if (!currentUser) {
      coinsBalance = 0;
      renderCoinsHud();
      return;
    }
    coinsBalance = Number(currentUser.coins_balance ?? coinsBalance ?? 0);
    renderCoinsHud();
    try {
      const res = await getCoinsBalance();
      if (res && res.ok) {
        coinsBalance = Number(res.coinsBalance ?? res.coins_balance ?? coinsBalance);
        renderCoinsHud();
      }
    } catch {}
  }

  function renderBoltCooldownIcon(): void {
    if (cooldownLabelEl.getAttribute('data-state') === 'bolt') {
      return;
    }
    cooldownLabelEl.setAttribute('data-state', 'bolt');
    cooldownLabelEl.textContent = '';
    cooldownLabelEl.appendChild(createSvgIcon('bolt', 'component-stage__cooldown-icon'));
  }

  function hasColorTools(): boolean {
    return Boolean(currentUser && unlockedItems.has(COLOR_TOOLS_PACK_ID));
  }

  function getActiveHexColor(): string {
    if (selectedCustomHex) {
      return selectedCustomHex;
    }
    if (!board) {
      return '#09090B';
    }
    const found = board.palette.find((p) => p.colorIndex === selectedColorIndex) || board.palette[0];
    return found ? found.hexColor : '#09090B';
  }

  function pushRecentCustomColor(hex: string): void {
    const norm = normalizeHexColor(hex);
    if (!norm) {
      return;
    }
    const existingIdx = recentCustomColors.indexOf(norm);
    if (existingIdx !== -1) {
      recentCustomColors.splice(existingIdx, 1);
    }
    recentCustomColors.unshift(norm);
    if (recentCustomColors.length > MAX_RECENT_CUSTOM_COLORS) {
      recentCustomColors.length = MAX_RECENT_CUSTOM_COLORS;
    }
    if (isColorPickerOpen) {
      renderRecentCustomColors();
    }
  }

  function syncPickerHsvFromHex(hex: string): void {
    const [r, g, b] = hexToRgb(hex);
    const hsv = rgbToHsv(r, g, b);
    pickerHue = hsv.h;
    pickerSat = hsv.s;
    pickerVal = hsv.v;
    if (isColorPickerOpen) {
      syncColorPickerUi(true);
    }
  }

  function syncColorPickerUi(syncInput: boolean): void {
    const hueRgb = hsvToRgb(pickerHue, 1, 1);
    pickerSvEl.style.backgroundColor = rgbToHex(hueRgb[0], hueRgb[1], hueRgb[2]);
    pickerSvThumb.style.left = `${clamp(pickerSat * 100, 0, 100)}%`;
    pickerSvThumb.style.top = `${clamp((1 - pickerVal) * 100, 0, 100)}%`;
    const currentHex = hsvToHex(pickerHue, pickerSat, pickerVal);
    pickerSvThumb.style.backgroundColor = currentHex;
    pickerHueThumb.style.left = `${clamp((pickerHue / 360) * 100, 0, 100)}%`;
    pickerHueThumb.style.backgroundColor = rgbToHex(hueRgb[0], hueRgb[1], hueRgb[2]);
    pickerPreviewEl.style.backgroundColor = currentHex;
    if (syncInput || document.activeElement !== pickerHexInput) {
      pickerHexInput.value = currentHex;
    }
  }

  function renderRecentCustomColors(): void {
    pickerRecentsListEl.innerHTML = '';
    if (recentCustomColors.length === 0) {
      pickerRecentsWrapEl.classList.add('is-hidden');
      return;
    }
    pickerRecentsWrapEl.classList.remove('is-hidden');
    for (const hex of recentCustomColors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'component-stage__picker-recent-swatch';
      btn.style.backgroundColor = hex;
      btn.setAttribute('data-tooltip', hex);
      btn.setAttribute('data-tooltip-placement', 'top');
      btn.setAttribute('aria-label', hex);
      btn.addEventListener('click', () => {
        syncPickerHsvFromHex(hex);
        syncColorPickerUi(true);
      });
      pickerRecentsListEl.appendChild(btn);
    }
  }

  function applyColorPickerSelection(hex: string): void {
    const normalized = normalizeHexColor(hex);
    if (!normalized || !hasColorTools()) {
      return;
    }
    const unlockedMatch = getUnlockedPalette().find(
      (entry) => entry.hexColor.toUpperCase() === normalized
    );
    if (unlockedMatch) {
      selectedColorIndex = unlockedMatch.colorIndex;
      selectedCustomHex = null;
    } else {
      selectedColorIndex = CUSTOM_COLOR_INDEX;
      selectedCustomHex = normalized;
      pushRecentCustomColor(normalized);
    }
    syncPickerHsvFromHex(normalized);
    rebuildPalette();
    setColorPickerOpen(false);
  }

  function getGadgetCooldownRemaining(gid: string): number {
    const until = Number(gadgetCooldownUntilMs[gid] || 0);
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  }

  function setGadgetCooldown(gid: string, seconds: number): void {
    if (seconds > 0) {
      gadgetCooldownUntilMs[gid] = Date.now() + seconds * 1000;
    } else {
      delete gadgetCooldownUntilMs[gid];
    }
  }

  function syncGadgetTargetingVisuals(): void {
    const active = armedGadgetId !== null && Boolean(currentUser) && !isPlacingHqFor;
    stage.classList.toggle('is-targeting', active);
    if (!active || !armedGadgetId) {
      armedGadgetPill.style.display = 'none';
      return;
    }
    const gName = i18n.t(`shop.gadget_${armedGadgetId}_name`);
    armedGadgetText.textContent =
      armedGadgetId === 'orbital_laser'
        ? i18n.t('gadgets.armed_laser_hint', { name: gName })
        : i18n.t('gadgets.armed_badge', { name: gName });
    armedGadgetPill.style.display = '';
  }

  function disarmGadget(): void {
    if (armedGadgetId === null) {
      return;
    }
    armedGadgetId = null;
    syncGadgetTargetingVisuals();
    scheduleRender();
  }

  function renderGadgetsBar(): void {
    if (!isGadgetsBarOpen) {
      gadgetsBarEl.classList.add('is-hidden');
      gadgetsBarEl.innerHTML = '';
      return;
    }
    gadgetsBarEl.classList.remove('is-hidden');
    const itemsHtml = GADGET_IDS.map((gid) => {
      const qty = Number(userGadgets[gid] || 0);
      const cd = getGadgetCooldownRemaining(gid);
      const isArmed = armedGadgetId === gid;
      const iconName = GADGET_ICON_MAP[gid];
      const name = i18n.t(`shop.gadget_${gid}_name`);
      return `
        <button
          type="button"
          class="component-stage__gadget-btn ${isArmed ? 'is-active' : ''} ${qty <= 0 ? 'is-empty' : ''}"
          data-action="select-gadget"
          data-gadget-id="${gid}"
          data-tooltip="${escapeHtml(qty > 0 ? i18n.t(`shop.gadget_${gid}_desc`) : i18n.t('gadgets.empty_buy_hint'))}"
          data-tooltip-placement="top"
        >
          <svg class="component-stage__gadget-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="/icons.svg#${iconName}" xlink:href="/icons.svg#${iconName}"></use></svg>
          <span>${escapeHtml(name)}</span>
          <span class="component-stage__gadget-qty">×${qty}</span>
          ${cd > 0 ? `<span class="component-stage__gadget-cd">${escapeHtml(i18n.t('gadgets.cooldown_short', { seconds: String(cd) }))}</span>` : ''}
        </button>
      `;
    }).join('');

    gadgetsBarEl.innerHTML = `
      <div class="component-stage__gadgets-head">
        <span class="component-stage__gadgets-title">${escapeHtml(i18n.t('gadgets.bar_title'))}</span>
        <span class="component-stage__gadgets-hint">${escapeHtml(i18n.t('gadgets.empty_buy_hint'))}</span>
      </div>
      <div class="component-stage__gadgets-row">${itemsHtml}</div>
    `;

    gadgetsBarEl.querySelectorAll<HTMLButtonElement>('[data-action="select-gadget"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gid = btn.getAttribute('data-gadget-id') as GadgetId | null;
        if (!gid) return;
        const qty = Number(userGadgets[gid] || 0);
        if (qty <= 0) {
          setGadgetsBarOpen(false);
          openUnifiedShop('content');
          return;
        }
        const cd = getGadgetCooldownRemaining(gid);
        if (cd > 0) {
          toast.warning(`${i18n.t(`shop.gadget_${gid}_name`)} · ${i18n.t('gadgets.cooldown_short', { seconds: String(cd) })}`);
          return;
        }
        if (armedGadgetId === gid) {
          disarmGadget();
          setGadgetsBarOpen(false);
          return;
        }
        if (isEyedropperActive) {
          setEyedropperActive(false);
        }
        armedGadgetId = gid;
        setGadgetsBarOpen(false);
        syncGadgetTargetingVisuals();
        scheduleRender();
      });
    });
  }

  function setGadgetsBarOpen(open: boolean): void {
    if (open && !currentUser) {
      return;
    }
    if (open) {
      if (isPaletteOpen) setPaletteOpen(false);
      if (isColorPickerOpen) setColorPickerOpen(false);
      if (isPixelInfoOpen) setPixelInfoOpen(false);
    }
    isGadgetsBarOpen = open;
    gadgetsBtn.classList.toggle('is-active', open);
    gadgetsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    renderGadgetsBar();
  }

  function setEyedropperActive(active: boolean): void {
    if (active && (!hasColorTools() || !board || isPlacingHqFor || !currentUser)) {
      return;
    }
    isEyedropperActive = active;
    stage.classList.toggle('is-eyedropper', active);
    eyedropperPill.style.display = active ? '' : 'none';
    if (active) {
      disarmGadget();
      setPaletteOpen(false);
      setColorPickerOpen(false);
      setGadgetsBarOpen(false);
      const previewHex = hoveredPixel ? sampleCanvasPixelHex(hoveredPixel.x, hoveredPixel.y) : getActiveHexColor();
      eyedropperHoverDot.style.backgroundColor = previewHex;
      eyedropperHoverHex.textContent = previewHex;
    }
    paletteBarEl.querySelector<HTMLElement>('[data-ref="btn-eyedropper"]')?.classList.toggle('is-active', active);
    syncMultiSelectVisuals();
  }

  function setColorPickerOpen(open: boolean): void {
    if (open && !hasColorTools()) {
      return;
    }
    if (open) {
      if (isPaletteOpen) {
        setPaletteOpen(false);
      }
      if (isPixelInfoOpen) {
        setPixelInfoOpen(false);
      }
      if (isGadgetsBarOpen) {
        setGadgetsBarOpen(false);
      }
      if (isEyedropperActive) {
        setEyedropperActive(false);
      }
      syncPickerHsvFromHex(getActiveHexColor());
      isColorPickerOpen = true;
      colorPickerBarEl.classList.remove('is-hidden');
      syncColorPickerUi(true);
      renderRecentCustomColors();
      colorTriggerBtn.classList.add('is-active');
      colorTriggerBtn.setAttribute('aria-expanded', 'true');
      return;
    }
    isColorPickerOpen = false;
    colorPickerBarEl.classList.add('is-hidden');
    colorTriggerBtn.classList.toggle('is-active', isPaletteOpen);
    colorTriggerBtn.setAttribute('aria-expanded', isPaletteOpen ? 'true' : 'false');
  }

  function updateColorTriggerDot(): void {
    if (!board) {
      return;
    }
    colorDotEl.style.backgroundColor = getActiveHexColor();
  }

  function setPaletteOpen(open: boolean): void {
    if (open && isPixelInfoOpen) {
      setPixelInfoOpen(false);
    }
    if (open && isColorPickerOpen) {
      setColorPickerOpen(false);
    }
    if (open && isGadgetsBarOpen) {
      setGadgetsBarOpen(false);
    }
    isPaletteOpen = open;
    paletteBarEl.classList.toggle('is-hidden', !open);
    colorTriggerBtn.classList.toggle('is-active', open || isColorPickerOpen);
    colorTriggerBtn.setAttribute('aria-expanded', open || isColorPickerOpen ? 'true' : 'false');
  }

  let isPixelInfoOpen = false;
  let pixelInfoKey = '';
  let pixelInfoLoading = false;
  let pixelInfoError = false;
  let pixelInfoPainted = false;
  let pixelInfoData: PixelInfoApiResponse['pixel'] = null;
  let pixelInfoRequestSeq = 0;
  let cachedPaintedTargetKey = '';
  let cachedPaintedResult = false;

  function sampleCanvasPixelHex(x: number, y: number): string {
    if (!board) {
      return '#FFFFFF';
    }
    const override = liveOverrides.get(pixelKey(x, y));
    if (override) {
      return normalizeHexColor(override.hexColor) || '#FFFFFF';
    }
    const cx = Math.floor(x / chunkSize);
    const cy = Math.floor(y / chunkSize);
    const entry = chunkCanvases.get(chunkKey(cx, cy));
    if (!entry) {
      return '#FFFFFF';
    }
    const lx = x - cx * chunkSize;
    const ly = y - cy * chunkSize;
    const sample = entry.ctx.getImageData(lx, ly, 1, 1).data;
    if (sample[3] === 0) {
      return '#FFFFFF';
    }
    return rgbToHex(sample[0], sample[1], sample[2]);
  }

  function isPixelPainted(x: number, y: number): boolean {
    if (!board) return false;
    const key = pixelKey(x, y);
    if (liveOverrides.has(key)) {
      return true;
    }
    const cx = Math.floor(x / chunkSize);
    const cy = Math.floor(y / chunkSize);
    const entry = chunkCanvases.get(chunkKey(cx, cy));
    if (!entry) {
      return false;
    }
    const lx = x - cx * chunkSize;
    const ly = y - cy * chunkSize;
    const sample = entry.ctx.getImageData(lx, ly, 1, 1).data;
    return sample[3] > 0;
  }

  function getSinglePaintedSelection(): HoveredPixel | null {
    if (selectedPixels.size !== 1) {
      return null;
    }
    const first = selectedPixels.values().next().value as HoveredPixel | undefined;
    if (!first) {
      return null;
    }
    const key = pixelKey(first.x, first.y);
    if (cachedPaintedTargetKey !== key) {
      cachedPaintedTargetKey = key;
      cachedPaintedResult = isPixelPainted(first.x, first.y);
    }
    return cachedPaintedResult ? first : null;
  }

  function formatPixelUpdatedTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return date.toLocaleString(i18n.getLanguage(), {
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      month: 'short',
    });
  }

  function renderPixelInfoBar(): void {
    if (!isPixelInfoOpen) {
      pixelInfoBarEl.classList.add('is-hidden');
      pixelInfoBarEl.innerHTML = '';
      return;
    }

    pixelInfoBarEl.classList.remove('is-hidden');

    if (pixelInfoLoading) {
      pixelInfoBarEl.innerHTML = `<div class="component-stage__info-status">${escapeHtml(i18n.t('common.loading'))}</div>`;
      return;
    }

    if (pixelInfoError) {
      pixelInfoBarEl.innerHTML = `<div class="component-stage__info-status">${escapeHtml(i18n.t('canvas.pixel_info_error'))}</div>`;
      return;
    }

    if (!pixelInfoPainted || !pixelInfoData) {
      pixelInfoBarEl.innerHTML = `<div class="component-stage__info-status">${escapeHtml(i18n.t('canvas.pixel_info_unpainted'))}</div>`;
      return;
    }

    const authorName = pixelInfoData.author?.username || i18n.t('canvas.pixel_info_unknown_author');

    const allianceHtml = pixelInfoData.alliance
      ? `<button
           type="button"
           class="component-stage__info-alliance"
           data-action="pixel-info-open-alliance"
           data-alliance-uuid="${escapeHtml(pixelInfoData.alliance.uuid)}"
         >
           <span class="component-icon">groups</span>
           <span>${escapeHtml(pixelInfoData.alliance.name)}</span>
         </button>`
      : `<span class="component-stage__info-alliance component-stage__info-alliance--none">
           <span class="component-icon">groups</span>
           <span>${escapeHtml(i18n.t('canvas.pixel_info_no_alliance'))}</span>
         </span>`;

    const colorLabel = pixelInfoData.colorName || pixelInfoData.hexColor;
    const formattedDate = formatPixelUpdatedTime(pixelInfoData.updatedAt);

    pixelInfoBarEl.innerHTML = `
      <div class="component-stage__info-top">
        <div class="component-stage__info-author">
          <span class="component-stage__info-name">${escapeHtml(authorName)}</span>
        </div>
        ${allianceHtml}
      </div>
      <div class="component-stage__info-meta">
        <span class="component-stage__info-chip">
          <span class="component-stage__info-swatch" style="background-color: ${escapeHtml(pixelInfoData.hexColor)};"></span>
          <span>${escapeHtml(colorLabel)}</span>
        </span>
        <span class="component-stage__info-chip component-stage__info-coords">
          ${pixelInfoData.x}, ${pixelInfoData.y}
        </span>
        ${formattedDate ? `<span class="component-stage__info-chip">${escapeHtml(formattedDate)}</span>` : ''}
      </div>
    `;

    renderIcons(pixelInfoBarEl);

    pixelInfoBarEl.querySelector<HTMLElement>('[data-action="pixel-info-open-alliance"]')?.addEventListener('click', () => {
      const uuid = pixelInfoData?.alliance?.uuid || '';
      if (!uuid) return;
      setPixelInfoOpen(false);
      openAlliancesView(uuid);
    });
  }

  async function fetchPixelInfo(target: HoveredPixel): Promise<void> {
    const reqKey = pixelKey(target.x, target.y);
    const seq = ++pixelInfoRequestSeq;
    pixelInfoKey = reqKey;
    pixelInfoLoading = true;
    pixelInfoError = false;
    renderPixelInfoBar();

    try {
      const res = await getApi<PixelInfoApiResponse>(`/api/canvas/pixel?x=${target.x}&y=${target.y}`);
      if (seq !== pixelInfoRequestSeq || !isPixelInfoOpen || pixelInfoKey !== reqKey) {
        return;
      }
      pixelInfoLoading = false;
      if (!res || !res.ok) {
        pixelInfoError = true;
      } else {
        pixelInfoPainted = Boolean(res.painted);
        pixelInfoData = res.pixel || null;
      }
      renderPixelInfoBar();
    } catch {
      if (seq !== pixelInfoRequestSeq || !isPixelInfoOpen || pixelInfoKey !== reqKey) {
        return;
      }
      pixelInfoLoading = false;
      pixelInfoError = true;
      renderPixelInfoBar();
    }
  }

  function setPixelInfoOpen(open: boolean): void {
    if (open && isPaletteOpen) {
      setPaletteOpen(false);
    }
    if (open && isColorPickerOpen) {
      setColorPickerOpen(false);
    }
    if (open && isGadgetsBarOpen) {
      setGadgetsBarOpen(false);
    }
    if (!open) {
      isPixelInfoOpen = false;
      pixelInfoKey = '';
      pixelInfoLoading = false;
      pixelInfoError = false;
      pixelInfoBtn.classList.remove('is-active');
      pixelInfoBtn.setAttribute('aria-expanded', 'false');
      renderPixelInfoBar();
      return;
    }

    const single = getSinglePaintedSelection();
    if (!single) {
      return;
    }
    isPixelInfoOpen = true;
    pixelInfoBtn.classList.add('is-active');
    pixelInfoBtn.setAttribute('aria-expanded', 'true');
    void fetchPixelInfo(single);
  }

  function advanceQuotaFromClock(): void {
    if (quota.available >= quota.maxBatch) {
      quotaNextRechargeMs = 0;
      return;
    }
    const elapsedMs = performance.now() - quotaSyncedAt;
    const intervalMs = Math.max(1000, quota.rechargeSeconds * 1000);
    if (quotaNextRechargeMs <= 0) {
      quotaNextRechargeMs = intervalMs;
    }
    if (elapsedMs < quotaNextRechargeMs) {
      return;
    }
    const extraAfterFirst = elapsedMs - quotaNextRechargeMs;
    const gained = 1 + Math.floor(extraAfterFirst / intervalMs);
    quota.available = Math.min(quota.maxBatch, quota.available + gained);
    quotaSyncedAt = performance.now();
    if (quota.available >= quota.maxBatch) {
      quota.nextRechargeSeconds = 0;
      quotaNextRechargeMs = 0;
    } else {
      const remMs = intervalMs - (extraAfterFirst % intervalMs);
      quotaNextRechargeMs = remMs;
      quota.nextRechargeSeconds = Math.ceil(remMs / 1000);
    }
  }

  function syncQuotaClock(nextQuota: WsQuotaInfo): void {
    quota = nextQuota;
    quotaSyncedAt = performance.now();
    quotaNextRechargeMs = Math.max(0, nextQuota.nextRechargeSeconds * 1000);
  }

  function updateCooldownRing(): void {
    advanceQuotaFromClock();
    if (quota.available >= quota.maxBatch) {
      progressCircle.style.strokeDashoffset = '0';
      renderBoltCooldownIcon();
      cooldownBtn.setAttribute('data-tooltip', i18n.t('canvas.cooldown_ready'));
      return;
    }
    const totalMs = Math.max(1000, quota.rechargeSeconds * 1000);
    const remainingMs = Math.max(0, quotaNextRechargeMs - (performance.now() - quotaSyncedAt));
    const ratio = clamp(1 - remainingMs / totalMs, 0, 1);
    const dashOffset = COOLDOWN_RING_CIRCUMFERENCE * (1 - ratio);
    progressCircle.style.strokeDashoffset = String(dashOffset);
    const remainingSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
    if (cooldownLabelEl.getAttribute('data-state') !== String(remainingSeconds)) {
      cooldownLabelEl.setAttribute('data-state', String(remainingSeconds));
      cooldownLabelEl.textContent = `${remainingSeconds}s`;
    }
    cooldownBtn.setAttribute('data-tooltip', i18n.t('canvas.quota_recharging', { seconds: String(remainingSeconds) }));
  }

  function isBoardWritable(): boolean {
    if (!board || board.isReadOnly || board.status !== 'active') {
      return false;
    }
    return true;
  }

  function updateHudAndToolbar(): void {
    if (!board) {
      return;
    }
    advanceQuotaFromClock();

    const writable = isBoardWritable();
    if (board.name) {
      nameText.textContent = board.name;
      namePill.style.display = '';
    } else {
      namePill.style.display = 'none';
    }
    readOnlyPill.style.display = writable ? 'none' : '';

    const isLoggedIn = Boolean(currentUser);
    hudRightRailEl.style.display = isLoggedIn ? '' : 'none';
    toolbarWrapEl.classList.remove('is-hidden');
    dockEl.classList.toggle('is-hidden', !isLoggedIn);
    guestDockEl.classList.toggle('is-hidden', isLoggedIn);
    if (!isLoggedIn && isPaletteOpen) {
      setPaletteOpen(false);
    }
    if (!isLoggedIn && isColorPickerOpen) {
      setColorPickerOpen(false);
    }
    if (!isLoggedIn && isEyedropperActive) {
      setEyedropperActive(false);
    }
    if (!isLoggedIn && isPixelInfoOpen) {
      setPixelInfoOpen(false);
    }
    if (!isLoggedIn && isGadgetsBarOpen) {
      setGadgetsBarOpen(false);
    }
    if (!isLoggedIn && armedGadgetId !== null) {
      disarmGadget();
    }

    const singlePainted = isLoggedIn ? getSinglePaintedSelection() : null;
    pixelInfoBtn.classList.toggle('is-hidden', !singlePainted);
    if (!singlePainted && isPixelInfoOpen) {
      setPixelInfoOpen(false);
    } else if (singlePainted && isPixelInfoOpen && pixelKey(singlePainted.x, singlePainted.y) !== pixelInfoKey) {
      void fetchPixelInfo(singlePainted);
    }

    const selectedCount = selectedPixels.size;
    if (selectedCount > 0) {
      actionBtn.textContent = i18n.t('canvas.place_btn', {
        available: String(quota.available),
        selected: String(selectedCount)
      });
      actionBtn.classList.add('is-ready');
      clearBtn.classList.remove('is-hidden');
    } else {
      actionBtn.textContent = i18n.t('canvas.select_btn', {
        available: String(quota.available),
        max: String(quota.maxBatch)
      });
      actionBtn.classList.remove('is-ready');
      clearBtn.classList.add('is-hidden');
    }

    actionBtn.disabled = isSubmitting || !writable || quota.isBlocked || (selectedCount > 0 && quota.available < selectedCount);

    updateColorTriggerDot();
    updateCooldownRing();
    updateAllianceHud();
    syncMultiSelectVisuals();
  }

  function clampHqOrigin(rawX: number, rawY: number): { hqX: number; hqY: number } {
    const hqX = clamp(Math.floor(rawX), -MAX_COORD, MAX_COORD - HQ_SIZE);
    const hqY = clamp(Math.floor(rawY), -MAX_COORD, MAX_COORD - HQ_SIZE);
    return { hqX, hqY };
  }

  function doesHqOverlap(hqX: number, hqY: number, selfUuid: string): boolean {
    return canvasHqs.some(
      (h) =>
        h.allianceUuid !== selfUuid &&
        rectsOverlap(hqX, hqY, HQ_SIZE, HQ_SIZE, h.hqX, h.hqY, h.hqWidth, h.hqHeight)
    );
  }

  function updateAllianceHud(): void {
    goHqBtn.style.display = myAlliance && myAlliance.hqPlaced ? '' : 'none';
    defineHqBtn.style.display =
      myAlliance && myAlliance.myRole === 'leader' && !myAlliance.hqPlaced ? '' : 'none';

    if (!isPlacingHqFor) {
      hqBannerEl.style.display = 'none';
      hqBannerEl.classList.remove('is-danger');
      return;
    }

    hqBannerEl.style.display = '';
    if (!hoveredPixel) {
      hqBannerEl.classList.remove('is-danger');
      hqBannerTextEl.textContent = `${i18n.t('alliances.hq_banner_title')} · ${i18n.t('alliances.hq_banner_hint')}`;
      return;
    }

    const { hqX, hqY } = clampHqOrigin(hoveredPixel.x, hoveredPixel.y);
    const overlaps = doesHqOverlap(hqX, hqY, isPlacingHqFor.uuid);
    hqBannerEl.classList.toggle('is-danger', overlaps);
    const coordsStr = i18n.t('alliances.hq_banner_coords', {
      x: hqX,
      x2: hqX + HQ_SIZE - 1,
      y: hqY,
      y2: hqY + HQ_SIZE - 1,
    });
    hqBannerTextEl.textContent = overlaps
      ? `${coordsStr} · ${i18n.t('alliances.hq_banner_overlap')}`
      : `${i18n.t('alliances.hq_banner_title')} · ${coordsStr}`;
  }

  async function refreshAllianceState(): Promise<void> {
    try {
      const hqsPromise = listCanvasHqs();
      const myPromise = currentUser ? getMyAlliance() : Promise.resolve(null);
      const [hqsRes, myRes] = await Promise.all([hqsPromise, myPromise]);
      if (hqsRes && hqsRes.ok) {
        canvasHqs = hqsRes.hqs || [];
      }
      if (myRes && myRes.ok) {
        myAlliance = myRes.alliance;
        if (isPlacingHqFor && (!myAlliance || myAlliance.hqPlaced || myAlliance.myRole !== 'leader')) {
          isPlacingHqFor = null;
        }
      } else if (!currentUser) {
        myAlliance = null;
        isPlacingHqFor = null;
      }
      updateAllianceHud();
      chatDrawer?.refreshAlliance();
      scheduleRender();
    } catch {}
  }

  function teleportToHq(alliance: { hqHeight: number; hqPlaced: boolean; hqWidth: number; hqX: number | null; hqY: number | null; name: string }): void {
    if (!alliance.hqPlaced || alliance.hqX === null || alliance.hqY === null || viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }
    const centerX = alliance.hqX + alliance.hqWidth / 2;
    const centerY = alliance.hqY + alliance.hqHeight / 2;
    zoom = clamp(Math.min(zoom, 4), minZoom, maxZoom);
    panX = Math.round(viewportWidth / 2 - centerX * zoom);
    panY = Math.round(viewportHeight / 2 - centerY * zoom);
    clampPan();
    scheduleVisibleChunksFetch();
    scheduleRender();
    toast.info(i18n.t('alliances.teleported_hq', { name: alliance.name }));
  }

  function teleportToCoords(x: number, y: number): void {
    if (viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }
    const targetX = Math.round(x);
    const targetY = Math.round(y);
    zoom = clamp(Math.max(zoom, 6), minZoom, maxZoom);
    panX = Math.round(viewportWidth / 2 - targetX * zoom);
    panY = Math.round(viewportHeight / 2 - targetY * zoom);
    clampPan();
    scheduleVisibleChunksFetch();
    scheduleRender();
    toast.info(i18n.t('chat.coords_teleported', { x: targetX, y: targetY }));
  }

  async function startHqPlacementMode(alliance: AllianceSummary): Promise<void> {
    if (!currentUser || alliance.myRole !== 'leader' || alliance.hqPlaced) {
      return;
    }
    setPaletteOpen(false);
    isPlacingHqFor = alliance;
    await refreshAllianceState();
    updateAllianceHud();
    scheduleRender();
  }

  function syncOverlayImageLoader(imageUrl: string | null): void {
    if (!imageUrl) {
      overlayImageSrc = '';
      overlayImageEl = null;
      return;
    }
    if (overlayImageSrc === imageUrl) {
      return;
    }
    overlayImageSrc = imageUrl;
    const img = new Image();
    img.onload = () => {
      if (overlayImageSrc === imageUrl) {
        overlayImageEl = img;
        scheduleRender();
      }
    };
    img.onerror = () => {
      if (overlayImageSrc === imageUrl) {
        overlayImageEl = null;
      }
    };
    img.src = imageUrl;
  }

  function getEffectiveOverlayOpacity(): number {
    if (!activeOverlayRoom) return 0.75;
    if (!activeOverlayIsHost && viewerLocalOpacity !== null) {
      return clamp(viewerLocalOpacity, 0.05, 1);
    }
    return clamp(activeOverlayRoom.opacity, 0.05, 1);
  }

  function syncOverlayPanel(): void {
    if (stampState || !activeOverlayRoom) {
      overlayPanelEl.style.display = 'none';
      return;
    }
    const r = activeOverlayRoom;
    overlayPanelEl.style.display = '';
    panelDotEl.classList.toggle('is-warning', !r.hostConnected);
    panelTitleEl.textContent = r.title;
    panelMembersEl.textContent = i18n.t('overlays.members_ratio', {
      count: r.memberCount,
      max: r.maxMembers,
    });
    if (!r.hostConnected) {
      panelStatusEl.style.display = '';
      panelStatusEl.textContent = i18n.t('overlays.host_disconnected_badge');
    } else {
      panelStatusEl.style.display = 'none';
    }

    panelVisLabel.textContent = overlayHiddenLocally
      ? i18n.t('overlays.show_btn')
      : i18n.t('overlays.hide_btn');
    panelVisBtn.classList.toggle('is-active', overlayHiddenLocally);
    panelExitLabel.textContent = activeOverlayIsHost
      ? i18n.t('overlays.close_room_btn')
      : i18n.t('overlays.leave_room_btn');

    const pct = Math.round(getEffectiveOverlayOpacity() * 100);
    panelOpacityLabel.textContent = activeOverlayIsHost
      ? i18n.t('overlays.opacity_label', { percent: pct })
      : i18n.t('overlays.local_opacity_label', { percent: pct });
    if (document.activeElement !== panelOpacityRange) {
      panelOpacityRange.value = String(pct);
    }

    panelHostControls.style.display = activeOverlayIsHost ? '' : 'none';
    if (activeOverlayIsHost) {
      panelLockBtn.classList.toggle('is-active', r.locked);
      panelLockLabel.textContent = r.locked
        ? i18n.t('overlays.unlock_btn')
        : i18n.t('overlays.lock_btn');
      panelPixelatedBtn.classList.toggle('is-active', r.pixelated);
      if (document.activeElement !== panelInputX) panelInputX.value = String(r.x);
      if (document.activeElement !== panelInputY) panelInputY.value = String(r.y);
      if (document.activeElement !== panelInputW) panelInputW.value = String(r.width);
      if (document.activeElement !== panelInputH) panelInputH.value = String(r.height);
    }
  }

  function clearActiveOverlay(): void {
    activeOverlayRoom = null;
    activeOverlayIsHost = false;
    overlayHiddenLocally = false;
    viewerLocalOpacity = null;
    overlayDragMode = null;
    if (overlaySyncTimer) {
      window.clearTimeout(overlaySyncTimer);
      overlaySyncTimer = 0;
    }
    syncOverlayImageLoader(null);
    syncOverlayPanel();
    updateAllianceHud();
    scheduleRender();
  }

  function centerOnOverlay(room: WsOverlayRoom): void {
    if (viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }
    const centerX = room.x + room.width / 2;
    const centerY = room.y + room.height / 2;
    const fitZoom = clamp(
      Math.min((viewportWidth * 0.65) / room.width, (viewportHeight * 0.65) / room.height),
      minZoom,
      8
    );
    zoom = fitZoom;
    panX = Math.round(viewportWidth / 2 - centerX * zoom);
    panY = Math.round(viewportHeight / 2 - centerY * zoom);
    clampPan();
    scheduleVisibleChunksFetch();
    scheduleRender();
  }

  function flushOverlayTransformToWs(): void {
    if (!wsClient || !activeOverlayRoom || !activeOverlayIsHost) {
      return;
    }
    wsClient.updateOverlayRoom({
      height: activeOverlayRoom.height,
      roomId: activeOverlayRoom.roomId,
      width: activeOverlayRoom.width,
      x: activeOverlayRoom.x,
      y: activeOverlayRoom.y,
    });
  }

  function scheduleOverlaySync(): void {
    if (overlaySyncTimer) {
      return;
    }
    overlaySyncTimer = window.setTimeout(() => {
      overlaySyncTimer = 0;
      flushOverlayTransformToWs();
    }, 50);
  }

  function computeBoxHit(
    boxX: number,
    boxY: number,
    boxW: number,
    boxH: number,
    clientX: number,
    clientY: number
  ): InteractiveBoxDragMode | null {
    const rect = canvasEl.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const originX = Math.round(panX);
    const originY = Math.round(panY);
    const rx = originX + boxX * zoom;
    const ry = originY + boxY * zoom;
    const rw = boxW * zoom;
    const rh = boxH * zoom;

    const corners: Array<{ mode: 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number }> = [
      { mode: 'se', x: rx + rw, y: ry + rh },
      { mode: 'sw', x: rx, y: ry + rh },
      { mode: 'ne', x: rx + rw, y: ry },
      { mode: 'nw', x: rx, y: ry },
    ];
    for (const c of corners) {
      if (Math.hypot(localX - c.x, localY - c.y) <= OVERLAY_HANDLE_RADIUS) {
        return c.mode;
      }
    }
    if (localX >= rx && localX <= rx + rw && localY >= ry && localY <= ry + rh) {
      return 'move';
    }
    return null;
  }

  function computeResizedBox(
    mode: InteractiveBoxDragMode,
    orig: { height: number; width: number; x: number; y: number },
    dpx: number,
    dpy: number,
    minDim: number,
    maxDim: number,
    naturalAspect: number,
    lockAspect: boolean
  ): { height: number; width: number; x: number; y: number } {
    if (mode === 'move') {
      return {
        height: orig.height,
        width: orig.width,
        x: clamp(Math.round(orig.x + dpx), -MAX_COORD, MAX_COORD),
        y: clamp(Math.round(orig.y + dpy), -MAX_COORD, MAX_COORD),
      };
    }

    let nextX = orig.x;
    let nextY = orig.y;
    let nextW = orig.width;
    let nextH = orig.height;

    if (mode === 'se') {
      nextW = clamp(Math.round(orig.width + dpx), minDim, maxDim);
      nextH = clamp(Math.round(orig.height + dpy), minDim, maxDim);
    } else if (mode === 'sw') {
      nextW = clamp(Math.round(orig.width - dpx), minDim, maxDim);
      nextH = clamp(Math.round(orig.height + dpy), minDim, maxDim);
      nextX = orig.x + (orig.width - nextW);
    } else if (mode === 'ne') {
      nextW = clamp(Math.round(orig.width + dpx), minDim, maxDim);
      nextH = clamp(Math.round(orig.height - dpy), minDim, maxDim);
      nextY = orig.y + (orig.height - nextH);
    } else if (mode === 'nw') {
      nextW = clamp(Math.round(orig.width - dpx), minDim, maxDim);
      nextH = clamp(Math.round(orig.height - dpy), minDim, maxDim);
      nextX = orig.x + (orig.width - nextW);
      nextY = orig.y + (orig.height - nextH);
    }

    if (lockAspect && naturalAspect > 0) {
      const lockedH = clamp(Math.round(nextW / naturalAspect), minDim, maxDim);
      const lockedW = clamp(Math.round(lockedH * naturalAspect), minDim, maxDim);
      nextW = lockedW;
      nextH = lockedH;
      if (mode === 'nw' || mode === 'ne') {
        nextY = orig.y + (orig.height - nextH);
      }
      if (mode === 'nw' || mode === 'sw') {
        nextX = orig.x + (orig.width - nextW);
      }
    }

    return {
      height: nextH,
      width: nextW,
      x: clamp(Math.round(nextX), -MAX_COORD, MAX_COORD),
      y: clamp(Math.round(nextY), -MAX_COORD, MAX_COORD),
    };
  }

  function detectOverlayHit(clientX: number, clientY: number): InteractiveBoxDragMode | null {
    if (
      stampState ||
      !activeOverlayRoom ||
      !activeOverlayIsHost ||
      activeOverlayRoom.locked ||
      isPlacingHqFor ||
      overlayHiddenLocally
    ) {
      return null;
    }
    return computeBoxHit(
      activeOverlayRoom.x,
      activeOverlayRoom.y,
      activeOverlayRoom.width,
      activeOverlayRoom.height,
      clientX,
      clientY
    );
  }

  function doesStampOverlapEnemyHq(x: number, y: number, width: number, height: number): boolean {
    return canvasHqs.some(
      (h) =>
        h.allianceUuid !== myAlliance?.uuid &&
        rectsOverlap(x, y, width, height, h.hqX, h.hqY, h.hqWidth, h.hqHeight)
    );
  }

  function syncStampPanel(): void {
    if (!stampState) {
      stampPanelEl.style.display = 'none';
      return;
    }
    const s = stampState;
    stampPanelEl.style.display = '';
    stampSizeMetaEl.textContent = `${s.width}×${s.height}`;
    stampPixelsMetaEl.textContent = i18n.t('stamp.visible_pixels', {
      count: s.visiblePixels.toLocaleString(),
    });
    stampCostMetaEl.textContent = i18n.t('stamp.cost_coins', {
      cost: s.coinCost.toLocaleString(),
    });

    stampDitherBtn.classList.toggle('is-active', s.dither);
    stampDitherLabelEl.textContent = s.dither
      ? i18n.t('stamp.dither_on')
      : i18n.t('stamp.dither_off');

    if (document.activeElement !== stampInputX) stampInputX.value = String(s.x);
    if (document.activeElement !== stampInputY) stampInputY.value = String(s.y);
    if (document.activeElement !== stampInputW) stampInputW.value = String(s.width);
    if (document.activeElement !== stampInputH) stampInputH.value = String(s.height);

    const overlapsHq = doesStampOverlapEnemyHq(s.x, s.y, s.width, s.height);
    const cooldownRem = Math.max(0, Math.ceil((stampCooldownUntilMs - Date.now()) / 1000));
    const insufficientCoins = coinsBalance < s.coinCost;

    let warningText = '';
    if (overlapsHq) {
      warningText = i18n.t('stamp.hq_protected_warning');
    } else if (cooldownRem > 0) {
      warningText = i18n.t('stamp.cooldown_warning', { seconds: String(cooldownRem) });
    } else if (insufficientCoins) {
      warningText = i18n.t('stamp.insufficient_coins_warning', {
        cost: s.coinCost.toLocaleString(),
      });
    }

    if (warningText) {
      stampWarningEl.textContent = warningText;
      stampWarningEl.style.display = '';
    } else {
      stampWarningEl.style.display = 'none';
    }

    stampBuyCoinsBtn.style.display = insufficientCoins ? '' : 'none';

    stampConfirmLabelEl.textContent = s.isSubmitting
      ? i18n.t('stamp.submitting_btn')
      : i18n.t('stamp.confirm_btn', { cost: s.coinCost.toLocaleString() });

    stampConfirmBtn.disabled =
      s.isSubmitting ||
      s.visiblePixels <= 0 ||
      overlapsHq ||
      cooldownRem > 0 ||
      insufficientCoins;
  }

  function getUnlockedPalette() {
    if (!board) {
      return [];
    }
    return board.palette.filter((entry) => !entry.packId || unlockedItems.has(entry.packId));
  }

  function hasLockedColorPacks(): boolean {
    if (!board) {
      return false;
    }
    return board.palette.some((entry) => Boolean(entry.packId && !unlockedItems.has(entry.packId)));
  }

  function recomputeStampPreview(): void {
    if (!stampState || !board) {
      return;
    }
    const q = quantizeImageToPalette(
      stampState.img,
      stampState.width,
      stampState.height,
      getUnlockedPalette(),
      stampState.dither
    );
    stampState.indices = q.indices;
    stampState.previewCanvas = q.previewCanvas;
    stampState.visiblePixels = q.visiblePixels;
    stampState.coinCost = calculateStampCoinCost(q.visiblePixels);
    syncStampPanel();
    scheduleRender();
  }

  function exitStampMode(): void {
    stampState = null;
    stampDragMode = null;
    syncStampPanel();
    syncOverlayPanel();
    scheduleRender();
  }

  function enterStampMode(file: File, img: HTMLImageElement): void {
    if (!board) {
      return;
    }
    const natW = Math.max(1, img.naturalWidth || 32);
    const natH = Math.max(1, img.naturalHeight || 32);
    const scale = 32 / Math.max(natW, natH);
    const initW = clamp(Math.round(natW * scale), STAMP_MIN_DIMENSION, STAMP_MAX_DIMENSION);
    const initH = clamp(Math.round(natH * scale), STAMP_MIN_DIMENSION, STAMP_MAX_DIMENSION);
    const centerX = Math.round((viewportWidth / 2 - panX) / zoom - initW / 2);
    const centerY = Math.round((viewportHeight / 2 - panY) / zoom - initH / 2);

    stampState = {
      coinCost: 0,
      dither: true,
      file,
      height: initH,
      img,
      indices: new Uint8Array(initW * initH).fill(STAMP_TRANSPARENT_BYTE),
      isSubmitting: false,
      previewCanvas: document.createElement('canvas'),
      visiblePixels: 0,
      width: initW,
      x: clamp(centerX, -MAX_COORD, MAX_COORD - initW),
      y: clamp(centerY, -MAX_COORD, MAX_COORD - initH),
    };

    syncOverlayPanel();
    recomputeStampPreview();

    void getStampConfig().then((cfg) => {
      if (cfg && cfg.ok && cfg.retryAfterSeconds > 0) {
        stampCooldownUntilMs = Date.now() + cfg.retryAfterSeconds * 1000;
        syncStampPanel();
      }
    }).catch(() => {});
  }

  function detectStampHit(clientX: number, clientY: number): InteractiveBoxDragMode | null {
    if (!stampState || isPlacingHqFor) {
      return null;
    }
    return computeBoxHit(
      stampState.x,
      stampState.y,
      stampState.width,
      stampState.height,
      clientX,
      clientY
    );
  }

  function rebuildPalette(): void {
    paletteBarEl.innerHTML = '';
    if (!board) {
      return;
    }
    const availablePalette = getUnlockedPalette();
    if (selectedCustomHex && !hasColorTools()) {
      selectedCustomHex = null;
    }
    if (!selectedCustomHex && !availablePalette.some((c) => c.colorIndex === selectedColorIndex) && availablePalette.length > 0) {
      selectedColorIndex = availablePalette[0].colorIndex;
    }
    for (const entry of availablePalette) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'component-stage__swatch';
      if (!selectedCustomHex && entry.colorIndex === selectedColorIndex) {
        btn.classList.add('is-selected');
      }
      btn.style.backgroundColor = entry.hexColor;
      btn.setAttribute('data-tooltip', `${entry.name} (${entry.hexColor})`);
      btn.setAttribute('data-tooltip-placement', 'top');
      btn.setAttribute('aria-label', `${entry.name} (${entry.hexColor})`);
      btn.setAttribute('data-color-index', String(entry.colorIndex));
      btn.addEventListener('click', () => {
        selectedColorIndex = entry.colorIndex;
        selectedCustomHex = null;
        syncPickerHsvFromHex(entry.hexColor);
        for (const el of paletteBarEl.querySelectorAll('.component-stage__swatch')) {
          el.classList.toggle('is-selected', el === btn);
        }
        paletteBarEl.querySelector('[data-ref="btn-custom-color-picker"]')?.classList.remove('is-selected');
        updateColorTriggerDot();
        setPaletteOpen(false);
      });
      paletteBarEl.appendChild(btn);
    }
    if (hasColorTools()) {
      const divider = document.createElement('span');
      divider.className = 'component-stage__palette-divider';
      divider.setAttribute('aria-hidden', 'true');
      paletteBarEl.appendChild(divider);

      const eyedropperBtn = document.createElement('button');
      eyedropperBtn.type = 'button';
      eyedropperBtn.className = 'component-stage__tool-btn';
      if (isEyedropperActive) {
        eyedropperBtn.classList.add('is-active');
      }
      eyedropperBtn.setAttribute('data-ref', 'btn-eyedropper');
      eyedropperBtn.setAttribute('data-tooltip', i18n.t('canvas.eyedropper_btn'));
      eyedropperBtn.setAttribute('data-tooltip-placement', 'top');
      eyedropperBtn.setAttribute('aria-label', i18n.t('canvas.eyedropper_btn'));
      eyedropperBtn.appendChild(createSvgIcon('colorize', 'component-stage__tool-icon'));
      eyedropperBtn.addEventListener('click', () => {
        setPaletteOpen(false);
        setEyedropperActive(!isEyedropperActive);
      });
      paletteBarEl.appendChild(eyedropperBtn);

      const pickerBtn = document.createElement('button');
      pickerBtn.type = 'button';
      pickerBtn.className = 'component-stage__tool-btn component-stage__tool-btn--picker';
      if (selectedCustomHex !== null) {
        pickerBtn.classList.add('is-selected');
        pickerBtn.setAttribute('data-tooltip', `${i18n.t('canvas.color_picker_btn')} (${selectedCustomHex})`);
      } else {
        pickerBtn.setAttribute('data-tooltip', i18n.t('canvas.color_picker_btn'));
      }
      pickerBtn.setAttribute('data-ref', 'btn-custom-color-picker');
      pickerBtn.setAttribute('data-tooltip-placement', 'top');
      pickerBtn.setAttribute('aria-label', i18n.t('canvas.color_picker_btn'));
      pickerBtn.addEventListener('click', () => {
        setColorPickerOpen(true);
      });
      paletteBarEl.appendChild(pickerBtn);
    }
    if (currentUser && hasLockedColorPacks()) {
      const unlockBtn = document.createElement('button');
      unlockBtn.type = 'button';
      unlockBtn.className = 'component-stage__swatch-more';
      unlockBtn.setAttribute('data-ref', 'btn-unlock-more-colors');
      unlockBtn.setAttribute('data-tooltip', i18n.t('canvas.unlock_more_colors_btn'));
      unlockBtn.setAttribute('data-tooltip-placement', 'top');
      unlockBtn.setAttribute('aria-label', i18n.t('canvas.unlock_more_colors_btn'));
      unlockBtn.appendChild(createSvgIcon('add', 'component-stage__swatch-more-icon'));
      unlockBtn.addEventListener('click', () => {
        setPaletteOpen(false);
        openUnifiedShop('content');
      });
      paletteBarEl.appendChild(unlockBtn);
    }
    updateColorTriggerDot();
  }

  function chunkKey(cx: number, cy: number): string {
    return `${cx},${cy}`;
  }

  function getOrCreateChunkCanvas(
    cx: number,
    cy: number
  ): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
    const key = chunkKey(cx, cy);
    const existing = chunkCanvases.get(key);
    if (existing) {
      return existing;
    }
    const canvas = document.createElement('canvas');
    canvas.width = chunkSize;
    canvas.height = chunkSize;
    const chunkCtx = canvas.getContext('2d');
    if (!chunkCtx) {
      return null;
    }
    chunkCtx.clearRect(0, 0, chunkSize, chunkSize);
    const entry = { canvas, ctx: chunkCtx };
    chunkCanvases.set(key, entry);
    return entry;
  }

  function applyChunkData(
    cx: number,
    cy: number,
    width: number,
    height: number,
    revision: number,
    bytes: Uint8Array,
    customBytes?: Uint8Array
  ): void {
    if (!board) {
      return;
    }
    const entry = getOrCreateChunkCanvas(cx, cy);
    if (!entry) {
      return;
    }
    const imgData = entry.ctx.createImageData(width, height);
    const paletteRgb = new Map<number, [number, number, number]>();
    for (const p of board.palette) {
      paletteRgb.set(p.colorIndex, hexToRgbTuple(p.hexColor));
    }
    const customRgb = new Map<number, [number, number, number]>();
    if (customBytes && customBytes.length >= 5) {
      for (let i = 0; i + 4 < customBytes.length; i += 5) {
        const cellIdx = customBytes[i] | (customBytes[i + 1] << 8);
        customRgb.set(cellIdx, [customBytes[i + 2], customBytes[i + 3], customBytes[i + 4]]);
      }
    }
    const data = imgData.data;
    const startX = cx * chunkSize;
    const startY = cy * chunkSize;

    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < width; dx++) {
        const idx = dy * width + dx;
        const cIdx = bytes[idx];
        const gx = startX + dx;
        const gy = startY + dy;
        const override = liveOverrides.get(pixelKey(gx, gy));
        const out = idx * 4;
        if (override && override.revision >= revision) {
          const rgb = hexToRgbTuple(override.hexColor);
          data[out] = rgb[0];
          data[out + 1] = rgb[1];
          data[out + 2] = rgb[2];
          data[out + 3] = 255;
        } else if (cIdx === CUSTOM_COLOR_INDEX && customRgb.has(idx)) {
          const rgb = customRgb.get(idx)!;
          data[out] = rgb[0];
          data[out + 1] = rgb[1];
          data[out + 2] = rgb[2];
          data[out + 3] = 255;
        } else if (cIdx === 255 || !paletteRgb.has(cIdx)) {
          data[out] = 0;
          data[out + 1] = 0;
          data[out + 2] = 0;
          data[out + 3] = 0;
        } else {
          const rgb = paletteRgb.get(cIdx)!;
          data[out] = rgb[0];
          data[out + 1] = rgb[1];
          data[out + 2] = rgb[2];
          data[out + 3] = 255;
        }
      }
    }

    entry.ctx.putImageData(imgData, 0, 0);
    syncedChunks.add(chunkKey(cx, cy));
    cachedPaintedTargetKey = '';
  }

  function paintSinglePixel(x: number, y: number, hexColor: string, revision: number): void {
    if (!board) {
      return;
    }
    if (Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD) {
      return;
    }
    const cx = Math.floor(x / chunkSize);
    const cy = Math.floor(y / chunkSize);
    const lx = x - cx * chunkSize;
    const ly = y - cy * chunkSize;
    const entry = getOrCreateChunkCanvas(cx, cy);
    if (!entry) {
      return;
    }
    liveOverrides.set(pixelKey(x, y), { hexColor, revision });
    entry.ctx.fillStyle = hexColor;
    entry.ctx.fillRect(lx, ly, 1, 1);
  }

  function erasePixelsLocally(coords: Array<[number, number]>): void {
    if (!board || coords.length === 0) {
      return;
    }
    for (const [x, y] of coords) {
      liveOverrides.delete(pixelKey(x, y));
      const cx = Math.floor(x / chunkSize);
      const cy = Math.floor(y / chunkSize);
      const lx = x - cx * chunkSize;
      const ly = y - cy * chunkSize;
      const entry = chunkCanvases.get(chunkKey(cx, cy));
      if (entry) {
        entry.ctx.clearRect(lx, ly, 1, 1);
      }
    }
    cachedPaintedTargetKey = '';
  }

  function resetInfiniteBoard(): void {
    chunkCanvases.clear();
    syncedChunks.clear();
    liveOverrides.clear();
    selectedPixels.clear();
    cachedPaintedTargetKey = '';
    setPixelInfoOpen(false);
    inFlightViewportKey = '';
    lastSyncedViewportKey = '';
  }

  function resetView(): void {
    if (!board || viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }
    zoom = 16;
    minZoom = MIN_ZOOM;
    maxZoom = MAX_ZOOM;
    panX = Math.round(viewportWidth / 2);
    panY = Math.round(viewportHeight / 2);
  }

  function clampPan(): void {
    if (!board || viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }
    panX = clamp(panX, viewportWidth - MAX_COORD * zoom, MAX_COORD * zoom);
    panY = clamp(panY, viewportHeight - MAX_COORD * zoom, MAX_COORD * zoom);
  }

  function screenToPixel(clientX: number, clientY: number): HoveredPixel | null {
    if (!board) {
      return null;
    }
    const rect = canvasEl.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const px = Math.floor((localX - panX) / zoom);
    const py = Math.floor((localY - panY) / zoom);
    if (Math.abs(px) > MAX_COORD || Math.abs(py) > MAX_COORD) {
      return null;
    }
    return { x: px, y: py };
  }

  function getVisibleChunkBounds(): {
    area: number;
    key: string;
    maxCx: number;
    maxCy: number;
    minCx: number;
    minCy: number;
  } | null {
    if (viewportWidth <= 0 || viewportHeight <= 0) {
      return null;
    }
    const startPx = Math.floor(-panX / zoom);
    const startPy = Math.floor(-panY / zoom);
    const endPx = Math.floor((viewportWidth - panX) / zoom);
    const endPy = Math.floor((viewportHeight - panY) / zoom);
    const minCx = Math.floor(startPx / chunkSize) - 1;
    const minCy = Math.floor(startPy / chunkSize) - 1;
    const maxCx = Math.floor(endPx / chunkSize) + 1;
    const maxCy = Math.floor(endPy / chunkSize) + 1;
    return {
      area: (maxCx - minCx + 1) * (maxCy - minCy + 1),
      key: `${minCx},${maxCx},${minCy},${maxCy}`,
      maxCx,
      maxCy,
      minCx,
      minCy,
    };
  }

  function scheduleVisibleChunksFetch(): void {
    if (!board || !wsClient) {
      return;
    }
    if (chunkFetchTimer) {
      return;
    }
    chunkFetchTimer = window.setTimeout(() => {
      chunkFetchTimer = 0;
      if (!board || !wsClient) {
        return;
      }
      const bounds = getVisibleChunkBounds();
      if (!bounds) {
        return;
      }
      if (bounds.key === lastSyncedViewportKey || bounds.key === inFlightViewportKey) {
        return;
      }
      if (bounds.area <= MAX_VIEWPORT_CACHE_AREA) {
        let hasMissing = false;
        for (let cy = bounds.minCy; cy <= bounds.maxCy && !hasMissing; cy++) {
          for (let cx = bounds.minCx; cx <= bounds.maxCx; cx++) {
            if (!syncedChunks.has(chunkKey(cx, cy))) {
              hasMissing = true;
              break;
            }
          }
        }
        if (!hasMissing) {
          return;
        }
      }

      if (wsClient.requestViewport(bounds.minCx, bounds.maxCx, bounds.minCy, bounds.maxCy)) {
        inFlightViewportKey = bounds.key;
      }
    }, 80);
  }

  function strokeMergedOutline(cells: Map<string, HoveredPixel>, originX: number, originY: number): void {
    if (cells.size === 0 || !ctx) {
      return;
    }
    ctx.save();
    ctx.beginPath();
    for (const cell of cells.values()) {
      const x1 = originX + cell.x * zoom;
      const x2 = originX + (cell.x + 1) * zoom;
      const y1 = originY + cell.y * zoom;
      const y2 = originY + (cell.y + 1) * zoom;

      if (!cells.has(pixelKey(cell.x, cell.y - 1))) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y1);
      }
      if (!cells.has(pixelKey(cell.x, cell.y + 1))) {
        ctx.moveTo(x1, y2);
        ctx.lineTo(x2, y2);
      }
      if (!cells.has(pixelKey(cell.x - 1, cell.y))) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1, y2);
      }
      if (!cells.has(pixelKey(cell.x + 1, cell.y))) {
        ctx.moveTo(x2, y1);
        ctx.lineTo(x2, y2);
      }
    }
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = Math.max(1.5, Math.min(3.5, zoom * 0.14));
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ctx.stroke();
    ctx.restore();
  }

  function drawPixelGridLines(originX: number, originY: number): void {
    if (!ctx || !board || zoom < 2.2) {
      return;
    }
    const visStartX = Math.floor(-originX / zoom);
    const visStartY = Math.floor(-originY / zoom);
    const visEndX = Math.ceil((viewportWidth - originX) / zoom);
    const visEndY = Math.ceil((viewportHeight - originY) / zoom);
    if (visEndX <= visStartX || visEndY <= visStartY) {
      return;
    }

    ctx.save();
    ctx.beginPath();
    for (let x = visStartX; x <= visEndX; x++) {
      const gx = Math.round(originX + x * zoom) + 0.5;
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, viewportHeight);
    }
    for (let y = visStartY; y <= visEndY; y++) {
      const gy = Math.round(originY + y * zoom) + 0.5;
      ctx.moveTo(0, gy);
      ctx.lineTo(viewportWidth, gy);
    }
    ctx.strokeStyle = 'rgba(128, 132, 144, 0.24)';
    ctx.lineWidth = zoom >= 6 ? 1 : 0.75;
    ctx.stroke();
    ctx.restore();
  }

  function render(): void {
    rafId = 0;
    if (!ctx || !board || viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }

    const originX = Math.round(panX);
    const originY = Math.round(panY);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);

    drawPixelGridLines(originX, originY);

    const minCx = Math.floor(Math.floor(-originX / zoom) / chunkSize);
    const maxCx = Math.floor(Math.ceil((viewportWidth - originX) / zoom) / chunkSize);
    const minCy = Math.floor(Math.floor(-originY / zoom) / chunkSize);
    const maxCy = Math.floor(Math.ceil((viewportHeight - originY) / zoom) / chunkSize);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (const [key, entry] of chunkCanvases) {
      const commaIdx = key.indexOf(',');
      const cx = Number(key.slice(0, commaIdx));
      const cy = Number(key.slice(commaIdx + 1));
      if (cx < minCx || cx > maxCx || cy < minCy || cy > maxCy) {
        continue;
      }
      const x1 = Math.round(originX + cx * chunkSize * zoom);
      const y1 = Math.round(originY + cy * chunkSize * zoom);
      const x2 = Math.round(originX + (cx + 1) * chunkSize * zoom);
      const y2 = Math.round(originY + (cy + 1) * chunkSize * zoom);
      ctx.drawImage(entry.canvas, x1, y1, x2 - x1, y2 - y1);
    }
    ctx.restore();

    const nowEpochMs = Date.now();
    for (const hq of canvasHqs) {
      const rx = originX + hq.hqX * zoom;
      const ry = originY + hq.hqY * zoom;
      const rw = hq.hqWidth * zoom;
      const rh = hq.hqHeight * zoom;
      if (rx + rw < 0 || ry + rh < 0 || rx > viewportWidth || ry - 40 > viewportHeight) {
        continue;
      }
      const hqShield = activeShields.find(
        (s) => s.allianceUuid === hq.allianceUuid && getShieldExpiryMs(s) > nowEpochMs
      );
      ctx.save();
      ctx.strokeStyle = hqShield ? '#06b6d4' : '#09090b';
      ctx.lineWidth = hqShield ? 2.5 : 2;
      ctx.setLineDash([]);
      ctx.strokeRect(rx, ry, rw, rh);
      if (rw >= 90 && rh >= 32) {
        const labelText = hq.name;
        ctx.font = '600 12px Inter, system-ui, sans-serif';
        const textWidth = ctx.measureText(labelText).width;
        const padX = 11;
        const badgeH = 24;
        const badgeW = textWidth + padX * 2;
        const maxSpanX = Math.max(rx, rx + rw - badgeW);
        const labelX = clamp(rx, 8, Math.min(maxSpanX, Math.max(8, viewportWidth - badgeW - 8)));
        const labelY = ry - badgeH - 8;
        if (labelY + badgeH >= 0 && labelY <= viewportHeight) {
          drawRoundedRectPath(ctx, labelX, labelY, badgeW, badgeH, badgeH / 2);
          ctx.fillStyle = '#09090b';
          ctx.fill();
          ctx.strokeStyle = hqShield ? 'rgba(6, 182, 212, 0.7)' : 'rgba(255, 255, 255, 0.16)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.textBaseline = 'middle';
          ctx.fillText(labelText, labelX + padX, labelY + badgeH / 2 + 0.5);

          if (hqShield) {
            const shieldText = i18n.t('gadgets.shield_hud_badge', {
              time: formatShieldRemaining(getShieldExpiryMs(hqShield)),
            });
            const sTextW = ctx.measureText(shieldText).width;
            const sBadgeW = sTextW + padX * 2;
            const sLabelX = labelX + badgeW + 6;
            if (sLabelX + sBadgeW <= viewportWidth - 8) {
              drawRoundedRectPath(ctx, sLabelX, labelY, sBadgeW, badgeH, badgeH / 2);
              ctx.fillStyle = 'rgba(8, 51, 68, 0.92)';
              ctx.fill();
              ctx.strokeStyle = '#22d3ee';
              ctx.lineWidth = 1;
              ctx.stroke();
              ctx.fillStyle = '#a5f3fc';
              ctx.fillText(shieldText, sLabelX + padX, labelY + badgeH / 2 + 0.5);
            }
          }
        }
      }
      ctx.restore();
    }

    if (isPlacingHqFor && hoveredPixel && !didDrag) {
      const { hqX, hqY } = clampHqOrigin(hoveredPixel.x, hoveredPixel.y);
      const overlaps = doesHqOverlap(hqX, hqY, isPlacingHqFor.uuid);
      const rx = originX + hqX * zoom;
      const ry = originY + hqY * zoom;
      const rw = HQ_SIZE * zoom;
      const rh = HQ_SIZE * zoom;
      ctx.save();
      ctx.fillStyle = overlaps ? 'rgba(220, 38, 38, 0.16)' : 'rgba(22, 163, 74, 0.14)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = overlaps ? '#dc2626' : '#16a34a';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    if (activeOverlayRoom && !overlayHiddenLocally) {
      const r = activeOverlayRoom;
      const rx = originX + r.x * zoom;
      const ry = originY + r.y * zoom;
      const rw = r.width * zoom;
      const rh = r.height * zoom;
      if (rx + rw >= 0 && ry + rh >= 0 && rx <= viewportWidth && ry <= viewportHeight) {
        ctx.save();
        if (overlayImageEl) {
          ctx.globalAlpha = getEffectiveOverlayOpacity();
          ctx.imageSmoothingEnabled = !r.pixelated;
          ctx.drawImage(overlayImageEl, rx, ry, rw, rh);
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = 'rgba(59, 130, 246, 0.08)';
          ctx.fillRect(rx, ry, rw, rh);
        }

        if (activeOverlayIsHost && !r.locked) {
          ctx.strokeStyle = 'rgba(37, 99, 235, 0.92)';
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.setLineDash([]);

          const handleSize = 8;
          const half = handleSize / 2;
          const handlePts = [
            [rx, ry],
            [rx + rw, ry],
            [rx, ry + rh],
            [rx + rw, ry + rh],
          ];
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 2;
          for (const [hx, hy] of handlePts) {
            ctx.fillRect(hx - half, hy - half, handleSize, handleSize);
            ctx.strokeRect(hx - half, hy - half, handleSize, handleSize);
          }
        }
        ctx.restore();
      }
    }

    if (stampState) {
      const s = stampState;
      const rx = originX + s.x * zoom;
      const ry = originY + s.y * zoom;
      const rw = s.width * zoom;
      const rh = s.height * zoom;
      if (rx + rw >= 0 && ry + rh >= 0 && rx <= viewportWidth && ry <= viewportHeight) {
        const overlapsHq = doesStampOverlapEnemyHq(s.x, s.y, s.width, s.height);
        const borderColor = overlapsHq ? '#ef4444' : '#2563eb';
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(s.previewCanvas, rx, ry, rw, rh);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.setLineDash([]);

        const handleSize = 8;
        const half = handleSize / 2;
        const handlePts = [
          [rx, ry],
          [rx + rw, ry],
          [rx, ry + rh],
          [rx + rw, ry + rh],
        ];
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 2;
        for (const [hx, hy] of handlePts) {
          ctx.fillRect(hx - half, hy - half, handleSize, handleSize);
          ctx.strokeRect(hx - half, hy - half, handleSize, handleSize);
        }
        ctx.restore();
      }
    }

    const outlineCells = new Map<string, HoveredPixel>(selectedPixels);
    if (!isPlacingHqFor && hoveredPixel && !didDrag) {
      outlineCells.set(pixelKey(hoveredPixel.x, hoveredPixel.y), hoveredPixel);
    }
    strokeMergedOutline(outlineCells, originX, originY);

    if (armedGadgetId && hoveredPixel && !didDrag && !isPlacingHqFor) {
      const cx = originX + (hoveredPixel.x + 0.5) * zoom;
      const cy = originY + (hoveredPixel.y + 0.5) * zoom;
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      if (armedGadgetId === 'grenade' || armedGadgetId === 'nuclear_bomb') {
        const rad = (armedGadgetId === 'grenade' ? 4.5 : 18.5) * zoom;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (armedGadgetId === 'tactical_missile') {
        const s = 6.5 * zoom;
        ctx.beginPath();
        ctx.moveTo(cx, cy - s);
        ctx.lineTo(cx + s, cy);
        ctx.lineTo(cx, cy + s);
        ctx.lineTo(cx - s, cy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (armedGadgetId === 'missile_barrage') {
        const halfSpan = 20 * zoom;
        ctx.fillRect(cx - halfSpan, cy - halfSpan, halfSpan * 2, halfSpan * 2);
        ctx.strokeRect(cx - halfSpan, cy - halfSpan, halfSpan * 2, halfSpan * 2);
      } else if (armedGadgetId === 'orbital_laser') {
        const vertical = armedLaserOrientation === 'vertical';
        const hw = (vertical ? 3.5 : 22.5) * zoom;
        const hh = (vertical ? 22.5 : 3.5) * zoom;
        ctx.fillRect(cx - hw, cy - hh, hw * 2, hh * 2);
        ctx.strokeRect(cx - hw, cy - hh, hw * 2, hh * 2);
      }
      ctx.restore();
    }

    const animNow = performance.now();
    for (const [launchId, eff] of activeLaunchEffects) {
      const elapsed = animNow - eff.startedAt;
      if (elapsed > eff.fuseMs + 12000) {
        activeLaunchEffects.delete(launchId);
        continue;
      }
      const cx = originX + (eff.x + 0.5) * zoom;
      const cy = originY + (eff.y + 0.5) * zoom;
      const pulse = 0.65 + 0.35 * Math.sin(animNow * 0.014);
      ctx.save();
      ctx.strokeStyle = `rgba(239, 68, 68, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 2.5;
      if (eff.gadgetId === 'missile_barrage' && eff.subTargets.length > 0) {
        const halfSpan = 20 * zoom;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(cx - halfSpan, cy - halfSpan, halfSpan * 2, halfSpan * 2);
        ctx.setLineDash([]);
        for (const sub of eff.subTargets) {
          if (elapsed < 500 + sub.delayMs) {
            const sx = originX + (sub.x + 0.5) * zoom;
            const sy = originY + (sub.y + 0.5) * zoom;
            ctx.beginPath();
            ctx.arc(sx, sy, Math.max(8, 3.5 * zoom), 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      } else if (eff.gadgetId === 'orbital_laser') {
        const vertical = eff.orientation === 'vertical';
        const hw = (vertical ? 3.5 : 22.5) * zoom;
        const hh = (vertical ? 22.5 : 3.5) * zoom;
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.12 + 0.14 * pulse).toFixed(2)})`;
        ctx.strokeStyle = '#38bdf8';
        ctx.fillRect(cx - hw, cy - hh, hw * 2, hh * 2);
        ctx.strokeRect(cx - hw, cy - hh, hw * 2, hh * 2);
      } else {
        const rad =
          eff.gadgetId === 'nuclear_bomb'
            ? 18.5 * zoom
            : eff.gadgetId === 'tactical_missile'
              ? 6.5 * zoom
              : 4.5 * zoom;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(10, rad), 0, Math.PI * 2);
        ctx.stroke();
      }
      const remSec = Math.max(0, (eff.fuseMs - elapsed) / 1000);
      if (remSec > 0 && eff.fuseMs >= 1500) {
        const label = `${remSec.toFixed(1)}s`;
        ctx.font = '700 12px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(label).width;
        const bw = tw + 14;
        const bh = 22;
        drawRoundedRectPath(ctx, cx - bw / 2, cy - bh / 2, bw, bh, 11);
        ctx.fillStyle = 'rgba(15, 15, 18, 0.9)';
        ctx.fill();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cx, cy + 0.5);
      }
      ctx.restore();
    }

    for (let i = activeImpactEffects.length - 1; i >= 0; i--) {
      const imp = activeImpactEffects[i];
      const elapsed = animNow - imp.startedAt;
      if (elapsed >= IMPACT_EFFECT_DURATION_MS) {
        activeImpactEffects.splice(i, 1);
        continue;
      }
      const progress = clamp(elapsed / IMPACT_EFFECT_DURATION_MS, 0, 1);
      const alpha = 1 - progress;
      const cx = originX + (imp.x + 0.5) * zoom;
      const cy = originY + (imp.y + 0.5) * zoom;
      const baseRad =
        imp.gadgetId === 'nuclear_bomb'
          ? 20 * zoom
          : imp.gadgetId === 'missile_barrage'
            ? 4.5 * zoom
            : imp.gadgetId === 'tactical_missile'
              ? 8 * zoom
              : 5.5 * zoom;
      ctx.save();
      if (imp.gadgetId === 'orbital_laser') {
        const vertical = imp.orientation === 'vertical';
        const hw = (vertical ? 3.5 : 22.5) * zoom;
        const hh = (vertical ? 22.5 : 3.5) * zoom;
        ctx.fillStyle = `rgba(56, 189, 248, ${(alpha * 0.55).toFixed(2)})`;
        ctx.fillRect(cx - hw, cy - hh, hw * 2, hh * 2);
      } else {
        const ringRad = Math.max(8, baseRad * (0.4 + progress * 1.15));
        ctx.strokeStyle =
          imp.blockedCount > 0
            ? `rgba(34, 211, 238, ${alpha.toFixed(2)})`
            : `rgba(239, 68, 68, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, ringRad, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (activeLaunchEffects.size > 0 || activeImpactEffects.length > 0) {
      scheduleRender();
    }
  }

  function scheduleRender(): void {
    if (rafId !== 0) {
      return;
    }
    rafId = window.requestAnimationFrame(render);
  }

  function syncCanvasSize(): void {
    const rect = stage.getBoundingClientRect();
    const nextWidth = Math.max(1, Math.floor(rect.width));
    const nextHeight = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const sizeChanged = nextWidth !== viewportWidth || nextHeight !== viewportHeight;
    const wasUninitialized = viewportWidth === 0 && viewportHeight === 0;

    viewportWidth = nextWidth;
    viewportHeight = nextHeight;

    canvasEl.width = Math.round(nextWidth * dpr);
    canvasEl.height = Math.round(nextHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (wasUninitialized) {
      resetView();
    } else if (sizeChanged) {
      clampPan();
    }
    scheduleVisibleChunksFetch();
    scheduleRender();
  }

  function isEditableElementFocused(): boolean {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return el instanceof HTMLElement && el.isContentEditable;
  }

  function canStartMultiSelect(): boolean {
    return Boolean(
      board &&
        currentUser &&
        isBoardWritable() &&
        !quota.isBlocked &&
        !isPlacingHqFor &&
        !document.querySelector('.modal-backdrop')
    );
  }

  function syncMultiSelectVisuals(): void {
    const active = !isEyedropperActive && armedGadgetId === null && (brushSelectMode !== null || (isShiftHeld && canStartMultiSelect()));
    stage.classList.toggle('is-selecting', active);
    multiSelectPill.style.display = active ? '' : 'none';
    if (active) {
      canvasEl.style.cursor = '';
    }
  }

  function applyBrushPixel(x: number, y: number, mode: 'select' | 'deselect'): boolean {
    const key = pixelKey(x, y);
    if (mode === 'deselect') {
      return selectedPixels.delete(key);
    }
    if (selectedPixels.has(key)) {
      return false;
    }
    if (selectedPixels.size >= quota.available) {
      if (!brushQuotaToastShown) {
        brushQuotaToastShown = true;
        toast.warning(i18n.t('canvas.quota_limit', { count: String(quota.available) }));
      }
      return false;
    }
    selectedPixels.set(key, { x, y });
    return true;
  }

  function applyBrushLine(from: HoveredPixel, to: HoveredPixel, mode: 'select' | 'deselect'): boolean {
    let x0 = from.x;
    let y0 = from.y;
    const x1 = to.x;
    const y1 = to.y;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let changed = false;
    const maxSteps = Math.max(quota.maxBatch + 64, 512);
    let steps = 0;

    while (steps < maxSteps) {
      if (applyBrushPixel(x0, y0, mode)) {
        changed = true;
      } else if (mode === 'select' && selectedPixels.size >= quota.available) {
        break;
      }
      if (x0 === x1 && y0 === y1) {
        break;
      }
      const e2 = err * 2;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
      steps += 1;
    }
    return changed;
  }

  function handleCanvasClick(pixel: HoveredPixel): void {
    if (!board) {
      return;
    }
    if (isPlacingHqFor) {
      const targetAlliance = isPlacingHqFor;
      const { hqX, hqY } = clampHqOrigin(pixel.x, pixel.y);
      if (doesHqOverlap(hqX, hqY, targetAlliance.uuid)) {
        toast.error(i18n.t('alliances.hq_overlap_error'));
        return;
      }
      openConfirmModal({
        confirmText: i18n.t('alliances.hq_confirm_btn'),
        description: i18n.t('alliances.hq_confirm_desc', {
          name: targetAlliance.name,
          x: hqX,
          y: hqY,
        }),
        title: i18n.t('alliances.hq_confirm_title'),
        async onConfirm() {
          try {
            const res = await setAllianceHq(targetAlliance.uuid, hqX, hqY);
            if (!res.ok || !res.alliance) {
              toast.error(res.error || i18n.t('common.error'));
              await refreshAllianceState();
              return;
            }
            isPlacingHqFor = null;
            myAlliance = res.alliance;
            toast.success(i18n.t('alliances.hq_placed_success'));
            await refreshAllianceState();
            teleportToHq(res.alliance);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
            await refreshAllianceState();
          }
        },
      });
      return;
    }
    if (!currentUser) {
      toast.info(i18n.t('canvas.login_to_draw'));
      return;
    }
    if (isEyedropperActive) {
      const pickedHex = sampleCanvasPixelHex(pixel.x, pixel.y);
      const unlockedMatch = getUnlockedPalette().find(
        (entry) => entry.hexColor.toUpperCase() === pickedHex
      );
      if (unlockedMatch) {
        selectedColorIndex = unlockedMatch.colorIndex;
        selectedCustomHex = null;
      } else {
        selectedColorIndex = CUSTOM_COLOR_INDEX;
        selectedCustomHex = pickedHex;
        pushRecentCustomColor(pickedHex);
      }
      syncPickerHsvFromHex(pickedHex);
      setEyedropperActive(false);
      rebuildPalette();
      toast.info(i18n.t('canvas.eyedropper_picked', { hex: pickedHex }));
      return;
    }
    if (armedGadgetId) {
      if (!isBoardWritable()) {
        toast.warning(i18n.t('canvas.read_only_badge'));
        return;
      }
      if (quota.isBlocked) {
        toast.error(i18n.t('canvas.blocked_error'));
        return;
      }
      const targetGadget = armedGadgetId;
      const qty = Number(userGadgets[targetGadget] || 0);
      if (qty <= 0) {
        toast.error(i18n.t('gadgets.no_stock'));
        disarmGadget();
        return;
      }
      const cd = getGadgetCooldownRemaining(targetGadget);
      if (cd > 0) {
        toast.warning(`${i18n.t(`shop.gadget_${targetGadget}_name`)} · ${i18n.t('gadgets.cooldown_short', { seconds: String(cd) })}`);
        disarmGadget();
        return;
      }
      if (!wsClient?.useGadget(
        board.id,
        targetGadget,
        pixel.x,
        pixel.y,
        targetGadget === 'orbital_laser' ? armedLaserOrientation : undefined
      )) {
        toast.error(i18n.t('canvas.ws_disconnected'));
        return;
      }
      disarmGadget();
      toast.info(i18n.t('gadgets.launched_toast', { name: i18n.t(`shop.gadget_${targetGadget}_name`) }));
      return;
    }
    if (!isBoardWritable()) {
      toast.warning(i18n.t('canvas.read_only_badge'));
      return;
    }
    if (quota.isBlocked) {
      toast.error(i18n.t('canvas.blocked_error'));
      return;
    }

    const key = pixelKey(pixel.x, pixel.y);
    if (selectedPixels.has(key)) {
      selectedPixels.delete(key);
    } else {
      if (selectedPixels.size >= quota.available) {
        toast.warning(i18n.t('canvas.quota_limit', { count: String(quota.available) }));
        return;
      }
      selectedPixels.set(key, { x: pixel.x, y: pixel.y });
    }
    updateHudAndToolbar();
    scheduleRender();
  }

  const wsClient = wsUrl ? new CanvasWsClient(wsUrl) : null;

  const chatDrawer: ChatDrawerController | null = wsClient
    ? createChatDrawerController({
        getCurrentAlliance: () => myAlliance,
        getViewportCenter: () => ({
          x: Math.round((viewportWidth / 2 - panX) / zoom),
          y: Math.round((viewportHeight / 2 - panY) / zoom),
        }),
        onJoinOverlay: (roomId) => {
          if (!wsClient.joinOverlayRoom(roomId)) {
            toast.error(i18n.t('chat.disconnected'));
          }
        },
        onOpenAlliances: (allianceUuid) => {
          openAlliancesView(allianceUuid);
        },
        onTeleportCoords: (x, y) => {
          teleportToCoords(x, y);
        },
        onToggle: (open) => {
          chatBtn.classList.toggle('is-active', open);
        },
        onUnreadChange: (hasUnread) => {
          chatUnreadDot.classList.toggle('is-hidden', !hasUnread);
        },
        wsClient,
      })
    : null;

  chatBtn.addEventListener('click', () => {
    if (!currentUser) {
      return;
    }
    chatDrawer?.toggle();
  });

  const unsubscribeWsStatus = wsClient
    ? wsClient.onStatus((status) => {
        if (status === 'connected') {
          inFlightViewportKey = '';
          lastSyncedViewportKey = '';
          scheduleVisibleChunksFetch();
        }
      })
    : () => {};

  const unsubscribeWsMessages = wsClient
    ? wsClient.onMessage((msg: WsServerMessage) => {
        if (msg.type === 'welcome') {
          if (!msg.canvas) {
            return;
          }
          const prevCanvasId = board?.id ?? null;
          const nextBoard = msg.canvas;
          board = nextBoard;
          chunkSize = msg.chunkSize || 64;
          unlockedItems = new Set<string>(msg.unlockedItems || []);
          userGadgets = { ...(msg.gadgets || {}) };
          gadgetCooldownUntilMs = {};
          if (msg.gadgetCooldowns) {
            for (const [gid, secs] of Object.entries(msg.gadgetCooldowns)) {
              setGadgetCooldown(gid, Number(secs || 0));
            }
          }
          if (Array.isArray(msg.activeShields)) {
            activeShields = msg.activeShields;
          }
          if (msg.quota) {
            syncQuotaClock(msg.quota);
          }
          if (prevCanvasId !== nextBoard.id) {
            resetInfiniteBoard();
            resetView();
          } else {
            syncedChunks.clear();
            inFlightViewportKey = '';
            lastSyncedViewportKey = '';
          }
          rebuildPalette();
          updateHudAndToolbar();
          scheduleVisibleChunksFetch();
          scheduleRender();
          return;
        }

        if (msg.type === 'chunk_data') {
          if (!board || msg.canvasId !== board.id) {
            return;
          }
          const bytes = decodeBase64Bytes(msg.data);
          const customBytes = msg.customData ? decodeBase64Bytes(msg.customData) : undefined;
          applyChunkData(msg.cx, msg.cy, msg.width, msg.height, msg.revision, bytes, customBytes);
          scheduleRender();
          return;
        }

        if (msg.type === 'viewport_synced') {
          if (!board || msg.canvasId !== board.id) {
            return;
          }
          const syncedKey = `${msg.minCx},${msg.maxCx},${msg.minCy},${msg.maxCy}`;
          lastSyncedViewportKey = syncedKey;
          inFlightViewportKey = '';

          const area = (msg.maxCx - msg.minCx + 1) * (msg.maxCy - msg.minCy + 1);
          if (!msg.truncated && area > 0 && area <= MAX_VIEWPORT_CACHE_AREA) {
            if (syncedChunks.size + area > MAX_SYNCED_CHUNK_KEYS) {
              syncedChunks.clear();
            }
            for (let cy = msg.minCy; cy <= msg.maxCy; cy++) {
              for (let cx = msg.minCx; cx <= msg.maxCx; cx++) {
                syncedChunks.add(chunkKey(cx, cy));
              }
            }
          }

          const currentBounds = getVisibleChunkBounds();
          if (currentBounds && currentBounds.key !== lastSyncedViewportKey) {
            scheduleVisibleChunksFetch();
          }
          return;
        }

        if (msg.type === 'pixels_placed') {
          if (!board || msg.canvasId !== board.id) {
            return;
          }
          for (const px of msg.pixels) {
            paintSinglePixel(px.x, px.y, px.hexColor, msg.revision);
          }
          cachedPaintedTargetKey = '';
          const inspected = isPixelInfoOpen ? getSinglePaintedSelection() : null;
          if (inspected && msg.pixels.some((px) => px.x === inspected.x && px.y === inspected.y)) {
            void fetchPixelInfo(inspected);
          }
          updateHudAndToolbar();
          scheduleRender();
          return;
        }

        if (msg.type === 'stamp_applied') {
          if (!board || msg.canvasId !== board.id) {
            return;
          }
          const bytes = decodeBase64Bytes(msg.data);
          const paletteHex = new Map<number, string>();
          for (const entry of board.palette) {
            paletteHex.set(entry.colorIndex, entry.hexColor);
          }
          for (let dy = 0; dy < msg.height; dy++) {
            for (let dx = 0; dx < msg.width; dx++) {
              const colorIndex = bytes[dy * msg.width + dx];
              if (colorIndex === STAMP_TRANSPARENT_BYTE) {
                continue;
              }
              const hex = paletteHex.get(colorIndex);
              if (hex) {
                paintSinglePixel(msg.x + dx, msg.y + dy, hex, msg.revision);
              }
            }
          }
          cachedPaintedTargetKey = '';
          updateHudAndToolbar();
          scheduleRender();
          return;
        }

        if (msg.type === 'placement_ack') {
          isSubmitting = false;
          if (msg.quota) {
            syncQuotaClock(msg.quota);
          }
          selectedPixels.clear();
          updateHudAndToolbar();
          scheduleRender();
          return;
        }

        if (msg.type === 'canvas_updated') {
          if (!msg.canvas) {
            return;
          }
          board = msg.canvas;
          quota.rechargeSeconds = getEffectiveRechargeSeconds(msg.canvas.pixelRechargeSeconds);
          rebuildPalette();
          recomputeStampPreview();
          updateHudAndToolbar();
          scheduleRender();
          return;
        }

        if (msg.type === 'canvas_switched') {
          if (!msg.canvas) {
            selectedPixels.clear();
            isPlacingHqFor = null;
            myAlliance = null;
            canvasHqs = [];
            clearActiveOverlay();
            exitStampMode();
            updateHudAndToolbar();
            return;
          }
          board = msg.canvas;
          isPlacingHqFor = null;
          selectedCustomHex = null;
          setEyedropperActive(false);
          setColorPickerOpen(false);
          setGadgetsBarOpen(false);
          disarmGadget();
          activeLaunchEffects.clear();
          activeImpactEffects.length = 0;
          activeShields = [];
          clearActiveOverlay();
          exitStampMode();
          resetInfiniteBoard();
          rebuildPalette();
          resetView();
          updateHudAndToolbar();
          scheduleVisibleChunksFetch();
          scheduleRender();
          void refreshAllianceState();
          return;
        }

        if (msg.type === 'overlay_room_joined') {
          const isNewRoom = activeOverlayRoom?.roomId !== msg.room.roomId;
          activeOverlayRoom = msg.room;
          activeOverlayIsHost = msg.isHost;
          overlayHiddenLocally = false;
          if (isNewRoom) {
            viewerLocalOpacity = null;
          }
          syncOverlayImageLoader(msg.room.imageUrl);
          syncOverlayPanel();
          updateAllianceHud();
          scheduleRender();
          if (isNewRoom && !msg.isHost) {
            centerOnOverlay(msg.room);
            toast.info(i18n.t('overlays.joined_success', { title: msg.room.title }));
          }
          return;
        }

        if (msg.type === 'overlay_room_updated') {
          if (!activeOverlayRoom || activeOverlayRoom.roomId !== msg.room.roomId) {
            return;
          }
          if (overlayDragMode && activeOverlayIsHost) {
            activeOverlayRoom.memberCount = msg.room.memberCount;
            activeOverlayRoom.hostConnected = msg.room.hostConnected;
            syncOverlayPanel();
            return;
          }
          activeOverlayRoom = msg.room;
          syncOverlayImageLoader(msg.room.imageUrl);
          syncOverlayPanel();
          scheduleRender();
          return;
        }

        if (msg.type === 'overlay_room_closed') {
          if (activeOverlayRoom && activeOverlayRoom.roomId === msg.roomId) {
            clearActiveOverlay();
            if (msg.reason === 'host_timeout') {
              toast.warning(i18n.t('overlays.closed_timeout'));
            } else if (msg.reason === 'canvas_switched') {
              toast.info(i18n.t('overlays.closed_canvas_switched'));
            } else {
              toast.info(i18n.t('overlays.closed_host'));
            }
          }
          return;
        }

        if (msg.type === 'overlay_error') {
          toast.error(msg.message || i18n.t('common.error'));
          return;
        }

        if (msg.type === 'participant_updated') {
          if (currentUser && msg.userId === currentUser.id && msg.data) {
            if (typeof msg.data.isBlocked === 'boolean') {
              quota.isBlocked = msg.data.isBlocked;
            }
            if (msg.data.blockedUntil !== undefined) {
              quota.blockedUntil = msg.data.blockedUntil ?? null;
            }
            updateHudAndToolbar();
          }
          return;
        }

        if (msg.type === 'gadget_ack') {
          userGadgets[msg.gadgetId] = msg.remainingQuantity;
          setGadgetCooldown(msg.gadgetId, msg.cooldownSeconds);
          if (isGadgetsBarOpen) {
            renderGadgetsBar();
          }
          return;
        }

        if (msg.type === 'gadget_error') {
          if (msg.code === 'GADGET_COOLDOWN' && typeof msg.retryAfterSeconds === 'number') {
            toast.warning(msg.message);
          } else {
            toast.error(msg.message || i18n.t('common.error'));
          }
          return;
        }

        if (msg.type === 'gadget_launched') {
          if (!board || msg.canvasId !== board.id) {
            return;
          }
          activeLaunchEffects.set(msg.launchId, {
            fuseMs: msg.fuseMs,
            gadgetId: msg.gadgetId,
            launchId: msg.launchId,
            orientation: msg.orientation || 'horizontal',
            startedAt: performance.now(),
            subTargets: msg.subTargets || [],
            x: msg.x,
            y: msg.y,
          });
          scheduleRender();
          return;
        }

        if (msg.type === 'gadget_impact') {
          if (!board || msg.canvasId !== board.id) {
            return;
          }
          if (msg.isFinal) {
            activeLaunchEffects.delete(msg.launchId);
          }
          if (Array.isArray(msg.erased) && msg.erased.length > 0) {
            erasePixelsLocally(msg.erased);
          }
          activeImpactEffects.push({
            blockedCount: msg.blockedCount || 0,
            gadgetId: msg.gadgetId,
            orientation: msg.orientation || 'horizontal',
            startedAt: performance.now(),
            x: msg.x,
            y: msg.y,
          });
          if (msg.blockedCount > 0 && myAlliance && msg.blockedShieldUuids.includes(myAlliance.uuid)) {
            toast.info(i18n.t('gadgets.shield_blocked_toast', { count: msg.blockedCount }));
          }
          updateHudAndToolbar();
          scheduleRender();
          return;
        }

        if (msg.type === 'shields_updated') {
          if (!board || msg.canvasId !== board.id) {
            return;
          }
          activeShields = Array.isArray(msg.activeShields) ? msg.activeShields : [];
          scheduleRender();
          return;
        }

        if (msg.type === 'error') {
          isSubmitting = false;
          if (msg.quota) {
            syncQuotaClock(msg.quota);
          }
          if (msg.code === 'LOCKED_COLOR') {
            toast.error(i18n.t('canvas.err_locked_color'));
          } else {
            toast.error(msg.message || i18n.t('canvas.place_failed'));
          }
          updateHudAndToolbar();
        }
      })
    : () => {};

  function submitSelectedPixels(): void {
    if (!board || !wsClient || selectedPixels.size === 0 || isSubmitting) {
      return;
    }
    if (!currentUser) {
      toast.info(i18n.t('canvas.login_to_draw'));
      return;
    }
    if (selectedPixels.size > quota.available) {
      toast.warning(i18n.t('canvas.quota_limit', { count: String(quota.available) }));
      return;
    }
    const payload = selectedCustomHex
      ? Array.from(selectedPixels.values()).map((p) => ({
          colorIndex: CUSTOM_COLOR_INDEX,
          customHex: selectedCustomHex!,
          x: p.x,
          y: p.y
        }))
      : Array.from(selectedPixels.values()).map((p) => ({
          colorIndex: selectedColorIndex,
          x: p.x,
          y: p.y
        }));
    if (selectedCustomHex) {
      pushRecentCustomColor(selectedCustomHex);
    }
    isSubmitting = true;
    updateHudAndToolbar();
    const sent = wsClient.placePixels(board.id, payload);
    if (!sent) {
      isSubmitting = false;
      toast.error(i18n.t('canvas.ws_disconnected'));
      updateHudAndToolbar();
    }
  }

  colorTriggerBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (isColorPickerOpen) {
      setColorPickerOpen(false);
      return;
    }
    setPaletteOpen(!isPaletteOpen);
  });

  pickerBackBtn.addEventListener('click', () => {
    setColorPickerOpen(false);
    setPaletteOpen(true);
  });

  pickerCloseBtn.addEventListener('click', () => {
    setColorPickerOpen(false);
  });

  pickerEyedropperBtn.addEventListener('click', () => {
    setColorPickerOpen(false);
    setEyedropperActive(true);
  });

  const updateSvFromPointer = (clientX: number, clientY: number): void => {
    const rect = pickerSvEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    pickerSat = clamp((clientX - rect.left) / rect.width, 0, 1);
    pickerVal = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
    syncColorPickerUi(true);
  };

  let svDragPointerId: number | null = null;
  pickerSvEl.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    svDragPointerId = event.pointerId;
    try {
      pickerSvEl.setPointerCapture(event.pointerId);
    } catch {}
    updateSvFromPointer(event.clientX, event.clientY);
  });
  pickerSvEl.addEventListener('pointermove', (event) => {
    if (svDragPointerId === event.pointerId) {
      updateSvFromPointer(event.clientX, event.clientY);
    }
  });
  const endSvDrag = (event: PointerEvent): void => {
    if (svDragPointerId !== event.pointerId) {
      return;
    }
    svDragPointerId = null;
    try {
      if (pickerSvEl.hasPointerCapture(event.pointerId)) {
        pickerSvEl.releasePointerCapture(event.pointerId);
      }
    } catch {}
  };
  pickerSvEl.addEventListener('pointerup', endSvDrag);
  pickerSvEl.addEventListener('pointercancel', endSvDrag);

  const updateHueFromPointer = (clientX: number): void => {
    const rect = pickerHueEl.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    pickerHue = clamp((clientX - rect.left) / rect.width, 0, 1) * 359.99;
    syncColorPickerUi(true);
  };

  let hueDragPointerId: number | null = null;
  pickerHueEl.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    hueDragPointerId = event.pointerId;
    try {
      pickerHueEl.setPointerCapture(event.pointerId);
    } catch {}
    updateHueFromPointer(event.clientX);
  });
  pickerHueEl.addEventListener('pointermove', (event) => {
    if (hueDragPointerId === event.pointerId) {
      updateHueFromPointer(event.clientX);
    }
  });
  const endHueDrag = (event: PointerEvent): void => {
    if (hueDragPointerId !== event.pointerId) {
      return;
    }
    hueDragPointerId = null;
    try {
      if (pickerHueEl.hasPointerCapture(event.pointerId)) {
        pickerHueEl.releasePointerCapture(event.pointerId);
      }
    } catch {}
  };
  pickerHueEl.addEventListener('pointerup', endHueDrag);
  pickerHueEl.addEventListener('pointercancel', endHueDrag);

  pickerHexInput.addEventListener('input', () => {
    const normalized = normalizeHexColor(pickerHexInput.value);
    if (!normalized) {
      return;
    }
    const [r, g, b] = hexToRgb(normalized);
    const hsv = rgbToHsv(r, g, b);
    pickerHue = hsv.h;
    pickerSat = hsv.s;
    pickerVal = hsv.v;
    syncColorPickerUi(false);
  });

  pickerHexInput.addEventListener('change', () => {
    const normalized = normalizeHexColor(pickerHexInput.value);
    if (normalized) {
      syncPickerHsvFromHex(normalized);
      syncColorPickerUi(true);
    } else {
      syncColorPickerUi(true);
    }
  });

  pickerHexInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const targetHex = normalizeHexColor(pickerHexInput.value) || hsvToHex(pickerHue, pickerSat, pickerVal);
      applyColorPickerSelection(targetHex);
    }
  });

  pickerApplyBtn.addEventListener('click', () => {
    const targetHex = normalizeHexColor(pickerHexInput.value) || hsvToHex(pickerHue, pickerSat, pickerVal);
    applyColorPickerSelection(targetHex);
  });

  actionBtn.addEventListener('click', () => {
    if (!currentUser) {
      toast.info(i18n.t('canvas.login_to_draw'));
      return;
    }
    if (selectedPixels.size === 0) {
      toast.info(i18n.t('canvas.no_selection'));
      return;
    }
    submitSelectedPixels();
  });

  pixelInfoBtn.addEventListener('click', () => {
    setPixelInfoOpen(!isPixelInfoOpen);
  });

  clearBtn.addEventListener('click', () => {
    selectedPixels.clear();
    setPixelInfoOpen(false);
    updateHudAndToolbar();
    scheduleRender();
  });

  cooldownBtn.addEventListener('click', () => {
    advanceQuotaFromClock();
    if (quota.available >= quota.maxBatch) {
      toast.info(`${quota.available}/${quota.maxBatch}`);
      return;
    }
    const remSeconds = Math.max(1, Math.ceil((quotaNextRechargeMs - (performance.now() - quotaSyncedAt)) / 1000));
    toast.info(i18n.t('canvas.quota_recharging', { seconds: String(remSeconds) }));
  });

  guestGoogleBtn.addEventListener('click', () => {
    guestGoogleBtn.disabled = true;
    window.location.href = '/api/auth/google';
  });

  function applyZoomAtPoint(anchorX: number, anchorY: number, factor: number): boolean {
    const nextZoom = clamp(zoom * factor, minZoom, maxZoom);
    if (nextZoom === zoom) {
      return false;
    }
    const scale = nextZoom / zoom;
    panX = anchorX - (anchorX - panX) * scale;
    panY = anchorY - (anchorY - panY) * scale;
    zoom = nextZoom;
    clampPan();
    scheduleVisibleChunksFetch();
    scheduleRender();
    return true;
  }

  zoomOutBtn.addEventListener('click', () => {
    applyZoomAtPoint(viewportWidth / 2, viewportHeight / 2, 1 / 1.4);
  });

  zoomInBtn.addEventListener('click', () => {
    applyZoomAtPoint(viewportWidth / 2, viewportHeight / 2, 1.4);
  });

  function openAlliancesView(initialAllianceUuid?: string): void {
    openAlliancesModal(
      {
        activeOverlayRoom,
        getViewportCenter: () => ({
          x: Math.round((viewportWidth / 2 - panX) / zoom),
          y: Math.round((viewportHeight / 2 - panY) / zoom),
        }),
        navigate,
        onAllianceChanged: async () => {
          await refreshAllianceState();
          await refreshCoinsBalance();
        },
        onShareAlliance: (alliance) => {
          chatDrawer?.shareAllianceInGlobal(alliance);
        },
        onShareOverlay: (room) => {
          chatDrawer?.shareOverlayInAlliance(room);
        },
        onStartSetHq: (alliance) => {
          void startHqPlacementMode(alliance);
        },
        onTeleportHq: (alliance) => {
          teleportToHq(alliance);
        },
        wsClient,
      },
      initialAllianceUuid
    );
  }

  alliancesBtn.addEventListener('click', () => {
    openAlliancesView();
  });

  function openUnifiedShop(initialTab: 'coins' | 'content' = 'content'): void {
    openCanvasShopModal({
      currentMaxBatch: quota.maxBatch,
      initialTab,
      navigate,
      onContentPurchased(result) {
        coinsBalance = result.coinsBalance;
        unlockedItems = new Set<string>(result.unlockedItems);
        renderCoinsHud();
        rebuildPalette();
        recomputeStampPreview();
        updateHudAndToolbar();
      },
      onGadgetPurchased(result) {
        coinsBalance = result.coinsBalance;
        userGadgets = { ...result.gadgets };
        renderCoinsHud();
        if (isGadgetsBarOpen) {
          renderGadgetsBar();
        }
      },
      onPurchased(result) {
        coinsBalance = result.coinsBalance;
        quota.maxBatch = result.maxBatch;
        quota.available = result.availablePixels;
        quota.nextRechargeSeconds = result.availablePixels < result.maxBatch ? quota.rechargeSeconds : 0;
        quotaSyncedAt = performance.now();
        quotaNextRechargeMs = quota.nextRechargeSeconds * 1000;
        renderCoinsHud();
        updateHudAndToolbar();
        syncStampPanel();
      },
      onShieldActivated(result) {
        coinsBalance = result.coinsBalance;
        renderCoinsHud();
        activeShields = [
          ...activeShields.filter((s) => s.allianceUuid !== result.shield.allianceUuid),
          result.shield,
        ];
        scheduleRender();
      },
    });
  }

  gadgetsBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!currentUser) {
      return;
    }
    setGadgetsBarOpen(!isGadgetsBarOpen);
  });

  shopBtn.addEventListener('click', () => {
    openUnifiedShop('content');
  });

  stampBtn.addEventListener('click', () => {
    if (!board) {
      return;
    }
    if (!currentUser) {
      toast.info(i18n.t('stamp.login_required'));
      return;
    }
    if (!isBoardWritable()) {
      toast.warning(i18n.t('canvas.read_only_badge'));
      return;
    }
    if (quota.isBlocked) {
      toast.error(i18n.t('canvas.blocked_error'));
      return;
    }
    if (isPlacingHqFor) {
      isPlacingHqFor = null;
      updateAllianceHud();
    }
    openStampPickerModal({
      onImageReady(file, img) {
        enterStampMode(file, img);
      },
    });
  });

  stampPanelEl.querySelectorAll<HTMLButtonElement>('[data-action="stamp-preset"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!stampState) return;
      const targetMax = Number(btn.getAttribute('data-size') || '32');
      const natW = Math.max(1, stampState.img.naturalWidth || stampState.width);
      const natH = Math.max(1, stampState.img.naturalHeight || stampState.height);
      const scale = targetMax / Math.max(natW, natH);
      stampState.width = clamp(Math.round(natW * scale), STAMP_MIN_DIMENSION, STAMP_MAX_DIMENSION);
      stampState.height = clamp(Math.round(natH * scale), STAMP_MIN_DIMENSION, STAMP_MAX_DIMENSION);
      recomputeStampPreview();
    });
  });

  stampDitherBtn.addEventListener('click', () => {
    if (!stampState) return;
    stampState.dither = !stampState.dither;
    recomputeStampPreview();
  });

  stampBuyCoinsBtn.addEventListener('click', () => {
    exitStampMode();
    openUnifiedShop('coins');
  });

  stampCancelBtn.addEventListener('click', () => {
    exitStampMode();
  });

  const handleStampInputChange = (): void => {
    if (!stampState) return;
    const nx = Number(stampInputX.value);
    const ny = Number(stampInputY.value);
    const nw = Number(stampInputW.value);
    const nh = Number(stampInputH.value);
    if (Number.isFinite(nx)) stampState.x = clamp(Math.round(nx), -MAX_COORD, MAX_COORD);
    if (Number.isFinite(ny)) stampState.y = clamp(Math.round(ny), -MAX_COORD, MAX_COORD);
    const nextW = Number.isFinite(nw)
      ? clamp(Math.round(nw), STAMP_MIN_DIMENSION, STAMP_MAX_DIMENSION)
      : stampState.width;
    const nextH = Number.isFinite(nh)
      ? clamp(Math.round(nh), STAMP_MIN_DIMENSION, STAMP_MAX_DIMENSION)
      : stampState.height;
    const sizeChanged = nextW !== stampState.width || nextH !== stampState.height;
    stampState.width = nextW;
    stampState.height = nextH;
    if (sizeChanged) {
      recomputeStampPreview();
    } else {
      syncStampPanel();
      scheduleRender();
    }
  };

  stampInputX.addEventListener('change', handleStampInputChange);
  stampInputY.addEventListener('change', handleStampInputChange);
  stampInputW.addEventListener('change', handleStampInputChange);
  stampInputH.addEventListener('change', handleStampInputChange);

  stampConfirmBtn.addEventListener('click', async () => {
    if (!stampState || stampState.isSubmitting || stampState.visiblePixels <= 0) {
      return;
    }
    stampState.isSubmitting = true;
    syncStampPanel();

    try {
      const pixelsBase64 = encodeUint8ToBase64(stampState.indices);
      const res = await applyImageStamp({
        file: stampState.file,
        height: stampState.height,
        pixelsBase64,
        width: stampState.width,
        x: stampState.x,
        y: stampState.y,
      });

      if (!res.ok) {
        if (typeof res.retryAfterSeconds === 'number' && res.retryAfterSeconds > 0) {
          stampCooldownUntilMs = Date.now() + res.retryAfterSeconds * 1000;
        }
        toast.error(res.error || i18n.t('common.error'));
        if (stampState) {
          stampState.isSubmitting = false;
          syncStampPanel();
        }
        return;
      }

      const nextCoins = Number(res.coinsBalance ?? res.coins_balance ?? coinsBalance);
      coinsBalance = nextCoins;
      if (currentUser) {
        setAuthState({ ...currentUser, coins_balance: nextCoins }, linkedAccounts);
      }
      if (typeof res.cooldownSeconds === 'number' && res.cooldownSeconds > 0) {
        stampCooldownUntilMs = Date.now() + res.cooldownSeconds * 1000;
      }
      renderCoinsHud();
      exitStampMode();
      toast.success(i18n.t('stamp.applied_success'));
      void refreshAllianceState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
      if (stampState) {
        stampState.isSubmitting = false;
        syncStampPanel();
      }
    }
  });

  panelCenterBtn.addEventListener('click', () => {
    if (activeOverlayRoom) {
      centerOnOverlay(activeOverlayRoom);
    }
  });

  panelVisBtn.addEventListener('click', () => {
    overlayHiddenLocally = !overlayHiddenLocally;
    syncOverlayPanel();
    scheduleRender();
  });

  panelExitBtn.addEventListener('click', () => {
    if (!activeOverlayRoom || !wsClient) return;
    const targetRoom = activeOverlayRoom;
    if (activeOverlayIsHost) {
      openConfirmModal({
        confirmText: i18n.t('overlays.close_room_btn'),
        description: i18n.t('overlays.close_confirm_desc', { title: targetRoom.title }),
        isDanger: true,
        title: i18n.t('overlays.close_confirm_title'),
        onConfirm() {
          wsClient.closeOverlayRoom(targetRoom.roomId);
          clearActiveOverlay();
        },
      });
    } else {
      wsClient.leaveOverlayRoom(targetRoom.roomId);
      clearActiveOverlay();
      toast.info(i18n.t('overlays.left_success'));
    }
  });

  panelOpacityRange.addEventListener('input', () => {
    if (!activeOverlayRoom) return;
    const nextOpacity = clamp(Number(panelOpacityRange.value) / 100, 0.05, 1);
    if (activeOverlayIsHost) {
      activeOverlayRoom.opacity = nextOpacity;
      syncOverlayPanel();
      scheduleRender();
      if (wsClient) {
        wsClient.updateOverlayRoom({
          opacity: nextOpacity,
          roomId: activeOverlayRoom.roomId,
        });
      }
    } else {
      viewerLocalOpacity = nextOpacity;
      syncOverlayPanel();
      scheduleRender();
    }
  });

  panelLockBtn.addEventListener('click', () => {
    if (!activeOverlayRoom || !activeOverlayIsHost || !wsClient) return;
    const nextLocked = !activeOverlayRoom.locked;
    activeOverlayRoom.locked = nextLocked;
    syncOverlayPanel();
    scheduleRender();
    wsClient.updateOverlayRoom({
      locked: nextLocked,
      roomId: activeOverlayRoom.roomId,
    });
  });

  panelPixelatedBtn.addEventListener('click', () => {
    if (!activeOverlayRoom || !activeOverlayIsHost || !wsClient) return;
    const nextPix = !activeOverlayRoom.pixelated;
    activeOverlayRoom.pixelated = nextPix;
    syncOverlayPanel();
    scheduleRender();
    wsClient.updateOverlayRoom({
      pixelated: nextPix,
      roomId: activeOverlayRoom.roomId,
    });
  });

  panelUploadBtn.addEventListener('click', () => {
    panelFileInput.click();
  });

  panelFileInput.addEventListener('change', async () => {
    const file = panelFileInput.files?.[0] || null;
    panelFileInput.value = '';
    if (!file || !activeOverlayRoom || !activeOverlayIsHost || !wsClient) return;
    const roomId = activeOverlayRoom.roomId;
    const objectUrl = URL.createObjectURL(file);
    let natW = 0;
    let natH = 0;
    await new Promise<void>((resolve) => {
      const probe = new Image();
      probe.onload = () => {
        natW = probe.naturalWidth || 0;
        natH = probe.naturalHeight || 0;
        resolve();
      };
      probe.onerror = () => resolve();
      probe.src = objectUrl;
    });
    URL.revokeObjectURL(objectUrl);

    try {
      const up = await uploadOverlayImage(file);
      if (!up.ok || !up.imageUrl || !up.imageKey) {
        toast.error(up.error || i18n.t('common.error'));
        return;
      }
      wsClient.updateOverlayRoom({
        imageS3Key: up.imageKey,
        imageUrl: up.imageUrl,
        naturalHeight: natH,
        naturalWidth: natW,
        roomId,
      });
      toast.success(i18n.t('overlays.image_replace_success'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
    }
  });

  const handleNumericBoxChange = (): void => {
    if (!activeOverlayRoom || !activeOverlayIsHost || !wsClient) return;
    const nextX = clamp(Math.round(Number(panelInputX.value) || 0), -MAX_COORD, MAX_COORD);
    const nextY = clamp(Math.round(Number(panelInputY.value) || 0), -MAX_COORD, MAX_COORD);
    const nextW = clamp(Math.round(Number(panelInputW.value) || MIN_OVERLAY_SIZE), MIN_OVERLAY_SIZE, MAX_OVERLAY_SIZE);
    const nextH = clamp(Math.round(Number(panelInputH.value) || MIN_OVERLAY_SIZE), MIN_OVERLAY_SIZE, MAX_OVERLAY_SIZE);
    activeOverlayRoom.x = nextX;
    activeOverlayRoom.y = nextY;
    activeOverlayRoom.width = nextW;
    activeOverlayRoom.height = nextH;
    syncOverlayPanel();
    scheduleRender();
    wsClient.updateOverlayRoom({
      height: nextH,
      roomId: activeOverlayRoom.roomId,
      width: nextW,
      x: nextX,
      y: nextY,
    });
  };
  panelInputX.addEventListener('change', handleNumericBoxChange);
  panelInputY.addEventListener('change', handleNumericBoxChange);
  panelInputW.addEventListener('change', handleNumericBoxChange);
  panelInputH.addEventListener('change', handleNumericBoxChange);

  goHqBtn.addEventListener('click', () => {
    if (myAlliance && myAlliance.hqPlaced) {
      teleportToHq(myAlliance);
    }
  });

  coinsPill.addEventListener('click', () => {
    openUnifiedShop('coins');
  });

  defineHqBtn.addEventListener('click', () => {
    if (myAlliance && myAlliance.myRole === 'leader' && !myAlliance.hqPlaced) {
      void startHqPlacementMode(myAlliance);
    }
  });

  hqBannerCancelBtn.addEventListener('click', () => {
    isPlacingHqFor = null;
    updateAllianceHud();
    scheduleRender();
  });

  const handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const rect = canvasEl.getBoundingClientRect();
    const cursorX = event.clientX - rect.left;
    const cursorY = event.clientY - rect.top;
    const zoomFactor = Math.exp(-event.deltaY * 0.0014);
    if (!applyZoomAtPoint(cursorX, cursorY, zoomFactor)) {
      return;
    }
    hoveredPixel = screenToPixel(event.clientX, event.clientY);
    if (hoveredPixel) {
      coordsText.textContent = `${hoveredPixel.x}, ${hoveredPixel.y}`;
    }
  };

  const handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.pointerType === 'mouse') {
      return;
    }
    if (activePointerId !== null) {
      return;
    }
    if (isPaletteOpen) {
      setPaletteOpen(false);
    }
    if (isColorPickerOpen) {
      setColorPickerOpen(false);
    }
    if (isGadgetsBarOpen) {
      setGadgetsBarOpen(false);
    }

    if (event.shiftKey && !isPlacingHqFor && !isEyedropperActive && armedGadgetId === null) {
      if (!board) {
        return;
      }
      if (!currentUser) {
        toast.info(i18n.t('canvas.login_to_draw'));
        return;
      }
      if (!isBoardWritable()) {
        toast.warning(i18n.t('canvas.read_only_badge'));
        return;
      }
      if (quota.isBlocked) {
        toast.error(i18n.t('canvas.blocked_error'));
        return;
      }
      const startPixel = screenToPixel(event.clientX, event.clientY);
      if (!startPixel) {
        return;
      }
      isShiftHeld = true;
      brushSelectMode = selectedPixels.has(pixelKey(startPixel.x, startPixel.y))
        ? 'deselect'
        : 'select';
      activePointerId = event.pointerId;
      brushLastPixel = startPixel;
      brushQuotaToastShown = false;
      hoveredPixel = startPixel;
      coordsText.textContent = `${startPixel.x}, ${startPixel.y}`;
      applyBrushPixel(startPixel.x, startPixel.y, brushSelectMode);
      syncMultiSelectVisuals();
      updateHudAndToolbar();
      scheduleRender();
      try {
        canvasEl.setPointerCapture(event.pointerId);
      } catch {}
      return;
    }

    const stampHit = detectStampHit(event.clientX, event.clientY);
    if (stampHit && stampState) {
      activePointerId = event.pointerId;
      stampDragMode = stampHit;
      stampDragStartClientX = event.clientX;
      stampDragStartClientY = event.clientY;
      stampDragOrigin = {
        height: stampState.height,
        width: stampState.width,
        x: stampState.x,
        y: stampState.y,
      };
      try {
        canvasEl.setPointerCapture(event.pointerId);
      } catch {}
      return;
    }

    const overlayHit = detectOverlayHit(event.clientX, event.clientY);
    if (overlayHit && activeOverlayRoom) {
      activePointerId = event.pointerId;
      overlayDragMode = overlayHit;
      overlayDragStartClientX = event.clientX;
      overlayDragStartClientY = event.clientY;
      overlayDragOrigin = {
        height: activeOverlayRoom.height,
        width: activeOverlayRoom.width,
        x: activeOverlayRoom.x,
        y: activeOverlayRoom.y,
      };
      try {
        canvasEl.setPointerCapture(event.pointerId);
      } catch {}
      return;
    }

    activePointerId = event.pointerId;
    isDragging = true;
    didDrag = false;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    dragStartPanX = panX;
    dragStartPanY = panY;
    try {
      canvasEl.setPointerCapture(event.pointerId);
    } catch {
      isDragging = true;
    }
  };

  const handlePointerMove = (event: PointerEvent): void => {
    if (stampDragMode && event.pointerId === activePointerId && stampState) {
      const dpx = (event.clientX - stampDragStartClientX) / zoom;
      const dpy = (event.clientY - stampDragStartClientY) / zoom;
      const natW = Math.max(1, stampState.img.naturalWidth || stampDragOrigin.width);
      const natH = Math.max(1, stampState.img.naturalHeight || stampDragOrigin.height);
      const nextBox = computeResizedBox(
        stampDragMode,
        stampDragOrigin,
        dpx,
        dpy,
        STAMP_MIN_DIMENSION,
        STAMP_MAX_DIMENSION,
        natW / natH,
        !event.altKey
      );
      const sizeChanged = nextBox.width !== stampState.width || nextBox.height !== stampState.height;
      stampState.x = nextBox.x;
      stampState.y = nextBox.y;
      stampState.width = nextBox.width;
      stampState.height = nextBox.height;
      if (sizeChanged) {
        recomputeStampPreview();
      } else {
        syncStampPanel();
        scheduleRender();
      }
      return;
    }

    if (overlayDragMode && event.pointerId === activePointerId && activeOverlayRoom) {
      const dpx = (event.clientX - overlayDragStartClientX) / zoom;
      const dpy = (event.clientY - overlayDragStartClientY) / zoom;
      const natAspect =
        activeOverlayRoom.naturalWidth > 0 && activeOverlayRoom.naturalHeight > 0
          ? activeOverlayRoom.naturalWidth / activeOverlayRoom.naturalHeight
          : 0;
      const nextBox = computeResizedBox(
        overlayDragMode,
        overlayDragOrigin,
        dpx,
        dpy,
        MIN_OVERLAY_SIZE,
        MAX_OVERLAY_SIZE,
        natAspect,
        !event.altKey
      );
      activeOverlayRoom.x = nextBox.x;
      activeOverlayRoom.y = nextBox.y;
      activeOverlayRoom.width = nextBox.width;
      activeOverlayRoom.height = nextBox.height;

      syncOverlayPanel();
      scheduleRender();
      scheduleOverlaySync();
      return;
    }

    if (brushSelectMode && event.pointerId === activePointerId) {
      const nextPixel = screenToPixel(event.clientX, event.clientY);
      if (nextPixel) {
        const hoverChanged =
          !hoveredPixel || hoveredPixel.x !== nextPixel.x || hoveredPixel.y !== nextPixel.y;
        hoveredPixel = nextPixel;
        coordsText.textContent = `${nextPixel.x}, ${nextPixel.y}`;
        const selectionChanged = brushLastPixel
          ? applyBrushLine(brushLastPixel, nextPixel, brushSelectMode)
          : applyBrushPixel(nextPixel.x, nextPixel.y, brushSelectMode);
        brushLastPixel = nextPixel;
        if (selectionChanged) {
          updateHudAndToolbar();
        }
        if (selectionChanged || hoverChanged) {
          scheduleRender();
        }
      }
      return;
    }

    if (isDragging && event.pointerId === activePointerId) {
      const dx = event.clientX - dragStartX;
      const dy = event.clientY - dragStartY;
      if (!didDrag && Math.hypot(dx, dy) >= 5) {
        didDrag = true;
        stage.classList.add('is-dragging');
      }
      if (didDrag) {
        panX = dragStartPanX + dx;
        panY = dragStartPanY + dy;
        clampPan();
        scheduleVisibleChunksFetch();
        scheduleRender();
        return;
      }
    }

    if (isShiftHeld && canStartMultiSelect()) {
      canvasEl.style.cursor = '';
    } else {
      const hoverHit =
        detectStampHit(event.clientX, event.clientY) ??
        detectOverlayHit(event.clientX, event.clientY);
      if (hoverHit === 'nw' || hoverHit === 'se') {
        canvasEl.style.cursor = 'nwse-resize';
      } else if (hoverHit === 'ne' || hoverHit === 'sw') {
        canvasEl.style.cursor = 'nesw-resize';
      } else if (hoverHit === 'move') {
        canvasEl.style.cursor = 'move';
      } else {
        canvasEl.style.cursor = '';
      }
    }

    const nextHover = screenToPixel(event.clientX, event.clientY);
    const prevX = hoveredPixel ? hoveredPixel.x : null;
    const prevY = hoveredPixel ? hoveredPixel.y : null;
    const nextX = nextHover ? nextHover.x : null;
    const nextY = nextHover ? nextHover.y : null;
    if (prevX !== nextX || prevY !== nextY) {
      hoveredPixel = nextHover;
      if (nextHover) {
        coordsText.textContent = `${nextHover.x}, ${nextHover.y}`;
        if (isEyedropperActive) {
          const sampled = sampleCanvasPixelHex(nextHover.x, nextHover.y);
          eyedropperHoverDot.style.backgroundColor = sampled;
          eyedropperHoverHex.textContent = sampled;
        }
      }
      if (isPlacingHqFor) {
        updateAllianceHud();
      }
      scheduleRender();
    }
  };

  const finishPointerDrag = (event: PointerEvent, allowClick: boolean): void => {
    if (event.pointerId !== activePointerId) {
      return;
    }
    if (stampDragMode) {
      stampDragMode = null;
      activePointerId = null;
      try {
        if (canvasEl.hasPointerCapture(event.pointerId)) {
          canvasEl.releasePointerCapture(event.pointerId);
        }
      } catch {}
      scheduleRender();
      return;
    }
    if (overlayDragMode) {
      overlayDragMode = null;
      activePointerId = null;
      try {
        if (canvasEl.hasPointerCapture(event.pointerId)) {
          canvasEl.releasePointerCapture(event.pointerId);
        }
      } catch {}
      if (overlaySyncTimer) {
        window.clearTimeout(overlaySyncTimer);
        overlaySyncTimer = 0;
      }
      flushOverlayTransformToWs();
      scheduleRender();
      return;
    }
    if (brushSelectMode) {
      brushSelectMode = null;
      brushLastPixel = null;
      brushQuotaToastShown = false;
      activePointerId = null;
      try {
        if (canvasEl.hasPointerCapture(event.pointerId)) {
          canvasEl.releasePointerCapture(event.pointerId);
        }
      } catch {}
      syncMultiSelectVisuals();
      hoveredPixel = screenToPixel(event.clientX, event.clientY);
      scheduleRender();
      return;
    }
    const wasDragged = didDrag;
    activePointerId = null;
    isDragging = false;
    didDrag = false;
    stage.classList.remove('is-dragging');
    try {
      if (canvasEl.hasPointerCapture(event.pointerId)) {
        canvasEl.releasePointerCapture(event.pointerId);
      }
    } catch {
      activePointerId = null;
    }

    if (allowClick && !wasDragged) {
      const clicked = screenToPixel(event.clientX, event.clientY);
      if (clicked) {
        handleCanvasClick(clicked);
      }
    } else {
      hoveredPixel = screenToPixel(event.clientX, event.clientY);
      scheduleVisibleChunksFetch();
      scheduleRender();
    }
  };

  const handlePointerUp = (event: PointerEvent): void => {
    finishPointerDrag(event, true);
  };

  const handlePointerCancel = (event: PointerEvent): void => {
    finishPointerDrag(event, false);
  };

  const handlePointerLeave = (): void => {
    if (!didDrag && hoveredPixel !== null) {
      hoveredPixel = null;
      scheduleRender();
    }
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (
      (event.key === 'r' || event.key === 'R') &&
      armedGadgetId === 'orbital_laser' &&
      !isEditableElementFocused() &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !document.querySelector('.modal-backdrop')
    ) {
      event.preventDefault();
      armedLaserOrientation = armedLaserOrientation === 'horizontal' ? 'vertical' : 'horizontal';
      syncGadgetTargetingVisuals();
      scheduleRender();
      return;
    }
    if (
      (event.key === 'i' || event.key === 'I') &&
      !isEditableElementFocused() &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      hasColorTools() &&
      !document.querySelector('.modal-backdrop')
    ) {
      event.preventDefault();
      setEyedropperActive(!isEyedropperActive);
      return;
    }
    if (event.key === 'Shift' && !isEditableElementFocused()) {
      isShiftHeld = true;
      syncMultiSelectVisuals();
      return;
    }
    if (event.key === 'Escape') {
      if (isGadgetsBarOpen) {
        setGadgetsBarOpen(false);
      } else if (armedGadgetId !== null) {
        disarmGadget();
      } else if (isColorPickerOpen) {
        setColorPickerOpen(false);
      } else if (isEyedropperActive) {
        setEyedropperActive(false);
      } else if (isPaletteOpen) {
        setPaletteOpen(false);
      } else if (isPixelInfoOpen) {
        setPixelInfoOpen(false);
      } else if (stampState && !document.querySelector('.modal-backdrop')) {
        exitStampMode();
      } else if (isPlacingHqFor && !document.querySelector('.modal-backdrop')) {
        isPlacingHqFor = null;
        updateAllianceHud();
        scheduleRender();
      } else if (selectedPixels.size > 0 && !document.querySelector('.modal-backdrop')) {
        selectedPixels.clear();
        updateHudAndToolbar();
        scheduleRender();
      }
    }
  };

  const handleKeyUp = (event: KeyboardEvent): void => {
    if (event.key === 'Shift') {
      isShiftHeld = false;
      syncMultiSelectVisuals();
    }
  };

  const handleWindowBlur = (): void => {
    isShiftHeld = false;
    syncMultiSelectVisuals();
  };

  const handleDocumentClick = (event: MouseEvent): void => {
    if (!isPaletteOpen && !isPixelInfoOpen && !isColorPickerOpen && !isGadgetsBarOpen) {
      return;
    }
    const target = event.target;
    if (target instanceof Node && !toolbarWrapEl.contains(target)) {
      if (isPaletteOpen) {
        setPaletteOpen(false);
      }
      if (isColorPickerOpen) {
        setColorPickerOpen(false);
      }
      if (isPixelInfoOpen) {
        setPixelInfoOpen(false);
      }
      if (isGadgetsBarOpen) {
        setGadgetsBarOpen(false);
      }
    }
  };

  canvasEl.addEventListener('wheel', handleWheel, { passive: false });
  canvasEl.addEventListener('pointerdown', handlePointerDown);
  canvasEl.addEventListener('pointermove', handlePointerMove);
  canvasEl.addEventListener('pointerup', handlePointerUp);
  canvasEl.addEventListener('pointercancel', handlePointerCancel);
  canvasEl.addEventListener('pointerleave', handlePointerLeave);
  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('blur', handleWindowBlur);
  document.addEventListener('click', handleDocumentClick);

  const resizeObserver = new ResizeObserver(() => {
    syncCanvasSize();
  });
  resizeObserver.observe(stage);

  const unsubscribeAuth = onAuthChange(() => {
    if (!currentUser) {
      clearActiveOverlay();
      exitStampMode();
      chatDrawer?.close();
      selectedCustomHex = null;
      setEyedropperActive(false);
      setColorPickerOpen(false);
      setGadgetsBarOpen(false);
      disarmGadget();
      userGadgets = {};
      gadgetCooldownUntilMs = {};
      unlockedItems.clear();
      rebuildPalette();
    }
    updateHudAndToolbar();
    void refreshAllianceState();
    void refreshCoinsBalance();
    if (wsClient) {
      wsClient.reconnectNow();
    }
  });

  const uiTicker = window.setInterval(() => {
    updateHudAndToolbar();
    if (stampState && stampCooldownUntilMs > 0) {
      syncStampPanel();
    }
    if (isGadgetsBarOpen) {
      const nowSec = Math.floor(Date.now() / 1000);
      if (nowSec !== lastGadgetBarRenderSec) {
        lastGadgetBarRenderSec = nowSec;
        renderGadgetsBar();
      }
    }
  }, 200);

  rebuildPalette();
  updateHudAndToolbar();
  void refreshAllianceState();
  void refreshCoinsBalance();

  if (wsClient) {
    wsClient.connect();
  }

  const initialQuery = new URLSearchParams(window.location.search);
  if (initialQuery.get('openShop') === 'coins') {
    initialQuery.delete('openShop');
    const cleanedSearch = initialQuery.toString();
    const nextUrl = `${window.location.pathname}${cleanedSearch ? `?${cleanedSearch}` : ''}`;
    window.history.replaceState({}, '', nextUrl);
    openUnifiedShop('coins');
  }

  registerViewCleanup(container, () => {
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (chunkFetchTimer !== 0) {
      window.clearTimeout(chunkFetchTimer);
      chunkFetchTimer = 0;
    }
    if (overlaySyncTimer !== 0) {
      window.clearTimeout(overlaySyncTimer);
      overlaySyncTimer = 0;
    }
    window.clearInterval(uiTicker);
    resizeObserver.disconnect();
    unsubscribeAuth();
    unsubscribeWsStatus();
    unsubscribeWsMessages();
    if (chatDrawer) {
      chatDrawer.destroy();
    }
    if (wsClient) {
      wsClient.destroy();
    }
    canvasEl.removeEventListener('wheel', handleWheel);
    canvasEl.removeEventListener('pointerdown', handlePointerDown);
    canvasEl.removeEventListener('pointermove', handlePointerMove);
    canvasEl.removeEventListener('pointerup', handlePointerUp);
    canvasEl.removeEventListener('pointercancel', handlePointerCancel);
    canvasEl.removeEventListener('pointerleave', handlePointerLeave);
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
    window.removeEventListener('blur', handleWindowBlur);
    document.removeEventListener('click', handleDocumentClick);
  });

  return container;
}

export {
  createHomeView
};
