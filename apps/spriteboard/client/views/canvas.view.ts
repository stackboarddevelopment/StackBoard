import type { CanvasItem, PixelPlacement, RechargeState } from '../types/canvas.types.js';
import { connectCanvasRoom, decodeSnapshotFrame, type CanvasSnapshotFrame } from '../services/canvas-ws.service.js';
import { currentUser, fetchCanvasByUuidApi } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { toast } from '../services/toast.service.js';

interface PixelCoord {
  x: number;
  y: number;
}

const CLICK_DRAG_THRESHOLD_PX = 5;
const MAX_SCALE = 64;
const MIN_VISIBLE_EDGE_PX = 64;
const RADIAL_RADIUS = 14;
const RADIAL_CIRCUMFERENCE = 2 * Math.PI * RADIAL_RADIUS;
const SVG_NS = 'http://www.w3.org/2000/svg';
const ZOOM_LERP_FACTOR = 0.24;

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

function formatCountdownDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (days > 0) {
    return `${days}d ${padTwo(hours)}h ${padTwo(mins)}m ${padTwo(secs)}s`;
  }
  return `${padTwo(hours)}:${padTwo(mins)}:${padTwo(secs)}`;
}

function formatScheduledDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(i18n.getLanguage() || 'es', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function normalizeHexColor(hex: string): string {
  const clean = hex.trim().toUpperCase();
  if (/^#[0-9A-F]{3}$/.test(clean)) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return clean;
}

function resolveDefaultColor(palette: string[]): string {
  const normalized = palette.map(normalizeHexColor).filter(Boolean);
  const black = normalized.find((c) => c === '#000000');
  return black || normalized[0] || '#000000';
}

function mountStateMessage(container: HTMLElement, titleKey: string, descKey: string): void {
  container.innerHTML = `
    <div class="component-viewport__state" data-ref="canvas-state">
      <div class="component-empty-state" data-ref="canvas-empty-state">
        <h2 class="component-empty-state-title" data-ref="canvas-state-title">${escapeHtml(i18n.t(titleKey))}</h2>
        <p class="component-empty-state-desc" data-ref="canvas-state-desc">${escapeHtml(i18n.t(descKey))}</p>
      </div>
    </div>
  `;
}

function mountScheduledState(
  container: HTMLElement,
  canvasData: CanvasItem,
  navigate?: (path: string) => void
): void {
  const formattedDate = formatScheduledDate(canvasData.startDate);
  container.innerHTML = `
    <div class="component-viewport__state" data-ref="canvas-scheduled-state">
      <div class="component-empty-state component-scheduled-state" data-ref="canvas-empty-state">
        <span class="component-badge component-badge--neutral" data-ref="canvas-scheduled-name">${escapeHtml(canvasData.name)}</span>
        <h2 class="component-empty-state-title" data-ref="canvas-state-title">${escapeHtml(i18n.t('canvas.scheduled_title'))}</h2>
        <p class="component-empty-state-desc" data-ref="canvas-state-desc">${escapeHtml(i18n.t('canvas.scheduled_desc', { date: formattedDate }))}</p>
        <button type="button" class="component-button component-button--h36 component-button--black" data-ref="btn-scheduled-back">${escapeHtml(i18n.t('canvas.scheduled_back'))}</button>
      </div>
    </div>
  `;
  container.querySelector<HTMLButtonElement>('[data-ref="btn-scheduled-back"]')?.addEventListener('click', () => {
    navigate?.('/');
  });
}

function attachCanvasViewport(viewport: HTMLElement, canvasData: CanvasItem, wsBaseUrl: string): void {
  const boardWidth = Math.max(1, Math.floor(canvasData.width));
  const boardHeight = Math.max(1, Math.floor(canvasData.height));
  const paletteColors = canvasData.palette.length > 0 ? canvasData.palette.map(normalizeHexColor) : ['#000000'];
  let selectedColor = resolveDefaultColor(paletteColors);
  let isArchived = canvasData.lifecycleState === 'ARCHIVED';

  const surface = document.createElement('canvas');
  surface.className = 'component-viewport__surface';
  surface.setAttribute('data-ref', 'canvas-surface');
  surface.setAttribute('role', 'img');
  surface.setAttribute('aria-label', i18n.t('canvas.aria_viewport', { name: canvasData.name }));
  viewport.innerHTML = '';
  viewport.appendChild(surface);

  const hud = document.createElement('div');
  hud.className = 'component-hud';
  hud.setAttribute('data-ref', 'canvas-hud');

  const hudLeftStack = document.createElement('div');
  hudLeftStack.className = 'component-hud__stack';
  hudLeftStack.setAttribute('data-ref', 'canvas-hud-stack');

  const nameBadge = document.createElement('div');
  nameBadge.className = 'component-hud__badge';
  nameBadge.setAttribute('data-ref', 'canvas-hud-name');
  nameBadge.textContent = canvasData.name;

  const statusBadge = document.createElement('div');
  statusBadge.className = 'component-hud__badge is-hidden';
  statusBadge.setAttribute('data-ref', 'canvas-hud-status');

  const coordsBadge = document.createElement('div');
  coordsBadge.className = 'component-hud__badge component-hud__badge--top-right component-hud__badge--mono';
  coordsBadge.setAttribute('data-ref', 'canvas-hud-coords');
  coordsBadge.textContent = '(-, -)';

  hudLeftStack.appendChild(nameBadge);
  hudLeftStack.appendChild(statusBadge);
  hud.appendChild(hudLeftStack);
  hud.appendChild(coordsBadge);
  viewport.appendChild(hud);

  const toolbar = document.createElement('div');
  toolbar.className = 'component-toolbar';
  toolbar.setAttribute('data-ref', 'canvas-toolbar');

  const colorDrawer = document.createElement('div');
  colorDrawer.className = 'component-toolbar__drawer';
  colorDrawer.setAttribute('data-ref', 'canvas-color-drawer');
  colorDrawer.setAttribute('role', 'group');
  colorDrawer.setAttribute('aria-label', i18n.t('canvas.color_drawer_label'));

  const swatchButtons: HTMLButtonElement[] = [];
  for (const color of paletteColors) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = `component-toolbar__swatch${color === selectedColor ? ' is-active' : ''}`;
    swatch.setAttribute('data-ref', 'canvas-color-swatch');
    swatch.setAttribute('data-color', color);
    swatch.setAttribute('aria-label', color);
    swatch.setAttribute('aria-pressed', color === selectedColor ? 'true' : 'false');
    swatch.style.backgroundColor = color;
    colorDrawer.appendChild(swatch);
    swatchButtons.push(swatch);
  }

  const toolbarBar = document.createElement('div');
  toolbarBar.className = 'component-toolbar__bar';
  toolbarBar.setAttribute('data-ref', 'canvas-toolbar-bar');

  const colorToggleBtn = document.createElement('button');
  colorToggleBtn.type = 'button';
  colorToggleBtn.className = 'component-toolbar__color-btn';
  colorToggleBtn.setAttribute('data-ref', 'btn-toggle-palette');
  colorToggleBtn.setAttribute('data-tooltip', i18n.t('canvas.color_picker_tooltip'));
  colorToggleBtn.setAttribute('aria-label', i18n.t('canvas.color_picker_tooltip'));
  colorToggleBtn.setAttribute('aria-expanded', 'false');

  const activeColorDot = document.createElement('span');
  activeColorDot.className = 'component-toolbar__color-dot';
  activeColorDot.setAttribute('data-ref', 'active-color-dot');
  activeColorDot.style.backgroundColor = selectedColor;
  colorToggleBtn.appendChild(activeColorDot);

  const actionBtn = document.createElement('button');
  actionBtn.type = 'button';
  actionBtn.className = 'component-toolbar__action';
  actionBtn.setAttribute('data-ref', 'btn-canvas-action');

  const rechargeIndicator = document.createElement('div');
  rechargeIndicator.className = 'component-toolbar__recharge';
  rechargeIndicator.setAttribute('data-ref', 'canvas-recharge-indicator');

  const radialSvg = document.createElementNS(SVG_NS, 'svg');
  radialSvg.setAttribute('class', 'component-toolbar__radial');
  radialSvg.setAttribute('viewBox', '0 0 36 36');
  radialSvg.setAttribute('aria-hidden', 'true');

  const radialTrack = document.createElementNS(SVG_NS, 'circle');
  radialTrack.setAttribute('class', 'component-toolbar__radial-track');
  radialTrack.setAttribute('cx', '18');
  radialTrack.setAttribute('cy', '18');
  radialTrack.setAttribute('r', String(RADIAL_RADIUS));

  const radialFill = document.createElementNS(SVG_NS, 'circle');
  radialFill.setAttribute('class', 'component-toolbar__radial-fill');
  radialFill.setAttribute('data-ref', 'canvas-recharge-ring');
  radialFill.setAttribute('cx', '18');
  radialFill.setAttribute('cy', '18');
  radialFill.setAttribute('r', String(RADIAL_RADIUS));
  radialFill.style.strokeDasharray = `${RADIAL_CIRCUMFERENCE} ${RADIAL_CIRCUMFERENCE}`;
  radialFill.style.strokeDashoffset = '0';

  radialSvg.appendChild(radialTrack);
  radialSvg.appendChild(radialFill);

  const rechargeCountEl = document.createElement('span');
  rechargeCountEl.className = 'component-toolbar__recharge-count';
  rechargeCountEl.setAttribute('data-ref', 'canvas-recharge-count');
  rechargeCountEl.textContent = String(canvasData.pixelBatchLimit);

  rechargeIndicator.appendChild(radialSvg);
  rechargeIndicator.appendChild(rechargeCountEl);

  toolbarBar.appendChild(colorToggleBtn);
  toolbarBar.appendChild(actionBtn);
  toolbarBar.appendChild(rechargeIndicator);

  toolbar.appendChild(colorDrawer);
  toolbar.appendChild(toolbarBar);
  viewport.appendChild(toolbar);

  const displayCtx = surface.getContext('2d');
  if (!displayCtx) return;

  const bufferCanvas = document.createElement('canvas');
  bufferCanvas.width = boardWidth;
  bufferCanvas.height = boardHeight;
  const bufferCtx = bufferCanvas.getContext('2d');
  if (!bufferCtx) return;

  bufferCtx.fillStyle = '#FFFFFF';
  bufferCtx.fillRect(0, 0, boardWidth, boardHeight);

  let viewportWidth = 0;
  let viewportHeight = 0;
  let dpr = typeof window !== 'undefined' ? Math.max(1, window.devicePixelRatio || 1) : 1;
  let hasInitialFit = false;

  let scale = 1;
  let targetScale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let minScale = 0.1;

  let isZoomAnimating = false;
  let zoomAnchorScreenX = 0;
  let zoomAnchorScreenY = 0;
  let zoomAnchorWorldX = 0;
  let zoomAnchorWorldY = 0;

  let isShiftPressed = false;
  let isPanning = false;
  let activePointerId: number | null = null;
  let lastPanClientX = 0;
  let lastPanClientY = 0;
  let clickCandidate: { clientX: number; clientY: number; pointerId: number } | null = null;
  let hoveredPixel: PixelCoord | null = null;
  let frameHandle: number | null = null;

  let isDrawerOpen = false;
  let isAuthenticated = Boolean(currentUser);
  let isPlacing = false;
  const stagedPixels = new Map<string, PixelPlacement>();

  let rechargeState: RechargeState | null = null;
  let serverClockOffsetMs = 0;

  const getEffectiveRecharge = (): { available: number; max: number; progress: number } => {
    if (!isAuthenticated) {
      return { available: 0, max: canvasData.pixelBatchLimit, progress: 0 };
    }
    if (!rechargeState) {
      return { available: canvasData.pixelBatchLimit, max: canvasData.pixelBatchLimit, progress: 1 };
    }

    const interval = Math.max(1000, rechargeState.rechargeIntervalMs);
    const max = Math.max(1, rechargeState.max);
    if (rechargeState.available >= max || rechargeState.nextRechargeAtMs === null) {
      return { available: max, max, progress: 1 };
    }

    const serverNow = Date.now() + serverClockOffsetMs;
    let available = rechargeState.available;
    let nextAt = rechargeState.nextRechargeAtMs;

    if (serverNow >= nextAt) {
      const gained = 1 + Math.floor((serverNow - nextAt) / interval);
      available = Math.min(max, available + gained);
      nextAt += gained * interval;
    }

    if (available >= max) {
      return { available: max, max, progress: 1 };
    }

    const remainingMs = Math.max(0, nextAt - serverNow);
    const progress = Math.min(1, Math.max(0, 1 - remainingMs / interval));
    return { available, max, progress };
  };

  const syncRechargeIndicator = () => {
    const { available, max, progress } = getEffectiveRecharge();
    rechargeCountEl.textContent = String(available);
    const offset = RADIAL_CIRCUMFERENCE * (1 - progress);
    radialFill.style.strokeDashoffset = String(offset);

    if (!isAuthenticated) {
      rechargeIndicator.setAttribute('data-tooltip', i18n.t('canvas.toolbar_readonly'));
    } else if (available >= max) {
      rechargeIndicator.setAttribute(
        'data-tooltip',
        i18n.t('canvas.recharge_full_tooltip', { available, max })
      );
    } else {
      rechargeIndicator.setAttribute(
        'data-tooltip',
        i18n.t('canvas.recharge_progress_tooltip', { available, max })
      );
    }
  };

  const syncToolbarState = () => {
    const stagedCount = stagedPixels.size;
    actionBtn.classList.remove('component-toolbar__action--ready', 'component-toolbar__action--readonly');

    if (!isAuthenticated) {
      actionBtn.textContent = i18n.t('canvas.toolbar_select_pixels', {
        count: 0,
        limit: canvasData.pixelBatchLimit,
      });
      actionBtn.classList.add('component-toolbar__action--readonly');
      actionBtn.setAttribute('data-tooltip', i18n.t('canvas.toolbar_readonly'));
      actionBtn.disabled = false;
      return;
    }

    actionBtn.removeAttribute('data-tooltip');

    if (isPlacing) {
      actionBtn.textContent = i18n.t('canvas.toolbar_placing');
      actionBtn.classList.add('component-toolbar__action--ready');
      actionBtn.disabled = true;
      return;
    }

    actionBtn.disabled = false;
    if (stagedCount > 0) {
      actionBtn.textContent = i18n.t('canvas.toolbar_place_pixels');
      actionBtn.classList.add('component-toolbar__action--ready');
    } else {
      actionBtn.textContent = i18n.t('canvas.toolbar_select_pixels', {
        count: 0,
        limit: canvasData.pixelBatchLimit,
      });
    }
  };

  const setDrawerOpen = (open: boolean) => {
    isDrawerOpen = open;
    colorDrawer.classList.toggle('is-open', open);
    colorToggleBtn.classList.toggle('is-active', open);
    colorToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  const selectColor = (color: string) => {
    selectedColor = normalizeHexColor(color);
    activeColorDot.style.backgroundColor = selectedColor;
    for (const btn of swatchButtons) {
      const isMatch = btn.getAttribute('data-color') === selectedColor;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    }
  };

  const updateMinScale = () => {
    if (viewportWidth <= 0 || viewportHeight <= 0) return;
    const fitScale = Math.min((viewportWidth * 0.85) / boardWidth, (viewportHeight * 0.85) / boardHeight);
    minScale = Math.max(0.08, Math.min(fitScale * 0.35, 0.25));
  };

  const clampOffsets = (nextOffsetX: number, nextOffsetY: number, forScale: number): { x: number; y: number } => {
    if (viewportWidth <= 0 || viewportHeight <= 0) {
      return { x: nextOffsetX, y: nextOffsetY };
    }
    const scaledWidth = boardWidth * forScale;
    const scaledHeight = boardHeight * forScale;
    const marginX = Math.min(MIN_VISIBLE_EDGE_PX, scaledWidth);
    const marginY = Math.min(MIN_VISIBLE_EDGE_PX, scaledHeight);

    const minX = marginX - scaledWidth;
    const maxX = viewportWidth - marginX;
    const minY = marginY - scaledHeight;
    const maxY = viewportHeight - marginY;

    return {
      x: Math.min(maxX, Math.max(minX, nextOffsetX)),
      y: Math.min(maxY, Math.max(minY, nextOffsetY)),
    };
  };

  const updatePanAttribute = () => {
    if (isPanning) {
      viewport.setAttribute('data-pan-mode', 'active');
    } else if (isShiftPressed) {
      viewport.setAttribute('data-pan-mode', 'ready');
    } else {
      viewport.removeAttribute('data-pan-mode');
    }
  };

  const fitAndCenter = () => {
    if (viewportWidth <= 0 || viewportHeight <= 0) return;
    updateMinScale();
    const fitScale = Math.min((viewportWidth * 0.85) / boardWidth, (viewportHeight * 0.85) / boardHeight);
    scale = Math.min(MAX_SCALE, Math.max(minScale, fitScale));
    targetScale = scale;
    offsetX = (viewportWidth - boardWidth * scale) / 2;
    offsetY = (viewportHeight - boardHeight * scale) / 2;
    hasInitialFit = true;
  };

  const drawFrame = () => {
    if (viewportWidth <= 0 || viewportHeight <= 0) return;

    displayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    displayCtx.clearRect(0, 0, viewportWidth, viewportHeight);

    const drawW = boardWidth * scale;
    const drawH = boardHeight * scale;

    displayCtx.save();
    displayCtx.shadowColor = 'rgba(0, 0, 0, 0.12)';
    displayCtx.shadowBlur = 24;
    displayCtx.shadowOffsetY = 6;
    displayCtx.fillStyle = '#FFFFFF';
    displayCtx.fillRect(offsetX, offsetY, drawW, drawH);
    displayCtx.restore();

    displayCtx.imageSmoothingEnabled = false;
    displayCtx.drawImage(bufferCanvas, offsetX, offsetY, drawW, drawH);

    if (stagedPixels.size > 0) {
      for (const staged of stagedPixels.values()) {
        const sx = offsetX + staged.x * scale;
        const sy = offsetY + staged.y * scale;
        displayCtx.fillStyle = staged.color;
        displayCtx.fillRect(sx, sy, scale, scale);
      }
    }

    if (scale >= 8) {
      const startCol = Math.max(0, Math.floor(-offsetX / scale));
      const endCol = Math.min(boardWidth, Math.ceil((viewportWidth - offsetX) / scale));
      const startRow = Math.max(0, Math.floor(-offsetY / scale));
      const endRow = Math.min(boardHeight, Math.ceil((viewportHeight - offsetY) / scale));

      displayCtx.beginPath();
      displayCtx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
      displayCtx.lineWidth = 1;

      const minY = Math.max(0, offsetY);
      const maxY = Math.min(viewportHeight, offsetY + drawH);
      for (let col = startCol; col <= endCol; col++) {
        const lineX = Math.round(offsetX + col * scale) + 0.5;
        displayCtx.moveTo(lineX, minY);
        displayCtx.lineTo(lineX, maxY);
      }

      const minX = Math.max(0, offsetX);
      const maxX = Math.min(viewportWidth, offsetX + drawW);
      for (let row = startRow; row <= endRow; row++) {
        const lineY = Math.round(offsetY + row * scale) + 0.5;
        displayCtx.moveTo(minX, lineY);
        displayCtx.lineTo(maxX, lineY);
      }
      displayCtx.stroke();
    }

    if (stagedPixels.size > 0) {
      displayCtx.save();
      displayCtx.strokeStyle = '#000000';
      displayCtx.lineWidth = Math.max(1.5, Math.min(2.5, scale * 0.14));
      displayCtx.setLineDash([4, 2]);
      for (const staged of stagedPixels.values()) {
        const sx = offsetX + staged.x * scale;
        const sy = offsetY + staged.y * scale;
        displayCtx.strokeRect(sx, sy, scale, scale);
      }
      displayCtx.restore();
    }

    displayCtx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
    displayCtx.lineWidth = 1;
    displayCtx.strokeRect(offsetX - 0.5, offsetY - 0.5, drawW + 1, drawH + 1);

    if (hoveredPixel !== null && !isPanning) {
      const hx = offsetX + hoveredPixel.x * scale;
      const hy = offsetY + hoveredPixel.y * scale;
      displayCtx.strokeStyle = '#000000';
      displayCtx.lineWidth = 2;
      displayCtx.strokeRect(hx, hy, scale, scale);
    }
  };

  const stepAnimation = () => {
    frameHandle = null;

    if (isZoomAnimating) {
      const diff = targetScale - scale;
      if (Math.abs(diff) <= Math.max(0.0005, targetScale * 0.001)) {
        scale = targetScale;
        isZoomAnimating = false;
      } else {
        scale += diff * ZOOM_LERP_FACTOR;
      }
      const nextX = zoomAnchorScreenX - zoomAnchorWorldX * scale;
      const nextY = zoomAnchorScreenY - zoomAnchorWorldY * scale;
      const clamped = clampOffsets(nextX, nextY, scale);
      offsetX = clamped.x;
      offsetY = clamped.y;
    }

    drawFrame();

    if (isZoomAnimating) {
      frameHandle = requestAnimationFrame(stepAnimation);
    }
  };

  const scheduleDraw = () => {
    if (frameHandle === null) {
      frameHandle = requestAnimationFrame(stepAnimation);
    }
  };

  const resizeSurface = (nextWidth: number, nextHeight: number) => {
    if (nextWidth <= 0 || nextHeight <= 0) return;

    const prevCenterWorldX = hasInitialFit ? (viewportWidth / 2 - offsetX) / scale : 0;
    const prevCenterWorldY = hasInitialFit ? (viewportHeight / 2 - offsetY) / scale : 0;

    viewportWidth = nextWidth;
    viewportHeight = nextHeight;
    dpr = Math.max(1, window.devicePixelRatio || 1);

    surface.width = Math.max(1, Math.round(viewportWidth * dpr));
    surface.height = Math.max(1, Math.round(viewportHeight * dpr));

    if (!hasInitialFit) {
      fitAndCenter();
    } else {
      updateMinScale();
      const clamped = clampOffsets(
        viewportWidth / 2 - prevCenterWorldX * scale,
        viewportHeight / 2 - prevCenterWorldY * scale,
        scale
      );
      offsetX = clamped.x;
      offsetY = clamped.y;
    }

    drawFrame();
  };

  const updateCoordsBadge = () => {
    if (hoveredPixel !== null && !isPanning) {
      coordsBadge.textContent = `(${hoveredPixel.x}, ${hoveredPixel.y})`;
    } else {
      coordsBadge.textContent = '(-, -)';
    }
  };

  const updateHoveredPixel = (localX: number, localY: number) => {
    if (isPanning || scale <= 0) {
      if (hoveredPixel !== null) {
        hoveredPixel = null;
        updateCoordsBadge();
        scheduleDraw();
      }
      return;
    }

    const px = Math.floor((localX - offsetX) / scale);
    const py = Math.floor((localY - offsetY) / scale);

    if (px >= 0 && px < boardWidth && py >= 0 && py < boardHeight) {
      if (!hoveredPixel || hoveredPixel.x !== px || hoveredPixel.y !== py) {
        hoveredPixel = { x: px, y: py };
        updateCoordsBadge();
        scheduleDraw();
      }
    } else if (hoveredPixel !== null) {
      hoveredPixel = null;
      updateCoordsBadge();
      scheduleDraw();
    }
  };

  const handlePixelClick = (localX: number, localY: number) => {
    if (isArchived || scale <= 0) return;
    const px = Math.floor((localX - offsetX) / scale);
    const py = Math.floor((localY - offsetY) / scale);
    if (px < 0 || px >= boardWidth || py < 0 || py >= boardHeight) {
      return;
    }

    if (!isAuthenticated) {
      toast.info(i18n.t('canvas.auth_required_place'));
      return;
    }

    if (isPlacing) {
      return;
    }

    const key = `${px}:${py}`;
    const existing = stagedPixels.get(key);
    if (existing) {
      if (existing.color === selectedColor) {
        stagedPixels.delete(key);
      } else {
        stagedPixels.set(key, { color: selectedColor, x: px, y: py });
      }
      syncToolbarState();
      scheduleDraw();
      return;
    }

    const { available } = getEffectiveRecharge();
    const limit = Math.min(canvasData.pixelBatchLimit, available);
    if (stagedPixels.size >= limit) {
      toast.warning(i18n.t('canvas.batch_limit_reached', { limit }));
      return;
    }

    stagedPixels.set(key, { color: selectedColor, x: px, y: py });
    syncToolbarState();
    scheduleDraw();
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (viewportWidth <= 0 || viewportHeight <= 0) return;

    let normalizedDelta = e.deltaY;
    if (e.deltaMode === 1) {
      normalizedDelta *= 16;
    } else if (e.deltaMode === 2) {
      normalizedDelta *= viewportHeight;
    }

    if (normalizedDelta === 0) return;

    const rect = surface.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;

    const activeScale = isZoomAnimating ? targetScale : scale;
    const anchorOffsetX = isZoomAnimating ? zoomAnchorScreenX - zoomAnchorWorldX * activeScale : offsetX;
    const anchorOffsetY = isZoomAnimating ? zoomAnchorScreenY - zoomAnchorWorldY * activeScale : offsetY;

    zoomAnchorScreenX = localX;
    zoomAnchorScreenY = localY;
    zoomAnchorWorldX = (localX - anchorOffsetX) / activeScale;
    zoomAnchorWorldY = (localY - anchorOffsetY) / activeScale;

    const zoomFactor = Math.min(1.35, Math.max(0.75, Math.exp(-normalizedDelta * 0.0022)));
    targetScale = Math.min(MAX_SCALE, Math.max(minScale, activeScale * zoomFactor));
    isZoomAnimating = true;
    scheduleDraw();
  };

  const onPointerDown = (e: PointerEvent) => {
    if (isDrawerOpen) {
      setDrawerOpen(false);
    }

    if (e.button === 0 && e.shiftKey) {
      e.preventDefault();
      clickCandidate = null;
      isZoomAnimating = false;
      targetScale = scale;
      isPanning = true;
      isShiftPressed = true;
      activePointerId = e.pointerId;
      lastPanClientX = e.clientX;
      lastPanClientY = e.clientY;
      hoveredPixel = null;
      updateCoordsBadge();
      updatePanAttribute();
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {}
      scheduleDraw();
      return;
    }

    if (e.button === 0 && !e.shiftKey) {
      clickCandidate = {
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
      };
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (isPanning && e.pointerId === activePointerId) {
      const dx = e.clientX - lastPanClientX;
      const dy = e.clientY - lastPanClientY;
      lastPanClientX = e.clientX;
      lastPanClientY = e.clientY;
      const clamped = clampOffsets(offsetX + dx, offsetY + dy, scale);
      offsetX = clamped.x;
      offsetY = clamped.y;
      scheduleDraw();
      return;
    }

    if (clickCandidate && e.pointerId === clickCandidate.pointerId) {
      const dist = Math.hypot(e.clientX - clickCandidate.clientX, e.clientY - clickCandidate.clientY);
      if (dist > CLICK_DRAG_THRESHOLD_PX) {
        clickCandidate = null;
      }
    }

    const rect = surface.getBoundingClientRect();
    updateHoveredPixel(e.clientX - rect.left, e.clientY - rect.top);
  };

  const finishPointer = (e: PointerEvent) => {
    if (isPanning && e.pointerId === activePointerId) {
      isPanning = false;
      activePointerId = null;
      isShiftPressed = e.shiftKey;
      updatePanAttribute();
      try {
        if (surface.hasPointerCapture(e.pointerId)) {
          surface.releasePointerCapture(e.pointerId);
        }
      } catch {}
      const rect = surface.getBoundingClientRect();
      updateHoveredPixel(e.clientX - rect.left, e.clientY - rect.top);
      scheduleDraw();
      return;
    }

    if (clickCandidate && e.pointerId === clickCandidate.pointerId) {
      const dist = Math.hypot(e.clientX - clickCandidate.clientX, e.clientY - clickCandidate.clientY);
      clickCandidate = null;
      if (dist <= CLICK_DRAG_THRESHOLD_PX && !e.shiftKey && e.type === 'pointerup') {
        const rect = surface.getBoundingClientRect();
        handlePixelClick(e.clientX - rect.left, e.clientY - rect.top);
      }
    }
  };

  const onPointerLeave = () => {
    if (!isPanning && hoveredPixel !== null) {
      hoveredPixel = null;
      updateCoordsBadge();
      scheduleDraw();
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Shift' && !isShiftPressed) {
      isShiftPressed = true;
      updatePanAttribute();
    } else if (e.key === 'Escape' && isDrawerOpen) {
      setDrawerOpen(false);
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === 'Shift' && isShiftPressed) {
      isShiftPressed = false;
      updatePanAttribute();
    }
  };

  const onWindowBlur = () => {
    isShiftPressed = false;
    clickCandidate = null;
    if (isPanning) {
      isPanning = false;
      activePointerId = null;
    }
    updatePanAttribute();
  };

  const onDocumentPointerDown = (e: PointerEvent) => {
    if (isDrawerOpen && e.target instanceof Node && !toolbar.contains(e.target)) {
      setDrawerOpen(false);
    }
  };

  colorToggleBtn.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    setDrawerOpen(!isDrawerOpen);
  });

  colorDrawer.addEventListener('click', (e: MouseEvent) => {
    const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-color]') : null;
    const nextColor = target?.getAttribute('data-color');
    if (nextColor) {
      selectColor(nextColor);
    }
  });

  const applySnapshotBuffer = (snapshot: CanvasSnapshotFrame) => {
    if (snapshot.width !== boardWidth || snapshot.height !== boardHeight) return;
    const imgData = bufferCtx.createImageData(boardWidth, boardHeight);
    const rgba = imgData.data;
    const rgb = snapshot.rgb;
    const totalPixels = boardWidth * boardHeight;
    for (let i = 0; i < totalPixels; i++) {
      const srcIdx = i * 3;
      const dstIdx = i * 4;
      rgba[dstIdx] = rgb[srcIdx];
      rgba[dstIdx + 1] = rgb[srcIdx + 1];
      rgba[dstIdx + 2] = rgb[srcIdx + 2];
      rgba[dstIdx + 3] = 255;
    }
    bufferCtx.putImageData(imgData, 0, 0);
    scheduleDraw();
  };

  let roomConnection: ReturnType<typeof connectCanvasRoom> | null = null;
  let countdownTimer: number | null = null;
  let rechargeTimer: number | null = null;

  const transitionToArchivedMode = () => {
    isArchived = true;
    isPlacing = false;
    isDrawerOpen = false;
    stagedPixels.clear();

    if (countdownTimer !== null) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    if (rechargeTimer !== null) {
      clearInterval(rechargeTimer);
      rechargeTimer = null;
    }

    roomConnection?.disconnect();
    roomConnection = null;
    toolbar.remove();

    statusBadge.classList.remove('is-hidden', 'component-hud__badge--countdown');
    statusBadge.classList.add('component-hud__badge--archived');
    statusBadge.textContent = i18n.t('canvas.archived_badge');
    scheduleDraw();
  };

  if (!isArchived && wsBaseUrl) {
    roomConnection = connectCanvasRoom({
      canvasUuid: canvasData.uuid,
      onArchived: () => {
        transitionToArchivedMode();
      },
      onError: (code, message) => {
        isPlacing = false;
        syncToolbarState();
        if (code === 'AUTH_REQUIRED') {
          isAuthenticated = false;
          stagedPixels.clear();
          syncToolbarState();
          syncRechargeIndicator();
          scheduleDraw();
          toast.info(i18n.t('canvas.auth_required_place'));
        } else if (code === 'INSUFFICIENT_PIXELS') {
          const { available } = getEffectiveRecharge();
          toast.warning(i18n.t('canvas.batch_limit_reached', { limit: available }));
        } else if (code === 'CANVAS_ARCHIVED') {
          transitionToArchivedMode();
        } else {
          toast.error(message || i18n.t('canvas.pixels_placed_error'));
        }
      },
      onPixelsPlaced: (pixels) => {
        for (const px of pixels) {
          if (px.x >= 0 && px.x < boardWidth && px.y >= 0 && px.y < boardHeight) {
            bufferCtx.fillStyle = px.color;
            bufferCtx.fillRect(px.x, px.y, 1, 1);
          }
        }
        scheduleDraw();
      },
      onPlacementAccepted: (_placedCount, nextRecharge) => {
        isPlacing = false;
        stagedPixels.clear();
        rechargeState = nextRecharge;
        serverClockOffsetMs = nextRecharge.serverNowMs - Date.now();
        syncToolbarState();
        syncRechargeIndicator();
        scheduleDraw();
      },
      onRoomJoined: (info) => {
        isAuthenticated = info.authenticated;
        rechargeState = info.recharge;
        if (info.recharge) {
          serverClockOffsetMs = info.recharge.serverNowMs - Date.now();
        }
        if (!isAuthenticated) {
          stagedPixels.clear();
        }
        syncToolbarState();
        syncRechargeIndicator();
        scheduleDraw();
      },
      onSnapshot: (snapshot) => {
        applySnapshotBuffer(snapshot);
      },
      userLabel: currentUser?.username || 'guest',
      wsBaseUrl,
    });
  }

  actionBtn.addEventListener('click', () => {
    if (isArchived) return;
    if (!isAuthenticated) {
      toast.info(i18n.t('canvas.auth_required_place'));
      return;
    }

    if (isPlacing || stagedPixels.size === 0 || !roomConnection) {
      return;
    }

    const batch = Array.from(stagedPixels.values());
    isPlacing = true;
    syncToolbarState();
    const sent = roomConnection.placePixels(batch);
    if (!sent) {
      isPlacing = false;
      syncToolbarState();
      toast.error(i18n.t('canvas.pixels_placed_error'));
    }
  });

  if (isArchived) {
    transitionToArchivedMode();
    void fetch(`/api/canvases/${encodeURIComponent(canvasData.uuid)}/snapshot`, {
      credentials: 'same-origin',
    })
      .then(async (res) => {
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const decoded = await decodeSnapshotFrame(buf);
        if (decoded) {
          applySnapshotBuffer(decoded);
        }
      })
      .catch(() => {});
  } else {
    syncToolbarState();
    syncRechargeIndicator();
    rechargeTimer = window.setInterval(() => {
      syncRechargeIndicator();
    }, 100);

    if (canvasData.endDate) {
      const endMs = new Date(canvasData.endDate).getTime();
      if (!Number.isNaN(endMs)) {
        const updateCountdown = () => {
          const remainingSec = Math.floor((endMs - Date.now()) / 1000);
          if (remainingSec <= 0) {
            transitionToArchivedMode();
            return;
          }
          statusBadge.classList.remove('is-hidden', 'component-hud__badge--archived');
          statusBadge.classList.add('component-hud__badge--countdown');
          statusBadge.textContent = i18n.t('canvas.countdown_ends_in', {
            time: formatCountdownDuration(remainingSec),
          });
        };
        updateCountdown();
        if (!isArchived) {
          countdownTimer = window.setInterval(updateCountdown, 1000);
        }
      }
    }
  }

  const resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry) return;
    const { width, height } = entry.contentRect;
    resizeSurface(Math.floor(width), Math.floor(height));
  });

  resizeObserver.observe(viewport);
  surface.addEventListener('wheel', onWheel, { passive: false });
  surface.addEventListener('pointerdown', onPointerDown);
  surface.addEventListener('pointermove', onPointerMove);
  surface.addEventListener('pointerup', finishPointer);
  surface.addEventListener('pointercancel', finishPointer);
  surface.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('pointerdown', onDocumentPointerDown);

  const initialRect = viewport.getBoundingClientRect();
  if (initialRect.width > 0 && initialRect.height > 0) {
    resizeSurface(Math.floor(initialRect.width), Math.floor(initialRect.height));
  }

  const onBeforeUnload = () => {
    roomConnection?.disconnect();
  };
  window.addEventListener('beforeunload', onBeforeUnload);

  registerViewCleanup(viewport, () => {
    if (rechargeTimer !== null) {
      clearInterval(rechargeTimer);
    }
    if (countdownTimer !== null) {
      clearInterval(countdownTimer);
    }
    roomConnection?.disconnect();
    window.removeEventListener('beforeunload', onBeforeUnload);
    if (frameHandle !== null) {
      cancelAnimationFrame(frameHandle);
      frameHandle = null;
    }
    resizeObserver.disconnect();
    surface.removeEventListener('wheel', onWheel);
    surface.removeEventListener('pointerdown', onPointerDown);
    surface.removeEventListener('pointermove', onPointerMove);
    surface.removeEventListener('pointerup', finishPointer);
    surface.removeEventListener('pointercancel', finishPointer);
    surface.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('pointerdown', onDocumentPointerDown);
  });
}

async function createCanvasView(uuid: string, navigate?: (path: string) => void): Promise<HTMLElement> {
  const viewport = document.createElement('div');
  viewport.className = 'component-viewport';
  viewport.setAttribute('data-ref', 'canvas-viewport');
  viewport.innerHTML = `
    <div class="component-viewport__state" data-ref="canvas-loading-state">
      <div class="component-viewport__spinner" aria-hidden="true"></div>
      <p class="component-viewport__label" data-ref="canvas-loading-label">${escapeHtml(i18n.t('canvas.loading'))}</p>
    </div>
  `;

  try {
    const response = await fetchCanvasByUuidApi(uuid);
    const canvasData = response?.canvas;
    if (!canvasData) {
      if (response?.ok === false && response?.error && response.error !== 'Canvas not found.') {
        mountStateMessage(viewport, 'canvas.load_error_title', 'canvas.load_error_desc');
      } else {
        mountStateMessage(viewport, 'canvas.not_found_title', 'canvas.not_found_desc');
      }
      return viewport;
    }

    document.title = `${canvasData.name} - ${i18n.t('seo.title_suffix')}`;
    if (canvasData.lifecycleState === 'SCHEDULED') {
      mountScheduledState(viewport, canvasData, navigate);
      return viewport;
    }
    attachCanvasViewport(viewport, canvasData, response?.wsUrl || '');
  } catch (err: any) {
    if (err && typeof err.status === 'number' && err.status === 404) {
      mountStateMessage(viewport, 'canvas.not_found_title', 'canvas.not_found_desc');
    } else {
      mountStateMessage(viewport, 'canvas.load_error_title', 'canvas.load_error_desc');
    }
  }

  return viewport;
}

export {
  createCanvasView
};
