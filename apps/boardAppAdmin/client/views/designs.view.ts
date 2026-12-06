import { adminContextService } from '../services/admin-context.service.js';
import { deleteApi, getApi, patchApi } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupInfiniteScroll } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openConfirmModal, openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface AdminDesignItem {
  amount_cents: number;
  canvas_name: string;
  canvas_type?: 'logo' | 'place' | 'secret';
  canvas_uuid: string;
  click_count: number;
  completed_at: string | null;
  created_at: string;
  currency: string;
  file_size_bytes: number;
  height: number;
  hidden_at: string | null;
  hidden_reason: string | null;
  hover_count: number;
  is_hidden: boolean;
  link_url: string | null;
  mime_type: string;
  original_filename: string;
  owner_email: string | null;
  owner_username: string | null;
  pixel_count: number;
  redirect_count: number;
  reports_pending: number;
  reports_total: number;
  s3_url: string;
  title: string | null;
  user_id: number | null;
  uuid: string;
  width: number;
  x: number;
  y: number;
}

function formatCurrencyCents(cents: number, currency: string): string {
  const code = String(currency || 'usd').toUpperCase();
  const formatted = (Number(cents || 0) / 100).toFixed(2);
  return `$${formatted} ${code}`;
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function isSafeExternalUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {}
  return null;
}

function buildPreviewUrl(uuid: string): string {
  return `/api/admin/designs/${encodeURIComponent(uuid)}/preview?app=spriteboard`;
}

async function createDesignsView(navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'admin-designs-layout');

  const scope = adminContextService.getActiveScope();
  const scopeCode = scope?.code || 'global';
  const canManage = Boolean(scope?.permissions.includes('operations:manage'));

  if (scopeCode !== 'spriteboard') {
    container.innerHTML = `
      <div class="component-block component-block--flush" data-ref="designs-card">
        <div class="component-block__header" data-ref="designs-header">
          <div class="component-title-badge" data-ref="designs-title-badge">
            <h1 class="component-title-badge__text" data-ref="designs-title">${escapeHtml(i18n.t('admin.designs.title'))}</h1>
          </div>
        </div>
        <div class="component-block__scrollable" data-ref="designs-scope-empty-host"></div>
      </div>
    `;
    const emptyHost = container.querySelector<HTMLElement>('[data-ref="designs-scope-empty-host"]');
    if (emptyHost) {
      renderEmptyState({
        container: emptyHost,
        dataRef: 'designs-scope-empty-state',
        desc: i18n.t('admin.designs.scope_only_one'),
        graphicType: 'designs',
        isTable: true,
        title: i18n.t('admin.designs.title'),
      });
    }
    renderIcons(container);
    return container;
  }

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="designs-card">
      <div class="component-block__header" data-ref="designs-header">
        <div class="component-title-badge" data-ref="designs-title-badge">
          <h1 class="component-title-badge__text" data-ref="designs-title">${escapeHtml(i18n.t('admin.designs.title'))}</h1>
        </div>
        <div class="component-block__actions" data-ref="designs-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="designs-selection-actions">
            <a
              href="#"
              target="_blank"
              rel="noopener noreferrer"
              class="component-button component-button--h34 component-button--icon-only is-hidden"
              data-ref="btn-selected-open-canvas"
              data-tooltip="${escapeHtml(i18n.t('admin.designs.action_open_canvas'))}"
              aria-label="${escapeHtml(i18n.t('admin.designs.action_open_canvas'))}"
            >
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#open_in_new"></use></svg>
            </a>
            <button
              type="button"
              class="component-button component-button--h34 component-button--icon-only"
              data-ref="btn-selected-details"
              data-tooltip="${escapeHtml(i18n.t('admin.designs.action_details'))}"
              aria-label="${escapeHtml(i18n.t('admin.designs.action_details'))}"
            >
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#info"></use></svg>
            </button>
            <button
              type="button"
              class="component-button component-button--h34 component-button--icon-only"
              data-ref="btn-selected-reports"
              data-tooltip="${escapeHtml(i18n.t('admin.designs.action_view_reports'))}"
              aria-label="${escapeHtml(i18n.t('admin.designs.action_view_reports'))}"
            >
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#flag"></use></svg>
            </button>
            ${canManage ? `
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-visibility"
                data-tooltip="${escapeHtml(i18n.t('admin.designs.action_hide'))}"
                aria-label="${escapeHtml(i18n.t('admin.designs.action_hide'))}"
              >
                <svg class="component-icon" data-ref="btn-selected-visibility-icon" aria-hidden="true"><use href="/icons.svg#visibility_off"></use></svg>
              </button>
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only component-button--danger"
                data-ref="btn-selected-delete"
                data-tooltip="${escapeHtml(i18n.t('admin.designs.action_delete'))}"
                aria-label="${escapeHtml(i18n.t('admin.designs.action_delete'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#delete"></use></svg>
              </button>
            ` : ''}
          </div>
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="designs-search-toolbar">
        <div class="component-floating-search__inner" data-ref="designs-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input class="component-search__input" data-ref="designs-search-input" type="text" placeholder="${escapeHtml(i18n.t('admin.designs.search_placeholder'))}" maxlength="100" autocomplete="off" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="designs-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush" data-ref="designs-table-wrapper">
          <table class="component-table component-table--flush" data-ref="designs-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.designs.col_design'))}</th>
                <th>${escapeHtml(i18n.t('admin.designs.col_canvas'))}</th>
                <th>${escapeHtml(i18n.t('admin.designs.col_owner'))}</th>
                <th>${escapeHtml(i18n.t('admin.designs.col_pixels'))}</th>
                <th>${escapeHtml(i18n.t('admin.designs.col_status'))}</th>
                <th>${escapeHtml(i18n.t('admin.designs.col_reports'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.designs.col_date'))}</th>
              </tr>
            </thead>
            <tbody data-ref="designs-tbody"></tbody>
          </table>
        </div>
        <div class="component-infinite-sentinel is-hidden" data-ref="designs-sentinel"></div>
      </div>
    </div>
  `;

  renderIcons(container);

  const DESIGNS_PAGE_SIZE = 25;
  const scrollableEl = container.querySelector<HTMLElement>('[data-ref="designs-scrollable"]');
  const tableWrapper = container.querySelector<HTMLElement>('[data-ref="designs-table-wrapper"]');
  const tableEl = container.querySelector<HTMLElement>('[data-ref="designs-table"]');
  const tbodyEl = container.querySelector<HTMLElement>('[data-ref="designs-tbody"]');
  const sentinelEl = container.querySelector<HTMLElement>('[data-ref="designs-sentinel"]');
  const selectionActionsEl = container.querySelector<HTMLElement>('[data-ref="designs-selection-actions"]');
  const btnOpenSelected = container.querySelector<HTMLAnchorElement>('[data-ref="btn-selected-open-canvas"]');
  const btnDetailsSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-details"]');
  const btnReportsSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-reports"]');
  const btnVisibilitySelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-visibility"]');
  const btnDeleteSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-delete"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="designs-search-toolbar"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="designs-search-input"]');
  const btnClearSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-search"]');

  let appBaseUrl = '';
  let designsCache: AdminDesignItem[] = [];
  let selectedUuid: string | null = null;
  let hasMore = false;
  let requestSeq = 0;
  let activeSearchQuery = '';
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  const getSelectedDesign = (): AdminDesignItem | null => {
    if (!selectedUuid) return null;
    return designsCache.find((d) => d.uuid === selectedUuid) || null;
  };

  const syncSelectionHeader = () => {
    const selected = getSelectedDesign();
    if (!selected) {
      selectionActionsEl?.classList.add('is-hidden');
      btnToggleSearch?.classList.remove('is-hidden');
      return;
    }

    selectionActionsEl?.classList.remove('is-hidden');
    btnToggleSearch?.classList.add('is-hidden');

    const baseClean = appBaseUrl.replace(/\/+$/, '');
    if (btnOpenSelected) {
      if (baseClean) {
        btnOpenSelected.href = `${baseClean}/c/${encodeURIComponent(selected.canvas_uuid)}`;
        btnOpenSelected.classList.remove('is-hidden');
      } else {
        btnOpenSelected.classList.add('is-hidden');
      }
    }

    if (btnVisibilitySelected) {
      const iconUse = btnVisibilitySelected.querySelector<SVGUseElement>('use');
      const label = i18n.t(selected.is_hidden ? 'admin.designs.action_show' : 'admin.designs.action_hide');
      btnVisibilitySelected.setAttribute('data-tooltip', label);
      btnVisibilitySelected.setAttribute('aria-label', label);
      if (iconUse) {
        iconUse.setAttribute('href', selected.is_hidden ? '/icons.svg#visibility' : '/icons.svg#visibility_off');
      }
    }
  };

  const syncSelectedRowClasses = () => {
    if (!tbodyEl) return;
    tbodyEl.querySelectorAll<HTMLTableRowElement>('tr[data-design-uuid]').forEach((row) => {
      const uuid = row.getAttribute('data-design-uuid');
      row.classList.toggle('is-selected', selectedUuid !== null && selectedUuid === uuid);
    });
    syncSelectionHeader();
  };

  const buildDesignRowsHtml = (batch: AdminDesignItem[]) => batch
    .map((design) => {
      const displayTitle = design.title || i18n.t('admin.designs.untitled');
      const designMetaText = `${design.original_filename} · ${design.width} × ${design.height} px`;
      const ownerName = design.owner_username || i18n.t('admin.designs.unknown_owner');
      const ownerEmail = design.owner_email || '—';
      const statusLabel = design.is_hidden
        ? i18n.t('admin.designs.status_hidden')
        : i18n.t('admin.designs.status_visible');
      const reasonTooltip = design.is_hidden && design.hidden_reason
        ? `data-tooltip="${escapeHtml(i18n.t('admin.designs.hidden_reason_prefix', { reason: design.hidden_reason }))}"`
        : '';
      const pendingReports = Number(design.reports_pending || 0);
      const totalReports = Number(design.reports_total || 0);
      let reportsHtml = `<span class="component-badge component-badge--sm">0</span>`;
      if (pendingReports > 0 && totalReports > pendingReports) {
        reportsHtml = `
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.designs.reports_pending_badge', { count: pendingReports }))}</span>
            <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.designs.reports_total_badge', { count: totalReports }))}</span>
          </div>
        `;
      } else if (pendingReports > 0) {
        reportsHtml = `<span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.designs.reports_pending_badge', { count: pendingReports }))}</span>`;
      } else if (totalReports > 0) {
        reportsHtml = `<span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.designs.reports_total_badge', { count: totalReports }))}</span>`;
      }
      const isSelected = selectedUuid === design.uuid;
      const isSecret = design.canvas_type === 'secret';
      const thumbHtml = isSecret
        ? `
          <div class="component-thumb component-thumb--icon" data-ref="design-row-thumb" aria-hidden="true">
            <svg class="component-icon component-thumb__icon"><use href="/icons.svg#chat"></use></svg>
          </div>
        `
        : `
          <div class="component-thumb" data-ref="design-row-thumb">
            <img
              class="component-thumb__img"
              loading="lazy"
              src="${escapeHtml(buildPreviewUrl(design.uuid))}"
              alt="${escapeHtml(displayTitle)}"
            />
          </div>
        `;

      return `
        <tr
          data-ref="design-row-${escapeHtml(design.uuid)}"
          data-design-uuid="${escapeHtml(design.uuid)}"
          data-selectable="true"
          class="${isSelected ? 'is-selected' : ''}"
        >
          <td class="component-table__cell--pl20 component-table__cell--truncate">
            <div class="component-table__design">
              ${thumbHtml}
              <div class="component-table__badge-stack">
                <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(displayTitle)}">${escapeHtml(displayTitle)}</span>
                <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(designMetaText)}">${escapeHtml(designMetaText)}</span>
              </div>
            </div>
          </td>
          <td>
            <div class="component-table__badge-stack">
              <span class="component-badge component-badge--sm">${escapeHtml(design.canvas_name)}</span>
              <span class="component-badge component-badge--sm">${escapeHtml(`(${design.x}, ${design.y})`)}</span>
            </div>
          </td>
          <td class="component-table__cell--truncate">
            <div class="component-table__badge-stack">
              <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(ownerName)}">${escapeHtml(ownerName)}</span>
              <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(ownerEmail)}">${escapeHtml(ownerEmail)}</span>
            </div>
          </td>
          <td>
            <div class="component-table__badge-stack">
              <span class="component-badge component-badge--sm">${escapeHtml(design.pixel_count.toLocaleString())}</span>
              <span class="component-badge component-badge--sm">${escapeHtml(formatCurrencyCents(design.amount_cents, design.currency))}</span>
            </div>
          </td>
          <td>
            <span class="component-badge component-badge--sm" ${reasonTooltip}>${escapeHtml(statusLabel)}</span>
          </td>
          <td>
            ${reportsHtml}
          </td>
          <td class="component-table__cell--pr20">
            <span class="component-badge component-badge--sm">${escapeHtml(formatDateTime(design.completed_at || design.created_at))}</span>
          </td>
        </tr>
      `;
    })
    .join('');

  const renderRows = () => {
    if (!tbodyEl) return;

    if (designsCache.length === 0) {
      tbodyEl.innerHTML = '';
      tableEl?.classList.add('is-hidden');
      if (tableWrapper) {
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'designs-empty-state',
          desc: activeSearchQuery
            ? i18n.t('admin.designs.empty_filtered_desc')
            : i18n.t('admin.designs.empty_desc'),
          graphicType: activeSearchQuery ? 'search' : 'designs',
          isTable: true,
          title: activeSearchQuery
            ? i18n.t('admin.designs.empty_filtered_title')
            : i18n.t('admin.designs.empty_title'),
        });
      }
      selectedUuid = null;
      syncSelectionHeader();
      return;
    }

    tableEl?.classList.remove('is-hidden');
    if (tableWrapper) {
      removeEmptyState(tableWrapper, 'designs-empty-state');
    }

    tbodyEl.innerHTML = buildDesignRowsHtml(designsCache);
    renderIcons(tbodyEl);
    syncSelectionHeader();
  };

  const scrollController = setupInfiniteScroll({
    hasMore: () => hasMore,
    loadingText: i18n.t('common.loading'),
    onLoadMore: async () => {
      await loadDesigns(false);
    },
    root: scrollableEl,
    sentinel: sentinelEl,
  });

  const loadDesigns = async (reset = true) => {
    const currentSeq = reset ? ++requestSeq : requestSeq;
    const reqOffset = reset ? 0 : designsCache.length;
    if (reset) {
      hasMore = false;
    }
    const params = new URLSearchParams({
      app: 'spriteboard',
      limit: String(DESIGNS_PAGE_SIZE),
      offset: String(reqOffset),
    });
    if (activeSearchQuery) {
      params.set('search', activeSearchQuery);
    }

    try {
      const res = await getApi<{
        appBaseUrl?: string;
        designs?: AdminDesignItem[];
        hasMore?: boolean;
        ok?: boolean;
      }>(`/api/admin/designs?${params.toString()}`);

      if (currentSeq !== requestSeq) return;

      if (res.ok && Array.isArray(res.designs)) {
        appBaseUrl = res.appBaseUrl || '';
        if (reset) {
          designsCache = res.designs;
          if (selectedUuid && !designsCache.some((d) => d.uuid === selectedUuid)) {
            selectedUuid = null;
          }
          renderRows();
          hasMore = Boolean(res.hasMore);
        } else {
          const seen = new Set(designsCache.map((d) => d.uuid));
          const incoming = res.designs.filter((d) => !seen.has(d.uuid));
          if (incoming.length > 0) {
            designsCache.push(...incoming);
            if (tbodyEl) {
              tbodyEl.insertAdjacentHTML('beforeend', buildDesignRowsHtml(incoming));
              renderIcons(tbodyEl);
            }
          }
          hasMore = Boolean(res.hasMore) && incoming.length > 0;
        }
      } else {
        hasMore = false;
        toast.error(i18n.t('admin.designs.load_error'));
      }
    } catch {
      if (currentSeq !== requestSeq) return;
      hasMore = false;
      toast.error(i18n.t('admin.designs.load_error'));
    }
    scrollController.refresh();
  };

  const openDesignDetailsModal = (design: AdminDesignItem) => {
    const displayTitle = design.title || i18n.t('admin.designs.untitled');
    const ownerLabel = design.owner_username
      ? `${design.owner_username}${design.owner_email ? ` (${design.owner_email})` : ''}`
      : (design.owner_email || i18n.t('admin.designs.unknown_owner'));
    const safeLink = isSafeExternalUrl(design.link_url);
    const safeOriginalFile = isSafeExternalUrl(design.s3_url);
    const statusLabel = design.is_hidden
      ? i18n.t('admin.designs.status_hidden')
      : i18n.t('admin.designs.status_visible');
    const statsText = i18n.t('admin.designs.stats_format', {
      clicks: design.click_count,
      hovers: design.hover_count,
      redirects: design.redirect_count,
    });

    const isSecret = design.canvas_type === 'secret';
    const previewThumbHtml = isSecret
      ? `
        <div class="component-thumb component-thumb--lg component-thumb--icon" data-ref="design-details-thumb" aria-hidden="true">
          <svg class="component-icon component-thumb__icon component-thumb__icon--lg"><use href="/icons.svg#chat"></use></svg>
        </div>
      `
      : `
        <div class="component-thumb component-thumb--lg" data-ref="design-details-thumb">
          <img
            class="component-thumb__img"
            src="${escapeHtml(buildPreviewUrl(design.uuid))}"
            alt="${escapeHtml(displayTitle)}"
          />
        </div>
      `;

    const bodyHtml = `
      <div class="component-design-preview-stage" data-ref="design-details-preview-stage">
        ${previewThumbHtml}
      </div>
      <div class="component-form-stack" data-ref="design-details-meta">
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_title'))}</span>
          <span>${escapeHtml(displayTitle)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_canvas'))}</span>
          <span>${escapeHtml(design.canvas_name)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_owner'))}</span>
          <span>${escapeHtml(ownerLabel)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_position'))}</span>
          <span>${escapeHtml(`(${design.x}, ${design.y})`)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_dimensions'))}</span>
          <span>${escapeHtml(`${design.width} × ${design.height} px`)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_pixels'))}</span>
          <span>${escapeHtml(design.pixel_count.toLocaleString())}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_amount'))}</span>
          <span>${escapeHtml(formatCurrencyCents(design.amount_cents, design.currency))}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_stats'))}</span>
          <span>${escapeHtml(statsText)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_link'))}</span>
          ${safeLink
            ? `<a href="${escapeHtml(safeLink)}" target="_blank" rel="noopener noreferrer">${escapeHtml(safeLink)}</a>`
            : `<span>${escapeHtml(i18n.t('admin.designs.no_link'))}</span>`}
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_filename'))}</span>
          ${safeOriginalFile
            ? `<a href="${escapeHtml(safeOriginalFile)}" target="_blank" rel="noopener noreferrer">${escapeHtml(design.original_filename)}</a>`
            : `<span>${escapeHtml(design.original_filename)}</span>`}
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_status'))}</span>
          <span>${escapeHtml(statusLabel)}</span>
        </div>
        ${design.is_hidden && design.hidden_reason ? `
          <div class="component-kv-row">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_hidden_reason'))}</span>
            <span>${escapeHtml(design.hidden_reason)}</span>
          </div>
        ` : ''}
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.designs.field_created_at'))}</span>
          <span>${escapeHtml(formatDateTime(design.completed_at || design.created_at))}</span>
        </div>
      </div>
    `;

    openModal({
      bodyHtml,
      confirmText: i18n.t('common.close'),
      showCancel: false,
      size: 'md',
      title: i18n.t('admin.designs.modal_details_title'),
    });
  };

  const openHideDesignModal = (design: AdminDesignItem) => {
    const displayTitle = design.title || i18n.t('admin.designs.untitled');
    const bodyHtml = `
      <div class="component-form-stack" data-ref="design-hide-form">
        <div class="component-form-group">
          <label class="component-form-label" for="field-design-hide-reason">${escapeHtml(i18n.t('admin.designs.modal_hide_reason_label'))}</label>
          <textarea
            id="field-design-hide-reason"
            class="component-textarea"
            rows="3"
            maxlength="255"
            data-ref="input-design-hide-reason"
            placeholder="${escapeHtml(i18n.t('admin.designs.modal_hide_reason_placeholder'))}"
          ></textarea>
        </div>
      </div>
    `;

    openModal({
      bodyHtml,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('admin.designs.modal_hide_confirm'),
      description: i18n.t('admin.designs.modal_hide_desc', { title: displayTitle }),
      onConfirm: async (modal) => {
        const reasonInput = modal.body.querySelector<HTMLTextAreaElement>('[data-ref="input-design-hide-reason"]');
        const reason = (reasonInput?.value || '').trim();
        const res = await patchApi<{ error?: string; message?: string; ok?: boolean }>(
          `/api/admin/designs/${encodeURIComponent(design.uuid)}/visibility?app=spriteboard`,
          { isHidden: true, reason }
        );
        if (!res.ok) {
          modal.showError(res.message || res.error || i18n.t('admin.designs.action_error'));
          return false;
        }
        toast.success(i18n.t('admin.designs.toast_hidden'));
        await loadDesigns();
        return true;
      },
      size: 'sm',
      title: i18n.t('admin.designs.modal_hide_title'),
    });
  };

  const openShowDesignModal = (design: AdminDesignItem) => {
    const displayTitle = design.title || i18n.t('admin.designs.untitled');
    openConfirmModal({
      confirmText: i18n.t('admin.designs.modal_show_confirm'),
      description: i18n.t('admin.designs.modal_show_desc', { title: displayTitle }),
      isDanger: false,
      onConfirm: async () => {
        const res = await patchApi<{ error?: string; message?: string; ok?: boolean }>(
          `/api/admin/designs/${encodeURIComponent(design.uuid)}/visibility?app=spriteboard`,
          { isHidden: false }
        );
        if (!res.ok) {
          toast.error(res.message || res.error || i18n.t('admin.designs.action_error'));
          return false;
        }
        toast.success(i18n.t('admin.designs.toast_shown'));
        await loadDesigns();
        return true;
      },
      title: i18n.t('admin.designs.modal_show_title'),
    });
  };

  const openDeleteDesignModal = (design: AdminDesignItem) => {
    const displayTitle = design.title || i18n.t('admin.designs.untitled');
    openConfirmModal({
      confirmText: i18n.t('admin.designs.modal_delete_confirm'),
      description: i18n.t('admin.designs.modal_delete_desc', { title: displayTitle }),
      isDanger: true,
      onConfirm: async () => {
        const res = await deleteApi<{ error?: string; message?: string; ok?: boolean }>(
          `/api/admin/designs/${encodeURIComponent(design.uuid)}?app=spriteboard`
        );
        if (!res.ok) {
          toast.error(res.message || res.error || i18n.t('admin.designs.delete_error'));
          return false;
        }
        selectedUuid = null;
        toast.success(i18n.t('admin.designs.toast_deleted'));
        await loadDesigns();
        return true;
      },
      title: i18n.t('admin.designs.modal_delete_title'),
    });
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

  const hideSearchToolbar = () => {
    if (!searchToolbar) return;
    searchToolbar.classList.add('is-hidden');
    if (searchInput && searchInput.value) {
      searchInput.value = '';
      btnClearSearch?.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadDesigns(true);
    }
  };

  btnClearSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (searchInput) {
      searchInput.value = '';
      btnClearSearch.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadDesigns(true);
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
      void loadDesigns(true);
    }, 250);
  });

  tbodyEl?.addEventListener('click', (e: MouseEvent) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLTableRowElement>('tr[data-design-uuid]');
    if (!row) return;
    const uuid = row.getAttribute('data-design-uuid');
    if (!uuid) return;
    selectedUuid = selectedUuid === uuid ? null : uuid;
    syncSelectedRowClasses();
  });

  const handleDocumentKeyDown = (e: KeyboardEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      return;
    }
    if (e.key === 'Escape') {
      if (selectedUuid !== null) {
        selectedUuid = null;
        syncSelectedRowClasses();
      } else if (searchToolbar && !searchToolbar.classList.contains('is-hidden')) {
        hideSearchToolbar();
      }
    }
  };
  document.addEventListener('keydown', handleDocumentKeyDown);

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

  btnDetailsSelected?.addEventListener('click', () => {
    const selected = getSelectedDesign();
    if (!selected) return;
    openDesignDetailsModal(selected);
  });

  btnReportsSelected?.addEventListener('click', () => {
    const selected = getSelectedDesign();
    if (!selected) return;
    navigate(`/designs/${encodeURIComponent(selected.uuid)}/reports`);
  });

  btnVisibilitySelected?.addEventListener('click', () => {
    const selected = getSelectedDesign();
    if (!selected) return;
    if (selected.is_hidden) {
      openShowDesignModal(selected);
    } else {
      openHideDesignModal(selected);
    }
  });

  btnDeleteSelected?.addEventListener('click', () => {
    const selected = getSelectedDesign();
    if (!selected) return;
    openDeleteDesignModal(selected);
  });

  await loadDesigns();

  return container;
}

export {
  createDesignsView
};
