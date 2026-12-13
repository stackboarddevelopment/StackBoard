import { CanvasWsClient, WsCanvasMeta, WsQuotaInfo, WsServerMessage } from '../services/canvas-ws.service.js';
import { currentUser, getApi, onAuthChange } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { registerViewCleanup } from '../utils/dom.util.js';
import { toast } from '../services/toast.service.js';

interface ActiveCanvasApiResponse {
  canvas: WsCanvasMeta | null;
  chunkSize: number;
  ok: boolean;
  wsUrl: string;
}

interface HoveredPixel {
  x: number;
  y: number;
}

interface LivePixelOverride {
  hexColor: string;
  revision: number;
}

const COOLDOWN_RING_RADIUS = 16;
const COOLDOWN_RING_CIRCUMFERENCE = 2 * Math.PI * COOLDOWN_RING_RADIUS;
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function setSvgIconName(svg: SVGSVGElement, iconName: string): void {
  const use = svg.querySelector('use');
  if (!use) {
    return;
  }
  const href = `/icons.svg#${iconName}`;
  if (use.getAttribute('href') === href) {
    return;
  }
  use.setAttribute('href', href);
  use.setAttributeNS(XLINK_NS, 'xlink:href', href);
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

function formatCountdownDuration(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (days > 0) {
    return `${days}d ${hh}h ${mm}m ${ss}s`;
  }
  return `${hh}:${mm}:${ss}`;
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

function pixelKey(x: number, y: number): string {
  return `${x},${y}`;
}

async function createHomeView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'home-canvas-container');

  const stage = document.createElement('div');
  stage.className = 'component-stage';
  stage.setAttribute('data-ref', 'canvas-stage');

  const hudEl = document.createElement('div');
  hudEl.className = 'component-stage__hud';
  hudEl.setAttribute('data-ref', 'canvas-hud');

  const statusPill = document.createElement('div');
  statusPill.className = 'component-stage__pill';
  statusPill.setAttribute('data-ref', 'canvas-status-pill');

  const statusDot = document.createElement('span');
  statusDot.className = 'component-stage__dot';
  statusDot.setAttribute('data-ref', 'canvas-ws-dot');

  const statusText = document.createElement('span');
  statusText.setAttribute('data-ref', 'canvas-ws-status');
  statusText.textContent = i18n.t('canvas.ws_connecting');

  statusPill.appendChild(statusDot);
  statusPill.appendChild(statusText);

  const countdownPill = document.createElement('div');
  countdownPill.className = 'component-stage__pill';
  countdownPill.setAttribute('data-ref', 'canvas-countdown-pill');
  countdownPill.style.display = 'none';
  countdownPill.appendChild(createSvgIcon('speed', 'component-stage__pill-icon'));
  const countdownText = document.createElement('span');
  countdownText.setAttribute('data-ref', 'canvas-countdown-text');
  countdownPill.appendChild(countdownText);

  const scheduledPill = document.createElement('div');
  scheduledPill.className = 'component-stage__pill';
  scheduledPill.setAttribute('data-ref', 'canvas-scheduled-pill');
  scheduledPill.style.display = 'none';
  const scheduledIcon = createSvgIcon('zoom_in', 'component-stage__pill-icon');
  const scheduledText = document.createElement('span');
  scheduledText.setAttribute('data-ref', 'canvas-scheduled-text');
  scheduledPill.appendChild(scheduledIcon);
  scheduledPill.appendChild(scheduledText);

  const readOnlyPill = document.createElement('div');
  readOnlyPill.className = 'component-stage__pill component-stage__pill--warning';
  readOnlyPill.setAttribute('data-ref', 'canvas-readonly-pill');
  readOnlyPill.style.display = 'none';
  readOnlyPill.textContent = i18n.t('canvas.read_only_badge');

  const guestNoticePill = document.createElement('div');
  guestNoticePill.className = 'component-stage__pill';
  guestNoticePill.setAttribute('data-ref', 'canvas-guest-pill');
  guestNoticePill.style.display = 'none';
  guestNoticePill.textContent = i18n.t('canvas.login_to_draw');

  const coordsPill = document.createElement('div');
  coordsPill.className = 'component-stage__pill';
  coordsPill.setAttribute('data-ref', 'canvas-coords-pill');
  const coordsText = document.createElement('span');
  coordsText.className = 'component-stage__coords';
  coordsText.setAttribute('data-ref', 'canvas-coords-text');
  coordsText.textContent = '0, 0';
  coordsPill.appendChild(coordsText);

  hudEl.appendChild(statusPill);
  hudEl.appendChild(countdownPill);
  hudEl.appendChild(scheduledPill);
  hudEl.appendChild(readOnlyPill);
  hudEl.appendChild(guestNoticePill);
  hudEl.appendChild(coordsPill);
  stage.appendChild(hudEl);

  const toolbarWrapEl = document.createElement('div');
  toolbarWrapEl.className = 'component-stage__toolbar-wrap is-hidden';
  toolbarWrapEl.setAttribute('data-ref', 'canvas-toolbar-wrap');

  const paletteBarEl = document.createElement('div');
  paletteBarEl.className = 'component-stage__palette-bar is-hidden';
  paletteBarEl.setAttribute('data-ref', 'canvas-palette');

  const dockEl = document.createElement('div');
  dockEl.className = 'component-stage__dock';
  dockEl.setAttribute('data-ref', 'canvas-dock');

  const colorTriggerBtn = document.createElement('button');
  colorTriggerBtn.type = 'button';
  colorTriggerBtn.className = 'component-stage__color-trigger';
  colorTriggerBtn.setAttribute('data-ref', 'btn-toggle-palette');
  colorTriggerBtn.setAttribute('aria-label', i18n.t('canvas.colors_btn'));
  colorTriggerBtn.title = i18n.t('canvas.colors_btn');

  const colorDotEl = document.createElement('span');
  colorDotEl.className = 'component-stage__color-dot';
  colorDotEl.setAttribute('data-ref', 'canvas-active-color-dot');
  colorTriggerBtn.appendChild(colorDotEl);

  const actionBtn = document.createElement('button');
  actionBtn.type = 'button';
  actionBtn.className = 'component-stage__main-btn';
  actionBtn.setAttribute('data-ref', 'btn-canvas-action');

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'component-stage__clear-btn is-hidden';
  clearBtn.setAttribute('data-ref', 'btn-canvas-clear');
  clearBtn.setAttribute('aria-label', i18n.t('canvas.clear_selection'));
  clearBtn.title = i18n.t('canvas.clear_selection');
  clearBtn.appendChild(createSvgIcon('close', 'component-stage__clear-icon'));

  const cooldownBtn = document.createElement('button');
  cooldownBtn.type = 'button';
  cooldownBtn.className = 'component-stage__cooldown';
  cooldownBtn.setAttribute('data-ref', 'btn-canvas-cooldown');
  cooldownBtn.setAttribute('aria-label', i18n.t('canvas.cooldown_ready'));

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
  dockEl.appendChild(clearBtn);
  dockEl.appendChild(cooldownBtn);

  toolbarWrapEl.appendChild(paletteBarEl);
  toolbarWrapEl.appendChild(dockEl);
  stage.appendChild(toolbarWrapEl);

  let board: WsCanvasMeta | null = null;
  let chunkSize = 64;
  let wsUrl = '';
  let loadFailed = false;

  try {
    const res = await getApi<ActiveCanvasApiResponse>('/api/canvas/active');
    if (res && res.ok) {
      board = res.canvas;
      chunkSize = res.chunkSize || 64;
      wsUrl = res.wsUrl || '';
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

  const offscreen = document.createElement('canvas');
  offscreen.width = board.width;
  offscreen.height = board.height;
  const offCtx = offscreen.getContext('2d');
  if (offCtx) {
    offCtx.clearRect(0, 0, board.width, board.height);
  }

  const loadedChunks = new Map<string, number>();
  const pendingChunks = new Set<string>();
  const liveOverrides = new Map<string, LivePixelOverride>();
  const selectedPixels = new Map<string, HoveredPixel>();
  let selectedColorIndex = board.palette.length > 0 ? board.palette[0].colorIndex : 0;
  let isPaletteOpen = false;
  let isSubmitting = false;
  let quota: WsQuotaInfo = {
    available: board.pixelBatchLimit,
    blockedUntil: null,
    isBlocked: false,
    maxBatch: board.pixelBatchLimit,
    nextRechargeSeconds: 0,
    rechargeSeconds: board.pixelRechargeSeconds
  };
  let quotaSyncedAt = performance.now();
  let quotaNextRechargeMs = 0;

  let viewportWidth = 0;
  let viewportHeight = 0;
  let zoom = 1;
  let minZoom = 0.25;
  let maxZoom = 48;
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

  function renderBoltCooldownIcon(): void {
    if (cooldownLabelEl.getAttribute('data-state') === 'bolt') {
      return;
    }
    cooldownLabelEl.setAttribute('data-state', 'bolt');
    cooldownLabelEl.textContent = '';
    cooldownLabelEl.appendChild(createSvgIcon('bolt', 'component-stage__cooldown-icon'));
  }

  function updateColorTriggerDot(): void {
    if (!board) {
      return;
    }
    const found = board.palette.find((p) => p.colorIndex === selectedColorIndex) || board.palette[0];
    colorDotEl.style.backgroundColor = found ? found.hexColor : '#09090b';
  }

  function setPaletteOpen(open: boolean): void {
    isPaletteOpen = open;
    paletteBarEl.classList.toggle('is-hidden', !open);
    colorTriggerBtn.classList.toggle('is-active', open);
    colorTriggerBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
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
      cooldownBtn.title = i18n.t('canvas.cooldown_ready');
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
    cooldownBtn.title = i18n.t('canvas.quota_recharging', { seconds: String(remainingSeconds) });
  }

  function updateCountdownHud(): void {
    if (!board || !board.endsAt) {
      countdownPill.style.display = 'none';
    } else {
      const endMs = Date.parse(board.endsAt);
      if (Number.isNaN(endMs)) {
        countdownPill.style.display = 'none';
      } else {
        countdownPill.style.display = '';
        const remainingMs = endMs - Date.now();
        if (remainingMs <= 0) {
          countdownText.textContent = i18n.t('canvas.ended_badge');
        } else {
          countdownText.textContent = i18n.t('canvas.ends_in', { time: formatCountdownDuration(remainingMs) });
        }
      }
    }

    const actions = board?.scheduledActions || [];
    const nextAction = actions.find((item) => !Number.isNaN(Date.parse(item.scheduledAt)));
    if (!nextAction) {
      scheduledPill.style.display = 'none';
      return;
    }

    const targetMs = Date.parse(nextAction.scheduledAt);
    const remainingActionMs = targetMs - Date.now();
    scheduledPill.style.display = '';
    if (nextAction.actionType === 'reset') {
      setSvgIconName(scheduledIcon, 'autorenew');
      scheduledText.textContent =
        remainingActionMs <= 0
          ? i18n.t('canvas.reset_soon')
          : i18n.t('canvas.reset_in', { time: formatCountdownDuration(remainingActionMs) });
      return;
    }

    setSvgIconName(scheduledIcon, 'zoom_in');
    if (remainingActionMs <= 0) {
      scheduledText.textContent = i18n.t('canvas.expand_soon');
      return;
    }
    const sizeLabel =
      nextAction.targetWidth && nextAction.targetHeight
        ? `${nextAction.targetWidth}×${nextAction.targetHeight}`
        : '';
    scheduledText.textContent = i18n.t('canvas.expand_in', {
      size: sizeLabel,
      time: formatCountdownDuration(remainingActionMs)
    });
  }

  function isBoardWritable(): boolean {
    if (!board || board.isReadOnly || board.status !== 'active') {
      return false;
    }
    if (board.endsAt) {
      const endMs = Date.parse(board.endsAt);
      if (!Number.isNaN(endMs) && endMs <= Date.now()) {
        return false;
      }
    }
    return true;
  }

  function updateHudAndToolbar(): void {
    if (!board) {
      return;
    }
    advanceQuotaFromClock();

    const writable = isBoardWritable();
    readOnlyPill.style.display = writable ? 'none' : '';
    guestNoticePill.style.display = currentUser ? 'none' : '';

    const canShowToolbar = Boolean(currentUser);
    toolbarWrapEl.classList.toggle('is-hidden', !canShowToolbar);
    if (!canShowToolbar && isPaletteOpen) {
      setPaletteOpen(false);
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
    updateCountdownHud();
  }

  function rebuildPalette(): void {
    paletteBarEl.innerHTML = '';
    if (!board) {
      return;
    }
    if (!board.palette.some((c) => c.colorIndex === selectedColorIndex) && board.palette.length > 0) {
      selectedColorIndex = board.palette[0].colorIndex;
    }
    for (const entry of board.palette) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'component-stage__swatch';
      if (entry.colorIndex === selectedColorIndex) {
        btn.classList.add('is-selected');
      }
      btn.style.backgroundColor = entry.hexColor;
      btn.title = `${entry.name} (${entry.hexColor})`;
      btn.setAttribute('aria-label', `${entry.name} (${entry.hexColor})`);
      btn.setAttribute('data-color-index', String(entry.colorIndex));
      btn.addEventListener('click', () => {
        selectedColorIndex = entry.colorIndex;
        for (const el of paletteBarEl.querySelectorAll('.component-stage__swatch')) {
          el.classList.toggle('is-selected', el === btn);
        }
        updateColorTriggerDot();
        setPaletteOpen(false);
      });
      paletteBarEl.appendChild(btn);
    }
    updateColorTriggerDot();
  }

  function applyChunkData(cx: number, cy: number, width: number, height: number, revision: number, bytes: Uint8Array): void {
    if (!board || !offCtx) {
      return;
    }
    const imgData = offCtx.createImageData(width, height);
    const paletteRgb = new Map<number, [number, number, number]>();
    for (const p of board.palette) {
      paletteRgb.set(p.colorIndex, hexToRgbTuple(p.hexColor));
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

    offCtx.putImageData(imgData, startX, startY);
    const cKey = `${cx}:${cy}`;
    loadedChunks.set(cKey, revision);
    pendingChunks.delete(cKey);
  }

  function paintSinglePixel(x: number, y: number, hexColor: string, revision: number): void {
    if (!board || !offCtx) {
      return;
    }
    if (x < 0 || y < 0 || x >= board.width || y >= board.height) {
      return;
    }
    liveOverrides.set(pixelKey(x, y), { hexColor, revision });
    offCtx.fillStyle = hexColor;
    offCtx.fillRect(x, y, 1, 1);
  }

  function resetOffscreenBoard(nextWidth: number, nextHeight: number): void {
    offscreen.width = nextWidth;
    offscreen.height = nextHeight;
    if (offCtx) {
      offCtx.clearRect(0, 0, nextWidth, nextHeight);
    }
    loadedChunks.clear();
    pendingChunks.clear();
    liveOverrides.clear();
    selectedPixels.clear();
  }

  function computeFitZoom(w: number, h: number): number {
    if (!board || w <= 0 || h <= 0) {
      return 1;
    }
    const fitX = w / board.width;
    const fitY = h / board.height;
    return clamp(Math.min(fitX, fitY) * 0.86, 0.25, 24);
  }

  function resetView(): void {
    if (!board || viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }
    const fit = computeFitZoom(viewportWidth, viewportHeight);
    zoom = fit;
    minZoom = clamp(fit * 0.35, 0.15, 2);
    maxZoom = clamp(Math.max(48, Math.min(viewportWidth, viewportHeight) * 0.12), 24, 96);
    panX = (viewportWidth - board.width * zoom) / 2;
    panY = (viewportHeight - board.height * zoom) / 2;
  }

  function clampPan(): void {
    if (!board || viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }
    const margin = 48;
    const boardW = board.width * zoom;
    const boardH = board.height * zoom;
    panX = clamp(panX, margin - boardW, viewportWidth - margin);
    panY = clamp(panY, margin - boardH, viewportHeight - margin);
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
    if (px < 0 || py < 0 || px >= board.width || py >= board.height) {
      return null;
    }
    return { x: px, y: py };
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
      if (!board || viewportWidth <= 0 || viewportHeight <= 0) {
        return;
      }
      const startPx = Math.max(0, Math.floor(-panX / zoom));
      const startPy = Math.max(0, Math.floor(-panY / zoom));
      const endPx = Math.min(board.width - 1, Math.floor((viewportWidth - panX) / zoom));
      const endPy = Math.min(board.height - 1, Math.floor((viewportHeight - panY) / zoom));
      if (endPx < startPx || endPy < startPy) {
        return;
      }
      const minCx = Math.floor(startPx / chunkSize);
      const minCy = Math.floor(startPy / chunkSize);
      const maxCx = Math.floor(endPx / chunkSize);
      const maxCy = Math.floor(endPy / chunkSize);
      const missing: Array<{ cx: number; cy: number }> = [];
      for (let cy = minCy; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const key = `${cx}:${cy}`;
          if (!loadedChunks.has(key) && !pendingChunks.has(key)) {
            pendingChunks.add(key);
            missing.push({ cx, cy });
          }
        }
      }
      if (missing.length > 0) {
        wsClient.requestChunks(missing);
      }
    }, 30);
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

  function drawPixelGridLines(originX: number, originY: number, drawWidth: number, drawHeight: number): void {
    if (!ctx || !board || zoom < 2.2) {
      return;
    }
    const visStartX = Math.max(0, Math.floor(-originX / zoom));
    const visStartY = Math.max(0, Math.floor(-originY / zoom));
    const visEndX = Math.min(board.width, Math.ceil((viewportWidth - originX) / zoom));
    const visEndY = Math.min(board.height, Math.ceil((viewportHeight - originY) / zoom));
    if (visEndX <= visStartX || visEndY <= visStartY) {
      return;
    }

    const leftBound = originX + visStartX * zoom;
    const rightBound = originX + visEndX * zoom;
    const topBound = originY + visStartY * zoom;
    const bottomBound = originY + visEndY * zoom;

    ctx.save();
    ctx.beginPath();
    ctx.rect(originX, originY, drawWidth, drawHeight);
    ctx.clip();
    ctx.beginPath();
    for (let x = visStartX; x <= visEndX; x++) {
      const gx = Math.round(originX + x * zoom) + 0.5;
      ctx.moveTo(gx, topBound);
      ctx.lineTo(gx, bottomBound);
    }
    for (let y = visStartY; y <= visEndY; y++) {
      const gy = Math.round(originY + y * zoom) + 0.5;
      ctx.moveTo(leftBound, gy);
      ctx.lineTo(rightBound, gy);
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

    ctx.clearRect(0, 0, viewportWidth, viewportHeight);

    const drawWidth = board.width * zoom;
    const drawHeight = board.height * zoom;
    const originX = Math.round(panX);
    const originY = Math.round(panY);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(originX, originY, drawWidth, drawHeight);

    drawPixelGridLines(originX, originY, drawWidth, drawHeight);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offscreen, originX, originY, drawWidth, drawHeight);
    ctx.restore();

    const outlineCells = new Map<string, HoveredPixel>(selectedPixels);
    if (hoveredPixel && !didDrag) {
      outlineCells.set(pixelKey(hoveredPixel.x, hoveredPixel.y), hoveredPixel);
    }
    strokeMergedOutline(outlineCells, originX, originY);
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

  function handleCanvasClick(pixel: HoveredPixel): void {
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

  const unsubscribeWsStatus = wsClient
    ? wsClient.onStatus((status) => {
        statusDot.classList.toggle('is-connected', status === 'connected');
        if (status === 'connected') {
          statusText.textContent = i18n.t('canvas.ws_connected');
          scheduleVisibleChunksFetch();
        } else if (status === 'connecting') {
          statusText.textContent = i18n.t('canvas.ws_connecting');
        } else {
          statusText.textContent = i18n.t('canvas.ws_disconnected');
        }
      })
    : () => {};

  const unsubscribeWsMessages = wsClient
    ? wsClient.onMessage((msg: WsServerMessage) => {
        if (msg.type === 'welcome') {
          if (!msg.canvas) {
            return;
          }
          const nextBoard = msg.canvas;
          board = nextBoard;
          chunkSize = msg.chunkSize || 64;
          if (msg.quota) {
            syncQuotaClock(msg.quota);
          }
          if (nextBoard.width !== offscreen.width || nextBoard.height !== offscreen.height) {
            resetOffscreenBoard(nextBoard.width, nextBoard.height);
            resetView();
          }
          rebuildPalette();
          updateHudAndToolbar();
          scheduleVisibleChunksFetch();
          scheduleRender();
          return;
        }

        if (msg.type === 'chunk_data') {
          if (!board || msg.canvasId !== board.id || msg.generation !== board.generation) {
            return;
          }
          const bytes = decodeBase64Bytes(msg.data);
          applyChunkData(msg.cx, msg.cy, msg.width, msg.height, msg.revision, bytes);
          scheduleRender();
          return;
        }

        if (msg.type === 'pixels_placed') {
          if (!board || msg.canvasId !== board.id || msg.generation !== board.generation) {
            return;
          }
          for (const px of msg.pixels) {
            paintSinglePixel(px.x, px.y, px.hexColor, msg.revision);
          }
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
          rebuildPalette();
          updateHudAndToolbar();
          scheduleRender();
          return;
        }

        if (msg.type === 'canvas_reset') {
          if (!msg.canvas) {
            return;
          }
          const nextBoard = msg.canvas;
          board = nextBoard;
          resetOffscreenBoard(nextBoard.width, nextBoard.height);
          rebuildPalette();
          resetView();
          updateHudAndToolbar();
          scheduleVisibleChunksFetch();
          scheduleRender();
          return;
        }

        if (msg.type === 'canvas_expanded') {
          if (!msg.canvas) {
            return;
          }
          const nextBoard = msg.canvas;
          const prevCanvas = document.createElement('canvas');
          prevCanvas.width = offscreen.width;
          prevCanvas.height = offscreen.height;
          const prevCtx = prevCanvas.getContext('2d');
          if (prevCtx) {
            prevCtx.drawImage(offscreen, 0, 0);
          }
          board = nextBoard;
          offscreen.width = nextBoard.width;
          offscreen.height = nextBoard.height;
          if (offCtx) {
            offCtx.clearRect(0, 0, nextBoard.width, nextBoard.height);
            offCtx.drawImage(prevCanvas, 0, 0);
          }
          loadedChunks.clear();
          pendingChunks.clear();
          selectedPixels.clear();
          rebuildPalette();
          clampPan();
          updateHudAndToolbar();
          scheduleVisibleChunksFetch();
          scheduleRender();
          return;
        }

        if (msg.type === 'canvas_switched') {
          if (!msg.canvas) {
            selectedPixels.clear();
            updateHudAndToolbar();
            return;
          }
          board = msg.canvas;
          resetOffscreenBoard(board.width, board.height);
          rebuildPalette();
          resetView();
          updateHudAndToolbar();
          scheduleVisibleChunksFetch();
          scheduleRender();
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

        if (msg.type === 'error') {
          isSubmitting = false;
          if (msg.quota) {
            syncQuotaClock(msg.quota);
          }
          toast.error(msg.message || i18n.t('canvas.place_failed'));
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
    const payload = Array.from(selectedPixels.values()).map((p) => ({
      colorIndex: selectedColorIndex,
      x: p.x,
      y: p.y
    }));
    isSubmitting = true;
    updateHudAndToolbar();
    const sent = wsClient.placePixels(board.id, board.generation, payload);
    if (!sent) {
      isSubmitting = false;
      toast.error(i18n.t('canvas.ws_disconnected'));
      updateHudAndToolbar();
    }
  }

  colorTriggerBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    setPaletteOpen(!isPaletteOpen);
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

  clearBtn.addEventListener('click', () => {
    selectedPixels.clear();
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

  const handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const rect = canvasEl.getBoundingClientRect();
    const cursorX = event.clientX - rect.left;
    const cursorY = event.clientY - rect.top;
    const zoomFactor = Math.exp(-event.deltaY * 0.0014);
    const nextZoom = clamp(zoom * zoomFactor, minZoom, maxZoom);
    if (nextZoom === zoom) {
      return;
    }
    const scale = nextZoom / zoom;
    panX = cursorX - (cursorX - panX) * scale;
    panY = cursorY - (cursorY - panY) * scale;
    zoom = nextZoom;
    clampPan();
    hoveredPixel = screenToPixel(event.clientX, event.clientY);
    if (hoveredPixel) {
      coordsText.textContent = `${hoveredPixel.x}, ${hoveredPixel.y}`;
    }
    scheduleVisibleChunksFetch();
    scheduleRender();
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

    const nextHover = screenToPixel(event.clientX, event.clientY);
    const prevX = hoveredPixel ? hoveredPixel.x : -1;
    const prevY = hoveredPixel ? hoveredPixel.y : -1;
    const nextX = nextHover ? nextHover.x : -1;
    const nextY = nextHover ? nextHover.y : -1;
    if (prevX !== nextX || prevY !== nextY) {
      hoveredPixel = nextHover;
      if (nextHover) {
        coordsText.textContent = `${nextHover.x}, ${nextHover.y}`;
      }
      scheduleRender();
    }
  };

  const finishPointerDrag = (event: PointerEvent, allowClick: boolean): void => {
    if (event.pointerId !== activePointerId) {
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
    if (event.key === 'Escape' && isPaletteOpen) {
      setPaletteOpen(false);
    }
  };

  const handleDocumentClick = (event: MouseEvent): void => {
    if (!isPaletteOpen) {
      return;
    }
    const target = event.target;
    if (target instanceof Node && !toolbarWrapEl.contains(target)) {
      setPaletteOpen(false);
    }
  };

  canvasEl.addEventListener('wheel', handleWheel, { passive: false });
  canvasEl.addEventListener('pointerdown', handlePointerDown);
  canvasEl.addEventListener('pointermove', handlePointerMove);
  canvasEl.addEventListener('pointerup', handlePointerUp);
  canvasEl.addEventListener('pointercancel', handlePointerCancel);
  canvasEl.addEventListener('pointerleave', handlePointerLeave);
  window.addEventListener('keydown', handleKeyDown);
  document.addEventListener('click', handleDocumentClick);

  const resizeObserver = new ResizeObserver(() => {
    syncCanvasSize();
  });
  resizeObserver.observe(stage);

  const unsubscribeAuth = onAuthChange(() => {
    updateHudAndToolbar();
    if (wsClient) {
      wsClient.reconnectNow();
    }
  });

  const uiTicker = window.setInterval(() => {
    updateHudAndToolbar();
  }, 200);

  rebuildPalette();
  updateHudAndToolbar();

  if (wsClient) {
    wsClient.connect();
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
    window.clearInterval(uiTicker);
    resizeObserver.disconnect();
    unsubscribeAuth();
    unsubscribeWsStatus();
    unsubscribeWsMessages();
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
    document.removeEventListener('click', handleDocumentClick);
  });

  return container;
}

export {
  createHomeView
};
