import { adminContextService } from '../services/admin-context.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupInfiniteScroll } from '../utils/dom.util.js';
import { getApi, patchApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface DesignReportItem {
  created_at: string;
  details: string | null;
  reason: string;
  reporter_email: string | null;
  reporter_user_id: number | null;
  reporter_username: string | null;
  resolution_note: string | null;
  reviewed_at: string | null;
  reviewer_username: string | null;
  status: string;
  uuid: string;
}

interface DesignReportHeaderMeta {
  canvas_name: string;
  canvas_uuid: string;
  is_hidden: boolean;
  title: string | null;
  uuid: string;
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

function getReasonLabel(reason: string): string {
  const keyMap: Record<string, string> = {
    copyright_or_trademark: 'admin.design_reports.reason_copyright',
    hate_or_harassment: 'admin.design_reports.reason_hate',
    illegal_content: 'admin.design_reports.reason_illegal',
    malicious_link: 'admin.design_reports.reason_malicious',
    nsfw_or_explicit: 'admin.design_reports.reason_nsfw',
    other: 'admin.design_reports.reason_other',
    spam: 'admin.design_reports.reason_spam',
  };
  return i18n.t(keyMap[reason] || 'admin.design_reports.reason_other');
}

function getStatusLabel(status: string): string {
  if (status === 'resolved') return i18n.t('admin.design_reports.status_resolved');
  if (status === 'dismissed') return i18n.t('admin.design_reports.status_dismissed');
  return i18n.t('admin.design_reports.status_pending');
}

async function createDesignReportsView(designUuid: string, navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'admin-design-reports-layout');

  const scope = adminContextService.getActiveScope();
  const scopeCode = scope?.code || 'global';
  const canManage = Boolean(scope?.permissions.includes('operations:manage'));

  if (scopeCode !== 'spriteboard') {
    container.innerHTML = `
      <div class="component-block component-block--flush" data-ref="design-reports-card">
        <div class="component-block__header" data-ref="design-reports-header">
          <div class="component-table__design" data-ref="design-reports-title-group">
            <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-back-to-designs" data-tooltip="${escapeHtml(i18n.t('admin.design_reports.back_to_designs'))}" aria-label="${escapeHtml(i18n.t('admin.design_reports.back_to_designs'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#arrow_back"></use></svg>
            </button>
            <div class="component-title-badge" data-ref="design-reports-title-badge">
              <h1 class="component-title-badge__text" data-ref="design-reports-title">${escapeHtml(i18n.t('admin.design_reports.title'))}</h1>
            </div>
          </div>
        </div>
        <div class="component-block__scrollable" data-ref="design-reports-scope-empty-host"></div>
      </div>
    `;
    container.querySelector<HTMLButtonElement>('[data-ref="btn-back-to-designs"]')?.addEventListener('click', () => {
      navigate('/designs');
    });
    const emptyHost = container.querySelector<HTMLElement>('[data-ref="design-reports-scope-empty-host"]');
    if (emptyHost) {
      renderEmptyState({
        container: emptyHost,
        dataRef: 'design-reports-scope-empty-state',
        desc: i18n.t('admin.designs.scope_only_one'),
        graphicType: 'reports',
        isTable: true,
        title: i18n.t('admin.design_reports.title'),
      });
    }
    renderIcons(container);
    return container;
  }

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="design-reports-card">
      <div class="component-block__header" data-ref="design-reports-header">
        <div class="component-table__design" data-ref="design-reports-title-group">
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-back-to-designs" data-tooltip="${escapeHtml(i18n.t('admin.design_reports.back_to_designs'))}" aria-label="${escapeHtml(i18n.t('admin.design_reports.back_to_designs'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#arrow_back"></use></svg>
          </button>
          <div class="component-title-badge" data-ref="design-reports-title-badge">
            <h1 class="component-title-badge__text" data-ref="design-reports-title">${escapeHtml(i18n.t('admin.design_reports.title'))}</h1>
          </div>
          <span class="component-badge component-badge--sm component-badge--truncate is-hidden" data-ref="design-reports-subtitle-badge"></span>
        </div>
        <div class="component-block__actions" data-ref="design-reports-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="design-reports-selection-actions">
            <button
              type="button"
              class="component-button component-button--h34 component-button--icon-only"
              data-ref="btn-selected-report-details"
              data-tooltip="${escapeHtml(i18n.t('admin.design_reports.action_details'))}"
              aria-label="${escapeHtml(i18n.t('admin.design_reports.action_details'))}"
            >
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#info"></use></svg>
            </button>
            ${canManage ? `
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-report-resolve"
                data-tooltip="${escapeHtml(i18n.t('admin.design_reports.action_resolve'))}"
                aria-label="${escapeHtml(i18n.t('admin.design_reports.action_resolve'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#check"></use></svg>
              </button>
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-report-dismiss"
                data-tooltip="${escapeHtml(i18n.t('admin.design_reports.action_dismiss'))}"
                aria-label="${escapeHtml(i18n.t('admin.design_reports.action_dismiss'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
              </button>
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only is-hidden"
                data-ref="btn-selected-report-reopen"
                data-tooltip="${escapeHtml(i18n.t('admin.design_reports.action_reopen'))}"
                aria-label="${escapeHtml(i18n.t('admin.design_reports.action_reopen'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#refresh"></use></svg>
              </button>
            ` : ''}
          </div>
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="design-reports-search-toolbar">
        <div class="component-floating-search__inner" data-ref="design-reports-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input class="component-search__input" data-ref="design-reports-search-input" type="text" placeholder="${escapeHtml(i18n.t('admin.design_reports.search_placeholder'))}" maxlength="100" autocomplete="off" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="design-reports-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush" data-ref="design-reports-table-wrapper">
          <table class="component-table component-table--flush" data-ref="design-reports-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.design_reports.col_reporter'))}</th>
                <th>${escapeHtml(i18n.t('admin.design_reports.col_reason'))}</th>
                <th>${escapeHtml(i18n.t('admin.design_reports.col_details'))}</th>
                <th>${escapeHtml(i18n.t('admin.design_reports.col_status'))}</th>
                <th>${escapeHtml(i18n.t('admin.design_reports.col_resolution'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.design_reports.col_date'))}</th>
              </tr>
            </thead>
            <tbody data-ref="design-reports-tbody"></tbody>
          </table>
        </div>
        <div class="component-infinite-sentinel is-hidden" data-ref="design-reports-sentinel"></div>
      </div>
    </div>
  `;

  renderIcons(container);

  const REPORTS_PAGE_SIZE = 25;
  const btnBack = container.querySelector<HTMLButtonElement>('[data-ref="btn-back-to-designs"]');
  const subtitleBadge = container.querySelector<HTMLElement>('[data-ref="design-reports-subtitle-badge"]');
  const scrollableEl = container.querySelector<HTMLElement>('[data-ref="design-reports-scrollable"]');
  const tableWrapper = container.querySelector<HTMLElement>('[data-ref="design-reports-table-wrapper"]');
  const tableEl = container.querySelector<HTMLElement>('[data-ref="design-reports-table"]');
  const tbodyEl = container.querySelector<HTMLElement>('[data-ref="design-reports-tbody"]');
  const sentinelEl = container.querySelector<HTMLElement>('[data-ref="design-reports-sentinel"]');
  const selectionActionsEl = container.querySelector<HTMLElement>('[data-ref="design-reports-selection-actions"]');
  const btnDetailsSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-report-details"]');
  const btnResolveSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-report-resolve"]');
  const btnDismissSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-report-dismiss"]');
  const btnReopenSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-report-reopen"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="design-reports-search-toolbar"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="design-reports-search-input"]');
  const btnClearSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-search"]');

  let reportsCache: DesignReportItem[] = [];
  let selectedReportUuid: string | null = null;
  let hasMore = false;
  let requestSeq = 0;
  let activeSearchQuery = '';
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  btnBack?.addEventListener('click', () => {
    navigate('/designs');
  });

  const getSelectedReport = (): DesignReportItem | null => {
    if (!selectedReportUuid) return null;
    return reportsCache.find((r) => r.uuid === selectedReportUuid) || null;
  };

  const syncSelectionHeader = () => {
    const selected = getSelectedReport();
    if (!selected) {
      selectionActionsEl?.classList.add('is-hidden');
      btnToggleSearch?.classList.remove('is-hidden');
      return;
    }

    selectionActionsEl?.classList.remove('is-hidden');
    btnToggleSearch?.classList.add('is-hidden');

    const isPending = selected.status === 'pending';
    btnResolveSelected?.classList.toggle('is-hidden', !isPending);
    btnDismissSelected?.classList.toggle('is-hidden', !isPending);
    btnReopenSelected?.classList.toggle('is-hidden', isPending);
  };

  const syncSelectedRowClasses = () => {
    if (!tbodyEl) return;
    tbodyEl.querySelectorAll<HTMLTableRowElement>('tr[data-report-uuid]').forEach((row) => {
      const uuid = row.getAttribute('data-report-uuid');
      row.classList.toggle('is-selected', selectedReportUuid !== null && selectedReportUuid === uuid);
    });
    syncSelectionHeader();
  };

  const buildReportRowsHtml = (batch: DesignReportItem[]) => batch
    .map((report) => {
      const reporterName = report.reporter_username || i18n.t('admin.design_reports.guest_reporter');
      const reporterEmail = report.reporter_email || '—';
      const reasonLabel = getReasonLabel(report.reason);
      const detailsText = report.details || '—';
      const statusLabel = getStatusLabel(report.status);
      const resolutionText = report.resolution_note || report.reviewer_username || '—';
      const isSelected = selectedReportUuid === report.uuid;

      return `
        <tr
          data-ref="report-row-${escapeHtml(report.uuid)}"
          data-report-uuid="${escapeHtml(report.uuid)}"
          data-selectable="true"
          class="${isSelected ? 'is-selected' : ''}"
        >
          <td class="component-table__cell--pl20 component-table__cell--truncate">
            <div class="component-table__badge-stack">
              <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(reporterName)}">${escapeHtml(reporterName)}</span>
              <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(reporterEmail)}">${escapeHtml(reporterEmail)}</span>
            </div>
          </td>
          <td>
            <span class="component-badge component-badge--sm">${escapeHtml(reasonLabel)}</span>
          </td>
          <td class="component-table__cell--truncate">
            <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(detailsText)}">${escapeHtml(detailsText)}</span>
          </td>
          <td>
            <span class="component-badge component-badge--sm">${escapeHtml(statusLabel)}</span>
          </td>
          <td class="component-table__cell--truncate">
            <div class="component-table__badge-stack">
              <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(resolutionText)}">${escapeHtml(resolutionText)}</span>
              ${report.reviewed_at ? `<span class="component-badge component-badge--sm">${escapeHtml(formatDateTime(report.reviewed_at))}</span>` : ''}
            </div>
          </td>
          <td class="component-table__cell--pr20">
            <span class="component-badge component-badge--sm">${escapeHtml(formatDateTime(report.created_at))}</span>
          </td>
        </tr>
      `;
    })
    .join('');

  const renderRows = () => {
    if (!tbodyEl) return;

    if (reportsCache.length === 0) {
      tbodyEl.innerHTML = '';
      tableEl?.classList.add('is-hidden');
      if (tableWrapper) {
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'design-reports-empty-state',
          desc: activeSearchQuery
            ? i18n.t('admin.design_reports.empty_filtered_desc')
            : i18n.t('admin.design_reports.empty_desc'),
          graphicType: activeSearchQuery ? 'search' : 'reports',
          isTable: true,
          title: activeSearchQuery
            ? i18n.t('admin.design_reports.empty_filtered_title')
            : i18n.t('admin.design_reports.empty_title'),
        });
      }
      selectedReportUuid = null;
      syncSelectionHeader();
      return;
    }

    tableEl?.classList.remove('is-hidden');
    if (tableWrapper) {
      removeEmptyState(tableWrapper, 'design-reports-empty-state');
    }

    tbodyEl.innerHTML = buildReportRowsHtml(reportsCache);
    syncSelectionHeader();
  };

  const scrollController = setupInfiniteScroll({
    hasMore: () => hasMore,
    loadingText: i18n.t('common.loading'),
    onLoadMore: async () => {
      await loadReports(false);
    },
    root: scrollableEl,
    sentinel: sentinelEl,
  });

  const loadReports = async (reset = true) => {
    const currentSeq = reset ? ++requestSeq : requestSeq;
    const reqOffset = reset ? 0 : reportsCache.length;
    if (reset) {
      hasMore = false;
    }

    const params = new URLSearchParams({
      app: 'spriteboard',
      limit: String(REPORTS_PAGE_SIZE),
      offset: String(reqOffset),
    });
    if (activeSearchQuery) {
      params.set('search', activeSearchQuery);
    }

    try {
      const res = await getApi<{
        design?: DesignReportHeaderMeta;
        hasMore?: boolean;
        ok?: boolean;
        reports?: DesignReportItem[];
      }>(`/api/admin/designs/${encodeURIComponent(designUuid)}/reports?${params.toString()}`);

      if (currentSeq !== requestSeq) return;

      if (res.ok && Array.isArray(res.reports)) {
        if (res.design && subtitleBadge) {
          const designTitle = res.design.title || i18n.t('admin.designs.untitled');
          subtitleBadge.textContent = `${designTitle} · ${res.design.canvas_name}`;
          subtitleBadge.title = `${designTitle} · ${res.design.canvas_name}`;
          subtitleBadge.classList.remove('is-hidden');
        }

        if (reset) {
          reportsCache = res.reports;
          if (selectedReportUuid && !reportsCache.some((r) => r.uuid === selectedReportUuid)) {
            selectedReportUuid = null;
          }
          renderRows();
          hasMore = Boolean(res.hasMore);
        } else {
          const seen = new Set(reportsCache.map((r) => r.uuid));
          const incoming = res.reports.filter((r) => !seen.has(r.uuid));
          if (incoming.length > 0) {
            reportsCache.push(...incoming);
            tbodyEl?.insertAdjacentHTML('beforeend', buildReportRowsHtml(incoming));
          }
          hasMore = Boolean(res.hasMore) && incoming.length > 0;
        }
      } else {
        hasMore = false;
        toast.error(i18n.t('admin.design_reports.load_error'));
      }
    } catch {
      if (currentSeq !== requestSeq) return;
      hasMore = false;
      toast.error(i18n.t('admin.design_reports.load_error'));
    }

    scrollController.refresh();
  };

  const openReportDetailsModal = (report: DesignReportItem) => {
    const reporterLabel = report.reporter_username
      ? `${report.reporter_username}${report.reporter_email ? ` (${report.reporter_email})` : ''}`
      : i18n.t('admin.design_reports.guest_reporter');
    const bodyHtml = `
      <div class="component-form-stack" data-ref="design-report-details-meta">
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.design_reports.col_reporter'))}</span>
          <span>${escapeHtml(reporterLabel)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.design_reports.col_reason'))}</span>
          <span>${escapeHtml(getReasonLabel(report.reason))}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.design_reports.col_status'))}</span>
          <span>${escapeHtml(getStatusLabel(report.status))}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.design_reports.col_details'))}</span>
          <span>${escapeHtml(report.details || i18n.t('admin.design_reports.no_details'))}</span>
        </div>
        ${report.reviewer_username ? `
          <div class="component-kv-row">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.design_reports.field_reviewed_by'))}</span>
            <span>${escapeHtml(report.reviewer_username)}</span>
          </div>
        ` : ''}
        ${report.resolution_note ? `
          <div class="component-kv-row">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.design_reports.col_resolution'))}</span>
            <span>${escapeHtml(report.resolution_note)}</span>
          </div>
        ` : ''}
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.design_reports.col_date'))}</span>
          <span>${escapeHtml(formatDateTime(report.created_at))}</span>
        </div>
      </div>
    `;

    openModal({
      bodyHtml,
      confirmText: i18n.t('common.close'),
      showCancel: false,
      size: 'md',
      title: i18n.t('admin.design_reports.modal_details_title'),
    });
  };

  const openReportStatusModal = (report: DesignReportItem, nextStatus: 'dismissed' | 'pending' | 'resolved') => {
    const isReopen = nextStatus === 'pending';
    const bodyHtml = isReopen
      ? `<p class="component-subtitle">${escapeHtml(i18n.t('admin.design_reports.modal_reopen_desc'))}</p>`
      : `
        <div class="component-form-stack" data-ref="report-resolution-form">
          <div class="component-form-group">
            <label class="component-form-label" for="field-report-resolution-note">${escapeHtml(i18n.t('admin.design_reports.modal_note_label'))}</label>
            <textarea
              id="field-report-resolution-note"
              class="component-textarea"
              rows="3"
              maxlength="255"
              data-ref="input-report-resolution-note"
              placeholder="${escapeHtml(i18n.t('admin.design_reports.modal_note_placeholder'))}"
            ></textarea>
          </div>
        </div>
      `;

    const confirmClass = 'component-button--black';
    const titleKey = nextStatus === 'resolved'
      ? 'admin.design_reports.modal_resolve_title'
      : (nextStatus === 'dismissed' ? 'admin.design_reports.modal_dismiss_title' : 'admin.design_reports.modal_reopen_title');
    const descKey = nextStatus === 'resolved'
      ? 'admin.design_reports.modal_resolve_desc'
      : (nextStatus === 'dismissed' ? 'admin.design_reports.modal_dismiss_desc' : '');
    const confirmKey = nextStatus === 'resolved'
      ? 'admin.design_reports.action_resolve'
      : (nextStatus === 'dismissed' ? 'admin.design_reports.action_dismiss' : 'admin.design_reports.action_reopen');

    openModal({
      bodyHtml,
      cancelText: i18n.t('common.cancel'),
      confirmClass,
      confirmText: i18n.t(confirmKey),
      description: descKey ? i18n.t(descKey) : undefined,
      onConfirm: async (modal) => {
        const noteInput = modal.body.querySelector<HTMLTextAreaElement>('[data-ref="input-report-resolution-note"]');
        const resolutionNote = (noteInput?.value || '').trim();
        const res = await patchApi<{ error?: string; message?: string; ok?: boolean }>(
          `/api/admin/designs/${encodeURIComponent(designUuid)}/reports/${encodeURIComponent(report.uuid)}?app=spriteboard`,
          { resolutionNote, status: nextStatus }
        );
        if (!res.ok) {
          modal.showError(res.message || res.error || i18n.t('admin.design_reports.update_error'));
          return false;
        }
        toast.success(i18n.t('admin.design_reports.toast_updated'));
        await loadReports(true);
        return true;
      },
      size: 'sm',
      title: i18n.t(titleKey),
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
      void loadReports(true);
    }
  };

  btnClearSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (searchInput) {
      searchInput.value = '';
      btnClearSearch.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadReports(true);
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
      void loadReports(true);
    }, 250);
  });

  tbodyEl?.addEventListener('click', (e: MouseEvent) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLTableRowElement>('tr[data-report-uuid]');
    if (!row) return;
    const uuid = row.getAttribute('data-report-uuid');
    if (!uuid) return;
    selectedReportUuid = selectedReportUuid === uuid ? null : uuid;
    syncSelectedRowClasses();
  });

  const handleDocumentKeyDown = (e: KeyboardEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      return;
    }
    if (e.key === 'Escape') {
      if (selectedReportUuid !== null) {
        selectedReportUuid = null;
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
    const selected = getSelectedReport();
    if (!selected) return;
    openReportDetailsModal(selected);
  });

  btnResolveSelected?.addEventListener('click', () => {
    const selected = getSelectedReport();
    if (!selected) return;
    openReportStatusModal(selected, 'resolved');
  });

  btnDismissSelected?.addEventListener('click', () => {
    const selected = getSelectedReport();
    if (!selected) return;
    openReportStatusModal(selected, 'dismissed');
  });

  btnReopenSelected?.addEventListener('click', () => {
    const selected = getSelectedReport();
    if (!selected) return;
    openReportStatusModal(selected, 'pending');
  });

  await loadReports(true);

  return container;
}

export {
  createDesignReportsView
};
