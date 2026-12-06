import { deleteApi, getApi, patchApi } from '../services/api.service.js';
import type {
  DeleteUserCanvasDesignsResponse,
  UpdateUserCanvasDesignResponse,
  UserCanvasDesignItem,
  UserCanvasDesignsResponse,
} from '../types/canvas.types.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupDropdown, setupInfiniteScroll, type DropdownController } from '../utils/dom.util.js';
import { getCountryDisplayName, getCountryOptions, normalizeCountryCode } from '../utils/countries.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { showToast } from '../services/toast.service.js';

function formatShortUrl(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.replace(/^www\./i, '');
    const suffix = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    const combined = `${host}${suffix}`;
    return combined.length > 36 ? `${combined.slice(0, 33)}...` : combined;
  } catch {
    return urlStr.length > 36 ? `${urlStr.slice(0, 33)}...` : urlStr;
  }
}

function formatShortMessagePreview(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  return compact.length > 100 ? `${compact.slice(0, 99).trimEnd()}…` : compact;
}

function isValidOptionalWebUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    const hasValidHost = Boolean(parsed.hostname) && (parsed.hostname.includes('.') || parsed.hostname === 'localhost');
    return isHttp && hasValidHost && parsed.href.length <= 512;
  } catch {
    return false;
  }
}

async function createPublicationsView(navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'publications-layout');

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="publications-card">
      <div class="component-block__header" data-ref="publications-header">
        <div class="component-title-badge" data-ref="publications-title-badge">
          <h1 class="component-title-badge__text" data-ref="publications-title">${escapeHtml(i18n.t('publications.title'))}</h1>
          <span class="component-badge component-badge--sm is-hidden" data-ref="publications-selection-count"></span>
        </div>
        <div class="component-block__actions" data-ref="publications-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="publications-selection-toolbar">
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-publications-open" data-tooltip="${escapeHtml(i18n.t('publications.open_canvas_btn'))}" aria-label="${escapeHtml(i18n.t('publications.open_canvas_btn'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#open_in_new"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h34 component-button--icon-only" data-ref="btn-publications-export-pdf" data-tooltip="${escapeHtml(i18n.t('publications.export_pdf_btn'))}" aria-label="${escapeHtml(i18n.t('publications.export_pdf_btn'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#picture_as_pdf"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-publications-edit" data-tooltip="${escapeHtml(i18n.t('publications.edit_btn'))}" aria-label="${escapeHtml(i18n.t('publications.edit_btn'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#edit"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h34 component-button--danger" data-ref="btn-publications-delete">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#delete"></use></svg>
              <span data-ref="btn-publications-delete-label">${escapeHtml(i18n.t('publications.delete_btn'))}</span>
            </button>
          </div>
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="publications-search-toolbar">
        <div class="component-floating-search__inner" data-ref="publications-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input class="component-search__input" data-ref="publications-search-input" type="text" placeholder="${escapeHtml(i18n.t('publications.search_placeholder'))}" maxlength="100" autocomplete="off" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="publications-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush" data-ref="publications-content">
          <div class="component-loading-state" data-ref="publications-loading">${escapeHtml(i18n.t('publications.loading'))}</div>
        </div>
        <div class="component-infinite-sentinel is-hidden" data-ref="publications-sentinel"></div>
      </div>
    </div>
  `;

  renderIcons(container);

  const toolbarEl = container.querySelector<HTMLElement>('[data-ref="publications-selection-toolbar"]');
  const selectionCountEl = container.querySelector<HTMLElement>('[data-ref="publications-selection-count"]');
  const openCanvasBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-publications-open"]');
  const exportPdfBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-publications-export-pdf"]');
  const editBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-publications-edit"]');
  const deleteBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-publications-delete"]');
  const deleteBtnLabel = container.querySelector<HTMLElement>('[data-ref="btn-publications-delete-label"]');

  const contentEl = container.querySelector<HTMLElement>('[data-ref="publications-content"]');
  const scrollableEl = container.querySelector<HTMLElement>('[data-ref="publications-scrollable"]');
  const sentinelEl = container.querySelector<HTMLElement>('[data-ref="publications-sentinel"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="publications-search-toolbar"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="publications-search-input"]');
  const btnClearSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-search"]');
  const PUBLICATIONS_PAGE_SIZE = 25;

  const goToPath = (path: string) => {
    if (navigate) {
      navigate(path);
    } else {
      window.location.href = path;
    }
  };

  let items: UserCanvasDesignItem[] = [];
  let isPro = false;
  let hasMore = false;
  let activeSearchQuery = '';
  let requestSeq = 0;
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  const selectedUuids = new Set<string>();

  const pruneSelection = (visibleItems: UserCanvasDesignItem[]) => {
    const visibleSet = new Set(visibleItems.map((item) => item.uuid));
    for (const uuid of Array.from(selectedUuids)) {
      if (!visibleSet.has(uuid)) {
        selectedUuids.delete(uuid);
      }
    }
  };

  const syncSelectionToolbar = () => {
    const count = selectedUuids.size;
    if (!toolbarEl) return;

    if (count === 0) {
      toolbarEl.classList.add('is-hidden');
      btnToggleSearch?.classList.remove('is-hidden');
      openCanvasBtn?.classList.add('is-hidden');
      editBtn?.classList.add('is-hidden');
      selectionCountEl?.classList.add('is-hidden');
      if (selectionCountEl) {
        selectionCountEl.textContent = '';
      }
      return;
    }

    toolbarEl.classList.remove('is-hidden');
    btnToggleSearch?.classList.add('is-hidden');
    openCanvasBtn?.classList.toggle('is-hidden', count !== 1);
    editBtn?.classList.toggle('is-hidden', count !== 1);

    if (selectionCountEl) {
      selectionCountEl.classList.remove('is-hidden');
      selectionCountEl.textContent = count === 1
        ? i18n.t('publications.selected_count_single')
        : i18n.t('publications.selected_count_plural', { count });
    }
    if (deleteBtnLabel) {
      deleteBtnLabel.textContent = count === 1
        ? i18n.t('publications.delete_btn')
        : i18n.t('publications.delete_btn_plural', { count });
    }
  };

  const renderStatCell = (val: number | null) => {
    if (isPro) {
      return `<span class="component-badge component-badge--sm">${escapeHtml(String(val ?? 0))}</span>`;
    }
    return `<span class="component-badge component-badge--sm" data-ref="stat-pro-badge">${escapeHtml(i18n.t('publications.pro_locked_badge'))}</span>`;
  };

  const renderReactionsCell = (item: UserCanvasDesignItem) => {
    const likes = item.likes_count || 0;
    const dislikes = item.dislikes_count || 0;
    return `
      <div class="component-table__reactions" data-ref="publication-reactions">
        <span class="component-badge component-badge--sm" data-ref="publication-likes">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#thumb_up"></use></svg>
          <span>${likes.toLocaleString()}</span>
        </span>
        <span class="component-badge component-badge--sm" data-ref="publication-dislikes">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#thumb_down"></use></svg>
          <span>${dislikes.toLocaleString()}</span>
        </span>
      </div>
    `;
  };

  const syncSelectedRowClasses = () => {
    if (!contentEl) return;
    contentEl.querySelectorAll<HTMLTableRowElement>('[data-ref="publication-row"]').forEach((rowEl) => {
      const uuid = rowEl.getAttribute('data-placement-uuid') || '';
      rowEl.classList.toggle('is-selected', selectedUuids.has(uuid));
    });
  };

  const renderPrimaryInfoCell = (d: UserCanvasDesignItem) => {
    const isSecret = d.canvas_type === 'secret';
    const canvasDeepLink = `/c/${encodeURIComponent(d.canvas_uuid)}?design=${encodeURIComponent(d.uuid)}`;
    const typeBadgeHtml = `<span class="component-badge component-badge--sm" data-ref="publication-type-badge">${escapeHtml(i18n.t(isSecret ? 'publications.type_secret' : 'publications.type_logo'))}</span>`;
    const metaText = isSecret
      ? i18n.t('publications.secret_coords_meta', { x: d.x, y: d.y })
      : i18n.t('publications.logo_pixels_meta', { height: d.height, pixels: d.pixel_count, width: d.width });

    const thumbHtml = isSecret
      ? `
        <div class="component-thumb component-thumb--icon" data-ref="publication-row-thumb" aria-hidden="true">
          <svg class="component-icon component-thumb__icon"><use href="/icons.svg#chat"></use></svg>
        </div>
      `
      : `
        <div class="component-thumb" data-ref="publication-row-thumb">
          <img
            class="component-thumb__img"
            src="/api/canvases/my-publications/${encodeURIComponent(d.uuid)}/preview"
            alt="${escapeHtml(d.title || d.canvas_name)}"
            loading="lazy"
          />
        </div>
      `;

    return `
      <td class="component-table__cell--pl20">
        <div class="component-table__design">
          ${thumbHtml}
          <div class="component-table__badge-stack">
            <div class="component-table__badge-group">
              <a class="component-badge component-badge--sm" href="${canvasDeepLink}" data-ref="publication-row-canvas-link">${escapeHtml(d.canvas_name)}</a>
              ${typeBadgeHtml}
            </div>
            <span class="component-badge component-badge--sm" data-ref="publication-row-meta">${escapeHtml(metaText)}</span>
          </div>
        </div>
      </td>
    `;
  };

  const buildRowsHtml = (batch: UserCanvasDesignItem[]) => batch
    .map((d) => {
      const isSelected = selectedUuids.has(d.uuid);
      const isSecret = d.canvas_type === 'secret';
      const rawTitle = d.title || '';
      const primaryText = rawTitle ? escapeHtml(formatShortMessagePreview(rawTitle)) : escapeHtml(i18n.t('publications.no_title'));
      const hiddenBadgeHtml = d.is_hidden
        ? `<span class="component-badge component-badge--sm" data-ref="publication-hidden-badge">${escapeHtml(i18n.t('publications.status_hidden'))}</span>`
        : '';

      let captionHtml = '';
      if (isSecret) {
        const authorLabel = d.is_anonymous || !d.author_name
          ? i18n.t('publications.author_anonymous')
          : i18n.t('publications.author_by', { name: d.author_name });
        const countryLabel = getCountryDisplayName(d.country_code, i18n.getLanguage());
        captionHtml = `<span class="component-badge component-badge--sm component-badge--truncate">${escapeHtml(`${authorLabel} · ${countryLabel}`)}</span>`;
      } else if (d.link_url) {
        captionHtml = `<a class="component-badge component-badge--sm component-badge--truncate" href="${escapeHtml(d.link_url)}" target="_blank" rel="noopener noreferrer" data-ref="publication-row-link">${escapeHtml(formatShortUrl(d.link_url))}</a>`;
      }

      const visitsCell = !isPro
        ? renderStatCell(d.redirect_count)
        : (isSecret
          ? `<span class="component-badge component-badge--sm">${escapeHtml(i18n.t('publications.no_url'))}</span>`
          : renderStatCell(d.redirect_count));

      return `
        <tr data-ref="publication-row" data-placement-uuid="${escapeHtml(d.uuid)}" data-selectable="true" class="${isSelected ? 'is-selected' : ''}">
          ${renderPrimaryInfoCell(d)}
          <td class="component-table__cell--content">
            <div class="component-table__content-cell">
              <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(rawTitle)}" data-ref="publication-row-title">${primaryText}</span>
              ${(captionHtml || hiddenBadgeHtml) ? `<div class="component-table__badge-group">${captionHtml}${hiddenBadgeHtml}</div>` : ''}
            </div>
          </td>
          <td class="component-table__cell--num">${renderReactionsCell(d)}</td>
          <td class="component-table__cell--num" data-ref="publication-stat-hovers">${renderStatCell(d.hover_count)}</td>
          <td class="component-table__cell--num" data-ref="publication-stat-clicks">${renderStatCell(d.click_count)}</td>
          <td class="component-table__cell--num component-table__cell--pr20" data-ref="publication-stat-redirects">${visitsCell}</td>
        </tr>
      `;
    })
    .join('');

  contentEl?.addEventListener('click', (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('a, button')) {
      return;
    }
    const rowEl = target?.closest<HTMLTableRowElement>('[data-ref="publication-row"]');
    if (!rowEl) return;
    const placementUuid = rowEl.getAttribute('data-placement-uuid');
    if (!placementUuid) return;
    if (selectedUuids.has(placementUuid)) {
      selectedUuids.delete(placementUuid);
    } else {
      selectedUuids.add(placementUuid);
    }
    rowEl.classList.toggle('is-selected', selectedUuids.has(placementUuid));
    syncSelectionToolbar();
  });

  const renderTable = () => {
    if (!contentEl) return;

    pruneSelection(items);

    if (items.length === 0) {
      const isSearchEmpty = Boolean(activeSearchQuery);
      contentEl.innerHTML = '';
      renderEmptyState({
        container: contentEl,
        dataRef: 'publications-empty-state',
        desc: isSearchEmpty
          ? i18n.t('publications.search_no_results')
          : i18n.t('publications.empty_desc'),
        graphicType: isSearchEmpty ? 'search' : 'publications',
        isTable: true,
        title: isSearchEmpty
          ? i18n.t('common.search')
          : i18n.t('publications.empty_title'),
      });
      syncSelectionToolbar();
      return;
    }

    removeEmptyState(contentEl, 'publications-empty-state');
    removeEmptyState(contentEl, 'publications-error');

    const headHtml = `
      <tr>
        <th class="component-table__cell--pl20">${escapeHtml(i18n.t('publications.col_publication'))}</th>
        <th>${escapeHtml(i18n.t('publications.col_content'))}</th>
        <th class="component-table__cell--num">${escapeHtml(i18n.t('publications.col_reactions'))}</th>
        <th class="component-table__cell--num">${escapeHtml(i18n.t('publications.col_hovers'))}</th>
        <th class="component-table__cell--num">${escapeHtml(i18n.t('publications.col_clicks'))}</th>
        <th class="component-table__cell--num component-table__cell--pr20">${escapeHtml(i18n.t('publications.col_redirects'))}</th>
      </tr>
    `;

    contentEl.innerHTML = `
      <table class="component-table component-table--flush" data-ref="publications-table">
        <thead>
          ${headHtml}
        </thead>
        <tbody>
          ${buildRowsHtml(items)}
        </tbody>
      </table>
    `;

    renderIcons(contentEl);
    syncSelectionToolbar();
  };

  const appendRows = (batch: UserCanvasDesignItem[]) => {
    if (batch.length === 0) return;
    const tbodyEl = contentEl?.querySelector<HTMLTableSectionElement>('[data-ref="publications-table"] tbody');
    if (!tbodyEl) {
      renderTable();
      return;
    }
    tbodyEl.insertAdjacentHTML('beforeend', buildRowsHtml(batch));
    renderIcons(tbodyEl);
  };

  openCanvasBtn?.addEventListener('click', () => {
    if (selectedUuids.size !== 1) return;
    const [targetUuid] = Array.from(selectedUuids);
    const targetItem = items.find((item) => item.uuid === targetUuid);
    if (!targetItem) return;
    goToPath(`/c/${encodeURIComponent(targetItem.canvas_uuid)}?design=${encodeURIComponent(targetItem.uuid)}`);
  });

  const handleDocumentKeyDown = (e: KeyboardEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      return;
    }
    if (e.key === 'Escape') {
      if (selectedUuids.size > 0) {
        selectedUuids.clear();
        syncSelectedRowClasses();
        syncSelectionToolbar();
      } else if (searchToolbar && !searchToolbar.classList.contains('is-hidden')) {
        hideSearchToolbar();
      }
    }
  };
  document.addEventListener('keydown', handleDocumentKeyDown);

  let isExportingPdf = false;
  exportPdfBtn?.addEventListener('click', async () => {
    if (selectedUuids.size === 0 || isExportingPdf) return;

    if (!isPro) {
      showToast(i18n.t('publications.export_pdf_pro_required'), 'info');
      goToPath('/pricing');
      return;
    }

    isExportingPdf = true;
    exportPdfBtn.disabled = true;

    try {
      const response = await fetch('/api/canvases/my-publications/report-pdf', {
        body: JSON.stringify({
          labels: {
            colClicks: i18n.t('publications.pdf_col_clicks'),
            colCtr: i18n.t('publications.pdf_col_ctr'),
            colDesign: i18n.t('publications.pdf_col_design'),
            colImpressions: i18n.t('publications.pdf_col_impressions'),
            colUrl: i18n.t('publications.pdf_col_url'),
            colVisits: i18n.t('publications.pdf_col_visits'),
            footerPage: i18n.t('publications.pdf_footer_page'),
            generatedAt: i18n.t('publications.pdf_generated_at'),
            summaryClicks: i18n.t('publications.pdf_summary_clicks'),
            summaryDesigns: i18n.t('publications.pdf_summary_designs'),
            summaryImpressions: i18n.t('publications.pdf_summary_impressions'),
            summaryVisits: i18n.t('publications.pdf_summary_visits'),
            title: i18n.t('publications.pdf_title'),
          },
          placementUuids: Array.from(selectedUuids),
        }),
        headers: {
          'Content-Type': 'application/json',
        },
        method: 'POST',
      });

      if (!response.ok) {
        let errorMessage = i18n.t('publications.export_pdf_error');
        try {
          const errJson = await response.json();
          if (errJson?.error) {
            errorMessage = errJson.error;
          }
        } catch {}
        showToast(errorMessage, 'error');
        return;
      }

      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = 'spriteboard-estadisticas-publicaciones.pdf';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      showToast(i18n.t('publications.export_pdf_success'), 'success');
    } catch {
      showToast(i18n.t('publications.export_pdf_error'), 'error');
    } finally {
      isExportingPdf = false;
      exportPdfBtn.disabled = false;
    }
  });

  editBtn?.addEventListener('click', () => {
    if (selectedUuids.size !== 1) return;
    const [targetUuid] = Array.from(selectedUuids);
    const selectedItem = items.find((item) => item.uuid === targetUuid);
    if (!selectedItem) return;

    if (!isPro) {
      showToast(i18n.t('publications.edit_pro_required'), 'info');
      goToPath('/pricing');
      return;
    }

    const isSecretPlacement = selectedItem.canvas_type === 'secret';
    const currentMessage = selectedItem.title || '';
    const initialCountryCode = normalizeCountryCode(selectedItem.country_code);
    let editCountryCode = initialCountryCode;
    let editCountryDropdown: DropdownController | null = null;

    const bodyHtml = isSecretPlacement
      ? `
      <div class="component-form" data-ref="edit-publication-form">
        <label class="component-form__field">
          <span class="component-drawer__field-head">
            <span class="component-form__label">${escapeHtml(i18n.t('canvas.secret_message_label'))}</span>
            <span class="component-drawer__char-count" data-ref="edit-secret-char-count">${escapeHtml(`${currentMessage.length.toLocaleString()} / ${(2500).toLocaleString()}`)}</span>
          </span>
          <textarea
            class="component-drawer__textarea"
            data-ref="input-edit-publication-title"
            maxlength="2500"
            placeholder="${escapeHtml(i18n.t('canvas.secret_message_placeholder'))}"
          >${escapeHtml(currentMessage)}</textarea>
        </label>
        <label class="component-checkbox-row">
          <input
            type="checkbox"
            class="component-checkbox"
            data-ref="input-edit-publication-anonymous"
            ${selectedItem.is_anonymous ? 'checked' : ''}
          />
          <div class="component-checkbox-row__content">
            <span class="component-checkbox-row__title">${escapeHtml(i18n.t('canvas.secret_publish_anonymous'))}</span>
            <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('canvas.secret_publish_anonymous_desc'))}</span>
          </div>
        </label>
        <label class="component-form__field${selectedItem.is_anonymous ? ' is-hidden' : ''}" data-ref="edit-publication-author-field">
          <span class="component-form__label">${escapeHtml(i18n.t('canvas.secret_author_label'))}</span>
          <input
            type="text"
            class="component-form__input"
            data-ref="input-edit-publication-author"
            maxlength="60"
            value="${escapeHtml(selectedItem.author_name || '')}"
            placeholder="${escapeHtml(i18n.t('canvas.secret_author_placeholder'))}"
          />
        </label>
        <div class="component-form__field" data-ref="edit-publication-country-field">
          <span class="component-form__label">${escapeHtml(i18n.t('canvas.secret_country_label'))}</span>
          <div class="component-dropdown component-dropdown--full" data-ref="dropdown-wrapper-edit-pub-country">
            <button type="button" class="component-dropdown__trigger" data-ref="btn-trigger-edit-pub-country" aria-label="${escapeHtml(i18n.t('canvas.secret_country_label'))}">
              <div class="component-dropdown__trigger-left">
                <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#language"></use></svg>
                <span class="component-dropdown__trigger-text" data-ref="edit-pub-country-selected-text">${escapeHtml(getCountryDisplayName(initialCountryCode, i18n.getLanguage()))}</span>
              </div>
              <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
            </button>
            <div class="component-menu-backdrop" data-ref="dropdown-backdrop-edit-pub-country">
              <div class="component-menu component-menu--dropdown component-menu--dropdown-up component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-edit-pub-country">
                <div class="component-menu__search" data-ref="search-wrapper-edit-pub-country">
                  <svg class="component-icon component-menu__search-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
                  <input class="component-menu__search-input" data-ref="input-search-edit-pub-country" placeholder="${escapeHtml(i18n.t('canvas.secret_country_search'))}" type="text" maxlength="50" autocomplete="off" />
                </div>
                <div class="component-menu__list component-menu__list--scrollable" data-ref="list-edit-pub-countries"></div>
                <div class="component-menu__empty is-hidden" data-ref="empty-edit-pub-countries">${escapeHtml(i18n.t('canvas.secret_country_empty'))}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `
      : `
      <div class="component-form" data-ref="edit-publication-form">
        <label class="component-form__field">
          <span class="component-form__label">${escapeHtml(i18n.t('canvas.title_label'))}</span>
          <input
            type="text"
            class="component-form__input"
            data-ref="input-edit-publication-title"
            maxlength="120"
            value="${escapeHtml(selectedItem.title || '')}"
            placeholder="${escapeHtml(i18n.t('canvas.title_placeholder'))}"
          />
        </label>
        <label class="component-form__field">
          <span class="component-form__label">${escapeHtml(i18n.t('canvas.link_label'))}</span>
          <input
            type="url"
            class="component-form__input"
            data-ref="input-edit-publication-link"
            maxlength="512"
            value="${escapeHtml(selectedItem.link_url || '')}"
            placeholder="${escapeHtml(i18n.t('canvas.link_placeholder'))}"
          />
        </label>
      </div>
    `;

    const modal = openModal({
      bodyHtml,
      cancelText: i18n.t('common.cancel'),
      confirmClass: 'component-button--black',
      confirmText: i18n.t('common.save'),
      description: i18n.t(isSecretPlacement ? 'publications.edit_secret_modal_desc' : 'publications.edit_logo_modal_desc'),
      onClose: () => {
        if (editCountryDropdown) {
          editCountryDropdown.destroy();
          editCountryDropdown = null;
        }
      },
      onConfirm: async () => {
        const titleEl = modal.backdrop.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-ref="input-edit-publication-title"]');
        const linkEl = modal.backdrop.querySelector<HTMLInputElement>('[data-ref="input-edit-publication-link"]');
        const anonEl = modal.backdrop.querySelector<HTMLInputElement>('[data-ref="input-edit-publication-anonymous"]');
        const authorEl = modal.backdrop.querySelector<HTMLInputElement>('[data-ref="input-edit-publication-author"]');
        const nextTitle = titleEl?.value.trim() || '';
        const nextLink = isSecretPlacement ? '' : (linkEl?.value.trim() || '');
        const nextAnonymous = Boolean(anonEl?.checked);
        const nextAuthor = nextAnonymous ? '' : (authorEl?.value.trim() || '');

        if (isSecretPlacement && (!nextTitle || nextTitle.length > 2500)) {
          modal.showError(i18n.t('canvas.secret_message_required', { max: (2500).toLocaleString() }));
          return false;
        }

        if (!isSecretPlacement && !isValidOptionalWebUrl(nextLink)) {
          modal.showError(i18n.t('canvas.invalid_link_error'));
          return false;
        }

        modal.clearError();
        modal.setConfirmLoading(true, i18n.t('common.saving'));

        try {
          const updateRes = await patchApi<UpdateUserCanvasDesignResponse>(
            `/api/canvases/my-publications/${encodeURIComponent(selectedItem.uuid)}`,
            isSecretPlacement
              ? {
                  authorName: nextAuthor,
                  countryCode: editCountryCode,
                  isAnonymous: nextAnonymous,
                  title: nextTitle,
                }
              : {
                  linkUrl: nextLink,
                  title: nextTitle,
                }
          );

          if (!updateRes.ok || !updateRes.design) {
            let errorMsg = updateRes.error || i18n.t('publications.edit_error');
            if (updateRes.code === 'MESSAGE_REQUIRED' || updateRes.code === 'MESSAGE_TOO_LONG') {
              errorMsg = i18n.t('canvas.secret_message_required', { max: (2500).toLocaleString() });
            } else if (updateRes.code === 'CONTENT_POLICY_VIOLATION') {
              errorMsg = i18n.t('canvas.moderation_rejected_error');
            } else if (updateRes.code === 'MODERATION_RATE_LIMITED') {
              errorMsg = i18n.t('canvas.moderation_rate_limit_error');
            } else if (updateRes.code === 'MODERATION_COOLDOWN') {
              errorMsg = i18n.t('canvas.moderation_cooldown_error');
            } else if (updateRes.code === 'MODERATION_UNAVAILABLE') {
              errorMsg = i18n.t('canvas.moderation_unavailable_error');
            }
            modal.showError(errorMsg);
            modal.setConfirmLoading(false);
            return false;
          }

          selectedItem.title = updateRes.design.title;
          selectedItem.link_url = updateRes.design.link_url;
          if (isSecretPlacement) {
            selectedItem.author_name = updateRes.design.author_name ?? null;
            selectedItem.country_code = updateRes.design.country_code ?? null;
            selectedItem.is_anonymous = Boolean(updateRes.design.is_anonymous);
          }
          renderTable();
          showToast(i18n.t('publications.edit_success'), 'success');
          return true;
        } catch (err: any) {
          modal.showError(err?.message || i18n.t('publications.edit_error'));
          modal.setConfirmLoading(false);
          return false;
        }
      },
      showCancel: true,
      showConfirm: true,
      size: 'sm',
      title: i18n.t('publications.edit_modal_title'),
    });

    if (isSecretPlacement) {
      const msgEl = modal.backdrop.querySelector<HTMLTextAreaElement>('[data-ref="input-edit-publication-title"]');
      const countEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="edit-secret-char-count"]');
      const anonEl = modal.backdrop.querySelector<HTMLInputElement>('[data-ref="input-edit-publication-anonymous"]');
      const authorFieldEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="edit-publication-author-field"]');
      const countryWrapperEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="dropdown-wrapper-edit-pub-country"]');
      const countryListEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="list-edit-pub-countries"]');
      const countrySearchEl = modal.backdrop.querySelector<HTMLInputElement>('[data-ref="input-search-edit-pub-country"]');
      const countryEmptyEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="empty-edit-pub-countries"]');
      const countryTextEl = modal.backdrop.querySelector<HTMLElement>('[data-ref="edit-pub-country-selected-text"]');

      const renderEditCountryOptions = (filter = '') => {
        if (!countryListEl) return;
        const cleanFilter = filter
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();
        const options = getCountryOptions(i18n.getLanguage()).filter(
          (opt) => !cleanFilter || opt.searchKey.includes(cleanFilter)
        );
        if (countryEmptyEl) {
          countryEmptyEl.classList.toggle('is-hidden', options.length > 0);
        }
        countryListEl.innerHTML = options
          .map((opt) => {
            const isActive = opt.code === editCountryCode;
            const codeBadgeHtml = opt.code
              ? `<span class="component-menu__item-code">${escapeHtml(opt.code)}</span>`
              : '';
            return `
              <button type="button" class="component-menu__item component-menu__item${isActive ? ' is-active' : ''}" data-value="${escapeHtml(opt.code)}">
                <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#language"></use></svg>
                <span class="component-menu__item-text">${escapeHtml(opt.name)}</span>
                ${codeBadgeHtml}
              </button>
            `;
          })
          .join('');
        renderIcons(countryListEl);
      };

      renderEditCountryOptions();

      countrySearchEl?.addEventListener('input', () => {
        renderEditCountryOptions(countrySearchEl.value);
      });

      editCountryDropdown = setupDropdown(countryWrapperEl, {
        onClose: () => {
          if (countrySearchEl) {
            countrySearchEl.value = '';
          }
          renderEditCountryOptions();
        },
        onSelect: (val) => {
          editCountryCode = normalizeCountryCode(val);
          if (countryTextEl) {
            countryTextEl.textContent = getCountryDisplayName(editCountryCode, i18n.getLanguage());
          }
        },
      });

      msgEl?.addEventListener('input', () => {
        if (countEl) {
          countEl.textContent = `${msgEl.value.length.toLocaleString()} / ${(2500).toLocaleString()}`;
        }
      });

      anonEl?.addEventListener('change', () => {
        authorFieldEl?.classList.toggle('is-hidden', Boolean(anonEl.checked));
      });
    }
  });

  deleteBtn?.addEventListener('click', () => {
    const count = selectedUuids.size;
    if (count === 0) return;

    const targetUuids = Array.from(selectedUuids);
    const isSingle = count === 1;

    const modal = openModal({
      bodyHtml: `<div class="component-banner component-banner--danger" data-ref="delete-publication-warning">${escapeHtml(i18n.t('publications.delete_modal_warning'))}</div>`,
      cancelText: i18n.t('common.cancel'),
      confirmClass: 'component-button--danger',
      confirmText: i18n.t('publications.delete_confirm_btn'),
      description: isSingle
        ? i18n.t('publications.delete_modal_desc_single')
        : i18n.t('publications.delete_modal_desc_plural', { count }),
      onConfirm: async () => {
        modal.clearError();
        modal.setConfirmLoading(true, i18n.t('common.saving'));

        try {
          const deleteRes = await deleteApi<DeleteUserCanvasDesignsResponse>('/api/canvases/my-publications', {
            placementUuids: targetUuids,
          });

          if (!deleteRes.ok) {
            modal.showError(deleteRes.error || i18n.t('publications.delete_error'));
            modal.setConfirmLoading(false);
            return false;
          }

          const deletedSet = new Set(deleteRes.deletedUuids || targetUuids);
          items = items.filter((item) => !deletedSet.has(item.uuid));
          deletedSet.forEach((id) => selectedUuids.delete(id));
          renderTable();

          showToast(
            deletedSet.size === 1
              ? i18n.t('publications.delete_success_single')
              : i18n.t('publications.delete_success_plural', { count: deletedSet.size }),
            'success'
          );
          return true;
        } catch (err: any) {
          modal.showError(err?.message || i18n.t('publications.delete_error'));
          modal.setConfirmLoading(false);
          return false;
        }
      },
      showCancel: true,
      showConfirm: true,
      size: 'sm',
      title: isSingle
        ? i18n.t('publications.delete_modal_title_single')
        : i18n.t('publications.delete_modal_title_plural', { count }),
    });
  });

  const loadPublicationsPage = async (reset: boolean) => {
    const currentSeq = reset ? ++requestSeq : requestSeq;
    const reqOffset = reset ? 0 : items.length;
    if (reset) {
      hasMore = false;
    }
    try {
      const searchParam = activeSearchQuery ? `&search=${encodeURIComponent(activeSearchQuery)}` : '';
      const res = await getApi<UserCanvasDesignsResponse>(
        `/api/canvases/my-publications?limit=${PUBLICATIONS_PAGE_SIZE}&offset=${reqOffset}${searchParam}`
      );
      if (currentSeq !== requestSeq) return;
      if (!res.ok) {
        hasMore = false;
        if (reset && contentEl) {
          contentEl.innerHTML = '';
          renderEmptyState({
            container: contentEl,
            dataRef: 'publications-error',
            desc: i18n.t('publications.load_error_desc'),
            graphicType: 'error',
            isTable: true,
            title: i18n.t('publications.load_error'),
          });
        }
        return;
      }
      isPro = Boolean(res.isPro);
      const batch = res.designs || [];
      if (reset) {
        items = [...batch];
        renderTable();
        hasMore = Boolean(res.hasMore);
      } else {
        const seen = new Set(items.map((d) => d.uuid));
        const incoming = batch.filter((d) => !seen.has(d.uuid));
        if (incoming.length > 0) {
          items.push(...incoming);
          appendRows(incoming);
        }
        hasMore = Boolean(res.hasMore) && incoming.length > 0;
      }
    } catch {
      if (currentSeq !== requestSeq) return;
      hasMore = false;
      if (reset && contentEl) {
        contentEl.innerHTML = '';
        renderEmptyState({
          container: contentEl,
          dataRef: 'publications-error',
          desc: i18n.t('publications.load_error_desc'),
          graphicType: 'error',
          isTable: true,
          title: i18n.t('publications.load_error'),
        });
      }
    }
    scrollController.refresh();
  };

  const scrollController = setupInfiniteScroll({
    hasMore: () => hasMore,
    loadingText: i18n.t('common.loading'),
    onLoadMore: async () => {
      await loadPublicationsPage(false);
    },
    root: scrollableEl,
    sentinel: sentinelEl,
  });

  const hideSearchToolbar = () => {
    if (!searchToolbar) return;
    searchToolbar.classList.add('is-hidden');
    if (searchInput && searchInput.value) {
      searchInput.value = '';
      btnClearSearch?.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadPublicationsPage(true);
    }
  };

  btnToggleSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (!searchToolbar) return;
    const isClosed = searchToolbar.classList.contains('is-hidden');
    searchToolbar.classList.toggle('is-hidden', !isClosed);
    if (isClosed && searchInput) {
      setTimeout(() => searchInput.focus(), 50);
    }
  });

  btnClearSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (searchInput) {
      searchInput.value = '';
      btnClearSearch.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadPublicationsPage(true);
      searchInput.focus();
    }
  });

  searchInput?.addEventListener('input', () => {
    const query = searchInput.value.trim();
    if (btnClearSearch) {
      btnClearSearch.classList.toggle('is-hidden', query.length === 0);
    }
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
    }
    searchDebounceTimer = setTimeout(() => {
      activeSearchQuery = query;
      void loadPublicationsPage(true);
    }, 250);
  });

  const handleDocumentClick = (e: MouseEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('click', handleDocumentClick);
      return;
    }
    if (!searchToolbar || searchToolbar.classList.contains('is-hidden')) return;
    const target = e.target as Node | null;
    if (!target) return;
    if (!searchToolbar.contains(target) && !btnToggleSearch?.contains(target)) {
      searchToolbar.classList.add('is-hidden');
    }
  };
  document.addEventListener('click', handleDocumentClick);

  registerViewCleanup(container, () => {
    scrollController.destroy();
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    document.removeEventListener('keydown', handleDocumentKeyDown);
    document.removeEventListener('click', handleDocumentClick);
  });

  await loadPublicationsPage(true);

  return container;
}

export {
  createPublicationsView
};
