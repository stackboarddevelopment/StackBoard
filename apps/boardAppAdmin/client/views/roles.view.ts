import { adminContextService } from '../services/admin-context.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState } from '../utils/dom.util.js';
import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';

interface RoleCatalogItem {
  canAccessAdmin: boolean;
  category: string;
  code: string;
  defaultScope: string;
  description: string | null;
  id: number;
  isDefault: boolean;
  name: string;
  permissions: string[];
  userCount: number;
}

interface PermissionCatalogItem {
  category: string;
  code: string;
  description: string | null;
  id: number;
  name: string;
  scope_type: string;
}

function formatRoleLabel(roleCode: string, fallbackName: string): string {
  const key = `roles.${roleCode}`;
  const translated = i18n.t(key);
  return translated && translated !== key ? translated : fallbackName;
}

async function createRolesView(): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'admin-roles-layout');

  const scope = adminContextService.getActiveScope();
  const scopeCode = scope?.code || 'global';

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="roles-card">
      <div class="component-block__header" data-ref="roles-header">
        <div class="component-title-badge" data-ref="roles-title-badge">
          <h1 class="component-title-badge__text" data-ref="roles-title">${escapeHtml(i18n.t('admin.roles.title'))}</h1>
        </div>
        <div class="component-block__actions" data-ref="roles-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="roles-selection-actions">
            <button
              type="button"
              class="component-button component-button--h34 component-button--icon-only"
              data-ref="btn-selected-view-permissions"
              data-tooltip="${escapeHtml(i18n.t('admin.roles.view_permissions'))}"
              aria-label="${escapeHtml(i18n.t('admin.roles.view_permissions'))}"
            >
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#key"></use></svg>
            </button>
          </div>
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="roles-search-toolbar">
        <div class="component-floating-search__inner" data-ref="roles-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input class="component-search__input" data-ref="roles-search-input" type="text" placeholder="${escapeHtml(i18n.t('admin.roles.search_placeholder'))}" maxlength="80" autocomplete="off" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="roles-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush" data-ref="roles-table-wrapper">
          <table class="component-table component-table--flush" data-ref="roles-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.roles.col_role'))}</th>
                <th>${escapeHtml(i18n.t('admin.roles.col_category'))}</th>
                <th>${escapeHtml(i18n.t('admin.roles.col_scope'))}</th>
                <th>${escapeHtml(i18n.t('admin.roles.col_access'))}</th>
                <th>${escapeHtml(i18n.t('admin.roles.col_users'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.roles.col_permissions'))}</th>
              </tr>
            </thead>
            <tbody data-ref="roles-tbody"></tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  renderIcons(container);

  const tableWrapper = container.querySelector<HTMLElement>('[data-ref="roles-table-wrapper"]');
  const tableEl = container.querySelector<HTMLElement>('[data-ref="roles-table"]');
  const tbody = container.querySelector<HTMLElement>('[data-ref="roles-tbody"]');
  const selectionActionsEl = container.querySelector<HTMLElement>('[data-ref="roles-selection-actions"]');
  const btnViewPermissions = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-view-permissions"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="roles-search-toolbar"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="roles-search-input"]');
  const btnClearSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-search"]');

  let allRoles: RoleCatalogItem[] = [];
  let permissionMap = new Map<string, PermissionCatalogItem>();
  let selectedRoleCode: string | null = null;
  let activeSearchQuery = '';

  const getSelectedRole = (): RoleCatalogItem | null => {
    if (!selectedRoleCode) return null;
    return allRoles.find((r) => r.code === selectedRoleCode) || null;
  };

  const syncSelectionHeader = () => {
    const selected = getSelectedRole();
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
    tbody.querySelectorAll<HTMLTableRowElement>('tr[data-role-code]').forEach((row) => {
      const code = row.getAttribute('data-role-code');
      row.classList.toggle('is-selected', selectedRoleCode !== null && selectedRoleCode === code);
    });
    syncSelectionHeader();
  };

  const openRolePermissionsModal = (role: RoleCatalogItem) => {
    const roleLabel = formatRoleLabel(role.code, role.name);
    const itemsHtml = role.permissions.length > 0
      ? `<div class="component-group component-group--scroll-md">
          ${role.permissions.map((permCode) => {
            const detail = permissionMap.get(permCode);
            return `
              <div class="component-item">
                <div class="component-item__content">
                  <div class="component-item__text">
                    <div class="component-item__title">${escapeHtml(detail?.name || permCode)}</div>
                    <div class="component-item__desc">${escapeHtml(permCode)}${detail?.description ? ` — ${escapeHtml(detail.description)}` : ''}</div>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>`
      : `<p class="component-subtitle">${escapeHtml(i18n.t('admin.roles.permissions_empty'))}</p>`;

    openModal({
      bodyHtml: itemsHtml,
      confirmText: i18n.t('common.close'),
      showCancel: false,
      showConfirm: true,
      size: 'md',
      title: i18n.t('admin.roles.modal_permissions_title', { role: roleLabel }),
    });
  };

  const renderRows = () => {
    if (!tbody) return;

    const cleanQuery = activeSearchQuery.toLowerCase();
    const filtered = cleanQuery
      ? allRoles.filter((r) => {
          const roleLabel = formatRoleLabel(r.code, r.name).toLowerCase();
          const catKey = `admin.categories.${r.category}`;
          const catTranslated = i18n.t(catKey);
          const catLabel = (catTranslated && catTranslated !== catKey ? catTranslated : r.category).toLowerCase();
          const scopeKey = r.defaultScope === 'global'
            ? 'admin.roles.scope_global'
            : (r.defaultScope === 'app' ? 'admin.roles.scope_app' : 'admin.roles.scope_both');
          const scopeLabel = i18n.t(scopeKey).toLowerCase();
          return (
            roleLabel.includes(cleanQuery) ||
            r.code.toLowerCase().includes(cleanQuery) ||
            (r.description || '').toLowerCase().includes(cleanQuery) ||
            catLabel.includes(cleanQuery) ||
            scopeLabel.includes(cleanQuery)
          );
        })
      : allRoles;

    if (selectedRoleCode && !filtered.some((r) => r.code === selectedRoleCode)) {
      selectedRoleCode = null;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      tableEl?.classList.add('is-hidden');
      if (tableWrapper) {
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'roles-empty-state',
          desc: i18n.t('admin.roles.empty_desc'),
          graphicType: cleanQuery ? 'search' : 'roles',
          isTable: true,
          title: i18n.t('admin.roles.empty_title'),
        });
      }
      selectedRoleCode = null;
      syncSelectionHeader();
      return;
    }

    tableEl?.classList.remove('is-hidden');
    if (tableWrapper) {
      removeEmptyState(tableWrapper, 'roles-empty-state');
    }

    tbody.innerHTML = filtered.map((r) => {
      const scopeKey = r.defaultScope === 'global'
        ? 'admin.roles.scope_global'
        : (r.defaultScope === 'app' ? 'admin.roles.scope_app' : 'admin.roles.scope_both');
      const catKey = `admin.categories.${r.category}`;
      const catLabel = i18n.t(catKey);
      const accessLabel = r.canAccessAdmin
        ? i18n.t('admin.roles.access_admin_yes')
        : i18n.t('admin.roles.access_admin_no');
      const roleSub = `${r.code}${r.description ? ` · ${r.description}` : ''}`;
      const isSelected = selectedRoleCode === r.code;

      return `
        <tr
          data-ref="role-row-${escapeHtml(r.code)}"
          data-role-code="${escapeHtml(r.code)}"
          data-selectable="true"
          class="${isSelected ? 'is-selected' : ''}"
        >
          <td class="component-table__cell--pl20 component-table__cell--truncate">
            <div class="component-table__badge-stack">
              <span class="component-badge component-badge--sm">${escapeHtml(formatRoleLabel(r.code, r.name))}</span>
              <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(roleSub)}">${escapeHtml(roleSub)}</span>
            </div>
          </td>
          <td><span class="component-badge component-badge--sm">${escapeHtml(catLabel && catLabel !== catKey ? catLabel : r.category)}</span></td>
          <td><span class="component-badge component-badge--sm">${escapeHtml(i18n.t(scopeKey))}</span></td>
          <td><span class="component-badge component-badge--sm">${escapeHtml(accessLabel)}</span></td>
          <td><span class="component-badge component-badge--sm">${escapeHtml(String(r.userCount))}</span></td>
          <td class="component-table__cell--pr20">
            <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.roles.permissions_count', { count: r.permissions.length }))}</span>
          </td>
        </tr>
      `;
    }).join('');
    syncSelectionHeader();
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
      renderRows();
    }
  };

  btnClearSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (searchInput) {
      searchInput.value = '';
      btnClearSearch.classList.add('is-hidden');
      activeSearchQuery = '';
      renderRows();
      searchInput.focus();
    }
  });

  searchInput?.addEventListener('input', () => {
    const query = searchInput.value.trim();
    if (btnClearSearch) {
      btnClearSearch.classList.toggle('is-hidden', query.length === 0);
    }
    activeSearchQuery = query;
    renderRows();
  });

  tbody?.addEventListener('click', (e: MouseEvent) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLTableRowElement>('tr[data-role-code]');
    if (!row) return;
    const code = row.getAttribute('data-role-code');
    if (!code) return;
    selectedRoleCode = selectedRoleCode === code ? null : code;
    syncSelectedRowClasses();
  });

  tbody?.addEventListener('dblclick', (e: MouseEvent) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLTableRowElement>('tr[data-role-code]');
    if (!row) return;
    const code = row.getAttribute('data-role-code') || '';
    const role = allRoles.find((r) => r.code === code);
    if (role) {
      openRolePermissionsModal(role);
    }
  });

  btnViewPermissions?.addEventListener('click', () => {
    const selected = getSelectedRole();
    if (!selected) return;
    openRolePermissionsModal(selected);
  });

  const handleDocumentKeyDown = (e: KeyboardEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      return;
    }
    if (e.key === 'Escape') {
      if (selectedRoleCode !== null) {
        selectedRoleCode = null;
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
    document.removeEventListener('keydown', handleDocumentKeyDown);
    document.removeEventListener('click', handleDocumentClick);
  });

  try {
    const res = await getApi<{ ok?: boolean; permissions?: PermissionCatalogItem[]; roles?: RoleCatalogItem[] }>(
      `/api/admin/roles?app=${encodeURIComponent(scopeCode)}`
    );
    if (res.ok && Array.isArray(res.roles)) {
      allRoles = res.roles;
      permissionMap = new Map((res.permissions || []).map((p) => [p.code, p]));
      renderRows();
    } else {
      renderRows();
    }
  } catch {
    renderRows();
  }

  return container;
}

export {
  createRolesView
};
