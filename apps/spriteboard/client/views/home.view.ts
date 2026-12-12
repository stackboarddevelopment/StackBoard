import type { CanvasItem } from '../types/canvas.types.js';
import { escapeHtml } from '../utils/dom.util.js';
import { fetchCanvasesApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';

const SKELETON_CARD_COUNT = 6;

function isSafeThumbnailUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/');
}

function renderSkeletonCards(): string {
  const cards: string[] = [];
  for (let i = 0; i < SKELETON_CARD_COUNT; i++) {
    cards.push(`
      <article class="component-card component-card--media" data-ref="canvas-card-skeleton">
        <div class="component-card__media component-card__media--skeleton" data-ref="canvas-card-media-skeleton" aria-hidden="true"></div>
        <div class="component-card__content" data-ref="canvas-card-content-skeleton">
          <div class="component-card__heading--skeleton" aria-hidden="true"></div>
          <div class="component-card__text--skeleton" aria-hidden="true"></div>
        </div>
      </article>
    `);
  }
  return cards.join('');
}

function formatScheduleDate(iso: string | null): string {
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

function renderCanvasCard(canvas: CanvasItem): string {
  const safeName = escapeHtml(canvas.name);
  const safeDescription = escapeHtml(canvas.description || i18n.t('home.canvas_no_description'));
  const isScheduled = canvas.lifecycleState === 'SCHEDULED';
  const isArchived = canvas.lifecycleState === 'ARCHIVED';
  const mediaMarkup = isSafeThumbnailUrl(canvas.thumbnailUrl)
    ? `<img class="component-card__media-img" data-ref="canvas-card-img" src="${escapeHtml(canvas.thumbnailUrl.trim())}" alt="${safeName}" loading="lazy" />`
    : '';

  let badgeMarkup = '';
  if (isScheduled) {
    const formattedDate = formatScheduleDate(canvas.startDate);
    badgeMarkup = `<span class="component-card__badge component-card__badge--scheduled" data-ref="canvas-card-badge">${escapeHtml(i18n.t('home.available_at', { date: formattedDate }))}</span>`;
  } else if (isArchived) {
    badgeMarkup = `<span class="component-card__badge component-card__badge--archived" data-ref="canvas-card-badge">${escapeHtml(i18n.t('home.status_archived'))}</span>`;
  }

  const cardClasses = isScheduled
    ? 'component-card component-card--media component-card--scheduled'
    : 'component-card component-card--media component-card--interactive';
  const interactiveAttrs = isScheduled
    ? 'aria-disabled="true"'
    : `data-canvas-uuid="${escapeHtml(canvas.uuid)}" role="button" tabindex="0"`;

  return `
    <article class="${cardClasses}" data-ref="canvas-card" ${interactiveAttrs}>
      <div class="component-card__media" data-ref="canvas-card-media">${mediaMarkup}${badgeMarkup}</div>
      <div class="component-card__content" data-ref="canvas-card-content">
        <h2 class="component-card__heading" data-ref="canvas-card-title">${safeName}</h2>
        <p class="component-card__text" data-ref="canvas-card-desc">${safeDescription}</p>
      </div>
    </article>
  `;
}

function renderStateMessage(titleKey: string, descKey: string): string {
  return `
    <div class="component-empty-state" data-ref="home-empty-state">
      <h2 class="component-empty-state-title" data-ref="home-empty-title">${escapeHtml(i18n.t(titleKey))}</h2>
      <p class="component-empty-state-desc" data-ref="home-empty-desc">${escapeHtml(i18n.t(descKey))}</p>
    </div>
  `;
}

async function createHomeView(navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--gallery';
  container.setAttribute('data-ref', 'home-layout');

  container.innerHTML = `
    <header class="component-hero" data-ref="home-hero">
      <h1 class="component-hero__title" data-ref="home-title">${escapeHtml(i18n.t('home.canvases_title'))}</h1>
      <p class="component-hero__desc" data-ref="home-description">${escapeHtml(i18n.t('home.canvases_description'))}</p>
    </header>
    <section data-ref="home-cards-region">
      <div class="component-grid component-grid--cards" data-ref="home-cards-grid">
        ${renderSkeletonCards()}
      </div>
    </section>
  `;

  const regionEl = container.querySelector<HTMLElement>('[data-ref="home-cards-region"]');

  const handleCardActivation = (target: EventTarget | null) => {
    if (!navigate || !(target instanceof Element)) return;
    const card = target.closest<HTMLElement>('[data-ref="canvas-card"]');
    if (!card || card.classList.contains('component-card--scheduled')) return;
    const uuid = card.getAttribute('data-canvas-uuid');
    if (uuid) {
      navigate(`/c/${uuid}`);
    }
  };

  regionEl?.addEventListener('click', (e: MouseEvent) => {
    handleCardActivation(e.target);
  });

  regionEl?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const targetEl = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-ref="canvas-card"]') : null;
      if (targetEl) {
        e.preventDefault();
        handleCardActivation(targetEl);
      }
    }
  });

  try {
    const response = await fetchCanvasesApi();
    if (!container.isConnected && !regionEl) {
      return container;
    }

    const canvases = Array.isArray(response?.canvases) ? response.canvases : [];
    if (regionEl) {
      if (canvases.length === 0) {
        regionEl.innerHTML = renderStateMessage('home.canvases_empty_title', 'home.canvases_empty_desc');
      } else {
        regionEl.innerHTML = `
          <div class="component-grid component-grid--cards" data-ref="home-cards-grid">
            ${canvases.map(renderCanvasCard).join('')}
          </div>
        `;
      }
    }
  } catch {
    if (regionEl) {
      regionEl.innerHTML = renderStateMessage('home.canvases_error_title', 'home.canvases_error_desc');
    }
  }

  return container;
}

export {
  createHomeView
};
