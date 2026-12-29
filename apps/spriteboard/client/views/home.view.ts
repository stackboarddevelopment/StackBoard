import { type ActiveCanvasConfig, CanvasViewportController } from '../services/canvas-viewport.service.js';
import { CanvasWebSocketClient, type PixelTuple } from '../services/canvas-ws.service.js';
import { currentUser, getApi, onAuthChange, postApi } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup, renderEmptyState } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { layoutNav } from '../components/layout-nav.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface CanvasStateResponse {
  canvas?: ActiveCanvasConfig | null;
  cooldownRemainingMs?: number;
  error?: string;
  ok?: boolean;
  pixels?: PixelTuple[];
  wsUrl?: string;
}

const COOLDOWN_RING_RADIUS = 17;
const COOLDOWN_RING_CIRCUMFERENCE = 2 * Math.PI * COOLDOWN_RING_RADIUS;

const GOOGLE_ICON_SVG = `<svg class="component-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"/><path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"/><path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>`;

function buildColorDrawerElement(
  colors: string[],
  getSelectedColor: () => string,
  onSelectColor: (hex: string) => void
): HTMLElement {
  const grid = document.createElement('div');
  grid.className = 'component-color-grid';
  grid.setAttribute('data-ref', 'drawer-color-grid');

  const syncActiveState = () => {
    const active = getSelectedColor().toUpperCase();
    grid.querySelectorAll<HTMLButtonElement>('[data-ref="color-swatch-btn"]').forEach((btn) => {
      const value = (btn.getAttribute('data-color') || '').toUpperCase();
      btn.classList.toggle('is-active', value === active);
      btn.setAttribute('aria-pressed', value === active ? 'true' : 'false');
    });
  };

  for (const hex of colors) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'component-color-swatch';
    btn.setAttribute('data-ref', 'color-swatch-btn');
    btn.setAttribute('data-color', hex);
    btn.setAttribute('aria-label', hex);
    btn.setAttribute('data-tooltip', hex);
    btn.style.setProperty('--swatch-color', hex);
    btn.innerHTML = `<span class="component-color-swatch__fill"></span>`;
    btn.addEventListener('click', () => {
      onSelectColor(hex);
      syncActiveState();
    });
    grid.appendChild(btn);
  }

  syncActiveState();
  return grid;
}

async function createHomeView(navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'home-layout');

  const stage = document.createElement('div');
  stage.className = 'component-canvas-stage';
  stage.setAttribute('data-ref', 'canvas-stage');
  container.appendChild(stage);

  try {
    const res = await getApi<CanvasStateResponse>('/api/canvases/active/state');
    if (!res.ok) {
      toast.error(res.error || i18n.t('home.canvas_load_error'));
      renderEmptyState({
        container: stage,
        dataRef: 'canvas-error-state',
        desc: i18n.t('home.canvas_load_error'),
        graphicType: 'error',
        title: i18n.t('home.no_active_canvas_title'),
      });
      return container;
    }

    const activeCanvas = res.canvas || null;
    if (!activeCanvas) {
      renderEmptyState({
        container: stage,
        dataRef: 'canvas-empty-state',
        desc: i18n.t('home.no_active_canvas_desc'),
        graphicType: 'default',
        title: i18n.t('home.no_active_canvas_title'),
      });
      return container;
    }

    const initialColor = activeCanvas.colors[0] || '#000000';

    stage.innerHTML = `
      <div class="component-canvas-hud component-canvas-hud--top-left" data-ref="canvas-hud-top-left">
        <span class="component-badge component-badge--sm component-badge--canvas" data-ref="canvas-name-badge">${escapeHtml(activeCanvas.name)}</span>
      </div>

      <canvas class="component-canvas-stage__surface" data-ref="canvas-surface"></canvas>

      <div class="component-canvas-hud component-canvas-hud--bottom" data-ref="canvas-hud-bottom">
        <div class="component-canvas-toolbar" data-ref="canvas-toolbar-auth">
          <button type="button" class="component-canvas-toolbar__color-btn" data-ref="btn-open-colors" data-tooltip="${escapeHtml(i18n.t('home.select_color'))}" aria-label="${escapeHtml(i18n.t('home.select_color'))}">
            <span class="component-canvas-toolbar__color-dot" data-ref="toolbar-color-dot" style="background-color: ${escapeHtml(initialColor)};"></span>
          </button>

          <button type="button" class="component-button component-button--h38 component-canvas-toolbar__action-btn" data-ref="btn-place-pixels">
            <span data-ref="btn-place-pixels-label">${escapeHtml(i18n.t('home.select_pixels'))}</span>
          </button>

          <button type="button" class="component-canvas-toolbar__cooldown-btn" data-ref="btn-cooldown-status" data-tooltip="${escapeHtml(i18n.t('home.cooldown_ready'))}" aria-label="${escapeHtml(i18n.t('home.cooldown_ready'))}">
            <svg class="component-cooldown-ring" viewBox="0 0 40 40" aria-hidden="true">
              <circle class="component-cooldown-ring__track" cx="20" cy="20" r="${COOLDOWN_RING_RADIUS}"></circle>
              <circle class="component-cooldown-ring__progress" data-ref="cooldown-ring-progress" cx="20" cy="20" r="${COOLDOWN_RING_RADIUS}" stroke-dasharray="${COOLDOWN_RING_CIRCUMFERENCE.toFixed(2)}" stroke-dashoffset="0"></circle>
            </svg>
            <span class="component-canvas-toolbar__cooldown-inner" data-ref="cooldown-inner">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#bolt"></use></svg>
            </span>
          </button>
        </div>

        <div class="component-canvas-toolbar is-hidden" data-ref="canvas-toolbar-guest">
          <button type="button" class="component-button component-button--h38 component-canvas-toolbar__google-btn" data-ref="btn-toolbar-google-login">
            ${GOOGLE_ICON_SVG}
            <span>${escapeHtml(i18n.t('home.continue_with_google'))}</span>
          </button>
        </div>
      </div>
    `;

    const displayCanvas = stage.querySelector<HTMLCanvasElement>('[data-ref="canvas-surface"]');
    const authToolbar = stage.querySelector<HTMLElement>('[data-ref="canvas-toolbar-auth"]');
    const guestToolbar = stage.querySelector<HTMLElement>('[data-ref="canvas-toolbar-guest"]');
    const btnGoogleLogin = stage.querySelector<HTMLButtonElement>('[data-ref="btn-toolbar-google-login"]');
    const btnOpenColors = stage.querySelector<HTMLButtonElement>('[data-ref="btn-open-colors"]');
    const colorDot = stage.querySelector<HTMLElement>('[data-ref="toolbar-color-dot"]');
    const btnPlacePixels = stage.querySelector<HTMLButtonElement>('[data-ref="btn-place-pixels"]');
    const btnPlaceLabel = stage.querySelector<HTMLElement>('[data-ref="btn-place-pixels-label"]');
    const btnCooldown = stage.querySelector<HTMLButtonElement>('[data-ref="btn-cooldown-status"]');
    const cooldownProgress = stage.querySelector<SVGCircleElement>('[data-ref="cooldown-ring-progress"]');
    const cooldownInner = stage.querySelector<HTMLElement>('[data-ref="cooldown-inner"]');

    if (!displayCanvas) {
      return container;
    }

    let cooldownEndAt = 0;
    let cooldownRafId: number | null = null;
    let selectedCount = 0;
    let isSubmitting = false;

    const isCoolingDown = (): boolean => Date.now() < cooldownEndAt;

    const updateActionButton = () => {
      if (!btnPlacePixels || !btnPlaceLabel) return;
      if (selectedCount > 0) {
        btnPlaceLabel.textContent = i18n.t('home.place_pixels_count', {
          count: selectedCount,
          max: activeCanvas.pixel_batch_limit,
        });
        btnPlacePixels.classList.add('component-button--black');
        btnPlacePixels.disabled = isSubmitting || isCoolingDown();
      } else {
        btnPlaceLabel.textContent = i18n.t('home.select_pixels');
        btnPlacePixels.classList.remove('component-button--black');
        btnPlacePixels.disabled = isSubmitting;
      }
    };

    const renderCooldownFrame = () => {
      const totalMs = Math.max(0, activeCanvas.cooldown_seconds * 1000);
      const remainingMs = Math.max(0, cooldownEndAt - Date.now());

      if (remainingMs <= 0 || totalMs === 0) {
        cooldownEndAt = 0;
        cooldownRafId = null;
        if (cooldownProgress) {
          cooldownProgress.style.strokeDashoffset = '0';
        }
        if (cooldownInner) {
          cooldownInner.innerHTML = `<svg class="component-icon" aria-hidden="true"><use href="/icons.svg#bolt"></use></svg>`;
          renderIcons(cooldownInner);
        }
        btnCooldown?.classList.remove('is-cooling');
        btnCooldown?.setAttribute('data-tooltip', i18n.t('home.cooldown_ready'));
        updateActionButton();
        return;
      }

      const elapsedRatio = Math.max(0, Math.min(1, 1 - remainingMs / totalMs));
      const offset = COOLDOWN_RING_CIRCUMFERENCE * (1 - elapsedRatio);
      if (cooldownProgress) {
        cooldownProgress.style.strokeDashoffset = offset.toFixed(2);
      }

      const remainingSec = Math.ceil(remainingMs / 1000);
      const secText = `${remainingSec}s`;
      if (cooldownInner && cooldownInner.textContent !== secText) {
        cooldownInner.textContent = secText;
      }
      btnCooldown?.classList.add('is-cooling');
      btnCooldown?.setAttribute('data-tooltip', i18n.t('home.cooldown_active', { seconds: remainingSec }));

      cooldownRafId = window.requestAnimationFrame(renderCooldownFrame);
    };

    const startCooldownMs = (durationMs: number) => {
      if (durationMs <= 0) return;
      cooldownEndAt = Date.now() + durationMs;
      updateActionButton();
      if (cooldownRafId !== null) {
        window.cancelAnimationFrame(cooldownRafId);
      }
      cooldownRafId = window.requestAnimationFrame(renderCooldownFrame);
    };

    const controller = new CanvasViewportController(stage, displayCanvas, activeCanvas, {
      onBatchLimitReached: (limit) => {
        toast.info(i18n.t('home.batch_limit_reached', { limit }));
      },
      onSelectionChange: (count) => {
        selectedCount = count;
        updateActionButton();
      },
    });

    if (Array.isArray(res.pixels) && res.pixels.length > 0) {
      controller.applyPixels(res.pixels);
    }

    const syncAuthMode = () => {
      const isLoggedIn = Boolean(currentUser);
      controller.setReadOnly(!isLoggedIn);
      authToolbar?.classList.toggle('is-hidden', !isLoggedIn);
      guestToolbar?.classList.toggle('is-hidden', isLoggedIn);
      if (!isLoggedIn) {
        layoutNav.closeCustomDrawer();
      }
    };

    syncAuthMode();
    if (res.cooldownRemainingMs && res.cooldownRemainingMs > 0) {
      startCooldownMs(res.cooldownRemainingMs);
    }

    const unsubscribeAuth = onAuthChange(() => {
      syncAuthMode();
    });

    const wsClient = new CanvasWebSocketClient(res.wsUrl || '', activeCanvas.uuid, {
      onCanvasChanged: () => {
        if (navigate) {
          navigate('/');
        } else {
          window.location.reload();
        }
      },
      onPixelsPlaced: (pixels) => {
        controller.applyPixels(pixels);
      },
      onResyncRequired: async () => {
        try {
          const fresh = await getApi<CanvasStateResponse>('/api/canvases/active/state');
          if (fresh.ok && fresh.canvas?.uuid === activeCanvas.uuid && Array.isArray(fresh.pixels)) {
            controller.applyPixels(fresh.pixels);
          } else if (fresh.ok && fresh.canvas?.uuid !== activeCanvas.uuid) {
            if (navigate) {
              navigate('/');
            } else {
              window.location.reload();
            }
          }
        } catch {}
      },
    });

    const colorDrawerEl = buildColorDrawerElement(
      activeCanvas.colors,
      () => controller.getSelectedColor(),
      (hex) => {
        controller.setSelectedColor(hex);
        if (colorDot) {
          colorDot.style.backgroundColor = hex;
        }
      }
    );

    btnGoogleLogin?.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.href = '/api/auth/google?redirect=/';
    });

    btnOpenColors?.addEventListener('click', (e) => {
      e.preventDefault();
      if (!currentUser) return;
      layoutNav.toggleCustomDrawer(i18n.t('home.palette_title'), colorDrawerEl);
    });

    btnPlacePixels?.addEventListener('click', async (e) => {
      e.preventDefault();
      if (!currentUser || isSubmitting) return;
      if (selectedCount === 0) {
        toast.info(i18n.t('home.select_pixels_hint'));
        return;
      }
      if (isCoolingDown()) {
        const remainingSec = Math.ceil((cooldownEndAt - Date.now()) / 1000);
        toast.info(i18n.t('home.cooldown_active', { seconds: remainingSec }));
        return;
      }

      const batch = controller.getSelectedPixels();
      if (batch.length === 0) return;

      isSubmitting = true;
      updateActionButton();

      try {
        const placeRes = await postApi<{
          cooldownRemainingMs?: number;
          error?: string;
          ok?: boolean;
          placed?: PixelTuple[];
        }>('/api/canvases/active/pixels', {
          canvasUuid: activeCanvas.uuid,
          pixels: batch,
        });

        if (!placeRes.ok) {
          if (placeRes.cooldownRemainingMs && placeRes.cooldownRemainingMs > 0) {
            startCooldownMs(placeRes.cooldownRemainingMs);
          }
          toast.error(placeRes.error || i18n.t('home.pixels_place_error'));
          return;
        }

        if (Array.isArray(placeRes.placed)) {
          controller.applyPixels(placeRes.placed);
        }
        controller.clearSelection();
        if (placeRes.cooldownRemainingMs && placeRes.cooldownRemainingMs > 0) {
          startCooldownMs(placeRes.cooldownRemainingMs);
        }
        toast.success(i18n.t('home.pixels_placed_live', { count: batch.length }));
      } catch {
        toast.error(i18n.t('home.pixels_place_error'));
      } finally {
        isSubmitting = false;
        updateActionButton();
      }
    });

    btnCooldown?.addEventListener('click', (e) => {
      e.preventDefault();
      if (isCoolingDown()) {
        const remainingSec = Math.ceil((cooldownEndAt - Date.now()) / 1000);
        toast.info(i18n.t('home.cooldown_active', { seconds: remainingSec }));
      } else {
        toast.info(i18n.t('home.cooldown_ready'));
      }
    });

    renderIcons(stage);

    registerViewCleanup(container, () => {
      if (cooldownRafId !== null) {
        window.cancelAnimationFrame(cooldownRafId);
        cooldownRafId = null;
      }
      unsubscribeAuth();
      wsClient.destroy();
      controller.destroy();
      layoutNav.closeCustomDrawer();
    });
  } catch {
    toast.error(i18n.t('home.canvas_load_error'));
    renderEmptyState({
      container: stage,
      dataRef: 'canvas-error-state',
      desc: i18n.t('home.canvas_load_error'),
      graphicType: 'error',
      title: i18n.t('home.no_active_canvas_title'),
    });
  }

  return container;
}

export {
  createHomeView
};
