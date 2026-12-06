import { adminContextService } from '../services/admin-context.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupInfiniteScroll } from '../utils/dom.util.js';
import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface AuditLogRow {
  action: string;
  actorEmail: string | null;
  actorUsername: string | null;
  appCode: string;
  appName: string;
  createdAt: string;
  details: Record<string, any> | null;
  id: number;
  ipAddress: string | null;
  resourceId: string | null;
  resourceType: string;
  targetEmail: string | null;
  targetUsername: string | null;
}

function formatAuditDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(i18n.getLanguage(), {
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

async function createAuditView(): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'admin-audit-layout');

  const scope = adminContextService.getActiveScope();
  const scopeCode = scope?.code || 'global';

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="audit-card">
      <div class="component-block__header" data-ref="audit-header">
        <div class="component-title-badge" data-ref="audit-title-badge">
          <h1 class="component-title-badge__text" data-ref="audit-title">${escapeHtml(i18n.t('admin.audit.title'))}</h1>
        </div>
        <div class="component-block__actions" data-ref="audit-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="audit-selection-actions">
            <button
              type="button"
              class="component-button component-button--h34 component-button--icon-only"
              data-ref="btn-selected-audit-details"
              data-tooltip="${escapeHtml(i18n.t('admin.audit.action_details'))}"
              aria-label="${escapeHtml(i18n.t('admin.audit.action_details'))}"
            >
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#info"></use></svg>
            </button>
          </div>
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="audit-search-toolbar">
        <div class="component-floating-search__inner" data-ref="audit-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input class="component-search__input" data-ref="audit-search-input" type="text" placeholder="${escapeHtml(i18n.t('admin.audit.search_placeholder'))}" maxlength="100" autocomplete="off" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="audit-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush" data-ref="audit-table-wrapper">
          <table class="component-table component-table--flush" data-ref="audit-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.audit.col_date'))}</th>
                <th>${escapeHtml(i18n.t('admin.audit.col_actor'))}</th>
                <th>${escapeHtml(i18n.t('admin.audit.col_action'))}</th>
                <th>${escapeHtml(i18n.t('admin.audit.col_scope'))}</th>
                <th>${escapeHtml(i18n.t('admin.audit.col_target'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.audit.col_details'))}</th>
              </tr>
            </thead>
            <tbody data-ref="audit-tbody"></tbody>
          </table>
        </div>
        <div class="component-infinite-sentinel is-hidden" data-ref="audit-sentinel"></div>
      </div>
    </div>
  `;

  renderIcons(container);

  const AUDIT_PAGE_SIZE = 25;
  const scrollableEl = container.querySelector<HTMLElement>('[data-ref="audit-scrollable"]');
  const tableWrapper = container.querySelector<HTMLElement>('[data-ref="audit-table-wrapper"]');
  const tableEl = container.querySelector<HTMLElement>('[data-ref="audit-table"]');
  const tbody = container.querySelector<HTMLElement>('[data-ref="audit-tbody"]');
  const sentinelEl = container.querySelector<HTMLElement>('[data-ref="audit-sentinel"]');
  const selectionActionsEl = container.querySelector<HTMLElement>('[data-ref="audit-selection-actions"]');
  const btnAuditDetails = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-audit-details"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="audit-search-toolbar"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="audit-search-input"]');
  const btnClearSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-search"]');

  let logsCache: AuditLogRow[] = [];
  let selectedLogId: number | null = null;
  let hasMore = false;
  let requestSeq = 0;
  let activeSearchQuery = '';
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  const getSelectedLog = (): AuditLogRow | null => {
    if (selectedLogId === null) return null;
    return logsCache.find((l) => l.id === selectedLogId) || null;
  };

  const syncSelectionHeader = () => {
    const selected = getSelectedLog();
    if (!selected) {
      selectionActionsEl?.classList.add('is-hidden');
      btnToggleSearch?.classList.remove('is-hidden');
      return;
    }

    selectionActionsEl?.classList.remove('is-hidden');
    btnToggleSearch?.classList.add('is-hidden');
  };

  const syncSelectedRowClasses = () => {
    if (!tbody) return;
    tbody.querySelectorAll<HTMLTableRowElement>('tr[data-audit-id]').forEach((row) => {
      const idVal = Number(row.getAttribute('data-audit-id'));
      row.classList.toggle('is-selected', selectedLogId !== null && selectedLogId === idVal);
    });
    syncSelectionHeader();
  };

  const buildRowsHtml = (rows: AuditLogRow[]) => rows.map((row) => {
    const actorName = row.actorUsername || i18n.t('admin.audit.system_actor');
    const scopeLabel = row.appCode === 'global' ? i18n.t('admin.topbar.global_scope') : row.appName;
    const targetLabel = row.targetUsername
      ? `${row.targetUsername} (${row.resourceType})`
      : `${row.resourceType}${row.resourceId ? ` #${row.resourceId}` : ''}`;
    const detailsText = row.details ? JSON.stringify(row.details) : '—';
    const isSelected = selectedLogId === row.id;

    return `
      <tr
        data-ref="audit-row-${row.id}"
        data-audit-id="${row.id}"
        data-selectable="true"
        class="${isSelected ? 'is-selected' : ''}"
      >
        <td class="component-table__cell--pl20"><span class="component-badge component-badge--sm">${escapeHtml(formatAuditDate(row.createdAt))}</span></td>
        <td class="component-table__cell--truncate">
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(actorName)}">${escapeHtml(actorName)}</span>
            ${row.actorEmail ? `<span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(row.actorEmail)}">${escapeHtml(row.actorEmail)}</span>` : ''}
          </div>
        </td>
        <td><span class="component-badge component-badge--sm">${escapeHtml(row.action)}</span></td>
        <td><span class="component-badge component-badge--sm">${escapeHtml(scopeLabel)}</span></td>
        <td class="component-table__cell--truncate">
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(targetLabel)}">${escapeHtml(targetLabel)}</span>
            ${row.ipAddress ? `<span class="component-badge component-badge--sm">${escapeHtml(row.ipAddress)}</span>` : ''}
          </div>
        </td>
        <td class="component-table__cell--pr20 component-table__cell--truncate"><span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(detailsText)}">${escapeHtml(detailsText)}</span></td>
      </tr>
    `;
  }).join('');

  const renderRows = () => {
    if (!tbody) return;

    if (logsCache.length === 0) {
      tbody.innerHTML = '';
      tableEl?.classList.add('is-hidden');
      if (tableWrapper) {
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'audit-empty-state',
          desc: activeSearchQuery
            ? i18n.t('admin.audit.empty_filtered_desc')
            : i18n.t('admin.audit.empty_desc'),
          graphicType: activeSearchQuery ? 'search' : 'audit',
          isTable: true,
          title: activeSearchQuery
            ? i18n.t('admin.audit.empty_filtered_title')
            : i18n.t('admin.audit.empty_title'),
        });
      }
      selectedLogId = null;
      syncSelectionHeader();
      return;
    }

    tableEl?.classList.remove('is-hidden');
    if (tableWrapper) {
      removeEmptyState(tableWrapper, 'audit-empty-state');
    }

    tbody.innerHTML = buildRowsHtml(logsCache);
    syncSelectionHeader();
  };

  const scrollController = setupInfiniteScroll({
    hasMore: () => hasMore,
    loadingText: i18n.t('common.loading'),
    onLoadMore: async () => {
      await loadAuditPage(false);
    },
    root: scrollableEl,
    sentinel: sentinelEl,
  });

  const loadAuditPage = async (reset = true) => {
    const currentSeq = reset ? ++requestSeq : requestSeq;
    const reqOffset = reset ? 0 : logsCache.length;
    if (reset) {
      hasMore = false;
    }
    const params = new URLSearchParams({
      app: scopeCode,
      limit: String(AUDIT_PAGE_SIZE),
      offset: String(reqOffset),
    });
    if (activeSearchQuery) {
      params.set('search', activeSearchQuery);
    }

    try {
      const res = await getApi<{ hasMore?: boolean; logs?: AuditLogRow[]; ok?: boolean }>(
        `/api/admin/audit?${params.toString()}`
      );
      if (currentSeq !== requestSeq) return;
      const batch = res.ok && Array.isArray(res.logs) ? res.logs : [];

      if (reset) {
        logsCache = [...batch];
        if (selectedLogId !== null && !logsCache.some((l) => l.id === selectedLogId)) {
          selectedLogId = null;
        }
        renderRows();
        hasMore = Boolean(res.hasMore);
      } else {
        const seenIds = new Set(logsCache.map((r) => r.id));
        const incoming = batch.filter((r) => !seenIds.has(r.id));
        if (incoming.length > 0) {
          logsCache.push(...incoming);
          tbody?.insertAdjacentHTML('beforeend', buildRowsHtml(incoming));
        }
        hasMore = Boolean(res.hasMore) && incoming.length > 0;
      }
    } catch {
      if (currentSeq !== requestSeq) return;
      hasMore = false;
      toast.error(i18n.t('common.error'));
      if (reset && tbody) {
        tbody.innerHTML = '';
        tableEl?.classList.add('is-hidden');
        if (tableWrapper) {
          renderEmptyState({
            container: tableWrapper,
            dataRef: 'audit-empty-state',
            desc: i18n.t('admin.audit.empty_desc'),
            graphicType: 'error',
            isTable: true,
            title: i18n.t('admin.audit.empty_title'),
          });
        }
      }
    }
    scrollController.refresh();
  };

  const openAuditDetailsModal = (row: AuditLogRow) => {
    const actorLabel = row.actorUsername
      ? `${row.actorUsername}${row.actorEmail ? ` (${row.actorEmail})` : ''}`
      : i18n.t('admin.audit.system_actor');
    const scopeLabel = row.appCode === 'global' ? i18n.t('admin.topbar.global_scope') : row.appName;
    const targetLabel = row.targetUsername
      ? `${row.targetUsername}${row.targetEmail ? ` (${row.targetEmail})` : ''}`
      : '—';
    const resourceLabel = `${row.resourceType}${row.resourceId ? ` #${row.resourceId}` : ''}`;
    const detailsFormatted = row.details
      ? JSON.stringify(row.details, null, 2)
      : i18n.t('admin.audit.no_details');

    const bodyHtml = `
      <div class="component-form-stack" data-ref="audit-details-meta">
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.audit.col_date'))}</span>
          <span>${escapeHtml(formatAuditDate(row.createdAt))}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.audit.col_actor'))}</span>
          <span>${escapeHtml(actorLabel)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.audit.col_action'))}</span>
          <span>${escapeHtml(row.action)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.audit.col_scope'))}</span>
          <span>${escapeHtml(scopeLabel)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.audit.col_target'))}</span>
          <span>${escapeHtml(targetLabel)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.audit.col_resource'))}</span>
          <span>${escapeHtml(resourceLabel)}</span>
        </div>
        <div class="component-kv-row">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.audit.col_ip'))}</span>
          <span>${escapeHtml(row.ipAddress || '—')}</span>
        </div>
        <div class="component-form-group">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.audit.col_details'))}</span>
          <pre class="component-code-pre">${escapeHtml(detailsFormatted)}</pre>
        </div>
      </div>
    `;

    openModal({
      bodyHtml,
      confirmText: i18n.t('common.close'),
      showCancel: false,
      size: 'md',
      title: i18n.t('admin.audit.modal_details_title'),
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
      void loadAuditPage(true);
    }
  };

  btnClearSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (searchInput) {
      searchInput.value = '';
      btnClearSearch.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadAuditPage(true);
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
      void loadAuditPage(true);
    }, 250);
  });

  tbody?.addEventListener('click', (e: MouseEvent) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLTableRowElement>('tr[data-audit-id]');
    if (!row) return;
    const idVal = Number(row.getAttribute('data-audit-id'));
    if (Number.isNaN(idVal)) return;
    selectedLogId = selectedLogId === idVal ? null : idVal;
    syncSelectedRowClasses();
  });

  btnAuditDetails?.addEventListener('click', () => {
    const selected = getSelectedLog();
    if (!selected) return;
    openAuditDetailsModal(selected);
  });

  const handleDocumentKeyDown = (e: KeyboardEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      return;
    }
    if (e.key === 'Escape') {
      if (selectedLogId !== null) {
        selectedLogId = null;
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

  await loadAuditPage(true);
  return container;
}

export {
  createAuditView
};
