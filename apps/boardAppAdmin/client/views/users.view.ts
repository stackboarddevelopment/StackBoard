import { adminContextService } from '../services/admin-context.service.js';
import { currentUser, deleteApi, getApi, patchApi, postApi } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupDropdown, setupInfiniteScroll, type DropdownController } from '../utils/dom.util.js';
import { getUserAvatarUrl } from '../utils/avatar.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openConfirmModal, openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface AdminUserAppItem {
  appCode: string;
  appName: string;
  enrolledVia: string;
  status: string;
}

interface AdminUserRoleItem {
  appCode: string;
  appId: number | null;
  appName: string;
  canAccessAdmin: boolean;
  category: string;
  isGlobal: boolean;
  roleCode: string;
  roleName: string;
}

interface AdminUserRow {
  appStatus: string | null;
  apps: AdminUserAppItem[];
  avatarUrl: string | null;
  createdAt: string;
  email: string;
  enrolledVia: string | null;
  id: number;
  lastLoginAt: string | null;
  roles: AdminUserRoleItem[];
  status: string;
  twoFactorEnabled: boolean;
  username: string;
}

interface CatalogRoleOption {
  category: string;
  code: string;
  defaultScope: string;
  name: string;
}

interface CatalogAppOption {
  code: string;
  isActive: boolean;
  isAdminApp: boolean;
  name: string;
}

function formatRoleLabel(roleCode: string, fallbackName: string): string {
  const key = `roles.${roleCode}`;
  const translated = i18n.t(key);
  return translated && translated !== key ? translated : fallbackName;
}

function formatStatusLabel(status: string): string {
  const key = `admin.statuses.${status}`;
  const translated = i18n.t(key);
  return translated && translated !== key ? translated : status;
}

async function createUsersView(): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'admin-users-layout');

  const scope = adminContextService.getActiveScope();
  const summary = adminContextService.getSummary();
  const scopeCode = scope?.code || 'global';
  const canManageUsers = Boolean(scope?.permissions.includes('admin:users:manage'));
  const canAssignRoles = Boolean(scope?.permissions.includes('admin:roles:assign'));
  const isSuperAdmin = Boolean(summary?.globalRoles.includes('SUPER_ADMIN'));

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="users-card">
      <div class="component-block__header" data-ref="users-header">
        <div class="component-title-badge" data-ref="users-title-badge">
          <h1 class="component-title-badge__text" data-ref="users-title">${escapeHtml(i18n.t('seo.users_title'))}</h1>
        </div>
        <div class="component-block__actions" data-ref="users-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="users-selection-actions">
            ${canAssignRoles ? `
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-assign-role"
                data-tooltip="${escapeHtml(i18n.t('admin.users.action_assign_role'))}"
                aria-label="${escapeHtml(i18n.t('admin.users.action_assign_role'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#shield"></use></svg>
              </button>
            ` : ''}
            ${(canManageUsers && scope?.isGlobal) ? `
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-enroll-app"
                data-tooltip="${escapeHtml(i18n.t('admin.users.action_enroll_app'))}"
                aria-label="${escapeHtml(i18n.t('admin.users.action_enroll_app'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#apps"></use></svg>
              </button>
            ` : ''}
            ${canManageUsers ? `
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only is-hidden"
                data-ref="btn-selected-toggle-status"
                data-tooltip="${escapeHtml(i18n.t('admin.users.action_suspend'))}"
                aria-label="${escapeHtml(i18n.t('admin.users.action_suspend'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#block"></use></svg>
              </button>
            ` : ''}
          </div>
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="users-search-toolbar">
        <div class="component-floating-search__inner" data-ref="users-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input type="text" class="component-search__input" data-ref="users-search-input" placeholder="${escapeHtml(i18n.t('admin.users.search_placeholder'))}" maxlength="80" autocomplete="off" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="users-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush" data-ref="users-table-wrapper">
          <table class="component-table component-table--flush" data-ref="users-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.users.col_user'))}</th>
                <th>${escapeHtml(i18n.t('admin.users.col_apps'))}</th>
                <th>${escapeHtml(i18n.t('admin.users.col_roles'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.users.col_status'))}</th>
              </tr>
            </thead>
            <tbody data-ref="users-tbody"></tbody>
          </table>
        </div>
        <div class="component-infinite-sentinel is-hidden" data-ref="users-sentinel"></div>
      </div>
    </div>
  `;

  renderIcons(container);

  const USERS_PAGE_SIZE = 25;
  const scrollableEl = container.querySelector<HTMLElement>('[data-ref="users-scrollable"]');
  const tableWrapper = container.querySelector<HTMLElement>('[data-ref="users-table-wrapper"]');
  const tableEl = container.querySelector<HTMLElement>('[data-ref="users-table"]');
  const tbody = container.querySelector<HTMLElement>('[data-ref="users-tbody"]');
  const sentinelEl = container.querySelector<HTMLElement>('[data-ref="users-sentinel"]');
  const selectionActionsEl = container.querySelector<HTMLElement>('[data-ref="users-selection-actions"]');
  const btnAssignSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-assign-role"]');
  const btnEnrollSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-enroll-app"]');
  const btnToggleStatusSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-toggle-status"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="users-search-toolbar"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="users-search-input"]');
  const btnClearSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-search"]');

  let activeSearchQuery = '';
  let usersCache: AdminUserRow[] = [];
  let selectedUserId: number | null = null;
  let rolesCatalogCache: CatalogRoleOption[] | null = null;
  let appsCatalogCache: CatalogAppOption[] | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let hasMore = false;
  let requestSeq = 0;

  const getSelectedUser = (): AdminUserRow | null => {
    if (selectedUserId === null) return null;
    return usersCache.find((u) => u.id === selectedUserId) || null;
  };

  const syncSelectionHeader = () => {
    const selected = getSelectedUser();
    const hasActions = Boolean(selected && (canAssignRoles || canManageUsers));
    if (!selected || !hasActions) {
      selectionActionsEl?.classList.add('is-hidden');
      btnToggleSearch?.classList.remove('is-hidden');
      return;
    }

    selectionActionsEl?.classList.remove('is-hidden');
    btnToggleSearch?.classList.add('is-hidden');

    if (btnToggleStatusSelected) {
      if (selected.id === currentUser?.id) {
        btnToggleStatusSelected.classList.add('is-hidden');
      } else {
        const effectiveStatus = scope?.isGlobal ? selected.status : (selected.appStatus || selected.status);
        const isActive = effectiveStatus === 'active';
        const label = isActive
          ? i18n.t('admin.users.action_suspend')
          : i18n.t('admin.users.action_activate');
        btnToggleStatusSelected.classList.remove('is-hidden');
        btnToggleStatusSelected.setAttribute('data-tooltip', label);
        btnToggleStatusSelected.setAttribute('aria-label', label);
        const iconUse = btnToggleStatusSelected.querySelector<SVGUseElement>('use');
        if (iconUse) {
          iconUse.setAttribute('href', isActive ? '/icons.svg#block' : '/icons.svg#check_circle');
        }
      }
    }
  };

  const syncSelectedRowClasses = () => {
    if (!tbody) return;
    tbody.querySelectorAll<HTMLTableRowElement>('tr[data-user-id]').forEach((row) => {
      const idVal = Number(row.getAttribute('data-user-id'));
      row.classList.toggle('is-selected', selectedUserId !== null && selectedUserId === idVal);
    });
    syncSelectionHeader();
  };

  const ensureCatalogs = async (): Promise<{ apps: CatalogAppOption[]; roles: CatalogRoleOption[] }> => {
    if (!rolesCatalogCache) {
      const rolesRes = await getApi<{ ok?: boolean; roles?: CatalogRoleOption[] }>(`/api/admin/roles?app=${encodeURIComponent(scopeCode)}`);
      rolesCatalogCache = rolesRes.ok && Array.isArray(rolesRes.roles) ? rolesRes.roles : [];
    }
    if (!appsCatalogCache && canManageUsers && scope?.isGlobal) {
      const appsRes = await getApi<{ apps?: CatalogAppOption[]; ok?: boolean }>('/api/admin/apps');
      appsCatalogCache = appsRes.ok && Array.isArray(appsRes.apps) ? appsRes.apps : [];
    }
    return { apps: appsCatalogCache || [], roles: rolesCatalogCache };
  };

  const buildUserRowsHtml = (batch: AdminUserRow[]) => batch.map((u) => {
    const avatarSrc = getUserAvatarUrl({ avatar_url: u.avatarUrl, id: u.id, username: u.username }, 32);
    const effectiveStatus = scope?.isGlobal ? u.status : (u.appStatus || u.status);
    const isSelected = selectedUserId === u.id;

    const appsHtml = u.apps.length > 0
      ? `<div class="component-table__badge-group">${u.apps.map((app) => `
          <span class="component-badge component-badge--sm">
            ${escapeHtml(app.appName)}
          </span>
        `).join('')}</div>`
      : `<span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.users.no_apps'))}</span>`;

    const rolesHtml = u.roles.length > 0
      ? `<div class="component-table__badge-group">${u.roles.map((r) => {
          const roleLabel = formatRoleLabel(r.roleCode, r.roleName);
          const scopeTag = r.isGlobal ? i18n.t('admin.roles.scope_global') : r.appName;
          const revokeBtn = canAssignRoles
            ? `<button type="button" class="component-chip__btn" data-action="revoke-role" data-user-id="${u.id}" data-role-code="${escapeHtml(r.roleCode)}" data-role-scope="${escapeHtml(r.appCode)}" data-tooltip="${escapeHtml(i18n.t('admin.users.confirm_revoke_title'))}" aria-label="${escapeHtml(i18n.t('admin.users.confirm_revoke_title'))}">
                 <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
               </button>`
            : '';
          return `
            <span class="component-badge component-badge--sm">
              <span>${escapeHtml(roleLabel)} (${escapeHtml(scopeTag)})</span>
              ${revokeBtn}
            </span>
          `;
        }).join('')}</div>`
      : `<span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.users.no_roles'))}</span>`;

    return `
      <tr
        data-ref="user-row-${u.id}"
        data-user-id="${u.id}"
        data-selectable="true"
        class="${isSelected ? 'is-selected' : ''}"
      >
        <td class="component-table__cell--pl20 component-table__cell--truncate">
          <div class="component-inline-row component-inline-row--md">
            <div class="component-avatar component-avatar--sm">
              <img class="component-avatar__img" src="${escapeHtml(avatarSrc)}" alt="${escapeHtml(u.username)}" referrerpolicy="no-referrer" />
            </div>
            <div class="component-table__badge-stack">
              <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(u.username)}">${escapeHtml(u.username)}</span>
              <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(u.email)}">${escapeHtml(u.email)}</span>
            </div>
          </div>
        </td>
        <td>${appsHtml}</td>
        <td>${rolesHtml}</td>
        <td class="component-table__cell--pr20">
          <span class="component-badge component-badge--sm">
            ${escapeHtml(formatStatusLabel(effectiveStatus))}
          </span>
        </td>
      </tr>
    `;
  }).join('');

  const renderRows = () => {
    if (!tbody) return;

    if (usersCache.length === 0) {
      tbody.innerHTML = '';
      tableEl?.classList.add('is-hidden');
      if (tableWrapper) {
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'users-empty-state',
          desc: activeSearchQuery
            ? i18n.t('admin.users.empty_filtered_desc')
            : i18n.t('admin.users.empty_desc'),
          graphicType: activeSearchQuery ? 'search' : 'users',
          isTable: true,
          title: activeSearchQuery
            ? i18n.t('admin.users.empty_filtered_title')
            : i18n.t('admin.users.empty_title'),
        });
      }
      selectedUserId = null;
      syncSelectionHeader();
      return;
    }

    tableEl?.classList.remove('is-hidden');
    if (tableWrapper) {
      removeEmptyState(tableWrapper, 'users-empty-state');
    }

    tbody.innerHTML = buildUserRowsHtml(usersCache);
    syncSelectionHeader();
  };

  const scrollController = setupInfiniteScroll({
    hasMore: () => hasMore,
    loadingText: i18n.t('common.loading'),
    onLoadMore: async () => {
      await loadUsers(false);
    },
    root: scrollableEl,
    sentinel: sentinelEl,
  });

  const loadUsers = async (reset = true) => {
    const currentSeq = reset ? ++requestSeq : requestSeq;
    const reqOffset = reset ? 0 : usersCache.length;
    if (reset) {
      hasMore = false;
    }
    try {
      const params = new URLSearchParams({
        app: scopeCode,
        limit: String(USERS_PAGE_SIZE),
        offset: String(reqOffset),
      });
      if (activeSearchQuery) {
        params.set('search', activeSearchQuery);
      }
      const res = await getApi<{ hasMore?: boolean; ok?: boolean; users?: AdminUserRow[] }>(`/api/admin/users?${params.toString()}`);
      if (currentSeq !== requestSeq) return;
      if (res.ok && Array.isArray(res.users)) {
        if (reset) {
          usersCache = res.users;
          if (selectedUserId !== null && !usersCache.some((u) => u.id === selectedUserId)) {
            selectedUserId = null;
          }
          renderRows();
          hasMore = Boolean(res.hasMore);
        } else {
          const seenIds = new Set(usersCache.map((u) => u.id));
          const incoming = res.users.filter((u) => !seenIds.has(u.id));
          if (incoming.length > 0) {
            usersCache.push(...incoming);
            tbody?.insertAdjacentHTML('beforeend', buildUserRowsHtml(incoming));
          }
          hasMore = Boolean(res.hasMore) && incoming.length > 0;
        }
      }
    } catch {
      if (currentSeq !== requestSeq) return;
      hasMore = false;
      toast.error(i18n.t('common.error'));
    }
    scrollController.refresh();
  };

  const openAssignRoleModal = async (targetUser: AdminUserRow) => {
    const { roles } = await ensureCatalogs();
    const availableRoles = roles.filter((r) => isSuperAdmin || r.code !== 'SUPER_ADMIN');
    const accessibleScopes = adminContextService.getAccessibleScopes().filter((s) => s.permissions.includes('admin:roles:assign'));

    let selectedRoleCode = availableRoles[0]?.code || '';
    let selectedScopeCode = accessibleScopes.some((s) => s.code === scopeCode)
      ? scopeCode
      : (accessibleScopes[0]?.code || scopeCode);

    const getRoleOptionLabel = (r: CatalogRoleOption) => `${formatRoleLabel(r.code, r.name)} (${r.code})`;
    const getScopeOptionLabel = (s: { isGlobal: boolean; name: string }) =>
      s.isGlobal ? i18n.t('admin.users.scope_global_option') : s.name;

    const getFilteredRoles = (filter = '') => {
      const clean = filter.trim().toLowerCase();
      return availableRoles.filter((r) => !clean || getRoleOptionLabel(r).toLowerCase().includes(clean));
    };

    const renderRoleMenuItemsHtml = (filter = '') => getFilteredRoles(filter)
      .map((r) => `
        <button type="button" class="component-menu__item${r.code === selectedRoleCode ? ' is-active' : ''}" data-ref="option-assign-role-${escapeHtml(r.code)}" data-value="${escapeHtml(r.code)}">
          <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#shield"></use></svg>
          <span class="component-menu__item-text">${escapeHtml(getRoleOptionLabel(r))}</span>
        </button>
      `)
      .join('');

    const initialRoleObj = availableRoles.find((r) => r.code === selectedRoleCode);
    const initialRoleLabel = initialRoleObj ? getRoleOptionLabel(initialRoleObj) : '';
    const initialScopeObj = accessibleScopes.find((s) => s.code === selectedScopeCode);
    const initialScopeLabel = initialScopeObj ? getScopeOptionLabel(initialScopeObj) : selectedScopeCode;
    const initialScopeIcon = initialScopeObj?.isGlobal ? 'domain' : 'apps';

    const bodyHtml = `
      <div class="component-form-stack">
        <div class="component-form-group">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.users.modal_assign_role_select'))}</span>
          <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-assign-role">
            <button type="button" class="component-dropdown__trigger component-dropdown__trigger--w-full" data-ref="btn-trigger-assign-role" aria-label="${escapeHtml(i18n.t('admin.users.modal_assign_role_select'))}">
              <div class="component-dropdown__trigger-left">
                <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#shield"></use></svg>
                <span class="component-dropdown__trigger-text" data-ref="assign-role-selected-text">${escapeHtml(initialRoleLabel)}</span>
              </div>
              <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
            </button>
            <div class="component-menu-backdrop" data-ref="dropdown-backdrop-assign-role">
              <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-assign-role">
                <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                  <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                </div>
                <div class="component-menu__search" data-ref="search-wrapper-assign-role">
                  <svg class="component-icon component-menu__search-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
                  <input class="component-menu__search-input" data-ref="input-search-assign-role" placeholder="${escapeHtml(i18n.t('admin.users.search_role_placeholder'))}" type="text" maxlength="60" autocomplete="off" />
                </div>
                <div class="component-menu__list component-menu__list--scrollable" data-ref="list-assign-roles">
                  ${renderRoleMenuItemsHtml()}
                </div>
                <div class="component-menu__empty is-hidden" data-ref="empty-assign-roles">${escapeHtml(i18n.t('admin.users.empty_roles'))}</div>
              </div>
            </div>
          </div>
        </div>
        <div class="component-form-group">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.users.modal_assign_scope_select'))}</span>
          <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-assign-scope">
            <button type="button" class="component-dropdown__trigger component-dropdown__trigger--w-full" data-ref="btn-trigger-assign-scope" aria-label="${escapeHtml(i18n.t('admin.users.modal_assign_scope_select'))}">
              <div class="component-dropdown__trigger-left">
                <svg class="component-icon component-dropdown__trigger-icon" data-ref="assign-scope-selected-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(initialScopeIcon)}"></use></svg>
                <span class="component-dropdown__trigger-text" data-ref="assign-scope-selected-text">${escapeHtml(initialScopeLabel)}</span>
              </div>
              <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
            </button>
            <div class="component-menu-backdrop" data-ref="dropdown-backdrop-assign-scope">
              <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-assign-scope">
                <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                  <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                </div>
                <div class="component-menu__list component-menu__list--scrollable" data-ref="list-assign-scopes">
                  ${accessibleScopes.map((s) => `
                    <button type="button" class="component-menu__item${s.code === selectedScopeCode ? ' is-active' : ''}" data-ref="option-assign-scope-${escapeHtml(s.code)}" data-value="${escapeHtml(s.code)}">
                      <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#${s.isGlobal ? 'domain' : 'apps'}"></use></svg>
                      <span class="component-menu__item-text">${escapeHtml(getScopeOptionLabel(s))}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    let roleDropdown: DropdownController | null = null;
    let scopeDropdown: DropdownController | null = null;

    const modal = openModal({
      bodyHtml,
      confirmText: i18n.t('admin.users.modal_assign_role_btn'),
      onClose: () => {
        roleDropdown?.destroy();
        roleDropdown = null;
        scopeDropdown?.destroy();
        scopeDropdown = null;
      },
      onConfirm: async (inst) => {
        inst.clearError();
        if (!selectedRoleCode) return false;

        inst.setConfirmLoading(true);
        try {
          const res = await postApi<{ message?: string; ok?: boolean }>(`/api/admin/users/${targetUser.id}/roles`, {
            roleCode: selectedRoleCode,
            targetScope: selectedScopeCode,
          });
          if (!res.ok) {
            inst.showError(res.message || i18n.t('common.error'));
            inst.setConfirmLoading(false);
            return false;
          }
          toast.success(i18n.t('admin.users.role_assigned'));
          await loadUsers();
          return true;
        } catch {
          inst.showError(i18n.t('common.error'));
          inst.setConfirmLoading(false);
          return false;
        }
      },
      title: i18n.t('admin.users.modal_assign_title', { user: targetUser.username }),
    });

    const roleDropdownWrapper = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-assign-role"]');
    const roleSearchInput = modal.body.querySelector<HTMLInputElement>('[data-ref="input-search-assign-role"]');
    const roleListEl = modal.body.querySelector<HTMLElement>('[data-ref="list-assign-roles"]');
    const roleEmptyEl = modal.body.querySelector<HTMLElement>('[data-ref="empty-assign-roles"]');
    const scopeDropdownWrapper = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-assign-scope"]');
    const scopeSelectedIcon = modal.body.querySelector<SVGSVGElement>('[data-ref="assign-scope-selected-icon"]');

    const renderRoleMenu = (filter = '') => {
      const filtered = getFilteredRoles(filter);
      roleEmptyEl?.classList.toggle('is-hidden', filtered.length > 0);
      if (roleListEl) {
        roleListEl.innerHTML = renderRoleMenuItemsHtml(filter);
        renderIcons(roleListEl);
      }
    };

    roleSearchInput?.addEventListener('input', () => {
      renderRoleMenu(roleSearchInput.value);
    });

    roleDropdown = setupDropdown(roleDropdownWrapper, {
      onClose: () => {
        if (roleSearchInput) {
          roleSearchInput.value = '';
        }
        renderRoleMenu('');
      },
      onSelect: (val) => {
        if (val) {
          selectedRoleCode = val;
        }
      },
    });

    scopeDropdown = setupDropdown(scopeDropdownWrapper, {
      onSelect: (val) => {
        if (!val) return;
        selectedScopeCode = val;
        const matched = accessibleScopes.find((s) => s.code === val);
        const iconUse = scopeSelectedIcon?.querySelector('use');
        if (iconUse) {
          iconUse.setAttribute('href', `/icons.svg#${matched?.isGlobal ? 'domain' : 'apps'}`);
        }
      },
    });
  };

  const openEnrollAppModal = async (targetUser: AdminUserRow) => {
    const { apps } = await ensureCatalogs();
    const publicApps = apps.filter((a) => !a.isAdminApp && a.isActive);
    let selectedAppCode = publicApps[0]?.code || '';
    const initialAppName = publicApps[0]?.name || '';

    const bodyHtml = `
      <div class="component-form-stack">
        <div class="component-form-group">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.users.enroll_app_select'))}</span>
          <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-enroll-app">
            <button type="button" class="component-dropdown__trigger component-dropdown__trigger--w-full" data-ref="btn-trigger-enroll-app" aria-label="${escapeHtml(i18n.t('admin.users.enroll_app_select'))}">
              <div class="component-dropdown__trigger-left">
                <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#apps"></use></svg>
                <span class="component-dropdown__trigger-text" data-ref="enroll-app-selected-text">${escapeHtml(initialAppName)}</span>
              </div>
              <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
            </button>
            <div class="component-menu-backdrop" data-ref="dropdown-backdrop-enroll-app">
              <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-enroll-app">
                <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                  <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                </div>
                <div class="component-menu__list component-menu__list--scrollable" data-ref="list-enroll-apps">
                  ${publicApps.map((a) => `
                    <button type="button" class="component-menu__item${a.code === selectedAppCode ? ' is-active' : ''}" data-ref="option-enroll-app-${escapeHtml(a.code)}" data-value="${escapeHtml(a.code)}">
                      <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#apps"></use></svg>
                      <span class="component-menu__item-text">${escapeHtml(a.name)}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    let appDropdown: DropdownController | null = null;

    const modal = openModal({
      bodyHtml,
      confirmText: i18n.t('admin.users.enroll_app_btn'),
      onClose: () => {
        appDropdown?.destroy();
        appDropdown = null;
      },
      onConfirm: async (inst) => {
        inst.clearError();
        if (!selectedAppCode) return false;

        inst.setConfirmLoading(true);
        try {
          const res = await postApi<{ message?: string; ok?: boolean }>(`/api/admin/users/${targetUser.id}/apps`, {
            appCode: selectedAppCode,
          });
          if (!res.ok) {
            inst.showError(res.message || i18n.t('common.error'));
            inst.setConfirmLoading(false);
            return false;
          }
          toast.success(i18n.t('admin.users.enroll_app_success'));
          await loadUsers();
          return true;
        } catch {
          inst.showError(i18n.t('common.error'));
          inst.setConfirmLoading(false);
          return false;
        }
      },
      title: i18n.t('admin.users.enroll_app_title'),
    });

    const appDropdownWrapper = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-enroll-app"]');
    appDropdown = setupDropdown(appDropdownWrapper, {
      onSelect: (val) => {
        if (val) {
          selectedAppCode = val;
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
      void loadUsers(true);
    }
  };

  btnClearSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (searchInput) {
      searchInput.value = '';
      btnClearSearch.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadUsers(true);
      searchInput.focus();
    }
  });

  searchInput?.addEventListener('input', () => {
    const query = searchInput.value.trim();
    if (btnClearSearch) {
      btnClearSearch.classList.toggle('is-hidden', query.length === 0);
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      activeSearchQuery = query;
      void loadUsers(true);
    }, 250);
  });

  tbody?.addEventListener('click', (e: MouseEvent) => {
    const revokeBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-action="revoke-role"]');
    if (revokeBtn) {
      e.stopPropagation();
      const userId = Number(revokeBtn.getAttribute('data-user-id'));
      const userObj = usersCache.find((u) => u.id === userId);
      const roleCode = revokeBtn.getAttribute('data-role-code') || '';
      const targetScope = revokeBtn.getAttribute('data-role-scope') || 'global';
      if (!userObj || !roleCode) return;

      const roleLabel = formatRoleLabel(roleCode, roleCode);
      const scopeLabel = targetScope === 'global' ? i18n.t('admin.roles.scope_global') : targetScope;

      openConfirmModal({
        description: i18n.t('admin.users.confirm_revoke_desc', {
          role: roleLabel,
          scope: scopeLabel,
          user: userObj.username,
        }),
        isDanger: true,
        onConfirm: async (inst) => {
          inst.setConfirmLoading(true);
          try {
            const res = await deleteApi<{ message?: string; ok?: boolean }>(
              `/api/admin/users/${userObj.id}/roles`,
              { roleCode, targetScope }
            );
            if (!res.ok) {
              toast.error(res.message || i18n.t('common.error'));
              return true;
            }
            toast.success(i18n.t('admin.users.role_revoked'));
            await loadUsers();
            return true;
          } catch {
            toast.error(i18n.t('common.error'));
            return true;
          }
        },
        title: i18n.t('admin.users.confirm_revoke_title'),
      });
      return;
    }

    const row = (e.target as HTMLElement | null)?.closest<HTMLTableRowElement>('tr[data-user-id]');
    if (!row) return;
    const idVal = Number(row.getAttribute('data-user-id'));
    if (Number.isNaN(idVal)) return;
    selectedUserId = selectedUserId === idVal ? null : idVal;
    syncSelectedRowClasses();
  });

  btnAssignSelected?.addEventListener('click', () => {
    const selected = getSelectedUser();
    if (!selected) return;
    void openAssignRoleModal(selected);
  });

  btnEnrollSelected?.addEventListener('click', () => {
    const selected = getSelectedUser();
    if (!selected) return;
    void openEnrollAppModal(selected);
  });

  btnToggleStatusSelected?.addEventListener('click', () => {
    const selected = getSelectedUser();
    if (!selected || selected.id === currentUser?.id) return;
    const effectiveStatus = scope?.isGlobal ? selected.status : (selected.appStatus || selected.status);
    const nextStatus = effectiveStatus === 'active' ? 'suspended' : 'active';

    openConfirmModal({
      description: i18n.t('admin.users.confirm_status_desc', {
        status: formatStatusLabel(nextStatus),
        user: selected.username,
      }),
      isDanger: nextStatus !== 'active',
      onConfirm: async (inst) => {
        inst.setConfirmLoading(true);
        try {
          const res = await patchApi<{ message?: string; ok?: boolean }>(
            `/api/admin/users/${selected.id}/status?app=${encodeURIComponent(scopeCode)}`,
            { status: nextStatus }
          );
          if (!res.ok) {
            toast.error(res.message || i18n.t('common.error'));
            return true;
          }
          toast.success(i18n.t('admin.users.status_updated'));
          await loadUsers();
          return true;
        } catch {
          toast.error(i18n.t('common.error'));
          return true;
        }
      },
      title: i18n.t('admin.users.confirm_status_title'),
    });
  });

  const handleDocumentKeyDown = (e: KeyboardEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      return;
    }
    if (e.key === 'Escape') {
      if (selectedUserId !== null) {
        selectedUserId = null;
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
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    document.removeEventListener('keydown', handleDocumentKeyDown);
    document.removeEventListener('click', handleDocumentClick);
  });

  await loadUsers();
  return container;
}

export {
  createUsersView
};
