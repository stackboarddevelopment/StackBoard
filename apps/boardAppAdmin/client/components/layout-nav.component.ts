import { createForgotPasswordView, createLoginView, createResetPasswordView } from '../views/auth.view.js';
import { createSettingsAccessibilityView } from '../views/settings/settings-accessibility.view.js';
import { createSettingsAccountView } from '../views/settings/settings-account.view.js';
import { createSettingsSecurityView } from '../views/settings/settings-security.view.js';
import { createSpriteBoardCanvasesView } from '../views/spriteboard-canvases.view.js';
import {
  currentUser,
  fetchCurrentUser,
  getCachedPreferences,
  onAuthChange,
} from '../services/api.service.js';
import { escapeHtml, runViewCleanups, setupSheetDragToDismiss } from '../utils/dom.util.js';
import { finishNavigationProgress, startNavigationProgress } from '../services/navigation-progress.service.js';
import { i18n, t } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';
import { setToastPreferences } from '../services/toast.service.js';
import { setupUserMenu } from './layout-user-menu.component.js';
import { themeService } from '../services/theme.service.js';
import type { UserPreferences } from '../types/auth.types.js';

interface RouteConfig {
  path: string;
  titleKey: string;
}

const ROUTES: Record<string, RouteConfig> = {
  '/': { path: '/canvases', titleKey: 'seo.canvases_title' },
  '/canvases': { path: '/canvases', titleKey: 'seo.canvases_title' },
  '/forgot-password': { path: '/forgot-password', titleKey: 'seo.forgot_password_title' },
  '/login': { path: '/login', titleKey: 'seo.login_title' },
  '/reset-password': { path: '/reset-password', titleKey: 'seo.reset_password_title' },
  '/settings': { path: '/settings/account', titleKey: 'seo.account_title' },
  '/settings/accessibility': { path: '/settings/accessibility', titleKey: 'seo.accessibility_title' },
  '/settings/account': { path: '/settings/account', titleKey: 'seo.account_title' },
  '/settings/security': { path: '/settings/security', titleKey: 'seo.security_title' },
};

class LayoutNavController {
  private activeAuthViewEl: HTMLElement | null = null;
  private appLayoutEl: HTMLElement | null = null;
  private collapseBtn: HTMLElement | null = null;
  private currentDrawerMode: 'default' | 'settings' = 'default';
  private currentPath = '';
  private drawerBodyEl: HTMLElement | null = null;
  private drawerCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private drawerEl: HTMLElement | null = null;
  private drawerFooterEl: HTMLElement | null = null;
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
    this.drawerBodyEl = document.querySelector<HTMLElement>('[data-ref="drawer-body"]');
    this.drawerFooterEl = document.querySelector<HTMLElement>('[data-ref="drawer-footer"]');
    this.toggleBtn = document.querySelector<HTMLElement>('[data-ref="btn-toggle-drawer"]');
    this.collapseBtn = document.querySelector<HTMLElement>('[data-ref="btn-drawer-collapse"]');
    this.mainWrapper = document.querySelector<HTMLElement>('[data-ref="main-wrapper"]');
    this.viewContainerEl = document.querySelector<HTMLElement>('[data-ref="view-container"]');
    this.railCenterSectionEl = document.querySelector<HTMLElement>('[data-ref="rail-center-default"]');

    i18n.translateDocument(this.appLayoutEl || document.body);
    setupUserMenu((path) => this.navigate(path));
    this.bindEvents();

    if (window.innerWidth > 768) {
      this.setDrawerOpen(true);
    }

    onAuthChange((user) => {
      if (user) {
        this.applyUserPreferences(getCachedPreferences());
      }
      this.renderNavigation();
    });

    try {
      const meRes = await fetchCurrentUser();
      if (meRes.preferences) {
        this.applyUserPreferences(meRes.preferences);
      }
      this.renderNavigation();
    } catch {}

    await this.navigate(window.location.pathname + window.location.search, false);

    i18n.onLanguageChange(() => {
      const currentRoute = this.resolveRoute(this.currentPath);
      this.updateSeoMeta(currentRoute);
      i18n.translateDocument(this.appLayoutEl || document.body);
      this.renderNavigation();
    });

    i18n.translateDocument(this.appLayoutEl || document.body);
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

  private renderDrawerNavButton(params: { href: string; icon: string; isActive: boolean; name: string; ref: string }): string {
    return `
      <button type="button" class="component-menu__item${params.isActive ? ' is-active' : ''}" data-ref="${params.ref}" data-route="${params.href}">
        <div class="component-menu__item-icon">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#${params.icon}"></use></svg>
        </div>
        <span class="component-menu__item-text">${escapeHtml(params.name)}</span>
      </button>
    `;
  }

  private renderNavigation(): void {
    const isCanvasesActive = this.currentDrawerMode === 'default' && this.currentPath === '/canvases';
    if (this.railCenterSectionEl) {
      const label = escapeHtml(t('drawer.canvases'));
      this.railCenterSectionEl.innerHTML = `
        <div class="component-rail__item${isCanvasesActive ? ' is-active' : ''}" data-ref="rail-item-canvases" data-route="/canvases">
          <button type="button" class="component-button component-button--h40 component-button--icon-only component-rail__btn" data-ref="btn-rail-canvases" data-tooltip="${label}" aria-label="${label}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#grid_view"></use></svg>
          </button>
          <span class="component-rail__label">${label}</span>
        </div>
      `;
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

    if (!this.drawerBodyEl) return;

    if (this.currentDrawerMode === 'settings') {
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
          href: '/canvases',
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
      let bodyHtml = `<div class="component-drawer__group" data-ref="drawer-spriteboard-group">`;
      bodyHtml += `<div class="component-drawer__title">${escapeHtml(t('drawer.spriteboard'))}</div>`;
      bodyHtml += this.renderDrawerNavButton({
        href: '/canvases',
        icon: 'grid_view',
        isActive: this.currentPath === '/canvases',
        name: t('drawer.canvases'),
        ref: 'btn-nav-canvases',
      });
      bodyHtml += `</div>`;
      this.drawerBodyEl.innerHTML = bodyHtml;
      if (this.drawerFooterEl) {
        this.drawerFooterEl.innerHTML = '';
        this.drawerFooterEl.classList.add('is-hidden');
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
        this.currentDrawerMode = 'default';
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
        this.currentDrawerMode = isSettings ? 'settings' : 'default';

        if (window.innerWidth > 768 && !this.isDrawerOpen) {
          this.isDrawerOpen = true;
          this.drawerEl?.classList.add('is-open');
          this.toggleBtn?.classList.add('is-active');
        }

        this.renderNavigation();

        if (this.viewContainerEl) {
          runViewCleanups(this.viewContainerEl);
          this.viewContainerEl.innerHTML = '';
          let nextView: HTMLElement | null = null;

          if (targetRoute.path === '/settings/account') {
            nextView = await createSettingsAccountView((p) => this.navigate(p));
          } else if (targetRoute.path === '/settings/security') {
            nextView = await createSettingsSecurityView((p) => this.navigate(p));
          } else if (targetRoute.path === '/settings/accessibility') {
            nextView = await createSettingsAccessibilityView((p) => this.navigate(p));
          } else {
            nextView = await createSpriteBoardCanvasesView();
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
        this.renderNavigation();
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
