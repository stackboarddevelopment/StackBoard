import { createAlarmView } from '../views/alarm.view.js';
import { createCheckoutView } from '../views/checkout.view.js';
import { createClockView } from '../views/clock.view.js';
import { createCoinFlipView } from '../views/coin-flip.view.js';
import { createCurrencyConverterView } from '../views/currency-converter.view.js';
import { createDiceRollerView } from '../views/dice-roller.view.js';
import { createForgotPasswordView, createLoginView, createRegisterView, createResetPasswordView } from '../views/auth.view.js';
import { createHelpView, HelpSection } from '../views/help.view.js';
import { createHomeView } from '../views/home.view.js';
import { createNamePickerView } from '../views/name-picker.view.js';
import { createNotFoundView } from '../views/not-found.view.js';
import { createPricingView } from '../views/pricing.view.js';
import { createRockPaperScissorsView } from '../views/rock-paper-scissors.view.js';
import {
  createSettingsAccessibilityView,
  createSettingsAccountView,
  createSettingsBillingView,
  createSettingsGuestView,
  createSettingsPurchasesView,
  createSettingsSecurityView,
} from '../views/settings.view.js';
import { createStopwatchView } from '../views/stopwatch.view.js';
import { createTeamGeneratorView } from '../views/team-generator.view.js';
import { createTimerView } from '../views/timer.view.js';
import { createUnitConverterView } from '../views/unit-converter.view.js';
import { currentUser, fetchCurrentUser, getCachedPreferences, onAuthChange } from '../services/api.service.js';
import { finishNavigationProgress, startNavigationProgress } from '../services/navigation-progress.service.js';
import { i18n, t } from '../i18n/i18n.service.js';
import { initToolSync } from '../services/tool-sync.service.js';
import { renderIcons } from '../services/icon.service.js';
import { runViewCleanups, setupSheetDragToDismiss } from '../utils/dom.util.js';
import { setToastPreferences } from '../services/toast.service.js';
import { setupUserMenu } from './layout-user-menu.component.js';
import { themeService } from '../services/theme.service.js';

interface RouteConfig {
  isNotFound?: boolean;
  path: string;
  railId: 'help' | 'home' | 'login' | 'none' | 'settings';
  titleKey: string;
}

const ROUTES: Record<string, RouteConfig> = {
  '/': { path: '/', railId: 'home', titleKey: 'seo.home_title' },
  '/alarm': { path: '/alarm', railId: 'home', titleKey: 'seo.alarm_title' },
  '/checkout': { path: '/checkout', railId: 'home', titleKey: 'checkout.title' },
  '/clock': { path: '/clock', railId: 'home', titleKey: 'seo.clock_title' },
  '/coin-flip': { path: '/coin-flip', railId: 'home', titleKey: 'seo.coin_flip_title' },
  '/currency-converter': { path: '/currency-converter', railId: 'home', titleKey: 'seo.currency_converter_title' },
  '/dice-roller': { path: '/dice-roller', railId: 'home', titleKey: 'seo.dice_roller_title' },
  '/forgot-password': { path: '/forgot-password', railId: 'login', titleKey: 'seo.forgot_password_title' },
  '/help': { path: '/help', railId: 'help', titleKey: 'seo.terms_title' },
  '/help/cookies': { path: '/help/cookies', railId: 'help', titleKey: 'seo.cookies_title' },
  '/help/privacy': { path: '/help/privacy', railId: 'help', titleKey: 'seo.privacy_title' },
  '/help/security': { path: '/help/security', railId: 'help', titleKey: 'seo.security_policy_title' },
  '/help/terms': { path: '/help/terms', railId: 'help', titleKey: 'seo.terms_title' },
  '/login': { path: '/login', railId: 'login', titleKey: 'seo.login_title' },
  '/name-picker': { path: '/name-picker', railId: 'home', titleKey: 'seo.name_picker_title' },
  '/pricing': { path: '/pricing', railId: 'home', titleKey: 'seo.pricing_title' },
  '/register': { path: '/register', railId: 'login', titleKey: 'seo.register_title' },
  '/reset-password': { path: '/reset-password', railId: 'login', titleKey: 'seo.reset_password_title' },
  '/rock-paper-scissors': { path: '/rock-paper-scissors', railId: 'home', titleKey: 'seo.rps_title' },
  '/settings': { path: '/settings/account', railId: 'login', titleKey: 'seo.account_title' },
  '/settings/accessibility': { path: '/settings/accessibility', railId: 'login', titleKey: 'seo.accessibility_title' },
  '/settings/account': { path: '/settings/account', railId: 'login', titleKey: 'seo.account_title' },
  '/settings/billing': { path: '/settings/billing', railId: 'login', titleKey: 'seo.billing_title' },
  '/settings/guest': { path: '/settings/guest', railId: 'settings', titleKey: 'seo.settings_title' },
  '/settings/purchases': { path: '/settings/purchases', railId: 'login', titleKey: 'seo.purchases_title' },
  '/settings/security': { path: '/settings/security', railId: 'login', titleKey: 'seo.security_title' },
  '/stopwatch': { path: '/stopwatch', railId: 'home', titleKey: 'seo.stopwatch_title' },
  '/team-generator': { path: '/team-generator', railId: 'home', titleKey: 'seo.team_generator_title' },
  '/timer': { path: '/timer', railId: 'home', titleKey: 'seo.timer_title' },
  '/unit-converter': { path: '/unit-converter', railId: 'home', titleKey: 'seo.unit_converter_title' },
};

class LayoutNavController {
  private activeAuthViewEl: HTMLElement | null = null;
  private appLayoutEl: HTMLElement | null = null;
  private collapseBtn: HTMLElement | null = null;
  private currentDrawerMode: 'general' | 'help' | 'settings' = 'general';
  private currentPath: string = '';
  private customDrawerRenderer: ((bodyEl: HTMLElement, footerEl: HTMLElement | null) => void) | null = null;
  private drawerBodyEl: HTMLElement | null = null;
  private drawerCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private drawerEl: HTMLElement | null = null;
  private drawerFooterEl: HTMLElement | null = null;
  private isDrawerClosing = false;
  private isDrawerOpen = false;
  private isSyncingUrlLang = false;
  private loadingPath: string = '';
  private mainWrapper: HTMLElement | null = null;
  private navigationSeq = 0;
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

    setupUserMenu((path, addToHistory, forceReload) => this.navigate(path, addToHistory, forceReload));
    initToolSync(() => {
      if (this.currentPath) {
        void this.navigate(window.location.pathname + window.location.search, false, true);
      }
    });
    this.bindEvents();

    onAuthChange((user) => {
      if (user) {
        const cachedPrefs = getCachedPreferences();
        if (cachedPrefs) {
          this.applyUserPreferences(cachedPrefs);
        }
      }
    });

    try {
      const meRes = await fetchCurrentUser();
      if (currentUser && meRes.preferences) {
        this.applyUserPreferences(meRes.preferences);
      }
    } catch {}

    await this.navigate(window.location.pathname + window.location.search, false);

    i18n.onLanguageChange(() => {
      this.renderDrawerContent();
      const currentRoute = this.resolveRoute(this.currentPath);
      this.updateSeoMeta(currentRoute);
      i18n.translateDocument(this.appLayoutEl || document.body);
      if (!this.isSyncingUrlLang && this.currentPath) {
        void this.navigate(window.location.pathname + window.location.search, false, true);
      }
    });

    i18n.translateDocument(this.appLayoutEl || document.body);
  }

  private applyUserPreferences(prefs: {
    extended_alerts?: boolean;
    high_contrast?: boolean;
    language?: string;
    reduce_motion?: boolean;
    theme?: string;
  } | null | undefined): void {
    if (!prefs) return;
    if (prefs.theme === 'light' || prefs.theme === 'dark' || prefs.theme === 'system') {
      themeService.setTheme(prefs.theme);
    }
    if (prefs.language) {
      i18n.setLanguage(prefs.language, false);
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
    if (Object.prototype.hasOwnProperty.call(ROUTES, clean)) {
      return ROUTES[clean];
    }
    return {
      isNotFound: true,
      path: clean,
      railId: 'none',
      titleKey: 'seo.not_found_title',
    };
  }

  private isAuthRoute(path: string): boolean {
    return path === '/login' || path === '/register' || path === '/forgot-password' || path === '/reset-password';
  }

  private clearAuthViews(): void {
    if (this.activeAuthViewEl) {
      this.activeAuthViewEl.remove();
      this.activeAuthViewEl = null;
    }
    this.appLayoutEl?.querySelectorAll('.component-container--auth, [data-ref="auth-layout"]').forEach((el) => el.remove());
  }

  private isMobileViewport(): boolean {
    return window.matchMedia('(max-width: 768px)').matches;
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

    const syncDrawerBackdropForViewport = () => {
      const isMobile = this.isMobileViewport();
      if (!isMobile && (drawerBackdrop?.classList.contains('is-open') || this.isDrawerClosing)) {
        if (this.drawerCloseTimer) {
          clearTimeout(this.drawerCloseTimer);
          this.drawerCloseTimer = null;
        }
        this.isDrawerClosing = false;
        if (!this.isDrawerOpen) {
          this.drawerEl?.classList.remove('is-open');
        }
        this.drawerEl?.style.removeProperty('transform');
        this.drawerEl?.style.removeProperty('transition');
        this.drawerEl?.style.removeProperty('opacity');
        drawerBackdrop?.classList.remove('is-open');
        drawerBackdrop?.style.removeProperty('background-color');
        drawerBackdrop?.style.removeProperty('opacity');
        drawerBackdrop?.style.removeProperty('transition');
        if (document.querySelectorAll('.component-menu-backdrop.is-open, .dropdown-backdrop.is-open, .drawer-backdrop.is-open, .modal-backdrop.is-open').length === 0) {
          document.body.classList.remove('dropdown-open');
        }
      } else if (isMobile && this.isDrawerOpen && !this.isDrawerClosing) {
        if (drawerBackdrop && !drawerBackdrop.classList.contains('is-open')) {
          drawerBackdrop.style.removeProperty('background-color');
          drawerBackdrop.style.removeProperty('opacity');
          drawerBackdrop.style.removeProperty('transition');
          drawerBackdrop.classList.add('is-open');
        }
        document.body.classList.add('dropdown-open');
      }
    };

    window.addEventListener('resize', syncDrawerBackdropForViewport);
    const mobileMediaQuery = window.matchMedia('(max-width: 768px)');
    if (typeof mobileMediaQuery.addEventListener === 'function') {
      mobileMediaQuery.addEventListener('change', syncDrawerBackdropForViewport);
    }

    if (this.toggleBtn) {
      this.toggleBtn.addEventListener('click', (e: MouseEvent) => {
        e.preventDefault();
        this.toggleDrawer();
      });
    }

    if (this.collapseBtn) {
      this.collapseBtn.addEventListener('click', (e: MouseEvent) => {
        e.preventDefault();
        this.setDrawerOpen(false);
      });
    }

    if (this.mainWrapper) {
      this.mainWrapper.addEventListener('click', () => {
        if (window.innerWidth <= 768 && this.isDrawerOpen) {
          this.setDrawerOpen(false);
        }
      });
    }

    const railHome = document.querySelector<HTMLElement>('[data-ref="rail-item-home"]');
    const railHelp = document.querySelector<HTMLElement>('[data-ref="rail-item-help"]');
    const railSettings = document.querySelector<HTMLElement>('[data-ref="rail-item-settings"]');
    const railLogin = document.querySelector<HTMLElement>('[data-ref="rail-item-login"]');

    railHome?.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      this.currentDrawerMode = 'general';
      this.setDrawerOpen(false);
      void this.navigate('/');
    });

    railHelp?.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      this.currentDrawerMode = 'help';
      this.setDrawerOpen(true);
      if (!this.currentPath.startsWith('/help')) {
        void this.navigate('/help/terms');
      }
    });

    railSettings?.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      this.currentDrawerMode = 'settings';
      this.setDrawerOpen(true);
      if (!this.currentPath.startsWith('/settings')) {
        void this.navigate('/settings/guest');
      }
    });

    railLogin?.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      if (window.innerWidth <= 768 && this.isDrawerOpen) {
        this.setDrawerOpen(false);
      }
      void this.navigate('/login');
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
    const { lang: urlLang, cleanPath: strippedPath } = i18n.stripLanguage(rawPath);

    if (urlLang && urlLang !== i18n.getLanguage()) {
      this.isSyncingUrlLang = true;
      try {
        i18n.setLanguage(urlLang, false);
      } finally {
        this.isSyncingUrlLang = false;
      }
    }

    let cleanPath = (strippedPath || '/').replace(/\/+$/, '') || '/';
    if (cleanPath === '/settings') {
      cleanPath = currentUser ? '/settings/account' : '/settings/guest';
    }

    if (cleanPath.startsWith('/settings/') && cleanPath !== '/settings/guest' && !currentUser) {
      cleanPath = '/login';
    }

    if (cleanPath === '/checkout' && !currentUser) {
      cleanPath = '/login';
    }

    const targetRoute = this.resolveRoute(cleanPath);

    const localizedTarget = i18n.localizePath(targetRoute.path, i18n.getLanguage());
    const fullTarget = rawSearch ? `${localizedTarget}?${rawSearch}` : localizedTarget;
    const currentFullTarget = window.location.pathname + window.location.search;

    const isCurrentViewMounted = Boolean(
      (this.isAuthRoute(targetRoute.path) && this.activeAuthViewEl) ||
      (!this.isAuthRoute(targetRoute.path) && this.viewContainerEl && this.viewContainerEl.children.length > 0)
    );

    const isQueryChanged = currentFullTarget !== fullTarget;
    const isSameViewActive = !forceReload && !isQueryChanged && (
      this.loadingPath === targetRoute.path || (
        this.loadingPath === '' &&
        this.currentPath === targetRoute.path &&
        isCurrentViewMounted
      )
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
      if (this.currentPath !== targetRoute.path) {
        this.customDrawerRenderer = null;
      }
      this.currentPath = targetRoute.path;

      if (this.currentPath.startsWith('/help')) {
        this.currentDrawerMode = 'help';
      } else if (this.currentPath.startsWith('/settings')) {
        this.currentDrawerMode = 'settings';
      } else {
        this.currentDrawerMode = 'general';
      }

      if (this.currentDrawerMode === 'general') {
        this.setDrawerOpen(false);
      } else if (window.innerWidth > 768) {
        this.setDrawerOpen(true);
      } else if (this.isDrawerOpen) {
        this.setDrawerOpen(false);
      }

      this.updateSeoMeta(targetRoute);

      if (this.isAuthRoute(targetRoute.path)) {
        document.documentElement.classList.add('is-auth-view');
        if (this.sidebarEl) this.sidebarEl.classList.add('is-hidden');
        if (this.mainWrapper) this.mainWrapper.classList.add('is-hidden');

        this.clearAuthViews();

        let authView: HTMLElement | null = null;
        if (targetRoute.path === '/login') {
          authView = await createLoginView((p) => this.navigate(p));
        } else if (targetRoute.path === '/register') {
          authView = await createRegisterView((p) => this.navigate(p));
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

        this.updateRailActiveState(targetRoute.railId);
        this.renderDrawerContent();

        if (this.viewContainerEl) {
          runViewCleanups(this.viewContainerEl);
          this.viewContainerEl.innerHTML = '';
          let nextView: HTMLElement | null = null;
          if (targetRoute.isNotFound) {
            nextView = await createNotFoundView((p) => this.navigate(p), targetRoute.path);
          } else if (targetRoute.path === '/') {
            nextView = await createHomeView((p) => this.navigate(p));
          } else if (targetRoute.path === '/clock') {
            nextView = await createClockView((p) => this.navigate(p));
          } else if (targetRoute.path === '/alarm') {
            nextView = await createAlarmView((p) => this.navigate(p));
          } else if (targetRoute.path === '/timer') {
            nextView = await createTimerView((p) => this.navigate(p));
          } else if (targetRoute.path === '/stopwatch') {
            nextView = await createStopwatchView((p) => this.navigate(p));
          } else if (targetRoute.path === '/name-picker') {
            nextView = await createNamePickerView((p) => this.navigate(p));
          } else if (targetRoute.path === '/coin-flip') {
            nextView = await createCoinFlipView((p) => this.navigate(p));
          } else if (targetRoute.path === '/dice-roller') {
            nextView = await createDiceRollerView((p) => this.navigate(p));
          } else if (targetRoute.path === '/unit-converter') {
            nextView = await createUnitConverterView((p) => this.navigate(p));
          } else if (targetRoute.path === '/currency-converter') {
            nextView = await createCurrencyConverterView((p) => this.navigate(p));
          } else if (targetRoute.path === '/team-generator') {
            nextView = await createTeamGeneratorView((p) => this.navigate(p));
          } else if (targetRoute.path === '/rock-paper-scissors') {
            nextView = await createRockPaperScissorsView((p) => this.navigate(p));
          } else if (targetRoute.path.startsWith('/settings')) {
            if (targetRoute.path === '/settings/account') {
              nextView = await createSettingsAccountView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/security') {
              nextView = await createSettingsSecurityView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/accessibility') {
              nextView = await createSettingsAccessibilityView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/billing') {
              nextView = await createSettingsBillingView((p, h, f) => this.navigate(p, h, f));
            } else if (targetRoute.path === '/settings/purchases') {
              nextView = await createSettingsPurchasesView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/guest') {
              nextView = await createSettingsGuestView((p) => this.navigate(p));
            }
          } else if (targetRoute.path === '/pricing') {
            nextView = await createPricingView((p) => this.navigate(p));
          } else if (targetRoute.path === '/checkout') {
            nextView = await createCheckoutView((p) => this.navigate(p));
          } else if (targetRoute.path.startsWith('/help')) {
            let section: HelpSection = 'terms';
            if (targetRoute.path === '/help/privacy') {
              section = 'privacy';
            } else if (targetRoute.path === '/help/cookies') {
              section = 'cookies';
            } else if (targetRoute.path === '/help/security') {
              section = 'security';
            }
            nextView = await createHelpView(section, (p) => this.navigate(p));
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

  private updateRailActiveState(activeId: 'help' | 'home' | 'login' | 'none' | 'settings'): void {
    const railItems = document.querySelectorAll<HTMLElement>('.component-rail__item');
    railItems.forEach((item) => {
      const id = item.getAttribute('data-rail-id');
      if (id === activeId) {
        item.classList.add('is-active');
      } else {
        item.classList.remove('is-active');
      }
    });
  }

  public toggleDrawer(): void {
    if (this.currentDrawerMode === 'general') {
      this.setDrawerOpen(false);
      return;
    }
    this.setDrawerOpen(!this.isDrawerOpen);
  }

  public openCustomDrawer(renderFn: (bodyEl: HTMLElement, footerEl: HTMLElement | null) => void): void {
    this.customDrawerRenderer = renderFn;
    this.setDrawerOpen(true);
  }

  public clearCustomDrawer(close = false): void {
    this.customDrawerRenderer = null;
    if (close) {
      this.setDrawerOpen(false);
    } else if (this.isDrawerOpen) {
      this.renderDrawerContent();
    }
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
        this.renderDrawerContent();
        this.drawerEl.classList.add('is-open');
      }
      if (this.isMobileViewport()) {
        if (drawerBackdrop) {
          drawerBackdrop.style.removeProperty('background-color');
          drawerBackdrop.style.removeProperty('opacity');
          drawerBackdrop.style.removeProperty('transition');
          drawerBackdrop.classList.add('is-open');
        }
        document.body.classList.add('dropdown-open');
      }
      if (this.toggleBtn) {
        this.toggleBtn.classList.add('is-active');
      }
      return;
    }

    this.isDrawerOpen = false;
    if (this.toggleBtn) {
      this.toggleBtn.classList.remove('is-active');
    }

    if (!this.drawerEl) return;

    const finalizeDrawerClose = () => {
      this.drawerCloseTimer = null;
      this.isDrawerClosing = false;
      this.customDrawerRenderer = null;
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
      if (document.querySelectorAll('.component-menu-backdrop.is-open, .dropdown-backdrop.is-open, .drawer-backdrop.is-open, .modal-backdrop.is-open').length === 0) {
        document.body.classList.remove('dropdown-open');
      }
    };

    if (this.isMobileViewport() && (this.drawerEl.classList.contains('is-open') || drawerBackdrop?.classList.contains('is-open'))) {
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

  private renderDrawerNavButton(params: { href: string; icon: string; isActive: boolean; name: string; ref: string }): string {
    return `
      <button type="button" class="component-menu__item menu-item${params.isActive ? ' is-active' : ''}" data-ref="${params.ref}" data-route="${params.href}">
        <div class="component-menu__item-icon tool-item__mini-icon">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#${params.icon}"></use></svg>
        </div>
        <span class="component-menu__item-text menu-item__text">${params.name}</span>
      </button>
    `;
  }

  private renderDrawerContent(): void {
    if (!this.drawerBodyEl) return;

    if (this.customDrawerRenderer) {
      this.drawerBodyEl.innerHTML = '';
      if (this.drawerFooterEl) {
        this.drawerFooterEl.innerHTML = '';
        this.drawerFooterEl.classList.add('is-hidden');
      }
      this.customDrawerRenderer(this.drawerBodyEl, this.drawerFooterEl);
      if (this.drawerEl) {
        renderIcons(this.drawerEl);
      }
      return;
    }

    if (this.currentDrawerMode === 'settings') {
      if (currentUser) {
        let bodyHtml = `<div class="component-drawer__group" data-ref="drawer-settings-group">`;
        bodyHtml += `<div class="component-drawer__title">${t('drawer.general_settings')}</div>`;

        const settingsPages = [
          { href: '/settings/account', icon: 'person', name: t('drawer.account') },
          { href: '/settings/security', icon: 'lock', name: t('drawer.security') },
          { href: '/settings/accessibility', icon: 'tune', name: t('drawer.accessibility') },
        ];

        for (const p of settingsPages) {
          bodyHtml += this.renderDrawerNavButton({
            href: p.href,
            icon: p.icon,
            isActive: this.currentPath === p.href,
            name: p.name,
            ref: `btn-nav-${p.icon}`,
          });
        }
        bodyHtml += `</div>`;
        this.drawerBodyEl.innerHTML = bodyHtml;

        if (this.drawerFooterEl) {
          let footerHtml = `<div class="component-drawer__group" data-ref="drawer-settings-footer-group">`;
          const footerPages = [
            { href: '/settings/billing', icon: 'credit_card', name: t('drawer.billing') },
            { href: '/settings/purchases', icon: 'receipt_long', name: t('drawer.purchases') },
          ];

          for (const fp of footerPages) {
            footerHtml += this.renderDrawerNavButton({
              href: fp.href,
              icon: fp.icon,
              isActive: this.currentPath === fp.href,
              name: fp.name,
              ref: `btn-nav-${fp.icon}`,
            });
          }
          footerHtml += `</div>`;
          this.drawerFooterEl.innerHTML = footerHtml;
          this.drawerFooterEl.classList.remove('is-hidden');
        }
      } else {
        let bodyHtml = `<div class="component-drawer__group" data-ref="drawer-settings-guest-group">`;
        bodyHtml += `<div class="component-drawer__title">${t('drawer.guest')}</div>`;
        bodyHtml += this.renderDrawerNavButton({
          href: '/settings/guest',
          icon: 'tune',
          isActive: true,
          name: t('drawer.settings'),
          ref: 'btn-nav-guest',
        });
        bodyHtml += this.renderDrawerNavButton({
          href: '/login',
          icon: 'login',
          isActive: false,
          name: t('drawer.login'),
          ref: 'btn-nav-guest-login',
        });
        bodyHtml += `</div>`;
        this.drawerBodyEl.innerHTML = bodyHtml;

        if (this.drawerFooterEl) {
          this.drawerFooterEl.innerHTML = '';
          this.drawerFooterEl.classList.add('is-hidden');
        }
      }
    } else if (this.currentDrawerMode === 'help' || this.currentPath.startsWith('/help')) {
      if (this.drawerFooterEl) {
        this.drawerFooterEl.innerHTML = '';
        this.drawerFooterEl.classList.add('is-hidden');
      }

      const helpPages = [
        { href: '/help/terms', icon: 'gavel', name: t('drawer.terms') },
        { href: '/help/privacy', icon: 'lock', name: t('drawer.privacy') },
        { href: '/help/cookies', icon: 'cookie', name: t('drawer.cookies') },
        { href: '/help/security', icon: 'shield', name: t('drawer.security_policy') },
      ];

      let html = `<div class="component-drawer__group" data-ref="drawer-help-group">`;
      html += `<div class="component-drawer__title">${t('drawer.legal_policies')}</div>`;

      for (const p of helpPages) {
        const isActive = this.currentPath === p.href || (p.href === '/help/terms' && this.currentPath === '/help');
        html += this.renderDrawerNavButton({
          href: p.href,
          icon: p.icon,
          isActive,
          name: p.name,
          ref: `btn-nav-${p.icon}`,
        });
      }
      html += `</div>`;
      this.drawerBodyEl.innerHTML = html;
    } else {
      if (this.drawerFooterEl) {
        this.drawerFooterEl.innerHTML = '';
        this.drawerFooterEl.classList.add('is-hidden');
      }

      let html = `<div class="component-drawer__group" data-ref="drawer-main-group">`;
      html += `<div class="component-drawer__title">${t('drawer.navigation')}</div>`;
      html += this.renderDrawerNavButton({
        href: '/',
        icon: 'home',
        isActive: this.currentPath === '/',
        name: t('drawer.home'),
        ref: 'btn-nav-home',
      });
      html += `</div>`;
      this.drawerBodyEl.innerHTML = html;
    }

    if (this.drawerEl) {
      renderIcons(this.drawerEl);
      this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-route]').forEach((btn) => {
        btn.addEventListener('click', (e: MouseEvent) => {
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

  private updateSeoMeta(targetRoute: RouteConfig): void {
    const activeLang = i18n.getLanguage();
    const localizedTitle = t(targetRoute.titleKey);
    document.title = `${localizedTitle} - ${t('seo.title_suffix')}`;
    document.documentElement.lang = activeLang;

    if (typeof window === 'undefined') return;

    const localizedPath = i18n.localizePath(targetRoute.path, activeLang);
    const canonicalUrl = `${window.location.origin}${localizedPath}`;

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = canonicalUrl;

    let altEs = document.querySelector<HTMLLinkElement>('link[rel="alternate"][hreflang="es"]');
    if (!altEs) {
      altEs = document.createElement('link');
      altEs.rel = 'alternate';
      altEs.hreflang = 'es';
      document.head.appendChild(altEs);
    }
    altEs.href = `${window.location.origin}${i18n.localizePath(targetRoute.path, 'es')}`;

    if (activeLang !== 'es') {
      let altLang = document.querySelector<HTMLLinkElement>(`link[rel="alternate"][hreflang="${activeLang}"]`);
      if (!altLang) {
        altLang = document.createElement('link');
        altLang.rel = 'alternate';
        altLang.hreflang = activeLang;
        document.head.appendChild(altLang);
      }
      altLang.href = canonicalUrl;
    }

    let altDefault = document.querySelector<HTMLLinkElement>('link[rel="alternate"][hreflang="x-default"]');
    if (!altDefault) {
      altDefault = document.createElement('link');
      altDefault.rel = 'alternate';
      altDefault.hreflang = 'x-default';
      document.head.appendChild(altDefault);
    }
    altDefault.href = `${window.location.origin}${i18n.localizePath(targetRoute.path, 'es')}`;

    let metaRobots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (metaRobots) {
      metaRobots.content = targetRoute.isNotFound ? 'noindex, nofollow' : 'index, follow';
    }

    const desc = this.getLocalizedDescription(targetRoute);
    let metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (metaDesc) {
      metaDesc.content = desc;
    }
    let ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
    if (ogTitle) {
      ogTitle.content = `${localizedTitle} - ${t('seo.title_suffix')}`;
    }
    let ogDesc = document.querySelector<HTMLMetaElement>('meta[property="og:description"]');
    if (ogDesc) {
      ogDesc.content = desc;
    }
    let ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (ogUrl) {
      ogUrl.content = canonicalUrl;
    }
  }

  private getLocalizedDescription(targetRoute: RouteConfig): string {
    if (targetRoute.isNotFound) {
      return t('seo.not_found_description');
    }
    switch (targetRoute.path) {
      case '/': return t('seo.home_description');
      case '/pricing': return t('seo.pricing_description');
      case '/login': return t('seo.login_description');
      case '/register': return t('seo.register_description');
      case '/settings/account': return t('seo.account_description');
      case '/settings/security': return t('seo.security_description');
      case '/settings/accessibility': return t('seo.accessibility_description');
      case '/settings/billing': return t('seo.billing_description');
      case '/settings/purchases': return t('seo.purchases_description');
      default: return t('seo.home_description');
    }
  }
}

const layoutNav = new LayoutNavController();

export {
  LayoutNavController,
  layoutNav,
};

export type {
  RouteConfig,
};
