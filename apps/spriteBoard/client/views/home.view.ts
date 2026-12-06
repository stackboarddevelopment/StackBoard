import type { CanvasListResponse, CanvasSummary } from '../types/canvas.types.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupInfiniteScroll } from '../utils/dom.util.js';
import { getCachedApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';

declare global {
  interface Window {
    __INITIAL_CANVASES__?: {
      canvases?: CanvasSummary[];
      hasMore?: boolean;
      lang?: string;
    } | null;
  }
}

const HOME_PAGE_SIZE = 24;
let canvasChunkPrefetched = false;

function prefetchCanvasViewChunk(): void {
  if (canvasChunkPrefetched) {
    return;
  }
  canvasChunkPrefetched = true;
  void import('./canvas.view.js').catch(() => {});
}

function renderCanvasCardsHtml(canvases: CanvasSummary[], startIndex: number): string {
  return canvases
    .map((canvas, offset) => {
      const idx = startIndex + offset;
      return `
        <a class="component-tile" data-ref="canvas-card" data-canvas-uuid="${escapeHtml(canvas.uuid)}" href="/c/${encodeURIComponent(canvas.uuid)}">
          <div class="component-tile__surface" data-ref="canvas-card-surface">
            <img
              class="component-tile__preview"
              data-ref="canvas-card-preview"
              src="/api/canvases/${encodeURIComponent(canvas.uuid)}/preview?v=${encodeURIComponent(canvas.updated_at)}"
              alt="${escapeHtml(canvas.name)}"
              decoding="async"
              ${idx < 4 ? 'fetchpriority="high"' : 'loading="lazy"'}
            />
          </div>
          <div class="component-tile__body" data-ref="canvas-card-body">
            <div class="component-tile__head" data-ref="canvas-card-head">
              <span class="component-tile__title" data-ref="canvas-card-title">${escapeHtml(canvas.name)}</span>
              ${canvas.is_closed ? `<span class="component-badge component-badge--sm" data-ref="canvas-card-closed-badge">${escapeHtml(i18n.t('canvas.closed_badge'))}</span>` : ''}
            </div>
            ${canvas.description && canvas.description.trim() ? `<p class="component-tile__desc" data-ref="canvas-card-desc">${escapeHtml(canvas.description.trim())}</p>` : ''}
          </div>
        </a>
      `;
    })
    .join('');
}

async function createHomeView(navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'home-layout');

  const headerBlock = document.createElement('div');
  headerBlock.className = 'component-block component-block--header';
  headerBlock.setAttribute('data-ref', 'header-block');

  headerBlock.innerHTML = `
    <a class="component-brand" data-ref="header-logo-link" href="/" aria-label="${i18n.t('home.brand_name')}">
      <span class="component-brand__text" data-ref="brand-text">${escapeHtml(i18n.t('home.brand_prefix'))}<span class="component-brand__accent">${escapeHtml(i18n.t('home.brand_suffix'))}</span></span>
    </a>
  `;

  const logoLink = headerBlock.querySelector<HTMLAnchorElement>('[data-ref="header-logo-link"]');
  logoLink?.addEventListener('click', (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (navigate) {
      navigate('/');
    } else {
      window.location.href = '/';
    }
  });

  const contentBlock = document.createElement('div');
  contentBlock.className = 'component-block';
  contentBlock.setAttribute('data-ref', 'home-content-block');

  contentBlock.innerHTML = `
    <h1 class="component-title" data-ref="home-title">${i18n.t('home.title')}</h1>
    <p class="component-subtitle" data-ref="home-description">${i18n.t('home.description')}</p>
  `;

  const canvasesBlock = document.createElement('div');
  canvasesBlock.className = 'component-block component-block--plain';
  canvasesBlock.setAttribute('data-ref', 'home-canvases-block');

  const gridEl = document.createElement('div');
  gridEl.className = 'component-grid component-grid--cards';
  gridEl.setAttribute('data-ref', 'home-canvases-grid');

  const handleCardPrefetch = (e: Event) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-ref="canvas-card"]');
    if (target) {
      prefetchCanvasViewChunk();
    }
  };
  gridEl.addEventListener('pointerenter', handleCardPrefetch, { capture: true, passive: true });
  gridEl.addEventListener('focusin', handleCardPrefetch, { passive: true });

  const sentinelEl = document.createElement('div');
  sentinelEl.className = 'component-infinite-sentinel is-hidden';
  sentinelEl.setAttribute('data-ref', 'home-canvases-sentinel');

  canvasesBlock.appendChild(gridEl);
  canvasesBlock.appendChild(sentinelEl);

  container.appendChild(headerBlock);
  container.appendChild(contentBlock);
  container.appendChild(canvasesBlock);

  const lang = i18n.getLanguage();
  let loadedCanvases: CanvasSummary[] = [];
  let hasMore = false;

  const scrollRoot = document.querySelector<HTMLElement>('[data-ref="scrollable-body"]');
  const scrollController = setupInfiniteScroll({
    hasMore: () => hasMore,
    loadingText: i18n.t('common.loading'),
    onLoadMore: async () => {
      if (!hasMore) return;
      try {
        const nextRes = await getCachedApi<CanvasListResponse>(
          `/api/canvases?lang=${encodeURIComponent(lang)}&limit=${HOME_PAGE_SIZE}&offset=${loadedCanvases.length}`,
          30000
        );
        if (!nextRes.ok) {
          hasMore = false;
          return;
        }
        const seen = new Set(loadedCanvases.map((c) => c.uuid));
        const incoming = (nextRes.canvases || []).filter((c) => !seen.has(c.uuid));
        const startIdx = loadedCanvases.length;
        if (incoming.length > 0) {
          loadedCanvases.push(...incoming);
          gridEl.insertAdjacentHTML('beforeend', renderCanvasCardsHtml(incoming, startIdx));
        }
        hasMore = Boolean(nextRes.hasMore) && incoming.length > 0;
      } catch {
        hasMore = false;
      }
    },
    root: scrollRoot,
    sentinel: sentinelEl,
  });

  registerViewCleanup(container, () => {
    scrollController.destroy();
  });

  const loadingEl = document.createElement('div');
  loadingEl.className = 'component-loading-state';
  loadingEl.setAttribute('data-ref', 'home-canvases-loading');
  loadingEl.textContent = i18n.t('home.canvases_loading');

  const preloaded = typeof window !== 'undefined' ? window.__INITIAL_CANVASES__ : null;
  const hasPreloaded = Boolean(preloaded && Array.isArray(preloaded.canvases) && preloaded.lang === lang);
  if (!hasPreloaded) {
    gridEl.classList.add('is-hidden');
    canvasesBlock.appendChild(loadingEl);
  }

  try {
    let res: CanvasListResponse;
    if (hasPreloaded && preloaded) {
      res = { canvases: preloaded.canvases, hasMore: Boolean(preloaded.hasMore), ok: true };
      window.__INITIAL_CANVASES__ = null;
    } else {
      res = await getCachedApi<CanvasListResponse>(
        `/api/canvases?lang=${encodeURIComponent(lang)}&limit=${HOME_PAGE_SIZE}&offset=0`,
        30000
      );
    }

    loadingEl.remove();

    if (!res.ok) {
      gridEl.innerHTML = '';
      gridEl.classList.add('is-hidden');
      renderEmptyState({
        container: canvasesBlock,
        dataRef: 'home-empty-state',
        desc: i18n.t('home.canvases_error_desc'),
        graphicType: 'error',
        title: i18n.t('home.canvases_error'),
      });
      hasMore = false;
    } else {
      const canvases = res.canvases || [];
      if (canvases.length === 0) {
        gridEl.innerHTML = '';
        gridEl.classList.add('is-hidden');
        renderEmptyState({
          container: canvasesBlock,
          dataRef: 'home-empty-state',
          desc: i18n.t('home.canvases_empty_desc'),
          graphicType: 'canvases',
          title: i18n.t('home.canvases_empty'),
        });
        hasMore = false;
      } else {
        removeEmptyState(canvasesBlock, 'home-empty-state');
        gridEl.classList.remove('is-hidden');
        loadedCanvases = [...canvases];
        gridEl.innerHTML = renderCanvasCardsHtml(loadedCanvases, 0);
        hasMore = Boolean(res.hasMore);
      }
    }
  } catch {
    loadingEl.remove();
    gridEl.innerHTML = '';
    gridEl.classList.add('is-hidden');
    renderEmptyState({
      container: canvasesBlock,
      dataRef: 'home-empty-state',
      desc: i18n.t('home.canvases_error_desc'),
      graphicType: 'error',
      title: i18n.t('home.canvases_error'),
    });
    hasMore = false;
  }

  scrollController.refresh();

  return container;
}

export {
  createHomeView
};
