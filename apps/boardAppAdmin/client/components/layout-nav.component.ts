import { adminContextService } from '../services/admin-context.service.js';
import type { AdminPageItem, AdminScopeContext } from '../types/auth.types.js';
import { createAuditView } from '../views/audit.view.js';
import { createBackupsView } from '../views/backups.view.js';
import { createBillingView } from '../views/billing.view.js';
import { createCanvasesView } from '../views/canvases.view.js';
import { createDesignReportsView } from '../views/design-reports.view.js';
import { createDesignsView } from '../views/designs.view.js';
import { createForgotPasswordView, createLoginView, createResetPasswordView } from '../views/auth.view.js';
import { createOverviewView } from '../views/overview.view.js';
import { createRolesView } from '../views/roles.view.js';
import { createSettingsAccessibilityView } from '../views/settings/settings-accessibility.view.js';
import { createSettingsAccountView } from '../views/settings/settings-account.view.js';
import { createSettingsSecurityView } from '../views/settings/settings-security.view.js';
import { createUsersView } from '../views/users.view.js';
import {
  currentUser,
  fetchCurrentUser,
  getCachedPreferences,
  onAuthChange,
} from '../services/api.service.js';
import { escapeHtml, runViewCleanups, setupDropdown, setupSheetDragToDismiss, type DropdownController } from '../utils/dom.util.js';
import { finishNavigationProgress, startNavigationProgress } from '../services/navigation-progress.service.js';
import { i18n, t } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';
import { setToastPreferences } from '../services/toast.service.js';
import { setupUserMenu } from './layout-user-menu.component.js';
import { themeService } from '../services/theme.service.js';
import type { UserPreferences } from '../types/auth.types.js';

interface RouteConfig {
  designUuid?: string;
  path: string;
  titleKey: string;
}

const DESIGN_REPORTS_ROUTE_REGEX = /^\/designs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/reports$/i;

const ROUTES: Record<string, RouteConfig> = {
  '/': { path: '/', titleKey: 'seo.home_title' },
  '/audit': { path: '/audit', titleKey: 'seo.audit_title' },
  '/backups': { path: '/backups', titleKey: 'seo.backups_title' },
  '/billing': { path: '/billing', titleKey: 'seo.billing_title' },
  '/canvases': { path: '/canvases', titleKey: 'seo.canvases_title' },
  '/designs': { path: '/designs', titleKey: 'seo.designs_title' },
  '/forgot-password': { path: '/forgot-password', titleKey: 'seo.forgot_password_title' },
  '/login': { path: '/login', titleKey: 'seo.login_title' },
  '/reset-password': { path: '/reset-password', titleKey: 'seo.reset_password_title' },
  '/roles': { path: '/roles', titleKey: 'seo.roles_title' },
  '/settings': { path: '/settings/account', titleKey: 'seo.account_title' },
  '/settings/accessibility': { path: '/settings/accessibility', titleKey: 'seo.accessibility_title' },
  '/settings/account': { path: '/settings/account', titleKey: 'seo.account_title' },
  '/settings/security': { path: '/settings/security', titleKey: 'seo.security_title' },
  '/users': { path: '/users', titleKey: 'seo.users_title' },
};

class LayoutNavController {
  private activeAuthViewEl: HTMLElement | null = null;
  private appLayoutEl: HTMLElement | null = null;
  private appSelectorDropdown: DropdownController | null = null;
  private appSelectorEmptyEl: HTMLElement | null = null;
  private appSelectorIconUse: SVGUseElement | null = null;
  private appSelectorListEl: HTMLElement | null = null;
  private appSelectorSearchEl: HTMLInputElement | null = null;
  private appSelectorTextEl: HTMLElement | null = null;
  private appSelectorWrapperEl: HTMLElement | null = null;
  private collapseBtn: HTMLElement | null = null;
  private currentDrawerMode: 'admin' | 'settings' = 'admin';
  private currentPath = '';
  private drawerBodyEl: HTMLElement | null = null;
  private drawerCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private drawerEl: HTMLElement | null = null;
  private drawerFooterEl: HTMLElement | null = null;
  private drawerScopeHeaderEl: HTMLElement | null = null;
  private isDrawerClosing = false;
  private isDrawerOpen = false;
  private loadingPath = '';
  private mainWrapper: HTMLElement | null = null;
  private navigationSeq = 0;
  private railCenterSectionEl: HTMLElement | null = null;
  private sidebarEl: HTMLElement | null = null;
  private toggleBtn: HTMLElement | null = null;
  private viewContainerEl: HTMLElement | null = null;

  public async init(): Promise<void> {
    i18n.init();
    themeService.init();

    this.appLayoutEl = document.querySelector<HTMLElement>('[data-ref="app-layout"]');
    this.sidebarEl = document.querySelector<HTMLElement>('[data-ref="sidebar"]');
    this.drawerEl = document.querySelector<HTMLElement>('[data-ref="layout-drawer"]');
    this.drawerScopeHeaderEl = document.querySelector<HTMLElement>('[data-ref="drawer-scope-header"]');
    this.drawerBodyEl = document.querySelector<HTMLElement>('[data-ref="drawer-body"]');
    this.drawerFooterEl = document.querySelector<HTMLElement>('[data-ref="drawer-footer"]');
    this.toggleBtn = document.querySelector<HTMLElement>('[data-ref="btn-toggle-drawer"]');
    this.collapseBtn = document.querySelector<HTMLElement>('[data-ref="btn-drawer-collapse"]');
    this.mainWrapper = document.querySelector<HTMLElement>('[data-ref="main-wrapper"]');
    this.viewContainerEl = document.querySelector<HTMLElement>('[data-ref="view-container"]');
    this.railCenterSectionEl = document.querySelector<HTMLElement>('[data-ref="rail-center-default"]');

    this.appSelectorWrapperEl = document.querySelector<HTMLElement>('[data-ref="dropdown-wrapper-app-selector"]');
    this.appSelectorTextEl = document.querySelector<HTMLElement>('[data-ref="app-selector-selected-text"]');
    this.appSelectorIconUse = document.querySelector<SVGUseElement>('[data-ref="app-selector-icon"] use');
    this.appSelectorListEl = document.querySelector<HTMLElement>('[data-ref="list-apps"]');
    this.appSelectorSearchEl = document.querySelector<HTMLInputElement>('[data-ref="input-search-app"]');
    this.appSelectorEmptyEl = document.querySelector<HTMLElement>('[data-ref="empty-apps"]');

    i18n.translateDocument(this.appLayoutEl || document.body);
    setupUserMenu((path) => this.navigate(path));
    this.setupAppSelector();
    this.bindEvents();

    if (window.innerWidth > 768) {
      this.setDrawerOpen(true);
    }

    onAuthChange((user) => {
      if (user) {
        this.applyUserPreferences(getCachedPreferences());
      }
      this.renderAppSelectorOptions();
      this.renderDynamicNavigation();
    });

    adminContextService.onScopeChange(() => {
      this.renderAppSelectorOptions();
      this.renderDynamicNavigation();
    });

    try {
      const meRes = await fetchCurrentUser();
      if (meRes.preferences) {
        this.applyUserPreferences(meRes.preferences);
      }
      this.renderAppSelectorOptions();
      this.renderDynamicNavigation();
    } catch {}

    await this.navigate(window.location.pathname + window.location.search, false);

    i18n.onLanguageChange(() => {
      const currentRoute = this.resolveRoute(this.currentPath);
      this.updateSeoMeta(currentRoute);
      i18n.translateDocument(this.appLayoutEl || document.body);
      this.renderAppSelectorOptions();
      this.renderDynamicNavigation();
    });

    i18n.translateDocument(this.appLayoutEl || document.body);
    this.renderAppSelectorOptions();
  }

  private applyUserPreferences(prefs: Partial<UserPreferences> | null | undefined): void {
    if (!prefs) return;
    if (prefs.theme === 'light' || prefs.theme === 'dark' || prefs.theme === 'system') {
      themeService.setTheme(prefs.theme);
    }
    if (prefs.high_contrast) {
      document.documentElement.setAttribute('data-contrast', 'high');
    } else {
      document.documentElement.removeAttribute('data-contrast');
    }
    if (prefs.reduce_motion) {
      document.documentElement.setAttribute('data-reduce-motion', 'true');
    } else {
      document.documentElement.removeAttribute('data-reduce-motion');
    }
    setToastPreferences({ extended_alerts: Boolean(prefs.extended_alerts) });
  }

  private resolveRoute(rawPath: string): RouteConfig {
    const { cleanPath } = i18n.stripLanguage(rawPath);
    const clean = (cleanPath || '/').replace(/\/+$/, '') || '/';
    const designReportsMatch = clean.match(DESIGN_REPORTS_ROUTE_REGEX);
    if (designReportsMatch) {
      return {
        designUuid: designReportsMatch[1],
        path: clean,
        titleKey: 'seo.design_reports_title',
      };
    }
    return ROUTES[clean] || ROUTES['/'];
  }

  private isAuthRoute(path: string): boolean {
    return path === '/login' || path === '/forgot-password' || path === '/reset-password';
  }

  private isSettingsRoute(path: string): boolean {
    return path === '/settings' || path.startsWith('/settings/');
  }

  private clearAuthViews(): void {
    if (this.activeAuthViewEl) {
      this.activeAuthViewEl.remove();
      this.activeAuthViewEl = null;
    }
    this.appLayoutEl?.querySelectorAll('.component-container--auth, [data-ref="auth-layout"]').forEach((el) => el.remove());
  }

  private setupAppSelector(): void {
    this.appSelectorSearchEl?.addEventListener('input', (e) => {
      this.renderAppSelectorOptions((e.target as HTMLInputElement).value);
    });

    this.appSelectorDropdown = setupDropdown(this.appSelectorWrapperEl, {
      onClose: () => {
        if (this.appSelectorSearchEl) {
          this.appSelectorSearchEl.value = '';
        }
        this.renderAppSelectorOptions('');
      },
      onSelect: (scopeCode) => {
        if (!scopeCode) return;
        const previousScope = adminContextService.getActiveScope();
        const nextScope = adminContextService.setActiveScope(scopeCode);
        if (!nextScope) return;
        this.renderAppSelectorOptions('');
        this.renderDynamicNavigation();
        if (previousScope?.code !== nextScope.code) {
          if (nextScope.pages.length === 0) {
            void this.navigate('/', this.currentPath !== '/', true);
          } else {
            const allowedPaths = nextScope.pages.map((p) => p.route_path);
            const target = allowedPaths.includes(this.currentPath) ? this.currentPath : (allowedPaths[0] || '/');
            void this.navigate(target, target !== this.currentPath, true);
          }
        }
      },
    });
  }

  private getScopeDisplayName(scope: AdminScopeContext): string {
    return scope.isGlobal ? t('admin.topbar.global_scope') : scope.name;
  }

  private renderAppSelectorOptions(filter = ''): void {
    const scopes = adminContextService.getAccessibleScopes();
    const activeScope = adminContextService.getActiveScope();

    if (activeScope) {
      if (this.appSelectorTextEl) {
        this.appSelectorTextEl.removeAttribute('data-i18n');
        this.appSelectorTextEl.textContent = this.getScopeDisplayName(activeScope);
      }
      if (this.appSelectorIconUse) {
        this.appSelectorIconUse.setAttribute('href', `/icons.svg#${activeScope.icon || 'apps'}`);
      }
    } else if (this.appSelectorTextEl) {
      this.appSelectorTextEl.textContent = t('admin.topbar.loading_scope');
    }

    if (!this.appSelectorListEl) return;

    const cleanFilter = filter.toLowerCase().trim();
    const filtered = scopes.filter((scope) => {
      const displayName = this.getScopeDisplayName(scope).toLowerCase();
      return !cleanFilter || displayName.includes(cleanFilter) || scope.code.toLowerCase().includes(cleanFilter);
    });

    if (this.appSelectorEmptyEl) {
      this.appSelectorEmptyEl.classList.toggle('is-hidden', filtered.length > 0);
    }

    this.appSelectorListEl.innerHTML = filtered
      .map((scope) => {
        const isActive = activeScope?.code === scope.code;
        const label = escapeHtml(this.getScopeDisplayName(scope));
        return `
          <button type="button" class="component-menu__item component-menu__item${isActive ? ' is-active' : ''}" data-ref="option-app-${escapeHtml(scope.code)}" data-value="${escapeHtml(scope.code)}">
            <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(scope.icon || 'apps')}"></use></svg>
            <span class="component-menu__item-text">${label}</span>
          </button>
        `;
      })
      .join('');
    renderIcons(this.appSelectorListEl);
  }

  private renderDrawerNavButton(params: { href: string; icon: string; isActive: boolean; name: string; ref: string }): string {
    return `
      <button type="button" class="component-menu__item component-menu__item${params.isActive ? ' is-active' : ''}" data-ref="${params.ref}" data-route="${params.href}">
        <div class="component-menu__item-icon">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#${params.icon}"></use></svg>
        </div>
        <span class="component-menu__item-text">${escapeHtml(params.name)}</span>
      </button>
    `;
  }

  private renderDynamicNavigation(): void {
    const activeScope = adminContextService.getActiveScope();
    const pages: AdminPageItem[] = activeScope?.pages || [];

    if (this.railCenterSectionEl) {
      if (pages.length === 0) {
        this.railCenterSectionEl.innerHTML = '';
      } else {
        this.railCenterSectionEl.innerHTML = pages
          .map((page) => {
            const isActive = this.currentDrawerMode === 'admin' && (
              this.currentPath === page.route_path ||
              (page.route_path === '/designs' && DESIGN_REPORTS_ROUTE_REGEX.test(this.currentPath))
            );
            const label = escapeHtml(t(page.label_key));
            return `
              <div class="component-rail__item${isActive ? ' is-active' : ''}" data-ref="rail-item-${escapeHtml(page.module_key)}" data-route="${escapeHtml(page.route_path)}">
                <button type="button" class="component-button component-button--h40 component-button--icon-only component-rail__btn" data-ref="btn-rail-${escapeHtml(page.module_key)}" data-tooltip="${label}" aria-label="${label}">
                  <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(page.icon)}"></use></svg>
                </button>
                <span class="component-rail__label">${label}</span>
              </div>
            `;
          })
          .join('');

        this.railCenterSectionEl.querySelectorAll<HTMLElement>('[data-route]').forEach((item) => {
          item.addEventListener('click', (e) => {
            e.preventDefault();
            const target = item.getAttribute('data-route');
            if (target) {
              if (window.innerWidth <= 768 && this.isDrawerOpen) {
                this.setDrawerOpen(false);
              }
              void this.navigate(target);
            }
          });
        });
      }
    }

    if (!this.drawerBodyEl) return;

    if (this.currentDrawerMode === 'settings') {
      this.drawerScopeHeaderEl?.classList.add('is-hidden');

      const settingsPages = [
        { href: '/settings/account', icon: 'person', name: t('drawer.account') },
        { href: '/settings/security', icon: 'lock', name: t('drawer.security') },
        { href: '/settings/accessibility', icon: 'tune', name: t('drawer.accessibility') },
      ];

      let bodyHtml = `<div class="component-drawer__group" data-ref="drawer-settings-group">`;
      bodyHtml += `<div class="component-drawer__title">${escapeHtml(t('drawer.general_settings'))}</div>`;
      for (const page of settingsPages) {
        bodyHtml += this.renderDrawerNavButton({
          href: page.href,
          icon: page.icon,
          isActive: this.currentPath === page.href,
          name: page.name,
          ref: `btn-nav-${page.icon}`,
        });
      }
      bodyHtml += `</div>`;
      this.drawerBodyEl.innerHTML = bodyHtml;

      if (this.drawerFooterEl) {
        let footerHtml = `<div class="component-drawer__group" data-ref="drawer-settings-footer-group">`;
        footerHtml += this.renderDrawerNavButton({
          href: '/',
          icon: 'arrow_back',
          isActive: false,
          name: t('drawer.back_to_console'),
          ref: 'btn-nav-back-console',
        });
        footerHtml += `</div>`;
        this.drawerFooterEl.innerHTML = footerHtml;
        this.drawerFooterEl.classList.remove('is-hidden');
      }
    } else {
      this.drawerScopeHeaderEl?.classList.remove('is-hidden');
      if (this.drawerFooterEl) {
        this.drawerFooterEl.innerHTML = '';
        this.drawerFooterEl.classList.add('is-hidden');
      }

      if (pages.length === 0) {
        this.drawerBodyEl.innerHTML = '';
      } else {
        const sectionTitle = activeScope?.isGlobal
          ? t('drawer.admin_console')
          : `${t('drawer.app_pages')} · ${escapeHtml(activeScope?.name || '')}`;

        let html = `<div class="component-drawer__group" data-ref="drawer-admin-group">`;
        html += `<div class="component-drawer__title">${sectionTitle}</div>`;
        for (const page of pages) {
          const isActive = this.currentPath === page.route_path ||
            (page.route_path === '/designs' && DESIGN_REPORTS_ROUTE_REGEX.test(this.currentPath));
          html += this.renderDrawerNavButton({
            href: page.route_path,
            icon: page.icon,
            isActive,
            name: t(page.label_key),
            ref: `btn-nav-${escapeHtml(page.module_key)}`,
          });
        }
        html += `</div>`;
        this.drawerBodyEl.innerHTML = html;
      }
    }

    if (this.drawerEl) {
      renderIcons(this.drawerEl);
      this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-route]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          const target = btn.getAttribute('data-route');
          if (target) {
            if (window.innerWidth <= 768) {
              this.setDrawerOpen(false);
            }
            void this.navigate(target);
          }
        });
      });
    }
  }

  private bindEvents(): void {
    const drawerDragZone = this.drawerEl?.querySelector<HTMLElement>('[data-ref="drawer-drag-zone"]');
    const drawerBackdrop = document.querySelector<HTMLElement>('[data-ref="drawer-backdrop"]');

    if (drawerDragZone && this.drawerEl && drawerBackdrop) {
      setupSheetDragToDismiss(drawerDragZone, this.drawerEl, drawerBackdrop, () => this.setDrawerOpen(false));
    }

    drawerBackdrop?.addEventListener('click', (e: MouseEvent) => {
      if (e.target === drawerBackdrop) {
        this.setDrawerOpen(false);
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 768 && (drawerBackdrop?.classList.contains('is-open') || this.isDrawerClosing)) {
        if (this.drawerCloseTimer) {
          clearTimeout(this.drawerCloseTimer);
          this.drawerCloseTimer = null;
        }
        this.isDrawerClosing = false;
        this.drawerEl?.style.removeProperty('transform');
        this.drawerEl?.style.removeProperty('transition');
        this.drawerEl?.style.removeProperty('opacity');
        drawerBackdrop?.classList.remove('is-open');
        drawerBackdrop?.style.removeProperty('background-color');
        drawerBackdrop?.style.removeProperty('opacity');
        drawerBackdrop?.style.removeProperty('transition');
        if (document.querySelectorAll('.component-menu-backdrop.is-open, .component-modal-backdrop.is-open').length === 0) {
          document.body.classList.remove('dropdown-open');
        }
      } else if (window.innerWidth <= 768 && this.isDrawerOpen && !this.isDrawerClosing) {
        if (drawerBackdrop && !drawerBackdrop.classList.contains('is-open')) {
          drawerBackdrop.style.removeProperty('background-color');
          drawerBackdrop.style.removeProperty('opacity');
          drawerBackdrop.style.removeProperty('transition');
          drawerBackdrop.classList.add('is-open');
        }
        document.body.classList.add('dropdown-open');
      }
    });

    this.toggleBtn?.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      this.toggleDrawer();
    });

    this.collapseBtn?.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      this.setDrawerOpen(false);
    });

    this.mainWrapper?.addEventListener('click', () => {
      if (window.innerWidth <= 768 && this.isDrawerOpen) {
        this.setDrawerOpen(false);
      }
    });

    window.addEventListener('popstate', () => {
      void this.navigate(window.location.pathname + window.location.search, false);
    });

    document.addEventListener('click', (e: MouseEvent) => {
      const link = (e.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a[href]');
      if (!link) return;
      const href = link.getAttribute('href');
      if (href && href.startsWith('/') && !href.startsWith('//')) {
        e.preventDefault();
        void this.navigate(href);
      }
    });
  }

  public async navigate(path: string, updateHistory = true, forceReload = false): Promise<void> {
    const [rawPath, rawSearch] = (path || '/').split('?');
    const { cleanPath: strippedPath } = i18n.stripLanguage(rawPath);

    let cleanPath = (strippedPath || '/').replace(/\/+$/, '') || '/';
    const searchParams = new URLSearchParams(rawSearch || '');
    const isAddAccount = searchParams.get('addAccount') === '1';

    if (!this.isAuthRoute(cleanPath) && !currentUser) {
      cleanPath = '/login';
    } else if (cleanPath === '/login' && currentUser && !isAddAccount) {
      cleanPath = '/';
    }

    const activeScope = adminContextService.getActiveScope();
    if (!this.isAuthRoute(cleanPath) && !this.isSettingsRoute(cleanPath) && activeScope) {
      if (activeScope.pages.length === 0) {
        cleanPath = '/';
      } else {
        const effectivePath = DESIGN_REPORTS_ROUTE_REGEX.test(cleanPath) ? '/designs' : cleanPath;
        const allowedPaths = activeScope.pages.map((p) => p.route_path);
        if (!allowedPaths.includes(effectivePath)) {
          cleanPath = allowedPaths[0] || '/';
        }
      }
    }

    const targetRoute = this.resolveRoute(cleanPath);
    const localizedTarget = i18n.localizePath(targetRoute.path, i18n.getLanguage());
    const fullTarget = rawSearch && (targetRoute.path === '/login' || targetRoute.path === '/reset-password')
      ? `${localizedTarget}?${rawSearch}`
      : localizedTarget;
    const currentFullTarget = window.location.pathname + window.location.search;

    const isCurrentViewMounted = Boolean(
      (this.isAuthRoute(targetRoute.path) && this.activeAuthViewEl) ||
      (!this.isAuthRoute(targetRoute.path) && this.viewContainerEl && this.viewContainerEl.children.length > 0)
    );

    const isQueryChanged = currentFullTarget !== fullTarget;
    const isSameViewActive = !forceReload && !isQueryChanged && (
      this.loadingPath === targetRoute.path ||
      (this.loadingPath === '' && this.currentPath === targetRoute.path && isCurrentViewMounted)
    );

    if (isSameViewActive) {
      if (updateHistory && currentFullTarget !== fullTarget) {
        window.history.pushState({}, '', fullTarget);
      }
      if (window.innerWidth <= 768 && this.isDrawerOpen) {
        this.setDrawerOpen(false);
      }
      return;
    }

    const navId = ++this.navigationSeq;
    this.loadingPath = targetRoute.path;
    startNavigationProgress(this.mainWrapper);

    try {
      if (updateHistory && currentFullTarget !== fullTarget) {
        window.history.pushState({}, '', fullTarget);
      }
      this.currentPath = targetRoute.path;
      this.updateSeoMeta(targetRoute);

      if (this.isAuthRoute(targetRoute.path)) {
        this.currentDrawerMode = 'admin';
        document.documentElement.classList.add('is-auth-view');
        if (this.sidebarEl) this.sidebarEl.classList.add('is-hidden');
        if (this.mainWrapper) this.mainWrapper.classList.add('is-hidden');

        this.clearAuthViews();

        let authView: HTMLElement | null = null;
        if (targetRoute.path === '/login') {
          authView = await createLoginView((p) => this.navigate(p));
        } else if (targetRoute.path === '/forgot-password') {
          authView = await createForgotPasswordView((p) => this.navigate(p));
        } else if (targetRoute.path === '/reset-password') {
          authView = await createResetPasswordView((p) => this.navigate(p));
        }

        if (navId !== this.navigationSeq) {
          return;
        }

        this.clearAuthViews();
        if (this.viewContainerEl) {
          runViewCleanups(this.viewContainerEl);
          this.viewContainerEl.innerHTML = '';
        }

        if (authView && this.appLayoutEl) {
          this.activeAuthViewEl = authView;
          this.appLayoutEl.appendChild(authView);
        }
      } else {
        document.documentElement.classList.remove('is-auth-view');
        this.clearAuthViews();

        if (this.sidebarEl) this.sidebarEl.classList.remove('is-hidden');
        if (this.mainWrapper) this.mainWrapper.classList.remove('is-hidden');

        const isSettings = this.isSettingsRoute(targetRoute.path);
        this.currentDrawerMode = isSettings ? 'settings' : 'admin';

        if (isSettings && window.innerWidth > 768 && !this.isDrawerOpen) {
          this.isDrawerOpen = true;
          this.drawerEl?.classList.add('is-open');
          this.toggleBtn?.classList.add('is-active');
        }

        this.renderAppSelectorOptions();
        this.renderDynamicNavigation();

        if (this.viewContainerEl) {
          runViewCleanups(this.viewContainerEl);
          this.viewContainerEl.innerHTML = '';
          let nextView: HTMLElement | null = null;
          const activePages = adminContextService.getActiveScope()?.pages || [];
          const effectiveRoutePath = targetRoute.designUuid ? '/designs' : targetRoute.path;
          const hasMatchingPage = isSettings || activePages.some((p) => p.route_path === effectiveRoutePath);

          if (hasMatchingPage) {
            if (targetRoute.designUuid) {
              nextView = await createDesignReportsView(targetRoute.designUuid, (p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/account') {
              nextView = await createSettingsAccountView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/security') {
              nextView = await createSettingsSecurityView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/accessibility') {
              nextView = await createSettingsAccessibilityView((p) => this.navigate(p));
            } else if (targetRoute.path === '/') {
              nextView = await createOverviewView((p) => this.navigate(p));
            } else if (targetRoute.path === '/users') {
              nextView = await createUsersView();
            } else if (targetRoute.path === '/roles') {
              nextView = await createRolesView();
            } else if (targetRoute.path === '/billing') {
              nextView = await createBillingView();
            } else if (targetRoute.path === '/canvases') {
              nextView = await createCanvasesView();
            } else if (targetRoute.path === '/designs') {
              nextView = await createDesignsView((p) => this.navigate(p));
            } else if (targetRoute.path === '/audit') {
              nextView = await createAuditView();
            } else if (targetRoute.path === '/backups') {
              nextView = await createBackupsView();
            }
          } else {
            const emptyView = document.createElement('div');
            emptyView.className = 'component-container';
            emptyView.setAttribute('data-ref', 'home-layout');
            nextView = emptyView;
          }

          if (navId !== this.navigationSeq) {
            return;
          }

          this.viewContainerEl.innerHTML = '';
          if (nextView) {
            this.viewContainerEl.appendChild(nextView);
          }
        }
      }
    } finally {
      if (navId === this.navigationSeq) {
        this.loadingPath = '';
        finishNavigationProgress(this.mainWrapper);
      }
    }
  }

  public toggleDrawer(): void {
    this.setDrawerOpen(!this.isDrawerOpen);
  }

  public setDrawerOpen(open: boolean): void {
    const drawerBackdrop = document.querySelector<HTMLElement>('[data-ref="drawer-backdrop"]');

    if (open) {
      if (this.drawerCloseTimer) {
        clearTimeout(this.drawerCloseTimer);
        this.drawerCloseTimer = null;
      }
      this.isDrawerClosing = false;
      this.isDrawerOpen = true;

      if (this.drawerEl) {
        this.drawerEl.style.removeProperty('transform');
        this.drawerEl.style.removeProperty('transition');
        this.drawerEl.style.removeProperty('opacity');
        this.renderDynamicNavigation();
        this.drawerEl.classList.add('is-open');
      }
      if (window.innerWidth <= 768) {
        if (drawerBackdrop) {
          drawerBackdrop.style.removeProperty('background-color');
          drawerBackdrop.style.removeProperty('opacity');
          drawerBackdrop.style.removeProperty('transition');
          drawerBackdrop.classList.add('is-open');
        }
        document.body.classList.add('dropdown-open');
      }
      this.toggleBtn?.classList.add('is-active');
      return;
    }

    this.isDrawerOpen = false;
    this.toggleBtn?.classList.remove('is-active');
    if (!this.drawerEl) return;

    const finalizeDrawerClose = () => {
      this.drawerCloseTimer = null;
      this.isDrawerClosing = false;
      this.drawerEl?.classList.remove('is-open');
      this.drawerEl?.style.removeProperty('transform');
      this.drawerEl?.style.removeProperty('transition');
      this.drawerEl?.style.removeProperty('opacity');
      if (drawerBackdrop) {
        drawerBackdrop.classList.remove('is-open');
        drawerBackdrop.style.removeProperty('background-color');
        drawerBackdrop.style.removeProperty('opacity');
        drawerBackdrop.style.removeProperty('transition');
      }
      if (document.querySelectorAll('.component-menu-backdrop.is-open, .component-menu-backdrop--drawer.is-open, .component-modal-backdrop.is-open').length === 0) {
        document.body.classList.remove('dropdown-open');
      }
    };

    if (window.innerWidth <= 768 && (this.drawerEl.classList.contains('is-open') || drawerBackdrop?.classList.contains('is-open'))) {
      if (this.isDrawerClosing) return;
      if (this.drawerCloseTimer) {
        clearTimeout(this.drawerCloseTimer);
        this.drawerCloseTimer = null;
      }
      this.isDrawerClosing = true;
      this.drawerEl.style.setProperty('transition', 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)', 'important');
      this.drawerEl.style.setProperty('transform', 'translateY(100%)', 'important');
      if (drawerBackdrop) {
        drawerBackdrop.style.setProperty('transition', 'background-color 0.2s ease', 'important');
        drawerBackdrop.style.setProperty('background-color', 'transparent', 'important');
      }
      this.drawerCloseTimer = setTimeout(finalizeDrawerClose, 200);
    } else {
      if (this.drawerCloseTimer) {
        clearTimeout(this.drawerCloseTimer);
        this.drawerCloseTimer = null;
      }
      finalizeDrawerClose();
    }
  }

  private updateSeoMeta(targetRoute: RouteConfig): void {
    const localizedTitle = t(targetRoute.titleKey);
    document.title = `${localizedTitle} - ${t('seo.title_suffix')}`;
    document.documentElement.lang = i18n.getLanguage();
  }
}

const layoutNav = new LayoutNavController();

export {
  LayoutNavController,
  layoutNav
};

export type {
  RouteConfig
};
