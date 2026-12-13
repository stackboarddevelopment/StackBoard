import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from '../components/modal.component.js';
import { registerViewCleanup, renderEmptyState } from '../utils/dom.util.js';
import { toast } from '../services/toast.service.js';

interface PublicSnapshotDetail {
  canvasId: number;
  canvasName: string;
  createdAt: string;
  eventsCount: number;
  generation: number;
  hasTimelapse: boolean;
  height: number;
  paintedPixelsCount: number;
  pixels: Array<[number, number, string]>;
  previewUrl: string | null;
  snapshotType: string;
  uuid: string;
  width: number;
}

interface SnapshotDetailResponse {
  error?: string;
  ok: boolean;
  snapshot?: PublicSnapshotDetail;
}

interface TimelapseEvent {
  hex: string;
  x: number;
  y: number;
}

interface SpeedPreset {
  key: string;
  labelKey: string;
  pixelsPerSecond: number | 'auto';
}

interface HoveredPixel {
  x: number;
  y: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

const SPEED_PRESETS: SpeedPreset[] = [
  { key: '1x', labelKey: 'snapshots.speed_1x', pixelsPerSecond: 10 },
  { key: '5x', labelKey: 'snapshots.speed_5x', pixelsPerSecond: 50 },
  { key: '20x', labelKey: 'snapshots.speed_20x', pixelsPerSecond: 200 },
  { key: '50x', labelKey: 'snapshots.speed_50x', pixelsPerSecond: 500 },
  { key: '100x', labelKey: 'snapshots.speed_100x', pixelsPerSecond: 1000 },
  { key: 'auto', labelKey: 'snapshots.speed_auto', pixelsPerSecond: 'auto' },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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

function pixelKey(x: number, y: number): string {
  return `${x},${y}`;
}

function resolveSpeedRate(preset: SpeedPreset, totalEvents: number): number {
  if (preset.pixelsPerSecond === 'auto') {
    return Math.max(1, Math.ceil(totalEvents / 10));
  }
  return preset.pixelsPerSecond;
}

async function createSnapshotViewerView(uuid: string, navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'snapshot-viewer-container');

  const stage = document.createElement('div');
  stage.className = 'component-stage';
  stage.setAttribute('data-ref', 'canvas-stage');

  let snapshot: PublicSnapshotDetail | null = null;
  let loadFailed = false;

  try {
    const res = await getApi<SnapshotDetailResponse>(`/api/snapshots/${encodeURIComponent(uuid)}`);
    if (res && res.ok && res.snapshot) {
      snapshot = res.snapshot;
    }
  } catch {
    loadFailed = true;
  }

  if (!snapshot) {
    const emptyWrap = document.createElement('div');
    emptyWrap.className = 'component-stage__empty';
    emptyWrap.setAttribute('data-ref', 'snapshot-not-found');
    renderEmptyState({
      container: emptyWrap,
      dataRef: 'snapshot-empty-state',
      desc: loadFailed ? i18n.t('snapshots.load_error') : i18n.t('snapshots.not_found_desc'),
      graphicType: 'default',
      title: loadFailed ? i18n.t('snapshots.load_error') : i18n.t('snapshots.not_found_title'),
    });
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'component-button component-button--black component-button--h36';
    backBtn.textContent = i18n.t('snapshots.back_to_gallery');
    backBtn.addEventListener('click', () => navigate('/snapshots'));
    emptyWrap.appendChild(backBtn);
    stage.appendChild(emptyWrap);
    container.appendChild(stage);
    return container;
  }

  const activeSnap: PublicSnapshotDetail = snapshot;

  const canvasEl = document.createElement('canvas');
  canvasEl.className = 'component-stage__canvas';
  canvasEl.setAttribute('data-ref', 'canvas-surface');

  const hudEl = document.createElement('div');
  hudEl.className = 'component-stage__hud';
  hudEl.setAttribute('data-ref', 'snapshot-hud');

  const leftGroup = document.createElement('div');
  leftGroup.className = 'component-stage__pill-group';

  const infoPill = document.createElement('div');
  infoPill.className = 'component-stage__pill';
  infoPill.setAttribute('data-ref', 'snapshot-info-pill');
  const genLabel = i18n.t('snapshots.gen_badge', { gen: activeSnap.generation });
  infoPill.textContent = `${activeSnap.canvasName} · ${genLabel} · ${activeSnap.width}×${activeSnap.height}`;

  leftGroup.appendChild(infoPill);

  const centerGroup = document.createElement('div');
  centerGroup.className = 'component-stage__pill-group';

  const timelapseBtn = document.createElement('button');
  timelapseBtn.type = 'button';
  timelapseBtn.className = 'component-stage__pill component-stage__pill--interactive';
  timelapseBtn.setAttribute('data-ref', 'btn-open-timelapse');
  timelapseBtn.appendChild(createSvgIcon('slideshow', 'component-stage__pill-icon'));
  const timelapseText = document.createElement('span');
  timelapseText.setAttribute('data-ref', 'timelapse-pill-label');
  timelapseText.textContent = i18n.t('snapshots.timelapse_btn');
  timelapseBtn.appendChild(timelapseText);

  const stopTimelapseBtn = document.createElement('button');
  stopTimelapseBtn.type = 'button';
  stopTimelapseBtn.className = 'component-stage__pill component-stage__pill--interactive is-hidden';
  stopTimelapseBtn.setAttribute('data-ref', 'btn-stop-timelapse');
  stopTimelapseBtn.setAttribute('aria-label', i18n.t('snapshots.timelapse_stop'));
  stopTimelapseBtn.title = i18n.t('snapshots.timelapse_stop');
  stopTimelapseBtn.appendChild(createSvgIcon('close', 'component-stage__pill-icon'));
  const stopText = document.createElement('span');
  stopText.textContent = i18n.t('snapshots.timelapse_stop');
  stopTimelapseBtn.appendChild(stopText);

  centerGroup.appendChild(timelapseBtn);
  centerGroup.appendChild(stopTimelapseBtn);

  const coordsPill = document.createElement('div');
  coordsPill.className = 'component-stage__pill';
  coordsPill.setAttribute('data-ref', 'snapshot-coords-pill');
  const coordsText = document.createElement('span');
  coordsText.className = 'component-stage__coords';
  coordsText.setAttribute('data-ref', 'snapshot-coords-text');
  coordsText.textContent = '0, 0';
  coordsPill.appendChild(coordsText);

  hudEl.appendChild(leftGroup);
  if (activeSnap.hasTimelapse) {
    hudEl.appendChild(centerGroup);
  }
  hudEl.appendChild(coordsPill);

  stage.appendChild(canvasEl);
  stage.appendChild(hudEl);
  container.appendChild(stage);

  const rawCtx = canvasEl.getContext('2d');
  if (!rawCtx) {
    return container;
  }
  const ctx: CanvasRenderingContext2D = rawCtx;

  const offscreen = document.createElement('canvas');
  offscreen.width = activeSnap.width;
  offscreen.height = activeSnap.height;
  const offCtx = offscreen.getContext('2d');

  const restoreFinalState = (): void => {
    if (!offCtx) {
      return;
    }
    offCtx.clearRect(0, 0, activeSnap.width, activeSnap.height);
    for (const [x, y, hex] of activeSnap.pixels) {
      offCtx.fillStyle = hex || '#000000';
      offCtx.fillRect(x, y, 1, 1);
    }
  };

  restoreFinalState();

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

  let cachedEvents: TimelapseEvent[] | null = null;
  let downloadController: AbortController | null = null;
  let isDownloading = false;
  let isPlaying = false;
  let replayRafId = 0;

  function computeFitZoom(w: number, h: number): number {
    if (w <= 0 || h <= 0) {
      return 1;
    }
    const fitX = w / activeSnap.width;
    const fitY = h / activeSnap.height;
    return clamp(Math.min(fitX, fitY) * 0.86, 0.25, 24);
  }

  function resetView(): void {
    if (viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }
    const fit = computeFitZoom(viewportWidth, viewportHeight);
    zoom = fit;
    minZoom = clamp(fit * 0.35, 0.15, 2);
    maxZoom = clamp(Math.max(48, Math.min(viewportWidth, viewportHeight) * 0.12), 24, 96);
    panX = (viewportWidth - activeSnap.width * zoom) / 2;
    panY = (viewportHeight - activeSnap.height * zoom) / 2;
  }

  function clampPan(): void {
    if (viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }
    const margin = 48;
    const boardW = activeSnap.width * zoom;
    const boardH = activeSnap.height * zoom;
    panX = clamp(panX, margin - boardW, viewportWidth - margin);
    panY = clamp(panY, margin - boardH, viewportHeight - margin);
  }

  function screenToPixel(clientX: number, clientY: number): HoveredPixel | null {
    const rect = canvasEl.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const px = Math.floor((localX - panX) / zoom);
    const py = Math.floor((localY - panY) / zoom);
    if (px < 0 || py < 0 || px >= activeSnap.width || py >= activeSnap.height) {
      return null;
    }
    return { x: px, y: py };
  }

  function drawPixelGridLines(originX: number, originY: number, drawWidth: number, drawHeight: number): void {
    if (zoom < 2.2) {
      return;
    }
    const visStartX = Math.max(0, Math.floor(-originX / zoom));
    const visStartY = Math.max(0, Math.floor(-originY / zoom));
    const visEndX = Math.min(activeSnap.width, Math.ceil((viewportWidth - originX) / zoom));
    const visEndY = Math.min(activeSnap.height, Math.ceil((viewportHeight - originY) / zoom));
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

  function strokeHoverOutline(originX: number, originY: number): void {
    if (!hoveredPixel || didDrag) {
      return;
    }
    const x1 = originX + hoveredPixel.x * zoom;
    const x2 = originX + (hoveredPixel.x + 1) * zoom;
    const y1 = originY + hoveredPixel.y * zoom;
    const y2 = originY + (hoveredPixel.y + 1) * zoom;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x1, y2);
    ctx.closePath();
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = Math.max(1.5, Math.min(3.5, zoom * 0.14));
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ctx.stroke();
    ctx.restore();
    void pixelKey;
  }

  function render(): void {
    rafId = 0;
    if (viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }

    ctx.clearRect(0, 0, viewportWidth, viewportHeight);

    const drawWidth = activeSnap.width * zoom;
    const drawHeight = activeSnap.height * zoom;
    const originX = Math.round(panX);
    const originY = Math.round(panY);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(originX, originY, drawWidth, drawHeight);

    drawPixelGridLines(originX, originY, drawWidth, drawHeight);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offscreen, originX, originY, drawWidth, drawHeight);
    ctx.restore();

    strokeHoverOutline(originX, originY);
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
    scheduleRender();
  }

  const updateTimelapseHud = (label: string, busy: boolean, showStop: boolean): void => {
    timelapseText.textContent = label;
    timelapseBtn.disabled = busy;
    stopTimelapseBtn.classList.toggle('is-hidden', !showStop);
  };

  const stopTimelapse = (completedNaturally: boolean): void => {
    if (downloadController) {
      downloadController.abort();
      downloadController = null;
    }
    if (replayRafId !== 0) {
      window.cancelAnimationFrame(replayRafId);
      replayRafId = 0;
    }
    isDownloading = false;
    isPlaying = false;
    restoreFinalState();
    scheduleRender();
    updateTimelapseHud(i18n.t('snapshots.timelapse_btn'), false, false);
    if (completedNaturally) {
      toast.success(i18n.t('snapshots.timelapse_done'));
    }
  };

  const fetchTimelapseEvents = async (): Promise<TimelapseEvent[] | null> => {
    if (cachedEvents) {
      return cachedEvents;
    }
    downloadController = new AbortController();
    const res = await fetch(`/api/snapshots/${encodeURIComponent(activeSnap.uuid)}/timelapse`, {
      signal: downloadController.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    const events: TimelapseEvent[] = [];
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) {
        continue;
      }
      try {
        const parsed = JSON.parse(line) as { c?: string; t?: string; x?: number; y?: number };
        if (parsed.t === 'p' && typeof parsed.x === 'number' && typeof parsed.y === 'number') {
          events.push({
            hex: typeof parsed.c === 'string' && parsed.c ? parsed.c : '#000000',
            x: parsed.x,
            y: parsed.y,
          });
        }
      } catch {
        continue;
      }
    }
    cachedEvents = events;
    return events;
  };

  const startTimelapse = async (preset: SpeedPreset): Promise<void> => {
    if (isDownloading || isPlaying) {
      return;
    }

    isDownloading = true;
    updateTimelapseHud(i18n.t('snapshots.timelapse_downloading'), true, false);

    let events: TimelapseEvent[] | null = null;
    try {
      events = await fetchTimelapseEvents();
    } catch (err) {
      isDownloading = false;
      downloadController = null;
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      updateTimelapseHud(i18n.t('snapshots.timelapse_btn'), false, false);
      toast.error(i18n.t('snapshots.timelapse_error'));
      return;
    }

    downloadController = null;
    isDownloading = false;

    if (!events || events.length === 0) {
      updateTimelapseHud(i18n.t('snapshots.timelapse_btn'), false, false);
      toast.info(i18n.t('snapshots.timelapse_empty'));
      return;
    }

    if (offCtx) {
      offCtx.clearRect(0, 0, activeSnap.width, activeSnap.height);
    }
    scheduleRender();

    const ratePerSec = resolveSpeedRate(preset, events.length);
    const total = events.length;
    let cursor = 0;
    let accumulator = 0;
    let lastTs = performance.now();

    isPlaying = true;
    updateTimelapseHud(i18n.t('snapshots.timelapse_playing', { current: '0', total: String(total) }), true, true);

    const step = (now: number): void => {
      if (!isPlaying) {
        return;
      }
      const dtSec = Math.max(0, (now - lastTs) / 1000);
      lastTs = now;
      accumulator += dtSec * ratePerSec;
      const toDraw = Math.min(total - cursor, Math.floor(accumulator));

      if (toDraw > 0 && offCtx) {
        accumulator -= toDraw;
        for (let i = 0; i < toDraw; i++) {
          const ev = events![cursor++];
          offCtx.fillStyle = ev.hex;
          offCtx.fillRect(ev.x, ev.y, 1, 1);
        }
        updateTimelapseHud(
          i18n.t('snapshots.timelapse_playing', { current: String(cursor), total: String(total) }),
          true,
          true
        );
        scheduleRender();
      }

      if (cursor >= total) {
        replayRafId = 0;
        stopTimelapse(true);
        return;
      }

      replayRafId = window.requestAnimationFrame(step);
    };

    replayRafId = window.requestAnimationFrame(step);
  };

  const openTimelapseModal = (): void => {
    let selectedPreset = SPEED_PRESETS[2];
    const totalEvents = activeSnap.eventsCount || activeSnap.paintedPixelsCount;

    const buttonsHtml = SPEED_PRESETS.map((p) => {
      const selectedClass = p.key === selectedPreset.key ? ' is-selected' : '';
      return `<button type="button" class="component-speed-option${selectedClass}" data-speed-key="${p.key}">${i18n.t(p.labelKey)}</button>`;
    }).join('');

    const estimateFor = (preset: SpeedPreset): string => {
      const rate = resolveSpeedRate(preset, Math.max(1, totalEvents));
      const sec = Math.max(1, Math.ceil(totalEvents / rate));
      return i18n.t('snapshots.timelapse_estimated', { events: String(totalEvents), seconds: String(sec) });
    };

    const bodyHtml = `
      <div data-ref="timelapse-modal-content">
        <div class="component-speed-label">${i18n.t('snapshots.timelapse_speed_label')}</div>
        <div class="component-speed-grid" data-ref="timelapse-speed-grid">${buttonsHtml}</div>
        <div class="component-speed-summary" data-ref="timelapse-speed-summary">${estimateFor(selectedPreset)}</div>
      </div>
    `;

    const modalInst = openModal({
      bodyHtml,
      confirmText: i18n.t('snapshots.timelapse_start'),
      description: i18n.t('snapshots.timelapse_modal_desc'),
      onConfirm: () => {
        void startTimelapse(selectedPreset);
        return true;
      },
      size: 'sm',
      title: i18n.t('snapshots.timelapse_modal_title'),
    });

    const summaryEl = modalInst.body.querySelector<HTMLElement>('[data-ref="timelapse-speed-summary"]');
    modalInst.body.querySelectorAll<HTMLButtonElement>('[data-speed-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-speed-key');
        const found = SPEED_PRESETS.find((p) => p.key === key);
        if (!found) {
          return;
        }
        selectedPreset = found;
        modalInst.body.querySelectorAll('.component-speed-option').forEach((el) => {
          el.classList.toggle('is-selected', el === btn);
        });
        if (summaryEl) {
          summaryEl.textContent = estimateFor(found);
        }
      });
    });
  };

  timelapseBtn.addEventListener('click', () => {
    if (isDownloading || isPlaying) {
      return;
    }
    openTimelapseModal();
  });

  stopTimelapseBtn.addEventListener('click', () => {
    stopTimelapse(false);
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
    scheduleRender();
  };

  const handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.pointerType === 'mouse') {
      return;
    }
    if (activePointerId !== null) {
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

  const finishPointerDrag = (event: PointerEvent): void => {
    if (event.pointerId !== activePointerId) {
      return;
    }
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
    hoveredPixel = screenToPixel(event.clientX, event.clientY);
    scheduleRender();
  };

  const handlePointerLeave = (): void => {
    if (!didDrag && hoveredPixel !== null) {
      hoveredPixel = null;
      scheduleRender();
    }
  };

  canvasEl.addEventListener('wheel', handleWheel, { passive: false });
  canvasEl.addEventListener('pointerdown', handlePointerDown);
  canvasEl.addEventListener('pointermove', handlePointerMove);
  canvasEl.addEventListener('pointerup', finishPointerDrag);
  canvasEl.addEventListener('pointercancel', finishPointerDrag);
  canvasEl.addEventListener('pointerleave', handlePointerLeave);

  const resizeObserver = new ResizeObserver(() => {
    syncCanvasSize();
  });
  resizeObserver.observe(stage);

  registerViewCleanup(container, () => {
    if (downloadController) {
      downloadController.abort();
      downloadController = null;
    }
    if (replayRafId !== 0) {
      window.cancelAnimationFrame(replayRafId);
      replayRafId = 0;
    }
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    resizeObserver.disconnect();
    canvasEl.removeEventListener('wheel', handleWheel);
    canvasEl.removeEventListener('pointerdown', handlePointerDown);
    canvasEl.removeEventListener('pointermove', handlePointerMove);
    canvasEl.removeEventListener('pointerup', finishPointerDrag);
    canvasEl.removeEventListener('pointercancel', finishPointerDrag);
    canvasEl.removeEventListener('pointerleave', handlePointerLeave);
  });

  return container;
}

export {
  createSnapshotViewerView
};
