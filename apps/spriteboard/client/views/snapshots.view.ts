import { escapeHtml, registerViewCleanup } from '../utils/dom.util.js';
import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { layoutNav } from '../components/layout-nav.component.js';
import { renderIcons } from '../services/icon.service.js';

interface SnapshotGalleryItem {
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

interface SnapshotsApiResponse {
  error?: string;
  ok?: boolean;
  snapshots?: SnapshotGalleryItem[];
}

async function createSnapshotsGalleryView(navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--wide';
  container.setAttribute('data-ref', 'snapshots-gallery-layout');

  let snapshots: SnapshotGalleryItem[] = [];
  let isLoading = true;
  let loadError = '';

  const render = (): void => {
    let contentHtml = '';
    if (isLoading) {
      contentHtml = `
        <div class="component-empty-state" data-ref="snapshots-loading">
          <div class="component-empty-state-title">${escapeHtml(i18n.t('snapshots.loading_gallery'))}</div>
        </div>
      `;
    } else if (loadError) {
      contentHtml = `
        <div class="component-empty-state" data-ref="snapshots-error">
          <div class="component-empty-state-title">${escapeHtml(loadError)}</div>
          <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-retry-snapshots">${escapeHtml(i18n.t('canvas.retry'))}</button>
        </div>
      `;
    } else if (snapshots.length === 0) {
      contentHtml = `
        <div class="component-empty-state" data-ref="snapshots-empty">
          <div class="component-empty-state-graphic component-empty-state-graphic--compact">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#photo_library"></use></svg>
          </div>
          <div class="component-empty-state-title">${escapeHtml(i18n.t('snapshots.empty_title'))}</div>
          <div class="component-empty-state-desc">${escapeHtml(i18n.t('snapshots.empty_desc'))}</div>
        </div>
      `;
    } else {
      const cardsHtml = snapshots
        .map((item) => {
          const secretsText = i18n.t('snapshots.secrets_badge', { count: item.painted_pixels });
          const sizeText = i18n.t('canvas.dimensions', { height: item.height, width: item.width });
          return `
            <button type="button" class="component-media-card" data-action="open-snapshot" data-snapshot-uuid="${escapeHtml(item.uuid)}">
              <img class="component-media-card__thumb" src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" loading="lazy" />
              <div class="component-media-card__meta">
                <span class="component-badge component-badge--sm component-badge--dark-glass">${escapeHtml(secretsText)}</span>
                <span class="component-badge component-badge--sm component-badge--dark-glass">${escapeHtml(sizeText)}</span>
              </div>
              <span class="component-badge component-badge--sm component-badge--dark-glass component-media-card__badge">${escapeHtml(item.name)}</span>
            </button>
          `;
        })
        .join('');

      contentHtml = `<div class="component-media-grid" data-ref="snapshots-grid">${cardsHtml}</div>`;
    }

    container.innerHTML = `
      <div class="component-header component-header--row" data-ref="snapshots-header">
        <div class="component-header__text">
          <h1 class="component-title" data-ref="snapshots-title">${escapeHtml(i18n.t('snapshots.title'))}</h1>
          <p class="component-subtitle" data-ref="snapshots-subtitle">${escapeHtml(i18n.t('snapshots.subtitle'))}</p>
        </div>
        <div class="component-header__actions">
          <button type="button" class="component-button component-button--h34 component-button--icon-only" data-ref="btn-refresh-snapshots" data-tooltip="${escapeHtml(i18n.t('snapshots.refresh'))}" aria-label="${escapeHtml(i18n.t('snapshots.refresh'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#refresh"></use></svg>
          </button>
        </div>
      </div>
      <div data-ref="snapshots-body">${contentHtml}</div>
    `;

    renderIcons(container);
  };

  const loadSnapshots = async (): Promise<void> => {
    isLoading = true;
    loadError = '';
    render();
    try {
      const res = await getApi<SnapshotsApiResponse>('/api/snapshots');
      if (!res.ok) {
        loadError = res.error || i18n.t('snapshots.error_load');
        snapshots = [];
      } else {
        snapshots = Array.isArray(res.snapshots) ? res.snapshots : [];
      }
    } catch {
      loadError = i18n.t('snapshots.error_load');
      snapshots = [];
    } finally {
      isLoading = false;
      render();
    }
  };

  const handleClick = (e: MouseEvent): void => {
    const targetEl = e.target as HTMLElement | null;
    if (!targetEl) return;

    if (targetEl.closest('[data-ref="btn-refresh-snapshots"], [data-ref="btn-retry-snapshots"]')) {
      void loadSnapshots();
      return;
    }

    const cardBtn = targetEl.closest<HTMLButtonElement>('[data-action="open-snapshot"]');
    if (!cardBtn) return;
    const uuid = cardBtn.getAttribute('data-snapshot-uuid');
    if (uuid) {
      navigate(`/s/${uuid}`);
    }
  };

  container.addEventListener('click', handleClick);

  const removeLangListener = i18n.onLanguageChange(() => {
    render();
  });

  layoutNav.setGeneralDrawerRenderer(null);

  registerViewCleanup(container, () => {
    container.removeEventListener('click', handleClick);
    removeLangListener();
  });

  await loadSnapshots();
  return container;
}

export {
  createSnapshotsGalleryView
};
