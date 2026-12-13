import { escapeHtml, removeEmptyState, renderEmptyState } from '../utils/dom.util.js';
import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface PublicSnapshotItem {
  canvasId: number;
  canvasName: string;
  createdAt: string;
  eventsCount: number;
  generation: number;
  hasTimelapse: boolean;
  height: number;
  paintedPixelsCount: number;
  previewUrl: string | null;
  snapshotType: string;
  uuid: string;
  width: number;
}

interface SnapshotsListResponse {
  error?: string;
  ok: boolean;
  snapshots: PublicSnapshotItem[];
}

function formatSnapshotDate(isoDate: string): string {
  if (!isoDate) {
    return '';
  }
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) {
    return isoDate;
  }
  return d.toLocaleDateString(i18n.getLanguage(), {
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getSnapshotTypeLabel(snapshotType: string): string {
  const key = `snapshots.type_${snapshotType}`;
  const translated = i18n.t(key);
  return translated === key ? snapshotType : translated;
}

async function createSnapshotsView(navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'snapshots-gallery-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="snapshots-card">
      <div class="component-block__header" data-ref="snapshots-header">
        <div class="component-title-badge" data-ref="snapshots-title-badge">
          <h1 class="component-title-badge__text" data-ref="snapshots-title">${escapeHtml(i18n.t('snapshots.title'))}</h1>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="snapshots-scrollable">
        <div class="component-gallery-content" data-ref="snapshots-grid-wrap"></div>
      </div>
    </div>
  `;

  const contentWrap = container.querySelector<HTMLElement>('[data-ref="snapshots-grid-wrap"]');

  const renderGrid = (snapshots: PublicSnapshotItem[]): void => {
    if (!contentWrap) {
      return;
    }
    contentWrap.innerHTML = '';
    if (snapshots.length === 0) {
      renderEmptyState({
        container: contentWrap,
        dataRef: 'snapshots-empty-state',
        desc: i18n.t('snapshots.empty_desc'),
        graphicType: 'default',
        isTable: true,
        title: i18n.t('snapshots.empty_title'),
      });
      return;
    }

    removeEmptyState(contentWrap, 'snapshots-empty-state');
    const grid = document.createElement('div');
    grid.className = 'component-gallery-grid';
    grid.setAttribute('data-ref', 'snapshots-grid');

    grid.innerHTML = snapshots
      .map((snap) => {
        const typeLabel = getSnapshotTypeLabel(snap.snapshotType);
        const genLabel = i18n.t('snapshots.gen_badge', { gen: snap.generation });
        const pxLabel = i18n.t('snapshots.pixels_count', { count: snap.paintedPixelsCount });
        const dateLabel = formatSnapshotDate(snap.createdAt);
        return `
          <button type="button" class="component-gallery-card" data-snapshot-uuid="${escapeHtml(snap.uuid)}" data-ref="snapshot-card-${escapeHtml(snap.uuid)}">
            ${snap.previewUrl
              ? `<img class="component-gallery-card__img" src="${escapeHtml(snap.previewUrl)}" alt="${escapeHtml(snap.canvasName)}" loading="lazy" />`
              : ''}
            <div class="component-gallery-card__overlay-top">
              <div class="component-gallery-card__badges">
                <span class="component-gallery-card__badge">${escapeHtml(snap.canvasName)}</span>
              </div>
              <div class="component-gallery-card__badges">
                <span class="component-gallery-card__badge">${escapeHtml(typeLabel)}</span>
                ${snap.hasTimelapse ? `
                  <span class="component-gallery-card__badge" data-tooltip="${escapeHtml(i18n.t('snapshots.timelapse_btn'))}" aria-label="${escapeHtml(i18n.t('snapshots.timelapse_btn'))}">
                    <svg class="component-gallery-card__badge-icon" aria-hidden="true"><use href="/icons.svg#slideshow"></use></svg>
                  </span>
                ` : ''}
              </div>
            </div>
            <div class="component-gallery-card__overlay-bottom">
              <div class="component-gallery-card__badges">
                <span class="component-gallery-card__badge">${escapeHtml(dateLabel)}</span>
              </div>
              <div class="component-gallery-card__badges">
                <span class="component-gallery-card__badge">${snap.width}×${snap.height} · ${escapeHtml(genLabel)} · ${escapeHtml(pxLabel)}</span>
              </div>
            </div>
          </button>
        `;
      })
      .join('');

    grid.querySelectorAll<HTMLButtonElement>('[data-snapshot-uuid]').forEach((card) => {
      card.addEventListener('click', () => {
        const uuid = card.getAttribute('data-snapshot-uuid');
        if (uuid) {
          navigate(`/s/${uuid}`);
        }
      });
    });

    contentWrap.appendChild(grid);
    renderIcons(grid);
  };

  const loadSnapshots = async (): Promise<void> => {
    try {
      const res = await getApi<SnapshotsListResponse>('/api/snapshots');
      if (!res.ok) {
        toast.error(res.error || i18n.t('snapshots.load_error'));
        renderGrid([]);
        return;
      }
      renderGrid(res.snapshots || []);
    } catch {
      toast.error(i18n.t('snapshots.load_error'));
      renderGrid([]);
    }
  };

  renderIcons(container);
  await loadSnapshots();
  return container;
}

export {
  createSnapshotsView
};
