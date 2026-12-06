import { adminContextService } from '../services/admin-context.service.js';
import { deleteApi, getApi, patchApi, postApi } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupDropdown, setupInfiniteScroll, type DropdownController } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openConfirmModal, openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface BackupTableTarget {
  dataBytes: number;
  indexBytes: number;
  name: string;
  rows: number;
  totalBytes: number;
}

interface ManagedDatabaseTarget {
  appCode: string;
  appName: string;
  dbName: string;
  isCentral: boolean;
  tableCount: number;
  tables: BackupTableTarget[];
  totalBytes: number;
  totalRows: number;
}

interface BackupRecordItem {
  completed_at: string | null;
  compressed_bytes: number;
  created_at: string;
  created_by_email: string | null;
  created_by_username: string | null;
  databases: string[];
  duration_ms: number;
  encryption_alg: string;
  error_message: string | null;
  expires_at: string | null;
  filename: string;
  notes: string | null;
  row_count: number;
  s3_key: string;
  scope_type: 'database' | 'platform' | 'tables';
  sha256_plaintext: string | null;
  sha256_stored: string | null;
  status: 'completed' | 'deleted' | 'failed' | 'running';
  storage_bucket: string;
  stored_bytes: number;
  table_count: number;
  tables: string[];
  trigger_type: 'manual' | 'scheduled';
  uncompressed_bytes: number;
  uuid: string;
}

interface BackupScheduleItem {
  interval_hours: number;
  is_enabled: boolean;
  last_run_at: string | null;
  max_backups: number;
  next_run_at: string | null;
  retention_days: number;
  run_hour_utc: number;
  scope_type: 'database' | 'platform';
  target_databases: string[];
  updated_at: string;
}

function formatBytes(bytes: number): string {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDateTime(raw: string | null): string {
  if (!raw) return '—';
  const parsed = new Date(raw.replace(' ', 'T') + (raw.includes('T') || raw.endsWith('Z') ? '' : 'Z'));
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleString();
}

async function createBackupsView(): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'admin-backups-layout');

  const scope = adminContextService.getActiveScope();
  const canManageBackups = Boolean(scope?.permissions.includes('backups:manage'));

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="backups-card">
      <div class="component-block__header" data-ref="backups-header">
        <div class="component-title-badge" data-ref="backups-title-badge">
          <h1 class="component-title-badge__text" data-ref="backups-title">${escapeHtml(i18n.t('seo.backups_title'))}</h1>
        </div>
        <div class="component-block__actions" data-ref="backups-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="backups-selection-actions">
            ${canManageBackups ? `
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-verify-backup"
                data-tooltip="${escapeHtml(i18n.t('admin.backups.action_verify'))}"
                aria-label="${escapeHtml(i18n.t('admin.backups.action_verify'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#verified_user"></use></svg>
              </button>
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-download-backup"
                data-tooltip="${escapeHtml(i18n.t('admin.backups.action_download'))}"
                aria-label="${escapeHtml(i18n.t('admin.backups.action_download'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#download"></use></svg>
              </button>
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only component-button--danger"
                data-ref="btn-selected-delete-backup"
                data-tooltip="${escapeHtml(i18n.t('admin.backups.action_delete'))}"
                aria-label="${escapeHtml(i18n.t('admin.backups.action_delete'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#delete"></use></svg>
              </button>
            ` : ''}
          </div>
          ${canManageBackups ? `
            <div class="component-group component-group--actions" data-ref="backups-default-actions">
              <button type="button" class="component-button component-button--h34" data-ref="btn-schedule-backups">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#tune"></use></svg>
                <span>${escapeHtml(i18n.t('admin.backups.action_schedule'))}</span>
              </button>
              <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-create-backup">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#cloud_upload"></use></svg>
                <span>${escapeHtml(i18n.t('admin.backups.action_create'))}</span>
              </button>
            </div>
          ` : ''}
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="backups-search-toolbar">
        <div class="component-floating-search__inner" data-ref="backups-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input class="component-search__input" data-ref="backups-search-input" type="text" placeholder="${escapeHtml(i18n.t('admin.backups.search_placeholder'))}" maxlength="100" autocomplete="off" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="backups-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush" data-ref="backups-table-wrapper">
          <table class="component-table component-table--flush" data-ref="backups-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.backups.col_scope'))}</th>
                <th>${escapeHtml(i18n.t('admin.backups.col_trigger'))}</th>
                <th>${escapeHtml(i18n.t('admin.backups.col_size'))}</th>
                <th>${escapeHtml(i18n.t('admin.backups.col_security'))}</th>
                <th>${escapeHtml(i18n.t('admin.backups.col_status'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.backups.col_date'))}</th>
              </tr>
            </thead>
            <tbody data-ref="backups-tbody"></tbody>
          </table>
        </div>
        <div class="component-infinite-sentinel is-hidden" data-ref="backups-sentinel"></div>
      </div>
    </div>
  `;

  renderIcons(container);

  const BACKUPS_PAGE_SIZE = 25;
  const scrollableEl = container.querySelector<HTMLElement>('[data-ref="backups-scrollable"]');
  const tableWrapper = container.querySelector<HTMLElement>('[data-ref="backups-table-wrapper"]');
  const tableEl = container.querySelector<HTMLElement>('[data-ref="backups-table"]');
  const tbodyEl = container.querySelector<HTMLElement>('[data-ref="backups-tbody"]');
  const sentinelEl = container.querySelector<HTMLElement>('[data-ref="backups-sentinel"]');
  const selectionActionsEl = container.querySelector<HTMLElement>('[data-ref="backups-selection-actions"]');
  const defaultActionsEl = container.querySelector<HTMLElement>('[data-ref="backups-default-actions"]');
  const btnVerifySelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-verify-backup"]');
  const btnDownloadSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-download-backup"]');
  const btnDeleteSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-delete-backup"]');
  const btnSchedule = container.querySelector<HTMLButtonElement>('[data-ref="btn-schedule-backups"]');
  const btnCreate = container.querySelector<HTMLButtonElement>('[data-ref="btn-create-backup"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="backups-search-toolbar"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="backups-search-input"]');
  const btnClearSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-search"]');

  let backupsCache: BackupRecordItem[] = [];
  let targetsCache: ManagedDatabaseTarget[] = [];
  let scheduleCache: BackupScheduleItem | null = null;
  let selectedUuid: string | null = null;
  let hasMore = false;
  let requestSeq = 0;
  let activeSearchQuery = '';
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  const getSelectedBackup = (): BackupRecordItem | null => {
    if (!selectedUuid) return null;
    return backupsCache.find((b) => b.uuid === selectedUuid) || null;
  };

  const syncSelectionHeader = () => {
    const selected = getSelectedBackup();
    if (!selected) {
      selectionActionsEl?.classList.add('is-hidden');
      defaultActionsEl?.classList.remove('is-hidden');
      btnToggleSearch?.classList.remove('is-hidden');
      return;
    }

    selectionActionsEl?.classList.remove('is-hidden');
    defaultActionsEl?.classList.add('is-hidden');
    btnToggleSearch?.classList.add('is-hidden');

    const isCompleted = selected.status === 'completed';
    if (btnVerifySelected) {
      btnVerifySelected.disabled = !isCompleted;
    }
    if (btnDownloadSelected) {
      btnDownloadSelected.disabled = !isCompleted;
    }
    if (btnDeleteSelected) {
      btnDeleteSelected.disabled = selected.status === 'running';
    }
  };

  const getScopeLabel = (item: BackupRecordItem): string => {
    if (item.scope_type === 'platform') return i18n.t('admin.backups.scope_platform');
    if (item.scope_type === 'tables') return i18n.t('admin.backups.scope_tables');
    return i18n.t('admin.backups.scope_database');
  };

  const syncSelectedRowClasses = () => {
    if (!tbodyEl) return;
    tbodyEl.querySelectorAll<HTMLTableRowElement>('tr[data-backup-uuid]').forEach((row) => {
      const uuid = row.getAttribute('data-backup-uuid');
      row.classList.toggle('is-selected', selectedUuid !== null && selectedUuid === uuid);
    });
    syncSelectionHeader();
  };

  const buildBackupRowsHtml = (batch: BackupRecordItem[]) => batch.map((backup) => {
    const isSelected = selectedUuid === backup.uuid;
    const scopeLabel = getScopeLabel(backup);
    const targetDetail = backup.scope_type === 'tables'
      ? `${backup.databases.join(', ')} (${backup.tables.join(', ')})`
      : backup.databases.join(', ');

    const triggerLabel = backup.trigger_type === 'scheduled'
      ? i18n.t('admin.backups.trigger_scheduled')
      : i18n.t('admin.backups.trigger_manual');

    let statusLabel = i18n.t('admin.backups.status_running');
    if (backup.status === 'completed') {
      statusLabel = i18n.t('admin.backups.status_completed');
    } else if (backup.status === 'failed') {
      statusLabel = i18n.t('admin.backups.status_failed');
    }

    const metricsText = i18n.t('admin.backups.metrics_line', {
      plain: formatBytes(backup.uncompressed_bytes),
      rows: backup.row_count.toLocaleString(),
      stored: formatBytes(backup.stored_bytes),
      tables: backup.table_count,
    });

    const shaShort = backup.sha256_stored ? `${backup.sha256_stored.slice(0, 12)}...` : '—';
    const subNote = backup.error_message || backup.notes || backup.filename;
    const scopeSubText = targetDetail || subNote;
    const dateSubText = backup.created_by_username || subNote;

    return `
      <tr data-ref="backup-row-${escapeHtml(backup.uuid)}" data-backup-uuid="${escapeHtml(backup.uuid)}" data-selectable="true" class="${isSelected ? 'is-selected' : ''}">
        <td class="component-table__cell--pl20 component-table__cell--truncate">
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm">${escapeHtml(scopeLabel)}</span>
            <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(scopeSubText)}">${escapeHtml(scopeSubText)}</span>
          </div>
        </td>
        <td>
          <span class="component-badge component-badge--sm">${escapeHtml(triggerLabel)}</span>
        </td>
        <td class="component-table__cell--truncate">
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm">${escapeHtml(formatBytes(backup.stored_bytes))}</span>
            <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(metricsText)}">${escapeHtml(metricsText)}</span>
          </div>
        </td>
        <td>
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm">${escapeHtml(backup.encryption_alg.toUpperCase())}</span>
            <span class="component-badge component-badge--sm">${escapeHtml(shaShort)}</span>
          </div>
        </td>
        <td>
          <span class="component-badge component-badge--sm">${escapeHtml(statusLabel)}</span>
        </td>
        <td class="component-table__cell--pr20 component-table__cell--truncate">
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm">${escapeHtml(formatDateTime(backup.created_at))}</span>
            <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(dateSubText)}">${escapeHtml(dateSubText)}</span>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  const renderRows = () => {
    if (!tbodyEl) return;

    if (backupsCache.length === 0) {
      tbodyEl.innerHTML = '';
      tableEl?.classList.add('is-hidden');
      if (tableWrapper) {
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'backups-empty-state',
          desc: activeSearchQuery
            ? i18n.t('admin.backups.empty_filtered_desc')
            : i18n.t('admin.backups.empty_desc'),
          graphicType: activeSearchQuery ? 'search' : 'backups',
          isTable: true,
          title: activeSearchQuery
            ? i18n.t('admin.backups.empty_filtered_title')
            : i18n.t('admin.backups.empty_title'),
        });
      }
      selectedUuid = null;
      syncSelectionHeader();
      return;
    }

    tableEl?.classList.remove('is-hidden');
    if (tableWrapper) {
      removeEmptyState(tableWrapper, 'backups-empty-state');
    }

    tbodyEl.innerHTML = buildBackupRowsHtml(backupsCache);
    syncSelectionHeader();
  };

  const scrollController = setupInfiniteScroll({
    hasMore: () => hasMore,
    loadingText: i18n.t('common.loading'),
    onLoadMore: async () => {
      const currentSeq = requestSeq;
      try {
        const searchParam = activeSearchQuery ? `&search=${encodeURIComponent(activeSearchQuery)}` : '';
        const res = await getApi<{ backups?: BackupRecordItem[]; hasMore?: boolean; ok?: boolean }>(
          `/api/admin/backups?app=global&limit=${BACKUPS_PAGE_SIZE}&offset=${backupsCache.length}${searchParam}`
        );
        if (currentSeq !== requestSeq) return;
        if (res.ok && Array.isArray(res.backups)) {
          const seen = new Set(backupsCache.map((b) => b.uuid));
          const incoming = res.backups.filter((b) => !seen.has(b.uuid));
          if (incoming.length > 0) {
            backupsCache.push(...incoming);
            tbodyEl?.insertAdjacentHTML('beforeend', buildBackupRowsHtml(incoming));
          }
          hasMore = Boolean(res.hasMore) && incoming.length > 0;
        } else {
          hasMore = false;
        }
      } catch {
        hasMore = false;
      }
    },
    root: scrollableEl,
    sentinel: sentinelEl,
  });

  const loadData = async () => {
    const currentSeq = ++requestSeq;
    hasMore = false;
    try {
      const searchParam = activeSearchQuery ? `&search=${encodeURIComponent(activeSearchQuery)}` : '';
      const [backupsRes, targetsRes, scheduleRes] = await Promise.all([
        getApi<{ backups?: BackupRecordItem[]; hasMore?: boolean; ok?: boolean }>(
          `/api/admin/backups?app=global&limit=${BACKUPS_PAGE_SIZE}&offset=0${searchParam}`
        ),
        getApi<{ ok?: boolean; targets?: ManagedDatabaseTarget[] }>('/api/admin/backups/targets?app=global'),
        getApi<{ ok?: boolean; schedule?: BackupScheduleItem }>('/api/admin/backups/schedule?app=global'),
      ]);

      if (currentSeq !== requestSeq) return;

      if (backupsRes.ok && Array.isArray(backupsRes.backups)) {
        backupsCache = backupsRes.backups;
        hasMore = Boolean(backupsRes.hasMore);
        if (selectedUuid && !backupsCache.some((b) => b.uuid === selectedUuid)) {
          selectedUuid = null;
        }
      }

      if (targetsRes.ok && Array.isArray(targetsRes.targets)) {
        targetsCache = targetsRes.targets;
      }

      if (scheduleRes.ok && scheduleRes.schedule) {
        scheduleCache = scheduleRes.schedule;
      }

      renderRows();
    } catch {
      if (currentSeq !== requestSeq) return;
      hasMore = false;
      toast.error(i18n.t('admin.backups.err_load'));
    }
    scrollController.refresh();
  };

  const openCreateBackupModal = async () => {
    if (targetsCache.length === 0) {
      try {
        const res = await getApi<{ ok?: boolean; targets?: ManagedDatabaseTarget[] }>('/api/admin/backups/targets?app=global');
        if (res.ok && Array.isArray(res.targets)) {
          targetsCache = res.targets;
        }
      } catch {
        toast.error(i18n.t('admin.backups.err_targets'));
        return;
      }
    }

    const createScopeOptions: Array<{ icon: string; label: string; value: 'database' | 'platform' | 'tables' }> = [
      { icon: 'layers', label: i18n.t('admin.backups.scope_platform'), value: 'platform' },
      { icon: 'cloud', label: i18n.t('admin.backups.scope_database'), value: 'database' },
      { icon: 'table_chart', label: i18n.t('admin.backups.scope_tables'), value: 'tables' },
    ];
    let selectedScope: 'database' | 'platform' | 'tables' = 'platform';
    let selectedDb = targetsCache[0]?.dbName || '';

    const getDbLabel = (db: ManagedDatabaseTarget) =>
      i18n.t('admin.backups.db_option', { app: db.appName, db: db.dbName, tables: db.tableCount });
    const initialDbObj = targetsCache.find((db) => db.dbName === selectedDb);
    const initialDbLabel = initialDbObj ? getDbLabel(initialDbObj) : '';

    let scopeDropdown: DropdownController | null = null;
    let dbDropdown: DropdownController | null = null;

    const modal = openModal({
      bodyHtml: `
        <div class="component-form-stack" data-ref="backup-create-form">
          <div class="component-form-group">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_scope'))}</span>
            <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-backup-scope">
              <button type="button" class="component-dropdown__trigger component-dropdown__trigger--w-full" data-ref="btn-trigger-backup-scope" aria-label="${escapeHtml(i18n.t('admin.backups.field_scope'))}">
                <div class="component-dropdown__trigger-left">
                  <svg class="component-icon component-dropdown__trigger-icon" data-ref="backup-scope-selected-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(createScopeOptions[0].icon)}"></use></svg>
                  <span class="component-dropdown__trigger-text" data-ref="backup-scope-selected-text">${escapeHtml(createScopeOptions[0].label)}</span>
                </div>
                <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
              </button>
              <div class="component-menu-backdrop" data-ref="dropdown-backdrop-backup-scope">
                <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-backup-scope">
                  <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                    <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                  </div>
                  <div class="component-menu__list" data-ref="list-backup-scopes">
                    ${createScopeOptions.map((opt) => `
                      <button type="button" class="component-menu__item${opt.value === selectedScope ? ' is-active' : ''}" data-ref="option-backup-scope-${escapeHtml(opt.value)}" data-value="${escapeHtml(opt.value)}">
                        <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(opt.icon)}"></use></svg>
                        <span class="component-menu__item-text">${escapeHtml(opt.label)}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div class="component-form-group is-hidden" data-ref="group-backup-db">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_databases'))}</span>
            <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-backup-db">
              <button type="button" class="component-dropdown__trigger component-dropdown__trigger--w-full" data-ref="btn-trigger-backup-db" aria-label="${escapeHtml(i18n.t('admin.backups.field_databases'))}">
                <div class="component-dropdown__trigger-left">
                  <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#cloud"></use></svg>
                  <span class="component-dropdown__trigger-text" data-ref="backup-db-selected-text">${escapeHtml(initialDbLabel)}</span>
                </div>
                <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
              </button>
              <div class="component-menu-backdrop" data-ref="dropdown-backdrop-backup-db">
                <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-backup-db">
                  <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                    <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                  </div>
                  <div class="component-menu__list component-menu__list--scrollable" data-ref="list-backup-dbs">
                    ${targetsCache.map((db) => `
                      <button type="button" class="component-menu__item${db.dbName === selectedDb ? ' is-active' : ''}" data-ref="option-backup-db-${escapeHtml(db.dbName)}" data-value="${escapeHtml(db.dbName)}">
                        <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#cloud"></use></svg>
                        <span class="component-menu__item-text">${escapeHtml(getDbLabel(db))}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div class="component-form-group is-hidden" data-ref="group-backup-tables">
            <div class="component-checklist__header">
              <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_tables'))}</span>
              <div class="component-group component-group--actions">
                <button type="button" class="component-button component-button--h34" data-ref="btn-tables-select-all">${escapeHtml(i18n.t('admin.backups.action_select_all'))}</button>
                <button type="button" class="component-button component-button--h34" data-ref="btn-tables-clear">${escapeHtml(i18n.t('admin.backups.action_clear'))}</button>
              </div>
            </div>
            <div class="component-checklist" data-ref="backup-tables-checklist"></div>
          </div>
          <div class="component-form-group">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_notes'))}</span>
            <input
              type="text"
              class="component-input"
              data-ref="input-backup-notes"
              maxlength="200"
              placeholder="${escapeHtml(i18n.t('admin.backups.field_notes_placeholder'))}"
            />
          </div>
        </div>
      `,
      cancelText: i18n.t('common.cancel'),
      confirmClass: 'component-button--black',
      confirmText: i18n.t('admin.backups.modal_create_submit'),
      onClose: () => {
        scopeDropdown?.destroy();
        scopeDropdown = null;
        dbDropdown?.destroy();
        dbDropdown = null;
      },
      onConfirm: async (inst) => {
        const notesInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-backup-notes"]');
        const checkedTables = Array.from(
          inst.body.querySelectorAll<HTMLInputElement>('input[data-backup-table]:checked')
        ).map((el) => el.getAttribute('data-backup-table') || '').filter(Boolean);

        if (selectedScope === 'tables' && checkedTables.length === 0) {
          inst.showError(i18n.t('admin.backups.err_select_tables'));
          return false;
        }

        inst.clearError();
        inst.setConfirmLoading(true);
        toast.info(i18n.t('admin.backups.creating_toast'));

        try {
          const payload = {
            databases: selectedScope === 'platform' ? undefined : [selectedDb],
            notes: notesInput?.value?.trim() || '',
            scopeType: selectedScope,
            tables: selectedScope === 'tables' ? checkedTables : undefined,
          };

          const res = await postApi<{ message?: string; ok?: boolean }>('/api/admin/backups?app=global', payload);
          if (!res.ok) {
            inst.showError(res.message || i18n.t('common.error'));
            inst.setConfirmLoading(false);
            return false;
          }

          toast.success(i18n.t('admin.backups.created_success'));
          await loadData();
          return true;
        } catch {
          inst.showError(i18n.t('common.error'));
          inst.setConfirmLoading(false);
          return false;
        }
      },
      size: 'sm',
      title: i18n.t('admin.backups.modal_create_title'),
    });

    const scopeDropdownWrapper = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-backup-scope"]');
    const scopeSelectedIcon = modal.body.querySelector<SVGSVGElement>('[data-ref="backup-scope-selected-icon"]');
    const dbGroupEl = modal.body.querySelector<HTMLElement>('[data-ref="group-backup-db"]');
    const dbDropdownWrapper = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-backup-db"]');
    const tablesGroupEl = modal.body.querySelector<HTMLElement>('[data-ref="group-backup-tables"]');
    const checklistEl = modal.body.querySelector<HTMLElement>('[data-ref="backup-tables-checklist"]');
    const selectAllBtn = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-tables-select-all"]');
    const clearTablesBtn = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-tables-clear"]');

    const renderTableChecklist = () => {
      if (!checklistEl) return;
      const target = targetsCache.find((d) => d.dbName === selectedDb);
      if (!target) {
        checklistEl.innerHTML = '';
        return;
      }

      checklistEl.innerHTML = target.tables.map((tbl) => `
        <label class="component-checklist__item" data-ref="checklist-table-${escapeHtml(tbl.name)}">
          <span class="component-checklist__label">
            <input type="checkbox" data-backup-table="${escapeHtml(tbl.name)}" checked />
            <span>${escapeHtml(tbl.name)}</span>
          </span>
          <span class="component-checklist__meta">${escapeHtml(i18n.t('admin.backups.table_meta', { rows: tbl.rows.toLocaleString(), size: formatBytes(tbl.totalBytes) }))}</span>
        </label>
      `).join('');
    };

    const syncScopeVisibility = () => {
      dbGroupEl?.classList.toggle('is-hidden', selectedScope === 'platform');
      tablesGroupEl?.classList.toggle('is-hidden', selectedScope !== 'tables');
      if (selectedScope === 'tables') {
        renderTableChecklist();
      }
    };

    scopeDropdown = setupDropdown(scopeDropdownWrapper, {
      onSelect: (val) => {
        const nextScope: 'database' | 'platform' | 'tables' = val === 'database'
          ? 'database'
          : (val === 'tables' ? 'tables' : 'platform');
        selectedScope = nextScope;
        const meta = createScopeOptions.find((opt) => opt.value === nextScope) || createScopeOptions[0];
        const iconUse = scopeSelectedIcon?.querySelector('use');
        if (iconUse) {
          iconUse.setAttribute('href', `/icons.svg#${meta.icon}`);
        }
        syncScopeVisibility();
      },
    });

    dbDropdown = setupDropdown(dbDropdownWrapper, {
      onSelect: (val) => {
        if (!val) return;
        selectedDb = val;
        if (selectedScope === 'tables') {
          renderTableChecklist();
        }
      },
    });

    selectAllBtn?.addEventListener('click', () => {
      checklistEl?.querySelectorAll<HTMLInputElement>('input[data-backup-table]').forEach((cb) => {
        cb.checked = true;
      });
    });

    clearTablesBtn?.addEventListener('click', () => {
      checklistEl?.querySelectorAll<HTMLInputElement>('input[data-backup-table]').forEach((cb) => {
        cb.checked = false;
      });
    });

    syncScopeVisibility();
  };

  const openScheduleModal = async () => {
    if (targetsCache.length === 0) {
      try {
        const res = await getApi<{ ok?: boolean; targets?: ManagedDatabaseTarget[] }>('/api/admin/backups/targets?app=global');
        if (res.ok && Array.isArray(res.targets)) {
          targetsCache = res.targets;
        }
      } catch {}
    }

    const current = scheduleCache || {
      interval_hours: 24,
      is_enabled: true,
      last_run_at: null,
      max_backups: 30,
      next_run_at: null,
      retention_days: 14,
      run_hour_utc: 3,
      scope_type: 'platform' as const,
      target_databases: [],
      updated_at: '',
    };

    const scheduleScopeOptions: Array<{ icon: string; label: string; value: 'database' | 'platform' }> = [
      { icon: 'layers', label: i18n.t('admin.backups.scope_platform'), value: 'platform' },
      { icon: 'cloud', label: i18n.t('admin.backups.scope_database'), value: 'database' },
    ];
    let selectedScope: 'database' | 'platform' = current.scope_type === 'database' ? 'database' : 'platform';
    const initialScopeMeta = scheduleScopeOptions.find((opt) => opt.value === selectedScope) || scheduleScopeOptions[0];
    let selectedDb = targetsCache.find((db) => current.target_databases.includes(db.dbName))?.dbName
      || targetsCache[0]?.dbName
      || '';
    const getScheduleDbLabel = (db: ManagedDatabaseTarget) => `${db.appName} (${db.dbName})`;
    const initialDbObj = targetsCache.find((db) => db.dbName === selectedDb);
    const initialDbLabel = initialDbObj ? getScheduleDbLabel(initialDbObj) : '';

    let scopeDropdown: DropdownController | null = null;
    let dbDropdown: DropdownController | null = null;

    const modal = openModal({
      bodyHtml: `
        <div class="component-form-stack" data-ref="backup-schedule-form">
          <label class="component-checkbox-row">
            <input type="checkbox" class="component-checkbox" data-ref="input-schedule-enabled" ${current.is_enabled ? 'checked' : ''} />
            <div class="component-checkbox-row__content">
              <span class="component-checkbox-row__title">${escapeHtml(i18n.t('admin.backups.field_schedule_enabled'))}</span>
              <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('admin.backups.field_schedule_enabled_desc'))}</span>
            </div>
          </label>
          <div class="component-form-row">
            <div class="component-form-group">
              <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_interval_hours'))}</span>
              <input type="number" class="component-input" data-ref="input-schedule-interval" min="1" max="168" value="${current.interval_hours}" />
            </div>
            <div class="component-form-group">
              <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_run_hour_utc'))}</span>
              <input type="number" class="component-input" data-ref="input-schedule-hour" min="0" max="23" value="${current.run_hour_utc}" />
            </div>
          </div>
          <div class="component-form-row">
            <div class="component-form-group">
              <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_retention_days'))}</span>
              <input type="number" class="component-input" data-ref="input-schedule-retention" min="1" max="365" value="${current.retention_days}" />
            </div>
            <div class="component-form-group">
              <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_max_backups'))}</span>
              <input type="number" class="component-input" data-ref="input-schedule-max" min="1" max="200" value="${current.max_backups}" />
            </div>
          </div>
          <div class="component-form-group">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_scope'))}</span>
            <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-schedule-scope">
              <button type="button" class="component-dropdown__trigger component-dropdown__trigger--w-full" data-ref="btn-trigger-schedule-scope" aria-label="${escapeHtml(i18n.t('admin.backups.field_scope'))}">
                <div class="component-dropdown__trigger-left">
                  <svg class="component-icon component-dropdown__trigger-icon" data-ref="schedule-scope-selected-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(initialScopeMeta.icon)}"></use></svg>
                  <span class="component-dropdown__trigger-text" data-ref="schedule-scope-selected-text">${escapeHtml(initialScopeMeta.label)}</span>
                </div>
                <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
              </button>
              <div class="component-menu-backdrop" data-ref="dropdown-backdrop-schedule-scope">
                <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-schedule-scope">
                  <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                    <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                  </div>
                  <div class="component-menu__list" data-ref="list-schedule-scopes">
                    ${scheduleScopeOptions.map((opt) => `
                      <button type="button" class="component-menu__item${opt.value === selectedScope ? ' is-active' : ''}" data-ref="option-schedule-scope-${escapeHtml(opt.value)}" data-value="${escapeHtml(opt.value)}">
                        <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(opt.icon)}"></use></svg>
                        <span class="component-menu__item-text">${escapeHtml(opt.label)}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div class="component-form-group ${selectedScope === 'database' ? '' : 'is-hidden'}" data-ref="group-schedule-db">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.backups.field_databases'))}</span>
            <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-schedule-db">
              <button type="button" class="component-dropdown__trigger component-dropdown__trigger--w-full" data-ref="btn-trigger-schedule-db" aria-label="${escapeHtml(i18n.t('admin.backups.field_databases'))}">
                <div class="component-dropdown__trigger-left">
                  <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#cloud"></use></svg>
                  <span class="component-dropdown__trigger-text" data-ref="schedule-db-selected-text">${escapeHtml(initialDbLabel)}</span>
                </div>
                <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
              </button>
              <div class="component-menu-backdrop" data-ref="dropdown-backdrop-schedule-db">
                <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-schedule-db">
                  <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                    <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                  </div>
                  <div class="component-menu__list component-menu__list--scrollable" data-ref="list-schedule-dbs">
                    ${targetsCache.map((db) => `
                      <button type="button" class="component-menu__item${db.dbName === selectedDb ? ' is-active' : ''}" data-ref="option-schedule-db-${escapeHtml(db.dbName)}" data-value="${escapeHtml(db.dbName)}">
                        <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#cloud"></use></svg>
                        <span class="component-menu__item-text">${escapeHtml(getScheduleDbLabel(db))}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      `,
      cancelText: i18n.t('common.cancel'),
      confirmClass: 'component-button--black',
      confirmText: i18n.t('admin.backups.modal_schedule_submit'),
      onClose: () => {
        scopeDropdown?.destroy();
        scopeDropdown = null;
        dbDropdown?.destroy();
        dbDropdown = null;
      },
      onConfirm: async (inst) => {
        const isEnabled = Boolean(inst.body.querySelector<HTMLInputElement>('[data-ref="input-schedule-enabled"]')?.checked);
        const intervalHours = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-schedule-interval"]')?.value || 24);
        const runHourUtc = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-schedule-hour"]')?.value || 3);
        const retentionDays = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-schedule-retention"]')?.value || 14);
        const maxBackups = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-schedule-max"]')?.value || 30);

        inst.clearError();
        inst.setConfirmLoading(true);
        try {
          const res = await patchApi<{ message?: string; ok?: boolean }>('/api/admin/backups/schedule?app=global', {
            intervalHours,
            isEnabled,
            maxBackups,
            retentionDays,
            runHourUtc,
            scopeType: selectedScope,
            targetDatabases: selectedScope === 'database' && selectedDb ? [selectedDb] : undefined,
          });
          if (!res.ok) {
            inst.showError(res.message || i18n.t('common.error'));
            inst.setConfirmLoading(false);
            return false;
          }
          toast.success(i18n.t('admin.backups.schedule_saved'));
          await loadData();
          return true;
        } catch {
          inst.showError(i18n.t('common.error'));
          inst.setConfirmLoading(false);
          return false;
        }
      },
      size: 'sm',
      title: i18n.t('admin.backups.modal_schedule_title'),
    });

    const scopeDropdownWrapper = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-schedule-scope"]');
    const scopeSelectedIcon = modal.body.querySelector<SVGSVGElement>('[data-ref="schedule-scope-selected-icon"]');
    const dbGroupEl = modal.body.querySelector<HTMLElement>('[data-ref="group-schedule-db"]');
    const dbDropdownWrapper = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-schedule-db"]');

    scopeDropdown = setupDropdown(scopeDropdownWrapper, {
      onSelect: (val) => {
        const nextScope: 'database' | 'platform' = val === 'database' ? 'database' : 'platform';
        selectedScope = nextScope;
        const meta = scheduleScopeOptions.find((opt) => opt.value === nextScope) || scheduleScopeOptions[0];
        const iconUse = scopeSelectedIcon?.querySelector('use');
        if (iconUse) {
          iconUse.setAttribute('href', `/icons.svg#${meta.icon}`);
        }
        dbGroupEl?.classList.toggle('is-hidden', selectedScope !== 'database');
      },
    });

    dbDropdown = setupDropdown(dbDropdownWrapper, {
      onSelect: (val) => {
        if (val) {
          selectedDb = val;
        }
      },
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
      void loadData();
    }
  };

  btnClearSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (searchInput) {
      searchInput.value = '';
      btnClearSearch.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadData();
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
      void loadData();
    }, 250);
  });

  tbodyEl?.addEventListener('click', (e: MouseEvent) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLTableRowElement>('tr[data-backup-uuid]');
    if (!row) return;
    const uuid = row.getAttribute('data-backup-uuid');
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

  btnCreate?.addEventListener('click', () => {
    void openCreateBackupModal();
  });

  btnSchedule?.addEventListener('click', () => {
    void openScheduleModal();
  });

  btnVerifySelected?.addEventListener('click', async () => {
    const selected = getSelectedBackup();
    if (!selected || selected.status !== 'completed') return;
    btnVerifySelected.disabled = true;
    try {
      const res = await postApi<{ ok?: boolean; verified?: boolean }>(
        `/api/admin/backups/${encodeURIComponent(selected.uuid)}/verify?app=global`,
        {}
      );
      if (res.ok && res.verified) {
        toast.success(i18n.t('admin.backups.verify_success'));
      } else {
        toast.error(i18n.t('admin.backups.verify_failed'));
      }
    } catch {
      toast.error(i18n.t('admin.backups.verify_failed'));
    } finally {
      syncSelectionHeader();
    }
  });

  btnDownloadSelected?.addEventListener('click', async () => {
    const selected = getSelectedBackup();
    if (!selected || selected.status !== 'completed') return;
    btnDownloadSelected.disabled = true;
    try {
      const response = await fetch(`/api/admin/backups/${encodeURIComponent(selected.uuid)}/download?app=global`, {
        method: 'GET',
      });
      if (!response.ok) {
        toast.error(i18n.t('admin.backups.download_error'));
        return;
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = selected.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      toast.success(i18n.t('admin.backups.download_success'));
    } catch {
      toast.error(i18n.t('admin.backups.download_error'));
    } finally {
      syncSelectionHeader();
    }
  });

  btnDeleteSelected?.addEventListener('click', () => {
    const selected = getSelectedBackup();
    if (!selected) return;

    openConfirmModal({
      confirmText: i18n.t('admin.backups.action_delete'),
      description: i18n.t('admin.backups.confirm_delete_desc', { filename: selected.filename }),
      isDanger: true,
      onConfirm: async () => {
        const res = await deleteApi<{ message?: string; ok?: boolean }>(
          `/api/admin/backups/${encodeURIComponent(selected.uuid)}?app=global`
        );
        if (!res.ok) {
          toast.error(res.message || i18n.t('common.error'));
          return false;
        }
        toast.success(i18n.t('admin.backups.delete_success'));
        selectedUuid = null;
        await loadData();
        return true;
      },
      title: i18n.t('admin.backups.confirm_delete_title'),
    });
  });

  await loadData();

  return container;
}

export {
  createBackupsView
};
