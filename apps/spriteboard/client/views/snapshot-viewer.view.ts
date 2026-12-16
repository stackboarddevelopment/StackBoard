import { escapeHtml, registerViewCleanup } from '../utils/dom.util.js';
import { getApi } from '../services/api.service.js';
import { getCountryName } from '../utils/countries.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { layoutNav } from '../components/layout-nav.component.js';
import { openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface SnapshotDetailMeta {
  created_at: string;
  data_size_bytes: number;
  data_url: string;
  height: number;
  id: number;
  image_url: string;
  name: string;
  painted_pixels: number;
  source_canvas_id: number | null;
  source_canvas_uuid: string | null;
  template_image: string | null;
  total_pixels: number;
  trigger_type: 'auto_completed' | 'manual';
  uuid: string;
  width: number;
}

interface SnapshotDetailApiResponse {
  error?: string;
  ok?: boolean;
  snapshot?: SnapshotDetailMeta;
}

interface SnapshotPixel {
  author_name: string | null;
  color: string;
  country: string;
  created_at: string;
  id: number;
  is_anonymous: boolean;
  message: string;
  title: string;
  x: number;
  y: number;
}

const GRID_MIN_SCALE = 6;
const MAX_ZOOM_SCALE = 64;
const RANDOM_FOCUS_MIN_SCALE = 18;

function pixelKey(x: number, y: number): string {
  return `${x},${y}`;
}

async function createSnapshotViewerView(
  snapshotUuid: string,
  navigate: (path: string) => void
): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container';
  container.setAttribute('data-ref', 'snapshot-viewer-layout');

  container.innerHTML = `
    <div class="component-stage" data-ref="pixel-stage">
      <canvas class="component-stage__canvas" data-ref="stage-canvas"></canvas>

      <div class="component-stage__hud-top" data-ref="stage-hud-top">
        <div class="component-stage__hud-left" data-ref="stage-hud-left">
          <button type="button" class="component-button component-button--h28 component-button--icon-only component-button--dark-glass" data-ref="btn-back-snapshots" data-tooltip="${escapeHtml(i18n.t('snapshots.back_to_gallery'))}" aria-label="${escapeHtml(i18n.t('snapshots.back_to_gallery'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#arrow_back"></use></svg>
          </button>
          <div class="component-badge component-badge--sm component-badge--dark-glass is-hidden" data-ref="snapshot-info-pill">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#photo_library"></use></svg>
            <span data-ref="snapshot-name"></span>
          </div>
          <div class="component-badge component-badge--sm component-badge--dark-glass is-hidden" data-ref="snapshot-readonly-pill">
            <span data-ref="snapshot-readonly-label">${escapeHtml(i18n.t('snapshots.readonly_badge'))}</span>
          </div>
        </div>

        <div class="component-stage__hud-right is-hidden" data-ref="stage-hud-right">
          <div class="component-badge component-badge--sm component-badge--dark-glass" data-ref="coords-pill">
            <span data-ref="hover-coords"></span>
          </div>
          <div class="component-stage__controls" data-ref="stage-controls">
            <button type="button" class="component-button component-button--h28 component-button--icon-only component-button--dark-glass" data-ref="btn-random-secret" data-tooltip="${escapeHtml(i18n.t('canvas.random_secret'))}" aria-label="${escapeHtml(i18n.t('canvas.random_secret'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#auto_awesome"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h28 component-button--icon-only component-button--dark-glass" data-ref="btn-zoom-out" data-tooltip="${escapeHtml(i18n.t('canvas.zoom_out'))}" aria-label="${escapeHtml(i18n.t('canvas.zoom_out'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#remove"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h28 component-button--icon-only component-button--dark-glass" data-ref="btn-zoom-in" data-tooltip="${escapeHtml(i18n.t('canvas.zoom_in'))}" aria-label="${escapeHtml(i18n.t('canvas.zoom_in'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h28 component-button--icon-only component-button--dark-glass" data-ref="btn-reset-view" data-tooltip="${escapeHtml(i18n.t('canvas.reset_view'))}" aria-label="${escapeHtml(i18n.t('canvas.reset_view'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#center_focus_strong"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-stage__tooltip is-hidden" data-ref="pixel-hover-tooltip">
        <div class="component-stage__tooltip-header">
          <span class="component-stage__tooltip-title" data-ref="tooltip-title"></span>
          <span class="component-badge component-badge--sm" data-ref="tooltip-coords"></span>
        </div>
        <div class="component-stage__tooltip-message" data-ref="tooltip-message"></div>
        <div class="component-stage__tooltip-meta">
          <span data-ref="tooltip-author"></span>
          <span data-ref="tooltip-country"></span>
        </div>
        <div class="component-stage__tooltip-hint" data-ref="tooltip-hint">${escapeHtml(i18n.t('canvas.tooltip_click_hint'))}</div>
      </div>

      <div class="component-stage__overlay" data-ref="stage-overlay">
        <div class="component-stage__overlay-card component-empty-state" data-ref="stage-overlay-card"></div>
      </div>
    </div>
  `;

  renderIcons(container);

  const stageEl = container.querySelector<HTMLElement>('[data-ref="pixel-stage"]');
  const canvasEl = container.querySelector<HTMLCanvasElement>('[data-ref="stage-canvas"]');
  const btnBack = container.querySelector<HTMLButtonElement>('[data-ref="btn-back-snapshots"]');
  const infoPill = container.querySelector<HTMLElement>('[data-ref="snapshot-info-pill"]');
  const snapshotNameEl = container.querySelector<HTMLElement>('[data-ref="snapshot-name"]');
  const readonlyPill = container.querySelector<HTMLElement>('[data-ref="snapshot-readonly-pill"]');
  const readonlyLabelEl = container.querySelector<HTMLElement>('[data-ref="snapshot-readonly-label"]');
  const hudRightEl = container.querySelector<HTMLElement>('[data-ref="stage-hud-right"]');
  const hoverCoordsEl = container.querySelector<HTMLElement>('[data-ref="hover-coords"]');
  const btnRandomSecret = container.querySelector<HTMLButtonElement>('[data-ref="btn-random-secret"]');
  const btnZoomIn = container.querySelector<HTMLButtonElement>('[data-ref="btn-zoom-in"]');
  const btnZoomOut = container.querySelector<HTMLButtonElement>('[data-ref="btn-zoom-out"]');
  const btnResetView = container.querySelector<HTMLButtonElement>('[data-ref="btn-reset-view"]');
  const tooltipEl = container.querySelector<HTMLElement>('[data-ref="pixel-hover-tooltip"]');
  const tooltipTitleEl = container.querySelector<HTMLElement>('[data-ref="tooltip-title"]');
  const tooltipCoordsEl = container.querySelector<HTMLElement>('[data-ref="tooltip-coords"]');
  const tooltipMessageEl = container.querySelector<HTMLElement>('[data-ref="tooltip-message"]');
  const tooltipAuthorEl = container.querySelector<HTMLElement>('[data-ref="tooltip-author"]');
  const tooltipCountryEl = container.querySelector<HTMLElement>('[data-ref="tooltip-country"]');
  const tooltipHintEl = container.querySelector<HTMLElement>('[data-ref="tooltip-hint"]');
  const overlayEl = container.querySelector<HTMLElement>('[data-ref="stage-overlay"]');
  const overlayCardEl = container.querySelector<HTMLElement>('[data-ref="stage-overlay-card"]');

  let snapshotMeta: SnapshotDetailMeta | null = null;
  const paintedPixels = new Map<string, SnapshotPixel>();
  let isDisposed = false;
  let hasInitialFit = false;
  let isLoading = true;
  let loadError = '';

  let viewportWidth = 0;
  let viewportHeight = 0;
  let fitScale = 1;
  let minZoomScale = 0.1;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let hoveredPixel: { x: number; y: number } | null = null;
  let lastRandomPixelId: number | null = null;

  let isDragging = false;
  let activePointerId: number | null = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerMovedDuringPress = false;
  let dragLastX = 0;
  let dragLastY = 0;
  let lastLocalX = 0;
  let lastLocalY = 0;
  let rafId: number | null = null;

  let drawerRootEl: HTMLElement | null = null;
  let drawerFooterRoot: HTMLElement | null = null;

  const scheduleDraw = (): void => {
    if (rafId !== null || isDisposed) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      drawCanvas();
    });
  };

  const clampOffsets = (): void => {
    if (!snapshotMeta || viewportWidth <= 0 || viewportHeight <= 0) return;
    const boardW = snapshotMeta.width * scale;
    const boardH = snapshotMeta.height * scale;
    const minVisibleX = Math.min(boardW * 0.5, Math.min(120, viewportWidth * 0.35));
    const minVisibleY = Math.min(boardH * 0.5, Math.min(120, viewportHeight * 0.35));
    const minOffsetX = minVisibleX - boardW;
    const maxOffsetX = viewportWidth - minVisibleX;
    const minOffsetY = minVisibleY - boardH;
    const maxOffsetY = viewportHeight - minVisibleY;
    offsetX = Math.max(minOffsetX, Math.min(maxOffsetX, offsetX));
    offsetY = Math.max(minOffsetY, Math.min(maxOffsetY, offsetY));
  };

  const openPixelDetailModal = (pixel: SnapshotPixel): void => {
    const authorText = pixel.is_anonymous || !pixel.author_name
      ? i18n.t('canvas.anonymous_user')
      : pixel.author_name;
    const countryText = getCountryName(pixel.country);
    const createdDate = new Date(pixel.created_at);
    const formattedDate = Number.isNaN(createdDate.getTime())
      ? pixel.created_at
      : createdDate.toLocaleString(i18n.getLanguage());

    const bodyHtml = `
      <div class="component-secret-detail" data-ref="secret-detail-body">
        <div class="component-secret-detail__badge-row">
          <span class="component-secret-detail__swatch" style="background-color: ${escapeHtml(pixel.color)}"></span>
          <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('canvas.coords', { x: pixel.x, y: pixel.y }))}</span>
        </div>
        <h3 class="component-secret-detail__title">${escapeHtml(pixel.title)}</h3>
        <div class="component-secret-detail__message">${escapeHtml(pixel.message)}</div>
        <div class="component-secret-detail__badges">
          <span class="component-badge component-badge--sm">${escapeHtml(`${i18n.t('canvas.detail_label_author')}: ${authorText}`)}</span>
          <span class="component-badge component-badge--sm">${escapeHtml(`${i18n.t('canvas.detail_label_country')}: ${countryText}`)}</span>
          <span class="component-badge component-badge--sm">${escapeHtml(`${i18n.t('canvas.detail_label_coords')}: (${pixel.x}, ${pixel.y})`)}</span>
          <span class="component-badge component-badge--sm">${escapeHtml(`${i18n.t('canvas.detail_label_date')}: ${formattedDate}`)}</span>
        </div>
      </div>
    `;

    openModal({
      bodyHtml,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('common.close'),
      showCancel: false,
      showConfirm: true,
      size: 'sm',
      title: i18n.t('canvas.detail_modal_title', { x: pixel.x, y: pixel.y }),
    });
  };

  const renderSnapshotDrawer = (bodyEl: HTMLElement, footerEl: HTMLElement | null): void => {
    drawerRootEl = bodyEl;
    drawerFooterRoot = footerEl;

    if (!snapshotMeta) {
      bodyEl.innerHTML = '';
      if (footerEl) {
        footerEl.innerHTML = '';
        footerEl.classList.add('is-hidden');
      }
      return;
    }

    const createdDate = new Date(snapshotMeta.created_at);
    const dateText = Number.isNaN(createdDate.getTime())
      ? snapshotMeta.created_at
      : createdDate.toLocaleString(i18n.getLanguage());
    const sizeText = i18n.t('canvas.dimensions', { height: snapshotMeta.height, width: snapshotMeta.width });
    const secretsText = `${paintedPixels.size} / ${snapshotMeta.total_pixels}`;

    bodyEl.innerHTML = `
      <div class="component-drawer-form" data-ref="snapshot-drawer-info">
        <div class="component-drawer-form__block">
          <span class="component-checkbox-row__title">${escapeHtml(i18n.t('snapshots.drawer_title'))}</span>
          <span class="component-checkbox-row__desc">${escapeHtml(snapshotMeta.name)}</span>
        </div>
        <div class="component-drawer-form__block">
          <span class="component-field-label">${escapeHtml(i18n.t('snapshots.dimensions_label'))}</span>
          <div><span class="component-badge component-badge--sm">${escapeHtml(sizeText)}</span></div>
        </div>
        <div class="component-drawer-form__block">
          <span class="component-field-label">${escapeHtml(i18n.t('snapshots.secrets_label'))}</span>
          <div><span class="component-badge component-badge--sm">${escapeHtml(secretsText)}</span></div>
        </div>
        <div class="component-drawer-form__block">
          <span class="component-field-label">${escapeHtml(i18n.t('snapshots.date_label'))}</span>
          <div><span class="component-badge component-badge--sm">${escapeHtml(dateText)}</span></div>
        </div>
      </div>
    `;

    if (footerEl) {
      footerEl.classList.remove('is-hidden');
      footerEl.innerHTML = `
        <button type="button" class="component-button component-button--h40 component-button--black component-button--w-full" data-ref="btn-copy-snapshot-link">
          ${escapeHtml(i18n.t('snapshots.copy_link'))}
        </button>
        <button type="button" class="component-button component-button--h34 component-button--w-full" data-ref="btn-drawer-back-snapshots">
          ${escapeHtml(i18n.t('snapshots.back_to_gallery'))}
        </button>
      `;

      footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-copy-snapshot-link"]')?.addEventListener('click', () => {
        const shareUrl = `${window.location.origin}${i18n.localizePath(`/s/${snapshotMeta?.uuid || snapshotUuid}`, i18n.getLanguage())}`;
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(shareUrl).then(() => {
            toast.success(i18n.t('common.copied'));
          }).catch(() => {});
        }
      });

      footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-drawer-back-snapshots"]')?.addEventListener('click', () => {
        navigate('/snapshots');
      });
    }
  };

  const updateTooltip = (localX: number, localY: number): void => {
    if (!tooltipEl || !snapshotMeta || !hoveredPixel || isDragging) {
      tooltipEl?.classList.add('is-hidden');
      return;
    }

    const painted = paintedPixels.get(pixelKey(hoveredPixel.x, hoveredPixel.y));
    if (!painted) {
      tooltipEl.classList.add('is-hidden');
      return;
    }

    if (tooltipTitleEl) tooltipTitleEl.textContent = painted.title;
    if (tooltipCoordsEl) tooltipCoordsEl.textContent = `(${painted.x}, ${painted.y})`;
    if (tooltipMessageEl) tooltipMessageEl.textContent = painted.message;
    if (tooltipAuthorEl) {
      tooltipAuthorEl.textContent = painted.is_anonymous || !painted.author_name
        ? i18n.t('canvas.anonymous_user')
        : painted.author_name;
    }
    if (tooltipCountryEl) {
      tooltipCountryEl.textContent = getCountryName(painted.country);
    }

    tooltipEl.classList.remove('is-hidden');
    const tipWidth = tooltipEl.offsetWidth || 240;
    const tipHeight = tooltipEl.offsetHeight || 110;
    const margin = 14;
    let left = localX + margin;
    let top = localY + margin;

    if (left + tipWidth > viewportWidth - 12) {
      left = Math.max(12, localX - tipWidth - margin);
    }
    if (top + tipHeight > viewportHeight - 12) {
      top = Math.max(12, localY - tipHeight - margin);
    }
    tooltipEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  };

  const updateHud = (): void => {
    if (readonlyLabelEl) {
      readonlyLabelEl.textContent = i18n.t('snapshots.readonly_badge');
    }
    if (tooltipHintEl) {
      tooltipHintEl.textContent = i18n.t('canvas.tooltip_click_hint');
    }

    if (snapshotMeta) {
      infoPill?.classList.remove('is-hidden');
      readonlyPill?.classList.remove('is-hidden');
      hudRightEl?.classList.remove('is-hidden');
      if (snapshotNameEl) {
        snapshotNameEl.textContent = snapshotMeta.name;
      }
    } else {
      infoPill?.classList.add('is-hidden');
      readonlyPill?.classList.add('is-hidden');
      hudRightEl?.classList.add('is-hidden');
    }

    if (hoverCoordsEl) {
      hoverCoordsEl.textContent = hoveredPixel
        ? i18n.t('canvas.coords', { x: hoveredPixel.x, y: hoveredPixel.y })
        : i18n.t('canvas.coords_empty');
    }

    if (!overlayEl || !overlayCardEl) return;

    if (isLoading) {
      overlayEl.classList.remove('is-hidden');
      overlayCardEl.innerHTML = `<div class="component-empty-state-title">${escapeHtml(i18n.t('snapshots.loading'))}</div>`;
    } else if (loadError || !snapshotMeta) {
      overlayEl.classList.remove('is-hidden');
      overlayCardEl.innerHTML = `
        <div class="component-empty-state-title">${escapeHtml(loadError || i18n.t('snapshots.error_not_found'))}</div>
        <div class="component-empty-state__actions">
          <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-overlay-back-snapshots">${escapeHtml(i18n.t('snapshots.back_to_gallery'))}</button>
        </div>
      `;
      overlayCardEl.querySelector('[data-ref="btn-overlay-back-snapshots"]')?.addEventListener('click', () => {
        navigate('/snapshots');
      });
    } else {
      overlayEl.classList.add('is-hidden');
    }
  };

  const syncCanvasResolution = (): void => {
    if (!stageEl || !canvasEl) return;
    const width = stageEl.clientWidth;
    const height = stageEl.clientHeight;
    if (width <= 0 || height <= 0) return;

    const prevWidth = viewportWidth;
    const prevHeight = viewportHeight;
    viewportWidth = width;
    viewportHeight = height;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(viewportWidth * dpr);
    const targetH = Math.round(viewportHeight * dpr);
    if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
      canvasEl.width = targetW;
      canvasEl.height = targetH;
    }

    if (prevWidth > 0 && prevHeight > 0 && snapshotMeta) {
      offsetX += (viewportWidth - prevWidth) / 2;
      offsetY += (viewportHeight - prevHeight) / 2;
      clampOffsets();
    }
  };

  const fitCanvasToViewport = (): void => {
    if (!snapshotMeta || viewportWidth <= 0 || viewportHeight <= 0) return;
    const padding = 96;
    const availW = Math.max(120, viewportWidth - padding);
    const availH = Math.max(120, viewportHeight - padding);
    const rawFit = Math.min(availW / snapshotMeta.width, availH / snapshotMeta.height);
    fitScale = Math.max(0.05, Math.min(MAX_ZOOM_SCALE, rawFit));
    minZoomScale = Math.max(0.05, Math.min(0.5, fitScale * 0.25));
    scale = fitScale;
    offsetX = (viewportWidth - snapshotMeta.width * scale) / 2;
    offsetY = (viewportHeight - snapshotMeta.height * scale) / 2;
    clampOffsets();
    hasInitialFit = true;
    hoveredPixel = null;
    updateHud();
    updateTooltip(lastLocalX, lastLocalY);
    scheduleDraw();
  };

  const updateHoverFromClientPoint = (localX: number, localY: number): void => {
    if (!snapshotMeta) {
      hoveredPixel = null;
      return;
    }
    const px = Math.floor((localX - offsetX) / scale);
    const py = Math.floor((localY - offsetY) / scale);
    if (px >= 0 && px < snapshotMeta.width && py >= 0 && py < snapshotMeta.height) {
      hoveredPixel = { x: px, y: py };
    } else {
      hoveredPixel = null;
    }
  };

  const zoomAtPoint = (nextScaleRaw: number, anchorX: number, anchorY: number): void => {
    if (!snapshotMeta) return;
    const clampedScale = Math.max(minZoomScale, Math.min(MAX_ZOOM_SCALE, nextScaleRaw));
    if (Math.abs(clampedScale - scale) < 1e-6) return;

    const worldX = (anchorX - offsetX) / scale;
    const worldY = (anchorY - offsetY) / scale;
    scale = clampedScale;
    offsetX = anchorX - worldX * scale;
    offsetY = anchorY - worldY * scale;
    clampOffsets();

    updateHoverFromClientPoint(anchorX, anchorY);
    updateHud();
    updateTooltip(anchorX, anchorY);
    scheduleDraw();
  };

  const focusAndOpenRandomSecret = (): void => {
    if (!snapshotMeta) return;
    const pixels = Array.from(paintedPixels.values());
    if (pixels.length === 0) {
      toast.info(i18n.t('canvas.random_secret_empty'));
      return;
    }

    const candidates = pixels.length > 1 && lastRandomPixelId !== null
      ? pixels.filter((px) => px.id !== lastRandomPixelId)
      : pixels;
    const pool = candidates.length > 0 ? candidates : pixels;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    lastRandomPixelId = chosen.id;

    syncCanvasResolution();
    const targetScale = Math.max(scale, Math.min(MAX_ZOOM_SCALE, RANDOM_FOCUS_MIN_SCALE));
    scale = Math.max(minZoomScale, Math.min(MAX_ZOOM_SCALE, targetScale));
    offsetX = viewportWidth / 2 - (chosen.x + 0.5) * scale;
    offsetY = viewportHeight / 2 - (chosen.y + 0.5) * scale;
    clampOffsets();

    hoveredPixel = { x: chosen.x, y: chosen.y };
    tooltipEl?.classList.add('is-hidden');
    updateHud();
    scheduleDraw();
    openPixelDetailModal(chosen);
  };

  const drawCanvas = (): void => {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewportWidth, viewportHeight);

    if (!snapshotMeta) {
      return;
    }

    const boardW = snapshotMeta.width * scale;
    const boardH = snapshotMeta.height * scale;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(offsetX, offsetY, boardW, boardH);

    for (const pixel of paintedPixels.values()) {
      const px = offsetX + pixel.x * scale;
      const py = offsetY + pixel.y * scale;
      if (px + scale < 0 || py + scale < 0 || px > viewportWidth || py > viewportHeight) {
        continue;
      }
      ctx.fillStyle = pixel.color || '#ef4444';
      ctx.fillRect(px, py, Math.max(1, scale), Math.max(1, scale));
    }

    if (scale >= GRID_MIN_SCALE) {
      const startCol = Math.max(0, Math.floor(-offsetX / scale));
      const endCol = Math.min(snapshotMeta.width, Math.ceil((viewportWidth - offsetX) / scale));
      const startRow = Math.max(0, Math.floor(-offsetY / scale));
      const endRow = Math.min(snapshotMeta.height, Math.ceil((viewportHeight - offsetY) / scale));

      const gridAlpha = Math.min(0.22, 0.06 + (scale - GRID_MIN_SCALE) * 0.01);
      ctx.beginPath();
      ctx.strokeStyle = `rgba(0, 0, 0, ${gridAlpha.toFixed(3)})`;
      ctx.lineWidth = 1 / dpr;

      const topY = Math.max(0, offsetY);
      const bottomY = Math.min(viewportHeight, offsetY + boardH);
      for (let col = startCol; col <= endCol; col++) {
        const x = offsetX + col * scale;
        ctx.moveTo(x, topY);
        ctx.lineTo(x, bottomY);
      }

      const leftX = Math.max(0, offsetX);
      const rightX = Math.min(viewportWidth, offsetX + boardW);
      for (let row = startRow; row <= endRow; row++) {
        const y = offsetY + row * scale;
        ctx.moveTo(leftX, y);
        ctx.lineTo(rightX, y);
      }
      ctx.stroke();
    }

    if (hoveredPixel) {
      const hx = offsetX + hoveredPixel.x * scale;
      const hy = offsetY + hoveredPixel.y * scale;
      const borderWidth = Math.max(1.5, Math.min(3, scale * 0.12));
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = borderWidth;
      ctx.strokeRect(hx, hy, scale, scale);
    }
  };

  const loadSnapshot = async (): Promise<void> => {
    isLoading = true;
    loadError = '';
    updateHud();

    try {
      const res = await getApi<SnapshotDetailApiResponse>(`/api/snapshots/${encodeURIComponent(snapshotUuid)}`);
      if (!res.ok || !res.snapshot) {
        loadError = res.error || i18n.t('snapshots.error_not_found');
        snapshotMeta = null;
        return;
      }

      snapshotMeta = res.snapshot;
      paintedPixels.clear();

      const dataRes = await fetch(res.snapshot.data_url, { credentials: 'include' });
      if (!dataRes.ok) {
        loadError = i18n.t('snapshots.error_load');
        snapshotMeta = null;
        return;
      }

      const jsonlText = await dataRes.text();
      const lines = jsonlText.split('\n');
      let nextId = 1;
      for (let i = 1; i < lines.length; i++) {
        const rawLine = lines[i].trim();
        if (!rawLine) continue;
        try {
          const parsed = JSON.parse(rawLine) as unknown[];
          if (!Array.isArray(parsed) || parsed.length < 9) continue;
          const x = Number(parsed[0]);
          const y = Number(parsed[1]);
          if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
          paintedPixels.set(pixelKey(x, y), {
            author_name: parsed[7] ? String(parsed[7]) : null,
            color: String(parsed[2] || '#ef4444'),
            country: String(parsed[5] || ''),
            created_at: String(parsed[8] || snapshotMeta.created_at),
            id: nextId++,
            is_anonymous: Boolean(parsed[6]),
            message: String(parsed[4] || ''),
            title: String(parsed[3] || ''),
            x,
            y,
          });
        } catch {}
      }

      hasInitialFit = false;
      syncCanvasResolution();
      fitCanvasToViewport();
      layoutNav.setGeneralDrawerRenderer((bodyEl, footerEl) => {
        renderSnapshotDrawer(bodyEl, footerEl);
      });
    } catch {
      loadError = i18n.t('snapshots.error_load');
      snapshotMeta = null;
    } finally {
      isLoading = false;
      updateHud();
    }
  };

  const handleWheel = (e: WheelEvent): void => {
    if (!snapshotMeta || !canvasEl) return;
    e.preventDefault();
    const rect = canvasEl.getBoundingClientRect();
    const anchorX = e.clientX - rect.left;
    const anchorY = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
    zoomAtPoint(scale * factor, anchorX, anchorY);
  };

  const handlePointerDown = (e: PointerEvent): void => {
    if (!snapshotMeta || !canvasEl || e.button !== 0) return;
    isDragging = true;
    activePointerId = e.pointerId;
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    pointerMovedDuringPress = false;
    try {
      canvasEl.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: PointerEvent): void => {
    if (!canvasEl) return;
    const rect = canvasEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    lastLocalX = mx;
    lastLocalY = my;

    if (isDragging && e.pointerId === activePointerId) {
      if (!pointerMovedDuringPress && Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 5) {
        pointerMovedDuringPress = true;
        canvasEl.classList.add('is-dragging');
        tooltipEl?.classList.add('is-hidden');
      }
      const dx = e.clientX - dragLastX;
      const dy = e.clientY - dragLastY;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      offsetX += dx;
      offsetY += dy;
      clampOffsets();
    }

    const prevX = hoveredPixel?.x ?? -1;
    const prevY = hoveredPixel?.y ?? -1;
    updateHoverFromClientPoint(mx, my);
    const nextX = hoveredPixel?.x ?? -1;
    const nextY = hoveredPixel?.y ?? -1;
    if (prevX !== nextX || prevY !== nextY) {
      updateHud();
    }
    updateTooltip(mx, my);
    scheduleDraw();
  };

  const stopDragging = (e: PointerEvent): void => {
    if (!isDragging || e.pointerId !== activePointerId) return;
    const wasClick = !pointerMovedDuringPress;
    isDragging = false;
    activePointerId = null;
    canvasEl?.classList.remove('is-dragging');
    try {
      canvasEl?.releasePointerCapture(e.pointerId);
    } catch {}

    if (wasClick && canvasEl && snapshotMeta) {
      const rect = canvasEl.getBoundingClientRect();
      updateHoverFromClientPoint(e.clientX - rect.left, e.clientY - rect.top);
      if (hoveredPixel) {
        const existing = paintedPixels.get(pixelKey(hoveredPixel.x, hoveredPixel.y));
        if (existing) {
          openPixelDetailModal(existing);
        }
      }
    }
    updateTooltip(lastLocalX, lastLocalY);
  };

  const handlePointerLeave = (): void => {
    tooltipEl?.classList.add('is-hidden');
    if (hoveredPixel) {
      hoveredPixel = null;
      updateHud();
      scheduleDraw();
    }
  };

  canvasEl?.addEventListener('wheel', handleWheel, { passive: false });
  canvasEl?.addEventListener('pointerdown', handlePointerDown);
  canvasEl?.addEventListener('pointermove', handlePointerMove);
  canvasEl?.addEventListener('pointerup', stopDragging);
  canvasEl?.addEventListener('pointercancel', stopDragging);
  canvasEl?.addEventListener('pointerleave', handlePointerLeave);

  btnBack?.addEventListener('click', () => {
    navigate('/snapshots');
  });

  btnRandomSecret?.addEventListener('click', () => {
    focusAndOpenRandomSecret();
  });

  btnZoomIn?.addEventListener('click', () => {
    zoomAtPoint(scale * 1.4, viewportWidth / 2, viewportHeight / 2);
  });

  btnZoomOut?.addEventListener('click', () => {
    zoomAtPoint(scale / 1.4, viewportWidth / 2, viewportHeight / 2);
  });

  btnResetView?.addEventListener('click', () => {
    fitCanvasToViewport();
  });

  const resizeObserver = new ResizeObserver(() => {
    syncCanvasResolution();
    if (snapshotMeta && !hasInitialFit && viewportWidth > 0 && viewportHeight > 0) {
      fitCanvasToViewport();
      return;
    }
    scheduleDraw();
  });
  if (stageEl) {
    resizeObserver.observe(stageEl);
  }

  const removeLangListener = i18n.onLanguageChange(() => {
    updateHud();
    if (drawerRootEl) {
      renderSnapshotDrawer(drawerRootEl, drawerFooterRoot);
    }
  });

  registerViewCleanup(container, () => {
    isDisposed = true;
    layoutNav.setGeneralDrawerRenderer(null);
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    resizeObserver.disconnect();
    removeLangListener();
    canvasEl?.removeEventListener('wheel', handleWheel);
    canvasEl?.removeEventListener('pointerdown', handlePointerDown);
    canvasEl?.removeEventListener('pointermove', handlePointerMove);
    canvasEl?.removeEventListener('pointerup', stopDragging);
    canvasEl?.removeEventListener('pointercancel', stopDragging);
    canvasEl?.removeEventListener('pointerleave', handlePointerLeave);
  });

  syncCanvasResolution();
  updateHud();
  await loadSnapshot();

  return container;
}

export {
  createSnapshotViewerView
};
