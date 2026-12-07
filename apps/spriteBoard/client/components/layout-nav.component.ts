import type {
  CanvasDrawerHandlers,
  CanvasDrawerState,
  CanvasListResponse,
  CanvasPlacementPublic,
  CanvasSummary,
  CanvasType,
  PlaceDrawerHandlers,
  PlaceDrawerState,
  SecretPixelDrawerHandlers,
  SecretPixelDrawerState,
} from '../types/canvas.types.js';
import { createHomeView } from '../views/home.view.js';
import { currentUser, fetchCurrentUser, getCachedApi, getCachedPreferences, onAuthChange } from '../services/api.service.js';
import { escapeHtml, runViewCleanups, setupDropdown, setupSheetDragToDismiss, type DropdownController } from '../utils/dom.util.js';
import { finishNavigationProgress, startNavigationProgress } from '../services/navigation-progress.service.js';
import { formatUnitUsdFromCents, formatUsdFromCents } from '../utils/canvas-pricing.util.js';
import { getCountryDisplayName, getCountryOptions, normalizeCountryCode } from '../utils/countries.util.js';
import type { HelpSection } from '../views/help.view.js';
import { i18n, t } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';
import { setToastPreferences } from '../services/toast.service.js';
import { setupUserMenu } from './layout-user-menu.component.js';
import { themeService } from '../services/theme.service.js';

declare global {
  interface Window {
    __APP_ADSENSE__?: {
      canvasDrawerSlot?: string;
      clientId?: string;
      enabled?: boolean;
      h5GamesEnabled?: boolean;
      rewardedAdUnit?: string;
    } | null;
    __INITIAL_CANVAS_META__?: {
      canvas?: CanvasSummary;
      lang?: string;
      onDemandPlacements?: boolean;
      placements?: CanvasPlacementPublic[];
      placementsCount?: number;
      uuid?: string;
    } | null;
    __INITIAL_NOT_FOUND__?: boolean;
    adBreak?: (config: Record<string, unknown>) => void;
    adsbygoogle?: unknown[];
    googletag?: any;
  }
}

interface RouteConfig {
  canvasUuid?: string;
  isNotFound?: boolean;
  path: string;
  railId: 'help' | 'home' | 'login' | 'publications' | 'settings';
  titleKey: string;
}

const VALID_CANVAS_ROUTE_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROUTES: Record<string, RouteConfig> = {
  '/': { path: '/', railId: 'home', titleKey: 'seo.home_title' },
  '/account': { path: '/account', railId: 'login', titleKey: 'seo.account_title' },
  '/checkout': { path: '/checkout', railId: 'home', titleKey: 'checkout.title' },
  '/forgot-password': { path: '/forgot-password', railId: 'login', titleKey: 'seo.forgot_password_title' },
  '/help': { path: '/help', railId: 'help', titleKey: 'seo.terms_title' },
  '/help/cookies': { path: '/help/cookies', railId: 'help', titleKey: 'seo.cookies_title' },
  '/help/faq': { path: '/help/faq', railId: 'help', titleKey: 'seo.faq_title' },
  '/help/privacy': { path: '/help/privacy', railId: 'help', titleKey: 'seo.privacy_title' },
  '/help/refunds': { path: '/help/refunds', railId: 'help', titleKey: 'seo.refunds_title' },
  '/help/security': { path: '/help/security', railId: 'help', titleKey: 'seo.security_policy_title' },
  '/help/terms': { path: '/help/terms', railId: 'help', titleKey: 'seo.terms_title' },
  '/login': { path: '/login', railId: 'login', titleKey: 'seo.login_title' },
  '/pricing': { path: '/pricing', railId: 'home', titleKey: 'seo.pricing_title' },
  '/publications': { path: '/publications', railId: 'publications', titleKey: 'seo.publications_title' },
  '/register': { path: '/register', railId: 'login', titleKey: 'seo.register_title' },
  '/reset-password': { path: '/reset-password', railId: 'login', titleKey: 'seo.reset_password_title' },
  '/settings': { path: '/settings/account', railId: 'login', titleKey: 'seo.account_title' },
  '/settings/accessibility': { path: '/settings/accessibility', railId: 'login', titleKey: 'seo.accessibility_title' },
  '/settings/account': { path: '/settings/account', railId: 'login', titleKey: 'seo.account_title' },
  '/settings/billing': { path: '/settings/billing', railId: 'login', titleKey: 'seo.billing_title' },
  '/settings/guest': { path: '/settings/guest', railId: 'settings', titleKey: 'seo.settings_title' },
  '/settings/purchases': { path: '/settings/purchases', railId: 'login', titleKey: 'seo.purchases_title' },
  '/settings/security': { path: '/settings/security', railId: 'login', titleKey: 'seo.security_title' },
  '/support': { path: '/support', railId: 'home', titleKey: 'seo.support_title' },
};

class LayoutNavController {
  private activeAuthViewEl: HTMLElement | null = null;
  private appLayoutEl: HTMLElement | null = null;
  private canvasDrawerHandlers: CanvasDrawerHandlers | null = null;
  private readonly canvasDrawerRenderers: Record<CanvasType, (panelEl: HTMLElement) => void> = {
    logo: (panelEl) => this.syncLogoDrawerPanel(panelEl),
    place: (panelEl) => this.syncPlaceDrawerPanel(panelEl),
    secret: (panelEl) => this.syncSecretDrawerPanel(panelEl),
  };
  private canvasDrawerState: CanvasDrawerState | null = null;
  private canvasMode: CanvasType | null = null;
  private collapseBtn: HTMLElement | null = null;
  private currentDrawerMode: 'canvas' | 'general' | 'help' | 'settings' = 'general';
  private currentPath: string = '';
  private drawerBodyEl: HTMLElement | null = null;
  private drawerCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private drawerEl: HTMLElement | null = null;
  private drawerFooterEl: HTMLElement | null = null;
  private generalDrawerCanvases: CanvasSummary[] | null = null;
  private generalDrawerCanvasesError = false;
  private generalDrawerCanvasesLang = '';
  private generalDrawerCanvasesLoading = false;
  private isCanvasClosed = false;
  private isDrawerClosing = false;
  private isDrawerOpen = false;
  private isSyncingRouteLanguage = false;
  private loadingPath: string = '';
  private mainWrapper: HTMLElement | null = null;
  private navigationSeq = 0;
  private placeDrawerHandlers: PlaceDrawerHandlers | null = null;
  private placeDrawerState: PlaceDrawerState | null = null;
  private secretCountryDropdown: DropdownController | null = null;
  private secretDrawerHandlers: SecretPixelDrawerHandlers | null = null;
  private secretDrawerState: SecretPixelDrawerState | null = null;
  private sidebarEl: HTMLElement | null = null;
  private toggleBtn: HTMLElement | null = null;
  private viewContainerEl: HTMLElement | null = null;

  public async init(): Promise<void> {
    await i18n.init();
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

    i18n.translateDocument(this.appLayoutEl || document.body);
    setupUserMenu((path, addToHistory, forceReload) => this.navigate(path, addToHistory, forceReload));
    this.bindEvents();

    onAuthChange((user) => {
      if (user) {
        const cachedPrefs = getCachedPreferences();
        if (cachedPrefs) {
          this.applyUserPreferences(cachedPrefs);
        }
      }
      this.syncCanvasDrawerPanel();
    });

    const initialPrefs = getCachedPreferences();
    if (currentUser && initialPrefs) {
      this.applyUserPreferences(initialPrefs);
    }

    if (typeof window !== 'undefined' && window.__INITIAL_SESSION__ !== undefined) {
      await this.navigate(window.location.pathname + window.location.search, false);
      if (currentUser) {
        setTimeout(() => {
          void fetchCurrentUser()
            .then((meRes) => {
              if (currentUser && meRes.preferences) {
                this.applyUserPreferences(meRes.preferences);
              }
            })
            .catch(() => {});
        }, 1500);
      }
    } else {
      try {
        const meRes = await fetchCurrentUser();
        if (currentUser && meRes.preferences) {
          this.applyUserPreferences(meRes.preferences);
        }
      } catch {}

      await this.navigate(window.location.pathname + window.location.search, false);
    }

    i18n.onLanguageChange(() => {
      this.generalDrawerCanvases = null;
      this.generalDrawerCanvasesLang = '';
      this.generalDrawerCanvasesError = false;
      this.renderDrawerContent();
      const currentRoute = this.resolveRoute(this.currentPath);
      this.updateSeoMeta(currentRoute);
      i18n.translateDocument(this.appLayoutEl || document.body);
      if (!this.isSyncingRouteLanguage && this.currentPath && typeof window !== 'undefined') {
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
    if (prefs.language && !i18n.getLangFromPath(typeof window !== 'undefined' ? window.location.pathname : '')) {
      void i18n.setLanguage(prefs.language, false);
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
    const canvasMatch = clean.match(/^\/c\/([^/]+)$/);
    if (canvasMatch) {
      const candidateUuid = decodeURIComponent(canvasMatch[1]);
      if (VALID_CANVAS_ROUTE_UUID_REGEX.test(candidateUuid)) {
        return {
          canvasUuid: candidateUuid,
          path: clean,
          railId: 'home',
          titleKey: 'seo.canvas_title',
        };
      }
      return {
        isNotFound: true,
        path: clean,
        railId: 'home',
        titleKey: 'seo.not_found_title',
      };
    }
    return ROUTES[clean] || {
      isNotFound: true,
      path: clean,
      railId: 'home',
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
    const railPublications = document.querySelector<HTMLElement>('[data-ref="rail-item-publications"]');
    const railHelp = document.querySelector<HTMLElement>('[data-ref="rail-item-help"]');
    const railSettings = document.querySelector<HTMLElement>('[data-ref="rail-item-settings"]');
    const railLogin = document.querySelector<HTMLElement>('[data-ref="rail-item-login"]');

    railHome?.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      this.currentDrawerMode = 'general';
      this.setDrawerOpen(false);
      void this.navigate('/');
    });

    railPublications?.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      this.currentDrawerMode = 'general';
      this.setDrawerOpen(false);
      void this.navigate('/publications');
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
      this.isSyncingRouteLanguage = true;
      try {
        await i18n.setLanguage(urlLang, false);
      } finally {
        this.isSyncingRouteLanguage = false;
      }
    }

    let cleanPath = (strippedPath || '/').replace(/\/+$/, '') || '/';
    if (cleanPath === '/account') {
      cleanPath = '/settings/account';
    }
    if (cleanPath === '/settings') {
      cleanPath = currentUser ? '/settings/account' : '/settings/guest';
    }

    if (cleanPath.startsWith('/settings/') && cleanPath !== '/settings/guest' && !currentUser) {
      cleanPath = '/login';
    }

    if (cleanPath === '/checkout' && !currentUser) {
      cleanPath = '/login';
    }

    if (cleanPath === '/designs') {
      cleanPath = '/publications';
    }

    if (cleanPath === '/publications' && !currentUser) {
      cleanPath = '/login';
    }

    const initialNotFound = typeof window !== 'undefined' && Boolean(window.__INITIAL_NOT_FOUND__);
    if (typeof window !== 'undefined' && window.__INITIAL_NOT_FOUND__) {
      window.__INITIAL_NOT_FOUND__ = false;
    }

    const baseRoute = this.resolveRoute(cleanPath);
    const targetRoute: RouteConfig = initialNotFound ? { ...baseRoute, isNotFound: true } : baseRoute;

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
      this.currentPath = targetRoute.path;

      if (this.currentPath.startsWith('/c/') && !targetRoute.isNotFound) {
        this.currentDrawerMode = 'canvas';
        this.canvasDrawerState = null;
        this.secretDrawerState = null;
        this.placeDrawerState = null;
        const preloadedCanvas = typeof window !== 'undefined' ? window.__INITIAL_CANVAS_META__?.canvas : null;
        const preloadedUuid = typeof window !== 'undefined' ? window.__INITIAL_CANVAS_META__?.uuid : undefined;
        if (preloadedCanvas && preloadedUuid === targetRoute.canvasUuid && preloadedCanvas.canvas_type) {
          this.canvasMode = preloadedCanvas.canvas_type;
          this.isCanvasClosed = Boolean(preloadedCanvas.is_closed);
        } else {
          this.canvasMode = null;
          this.isCanvasClosed = false;
        }
      } else if (this.currentPath.startsWith('/help')) {
        this.canvasDrawerHandlers = null;
        this.canvasDrawerState = null;
        this.secretDrawerHandlers = null;
        this.secretDrawerState = null;
        this.placeDrawerHandlers = null;
        this.placeDrawerState = null;
        this.canvasMode = null;
        this.isCanvasClosed = false;
        this.currentDrawerMode = 'help';
      } else if (this.currentPath.startsWith('/settings')) {
        this.canvasDrawerHandlers = null;
        this.canvasDrawerState = null;
        this.secretDrawerHandlers = null;
        this.secretDrawerState = null;
        this.placeDrawerHandlers = null;
        this.placeDrawerState = null;
        this.canvasMode = null;
        this.isCanvasClosed = false;
        this.currentDrawerMode = 'settings';
      } else {
        this.canvasDrawerHandlers = null;
        this.canvasDrawerState = null;
        this.secretDrawerHandlers = null;
        this.secretDrawerState = null;
        this.placeDrawerHandlers = null;
        this.placeDrawerState = null;
        this.canvasMode = null;
        this.isCanvasClosed = false;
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
          const { createLoginView } = await import('../views/auth.view.js');
          authView = await createLoginView((p) => this.navigate(p));
        } else if (targetRoute.path === '/register') {
          const { createRegisterView } = await import('../views/auth.view.js');
          authView = await createRegisterView((p) => this.navigate(p));
        } else if (targetRoute.path === '/forgot-password') {
          const { createForgotPasswordView } = await import('../views/auth.view.js');
          authView = await createForgotPasswordView((p) => this.navigate(p));
        } else if (targetRoute.path === '/reset-password') {
          const { createResetPasswordView } = await import('../views/auth.view.js');
          authView = await createResetPasswordView((p) => this.navigate(p));
        }

        if (navId !== this.navigationSeq) {
          if (authView) {
            runViewCleanups(authView);
          }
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
            const { createNotFoundView } = await import('../views/not-found.view.js');
            nextView = await createNotFoundView((p) => this.navigate(p));
          } else if (targetRoute.path === '/') {
            nextView = await createHomeView((p) => this.navigate(p));
          } else if (targetRoute.path === '/publications') {
            const { createPublicationsView } = await import('../views/publications.view.js');
            nextView = await createPublicationsView((p) => this.navigate(p));
          } else if (targetRoute.canvasUuid) {
            const { createCanvasView } = await import('../views/canvas.view.js');
            nextView = await createCanvasView(targetRoute.canvasUuid, (p) => this.navigate(p));
          } else if (targetRoute.path.startsWith('/settings')) {
            if (targetRoute.path === '/settings/account') {
              const { createSettingsAccountView } = await import('../views/settings.view.js');
              nextView = await createSettingsAccountView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/security') {
              const { createSettingsSecurityView } = await import('../views/settings.view.js');
              nextView = await createSettingsSecurityView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/accessibility') {
              const { createSettingsAccessibilityView } = await import('../views/settings.view.js');
              nextView = await createSettingsAccessibilityView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/billing') {
              const { createSettingsBillingView } = await import('../views/settings.view.js');
              nextView = await createSettingsBillingView((p, h, f) => this.navigate(p, h, f));
            } else if (targetRoute.path === '/settings/purchases') {
              const { createSettingsPurchasesView } = await import('../views/settings.view.js');
              nextView = await createSettingsPurchasesView((p) => this.navigate(p));
            } else if (targetRoute.path === '/settings/guest') {
              const { createSettingsGuestView } = await import('../views/settings.view.js');
              nextView = await createSettingsGuestView((p) => this.navigate(p));
            }
          } else if (targetRoute.path === '/pricing') {
            const { createPricingView } = await import('../views/pricing.view.js');
            nextView = await createPricingView((p) => this.navigate(p));
          } else if (targetRoute.path === '/checkout') {
            const { createCheckoutView } = await import('../views/checkout.view.js');
            nextView = await createCheckoutView((p) => this.navigate(p));
          } else if (targetRoute.path === '/support') {
            const { createSupportView } = await import('../views/support.view.js');
            nextView = await createSupportView((p) => this.navigate(p));
          } else if (targetRoute.path.startsWith('/help')) {
            let section: HelpSection = 'terms';
            if (targetRoute.path === '/help/faq') {
              section = 'faq';
            } else if (targetRoute.path === '/help/privacy') {
              section = 'privacy';
            } else if (targetRoute.path === '/help/cookies') {
              section = 'cookies';
            } else if (targetRoute.path === '/help/security') {
              section = 'security';
            } else if (targetRoute.path === '/help/refunds') {
              section = 'refunds';
            }
            const { createHelpView } = await import('../views/help.view.js');
            nextView = await createHelpView(section, (p) => this.navigate(p));
          }

          if (navId !== this.navigationSeq) {
            if (nextView) {
              runViewCleanups(nextView);
            }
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

  private updateRailActiveState(activeId: 'help' | 'home' | 'login' | 'publications' | 'settings'): void {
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

  public setCanvasDrawerHandlers(handlers: CanvasDrawerHandlers | null): void {
    this.canvasDrawerHandlers = handlers;
  }

  public setSecretDrawerHandlers(handlers: SecretPixelDrawerHandlers | null): void {
    this.secretDrawerHandlers = handlers;
  }

  public setPlaceDrawerHandlers(handlers: PlaceDrawerHandlers | null): void {
    this.placeDrawerHandlers = handlers;
  }

  public setCanvasMode(mode: CanvasType | null): void {
    this.canvasMode = mode;
    if (!this.drawerBodyEl || this.currentDrawerMode !== 'canvas') return;
    this.syncCanvasDrawerPanel();
  }

  public setCanvasClosed(closed: boolean): void {
    this.isCanvasClosed = closed;
    if (!this.drawerBodyEl || this.currentDrawerMode !== 'canvas') return;
    this.syncCanvasDrawerPanel();
  }

  private renderCanvasDrawerSupportAction(): void {
    if (!this.drawerFooterEl) {
      return;
    }
    this.drawerFooterEl.classList.remove('is-hidden');
    this.drawerFooterEl.innerHTML = `
      <button type="button" class="component-drawer__support-btn" data-ref="btn-drawer-support">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#favorite"></use></svg>
        <span>${escapeHtml(t('drawer.support_spriteboard'))}</span>
      </button>
    `;
    renderIcons(this.drawerFooterEl);
    const supportBtn = this.drawerFooterEl.querySelector<HTMLButtonElement>('[data-ref="btn-drawer-support"]');
    supportBtn?.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      if (window.innerWidth <= 768) {
        this.setDrawerOpen(false);
      }
      const match = /^\/c\/([^/?#]+)/i.exec(this.currentPath || '');
      const target = match ? `/support?from=${encodeURIComponent(match[1])}` : '/support';
      void this.navigate(target);
    });
  }

  public updateCanvasDrawerState(state: CanvasDrawerState | null): void {
    this.canvasDrawerState = state;
    this.syncCanvasDrawerPanel();
  }

  public updateSecretDrawerState(state: SecretPixelDrawerState | null): void {
    this.secretDrawerState = state;
    this.syncCanvasDrawerPanel();
  }

  public updatePlaceDrawerState(state: PlaceDrawerState | null): void {
    this.placeDrawerState = state;
    this.syncCanvasDrawerPanel();
  }

  private renderCanvasGuestAuthPanel(panelEl: HTMLElement, hintKey: string): void {
    const activeLang = i18n.getLanguage();
    const existingHint = panelEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-guest-auth-hint"]');
    if (
      existingHint?.getAttribute('data-auth-hint-key') === hintKey &&
      existingHint?.getAttribute('data-auth-lang') === activeLang
    ) {
      return;
    }

    panelEl.innerHTML = `
      <p class="component-drawer__hint" data-ref="drawer-canvas-guest-auth-hint" data-auth-hint-key="${escapeHtml(hintKey)}" data-auth-lang="${escapeHtml(activeLang)}">${escapeHtml(t(hintKey))}</p>
      <div class="component-drawer__fields" data-ref="drawer-canvas-guest-auth-actions">
        <button type="button" class="component-button component-button--h44 component-button--black component-button--w-full" data-ref="drawer-canvas-google-btn">
          <svg class="component-icon component-icon--colored" width="18" height="18" aria-hidden="true"><use href="/icons.svg#google_colored"></use></svg>
          <span class="component-button__text">${escapeHtml(t('auth.continue_google'))}</span>
        </button>
        <button type="button" class="component-button component-button--h44 component-button--secondary component-button--w-full" data-ref="drawer-canvas-login-btn">
          <svg class="component-icon" width="18" height="18" aria-hidden="true"><use href="/icons.svg#login"></use></svg>
          <span class="component-button__text">${escapeHtml(t('nav.login'))}</span>
        </button>
      </div>
    `;
    renderIcons(panelEl);

    const googleBtn = panelEl.querySelector<HTMLButtonElement>('[data-ref="drawer-canvas-google-btn"]');
    googleBtn?.addEventListener('click', () => {
      window.location.href = '/api/auth/google';
    });

    const loginBtn = panelEl.querySelector<HTMLButtonElement>('[data-ref="drawer-canvas-login-btn"]');
    loginBtn?.addEventListener('click', () => {
      if (window.innerWidth <= 768) {
        this.setDrawerOpen(false);
      }
      void this.navigate('/login');
    });
  }

  private syncPlaceDrawerPanel(panelEl: HTMLElement): void {
    const state = this.placeDrawerState;
    if (this.isCanvasClosed) {
      panelEl.innerHTML = `<p class="component-drawer__hint" data-ref="drawer-canvas-closed-notice">${escapeHtml(t('canvas.closed_drawer_notice'))}</p>`;
      return;
    }

    if (!currentUser || (state && !state.isAuthenticated)) {
      this.renderCanvasGuestAuthPanel(panelEl, 'canvas.place_auth_required');
      return;
    }

    if (!state) {
      panelEl.innerHTML = `<p class="component-drawer__hint" data-ref="drawer-place-hint">${escapeHtml(t('canvas.place_drawer_hint'))}</p>`;
      return;
    }

    const paletteKey = state.palette.join(',');
    const existingGrid = panelEl.querySelector<HTMLElement>('[data-ref="place-palette-grid"]');
    if (!existingGrid || existingGrid.getAttribute('data-palette-key') !== paletteKey) {
      const swatchesHtml = state.palette
        .map((color, idx) => `
          <button
            type="button"
            class="component-palette-swatch"
            data-ref="place-swatch-${idx}"
            data-color-index="${idx}"
            data-color-hex="${escapeHtml(color)}"
            data-tooltip="${escapeHtml(color)}"
            aria-label="${escapeHtml(color)}"
          ></button>
        `)
        .join('');

      panelEl.innerHTML = `
        <p class="component-drawer__hint" data-ref="drawer-place-hint">${escapeHtml(t('canvas.place_drawer_hint'))}</p>
        <div class="component-drawer__fields" data-ref="drawer-place-palette-box">
          <div class="component-drawer__field-head">
            <span class="component-drawer__field-label">${escapeHtml(t('canvas.place_palette_label', { count: state.palette.length }))}</span>
          </div>
          <div class="component-palette-grid" data-ref="place-palette-grid" data-palette-key="${escapeHtml(paletteKey)}">
            ${swatchesHtml}
          </div>
        </div>
      `;

      panelEl.querySelectorAll<HTMLButtonElement>('.component-palette-swatch').forEach((btn) => {
        const hex = btn.getAttribute('data-color-hex') || '';
        if (hex) {
          btn.style.backgroundColor = hex;
        }
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-color-index'));
          if (Number.isInteger(idx) && hex) {
            this.placeDrawerHandlers?.onSelectColor(idx, hex);
          }
        });
      });
    }

    panelEl.querySelectorAll<HTMLButtonElement>('.component-palette-swatch').forEach((btn) => {
      const idx = Number(btn.getAttribute('data-color-index'));
      btn.classList.toggle('is-selected', idx === state.selectedColorIndex);
    });
  }

  private syncSecretDrawerPanel(panelEl: HTMLElement): void {
    const state = this.secretDrawerState;
    if (this.isCanvasClosed) {
      if (this.secretCountryDropdown) {
        this.secretCountryDropdown.destroy();
        this.secretCountryDropdown = null;
      }
      panelEl.innerHTML = `<p class="component-drawer__hint" data-ref="drawer-canvas-closed-notice">${escapeHtml(t('canvas.closed_drawer_notice'))}</p>`;
      return;
    }

    if (!currentUser || (state && !state.isAuthenticated)) {
      if (this.secretCountryDropdown) {
        this.secretCountryDropdown.destroy();
        this.secretCountryDropdown = null;
      }
      this.renderCanvasGuestAuthPanel(panelEl, 'canvas.secret_auth_required');
      return;
    }

    if (!state) {
      if (this.secretCountryDropdown) {
        this.secretCountryDropdown.destroy();
        this.secretCountryDropdown = null;
      }
      panelEl.innerHTML = `<p class="component-drawer__hint" data-ref="drawer-secret-hint">${escapeHtml(t('canvas.secret_pick_hint'))}</p>`;
      return;
    }

    const maxLen = Math.max(1, state.maxMessageLength || 500);

    let warningText = '';
    if (state.isOccupied) {
      warningText = t('canvas.secret_pixel_occupied');
    } else if (state.message.trim().length > maxLen) {
      warningText = t('canvas.secret_message_too_long', { max: maxLen.toLocaleString() });
    }

    const hasSecretForm = Boolean(panelEl.querySelector('[data-ref="drawer-secret-meta-list"]'));
    if (!hasSecretForm) {
      if (this.secretCountryDropdown) {
        this.secretCountryDropdown.destroy();
        this.secretCountryDropdown = null;
      }

      const activeCountryCode = normalizeCountryCode(state.countryCode);
      const activeCountryLabel = getCountryDisplayName(activeCountryCode, i18n.getLanguage());

      panelEl.innerHTML = `
        <div class="component-drawer__meta-list" data-ref="drawer-secret-meta-list">
          <div class="component-drawer__meta-row">
            <span class="component-drawer__meta-label">${escapeHtml(t('canvas.position_label'))}</span>
            <span class="component-drawer__meta-value" data-ref="drawer-secret-pos-val"></span>
          </div>
          <div class="component-drawer__meta-row">
            <span class="component-drawer__meta-label">${escapeHtml(t('canvas.price_label'))}</span>
            <span class="component-drawer__meta-value" data-ref="drawer-secret-price-val"></span>
          </div>
        </div>
        <div class="component-drawer__fields" data-ref="drawer-secret-fields">
          <label class="component-drawer__field">
            <span class="component-drawer__field-head">
              <span class="component-drawer__field-label">${escapeHtml(t('canvas.secret_message_label'))}</span>
              <span class="component-drawer__char-count" data-ref="secret-message-count">0 / ${escapeHtml(maxLen.toLocaleString())}</span>
            </span>
            <textarea class="component-drawer__textarea" data-ref="input-secret-message" maxlength="${maxLen}" placeholder="${escapeHtml(t('canvas.secret_message_placeholder'))}"></textarea>
            <p class="component-drawer__hint is-hidden" data-ref="secret-pro-limit-hint"></p>
          </label>
          <label class="component-checkbox-row">
            <input type="checkbox" class="component-checkbox" data-ref="input-secret-anonymous" />
            <div class="component-checkbox-row__content">
              <span class="component-checkbox-row__title">${escapeHtml(t('canvas.secret_publish_anonymous'))}</span>
              <span class="component-checkbox-row__desc">${escapeHtml(t('canvas.secret_publish_anonymous_desc'))}</span>
            </div>
          </label>
          <label class="component-drawer__field" data-ref="secret-author-field">
            <span class="component-drawer__field-label">${escapeHtml(t('canvas.secret_author_label'))}</span>
            <input type="text" class="component-drawer__input" data-ref="input-secret-author" maxlength="60" placeholder="${escapeHtml(t('canvas.secret_author_placeholder'))}" />
          </label>
          <div class="component-drawer__field" data-ref="secret-country-field">
            <span class="component-drawer__field-label">${escapeHtml(t('canvas.secret_country_label'))}</span>
            <div class="component-dropdown component-dropdown--full" data-ref="dropdown-wrapper-secret-country">
              <button type="button" class="component-dropdown__trigger" data-ref="btn-trigger-secret-country" aria-label="${escapeHtml(t('canvas.secret_country_label'))}">
                <div class="component-dropdown__trigger-left">
                  <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#language"></use></svg>
                  <span class="component-dropdown__trigger-text" data-ref="secret-country-selected-text">${escapeHtml(activeCountryLabel)}</span>
                </div>
                <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
              </button>
              <div class="component-menu-backdrop" data-ref="dropdown-backdrop-secret-country">
                <div class="component-menu component-menu--dropdown component-menu--dropdown-up component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-secret-country">
                  <div class="component-menu__search" data-ref="search-wrapper-secret-country">
                    <svg class="component-icon component-menu__search-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
                    <input class="component-menu__search-input" data-ref="input-search-secret-country" placeholder="${escapeHtml(t('canvas.secret_country_search'))}" type="text" maxlength="50" autocomplete="off" />
                  </div>
                  <div class="component-menu__list component-menu__list--scrollable" data-ref="list-secret-countries"></div>
                  <div class="component-menu__empty is-hidden" data-ref="empty-secret-countries">${escapeHtml(t('canvas.secret_country_empty'))}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="component-banner component-banner--danger is-hidden" data-ref="drawer-secret-error"></div>
        <p class="component-drawer__hint component-drawer__hint--warn is-hidden" data-ref="drawer-secret-auth-hint">${escapeHtml(t('canvas.login_required_hint'))}</p>
        <div class="component-drawer__actions" data-ref="drawer-secret-actions">
          <button type="button" class="component-button component-button--h34 component-button--black component-button--w-full" data-ref="btn-secret-buy-pixel">
            ${escapeHtml(t('canvas.secret_buy_btn'))}
          </button>
          <button type="button" class="component-button component-button--h34 component-button--w-full" data-ref="btn-secret-clear">
            ${escapeHtml(t('canvas.secret_clear_selection'))}
          </button>
        </div>
      `;

      const messageInput = panelEl.querySelector<HTMLTextAreaElement>('[data-ref="input-secret-message"]');
      const anonInput = panelEl.querySelector<HTMLInputElement>('[data-ref="input-secret-anonymous"]');
      const authorInput = panelEl.querySelector<HTMLInputElement>('[data-ref="input-secret-author"]');
      const countryWrapper = panelEl.querySelector<HTMLElement>('[data-ref="dropdown-wrapper-secret-country"]');
      const countryListEl = panelEl.querySelector<HTMLElement>('[data-ref="list-secret-countries"]');
      const countrySearchEl = panelEl.querySelector<HTMLInputElement>('[data-ref="input-search-secret-country"]');
      const countryEmptyEl = panelEl.querySelector<HTMLElement>('[data-ref="empty-secret-countries"]');
      const countryTextEl = panelEl.querySelector<HTMLElement>('[data-ref="secret-country-selected-text"]');
      const buyBtn = panelEl.querySelector<HTMLButtonElement>('[data-ref="btn-secret-buy-pixel"]');
      const clearBtn = panelEl.querySelector<HTMLButtonElement>('[data-ref="btn-secret-clear"]');

      let currentCountryCode = activeCountryCode;

      const emitChange = () => {
        this.secretDrawerHandlers?.onSecretFormChange({
          authorName: authorInput?.value || '',
          countryCode: currentCountryCode,
          isAnonymous: Boolean(anonInput?.checked),
          message: messageInput?.value || '',
        });
      };

      const renderCountryOptions = (filter = '') => {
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
            const isActive = opt.code === currentCountryCode;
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

      renderCountryOptions();

      countrySearchEl?.addEventListener('input', () => {
        renderCountryOptions(countrySearchEl.value);
      });

      this.secretCountryDropdown = setupDropdown(countryWrapper, {
        onClose: () => {
          if (countrySearchEl) {
            countrySearchEl.value = '';
          }
          renderCountryOptions();
        },
        onOpen: () => {
          currentCountryCode = normalizeCountryCode(this.secretDrawerState?.countryCode);
          renderCountryOptions(countrySearchEl?.value || '');
        },
        onSelect: (val) => {
          const nextCode = normalizeCountryCode(val);
          currentCountryCode = nextCode;
          if (countryTextEl) {
            countryTextEl.textContent = getCountryDisplayName(nextCode, i18n.getLanguage());
          }
          emitChange();
        },
      });

      messageInput?.addEventListener('input', emitChange);
      anonInput?.addEventListener('change', emitChange);
      authorInput?.addEventListener('input', emitChange);

      buyBtn?.addEventListener('click', () => {
        if (window.innerWidth <= 768) {
          this.setDrawerOpen(false);
        }
        this.secretDrawerHandlers?.onBuySecretPixel();
      });

      clearBtn?.addEventListener('click', () => {
        this.secretDrawerHandlers?.onClearSelection();
      });
    }

    const posEl = panelEl.querySelector<HTMLElement>('[data-ref="drawer-secret-pos-val"]');
    const priceEl = panelEl.querySelector<HTMLElement>('[data-ref="drawer-secret-price-val"]');
    const msgInput = panelEl.querySelector<HTMLTextAreaElement>('[data-ref="input-secret-message"]');
    const msgCountEl = panelEl.querySelector<HTMLElement>('[data-ref="secret-message-count"]');
    const proHintEl = panelEl.querySelector<HTMLElement>('[data-ref="secret-pro-limit-hint"]');
    const anonInputEl = panelEl.querySelector<HTMLInputElement>('[data-ref="input-secret-anonymous"]');
    const authorFieldEl = panelEl.querySelector<HTMLElement>('[data-ref="secret-author-field"]');
    const authorInputEl = panelEl.querySelector<HTMLInputElement>('[data-ref="input-secret-author"]');
    const countrySelectedEl = panelEl.querySelector<HTMLElement>('[data-ref="secret-country-selected-text"]');
    const errorEl = panelEl.querySelector<HTMLElement>('[data-ref="drawer-secret-error"]');
    const authHintEl = panelEl.querySelector<HTMLElement>('[data-ref="drawer-secret-auth-hint"]');
    const buyBtnEl = panelEl.querySelector<HTMLButtonElement>('[data-ref="btn-secret-buy-pixel"]');

    if (posEl) {
      posEl.textContent = `(${state.x}, ${state.y})`;
    }
    if (priceEl) {
      priceEl.textContent = `USD ${formatUsdFromCents(state.amountCents)}`;
    }
    if (msgInput) {
      msgInput.maxLength = maxLen;
      if (document.activeElement !== msgInput) {
        msgInput.value = state.message;
      }
    }
    if (msgCountEl) {
      msgCountEl.textContent = `${state.message.length.toLocaleString()} / ${maxLen.toLocaleString()}`;
      msgCountEl.classList.toggle('is-over-limit', state.message.trim().length > maxLen);
    }
    if (proHintEl) {
      if (!state.isPro) {
        proHintEl.textContent = t('canvas.secret_pro_limit_hint', { proMax: (2500).toLocaleString() });
        proHintEl.classList.remove('is-hidden');
      } else {
        proHintEl.textContent = '';
        proHintEl.classList.add('is-hidden');
      }
    }
    if (anonInputEl) {
      anonInputEl.checked = state.isAnonymous;
    }
    if (authorFieldEl) {
      authorFieldEl.classList.toggle('is-hidden', state.isAnonymous);
    }
    if (authorInputEl && document.activeElement !== authorInputEl) {
      authorInputEl.value = state.authorName;
    }
    if (countrySelectedEl) {
      countrySelectedEl.textContent = getCountryDisplayName(state.countryCode, i18n.getLanguage());
    }
    if (errorEl) {
      if (warningText) {
        errorEl.textContent = warningText;
        errorEl.classList.remove('is-hidden');
      } else {
        errorEl.textContent = '';
        errorEl.classList.add('is-hidden');
      }
    }
    if (authHintEl) {
      authHintEl.classList.toggle('is-hidden', state.isAuthenticated);
    }
    if (buyBtnEl) {
      if (!state.isAuthenticated) {
        buyBtnEl.textContent = t('canvas.secret_login_to_unlock');
        buyBtnEl.disabled = false;
      } else {
        buyBtnEl.textContent = t('canvas.secret_buy_btn');
        buyBtnEl.disabled = !state.canBuy;
      }
    }
  }

  private syncCanvasDrawerPanel(): void {
    if (!this.drawerBodyEl || this.currentDrawerMode !== 'canvas') return;
    const panelEl = this.drawerBodyEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-placement-panel"]');
    if (!panelEl) return;

    if (!this.canvasMode) {
      if (this.secretCountryDropdown) {
        this.secretCountryDropdown.destroy();
        this.secretCountryDropdown = null;
      }
      panelEl.innerHTML = '';
      panelEl.removeAttribute('data-canvas-mode');
      return;
    }

    if (panelEl.getAttribute('data-canvas-mode') !== this.canvasMode) {
      if (this.secretCountryDropdown) {
        this.secretCountryDropdown.destroy();
        this.secretCountryDropdown = null;
      }
      panelEl.innerHTML = '';
      panelEl.setAttribute('data-canvas-mode', this.canvasMode);
    }

    const renderer = this.canvasDrawerRenderers[this.canvasMode];
    renderer(panelEl);
  }

  private syncLogoDrawerPanel(panelEl: HTMLElement): void {
    if (this.isCanvasClosed) {
      panelEl.innerHTML = `<p class="component-drawer__hint" data-ref="drawer-canvas-closed-notice">${escapeHtml(t('canvas.closed_drawer_notice'))}</p>`;
      return;
    }

    if (!currentUser) {
      this.renderCanvasGuestAuthPanel(panelEl, 'canvas.login_required_hint');
      return;
    }

    let logoRootEl = panelEl.querySelector<HTMLElement>('[data-ref="drawer-logo-root"]');
    if (!logoRootEl) {
      panelEl.innerHTML = `
        <div class="component-drawer__fields" data-ref="drawer-logo-root">
          <input type="file" accept=".png,.svg,image/png,image/svg+xml" class="is-hidden" data-ref="input-canvas-file" />
          <button type="button" class="component-menu__item component-menu__item--bordered" data-ref="btn-canvas-upload-file">
            <div class="component-menu__item-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#upload_file"></use></svg>
            </div>
            <span class="component-menu__item-text">${escapeHtml(t('canvas.upload_file'))}</span>
          </button>
          <div class="component-drawer__fields" data-ref="drawer-logo-content"></div>
        </div>
      `;
      renderIcons(panelEl);
      logoRootEl = panelEl.querySelector<HTMLElement>('[data-ref="drawer-logo-root"]');

      const fileInput = panelEl.querySelector<HTMLInputElement>('[data-ref="input-canvas-file"]');
      const uploadBtn = panelEl.querySelector<HTMLButtonElement>('[data-ref="btn-canvas-upload-file"]');

      uploadBtn?.addEventListener('click', () => {
        fileInput?.click();
      });

      fileInput?.addEventListener('change', () => {
        const selectedFile = fileInput.files?.[0];
        if (selectedFile) {
          this.canvasDrawerHandlers?.onFileSelected(selectedFile);
        }
        fileInput.value = '';
      });
    }

    const uploadBtn = logoRootEl?.querySelector<HTMLButtonElement>('[data-ref="btn-canvas-upload-file"]');
    if (uploadBtn) {
      uploadBtn.classList.toggle('is-hidden', this.isCanvasClosed);
    }

    const contentEl = logoRootEl?.querySelector<HTMLElement>('[data-ref="drawer-logo-content"]');
    if (!contentEl) return;

    const state = this.canvasDrawerState;
    if (!state) {
      if (this.isCanvasClosed) {
        contentEl.innerHTML = `<p class="component-drawer__hint" data-ref="drawer-canvas-closed-notice">${escapeHtml(t('canvas.closed_drawer_notice'))}</p>`;
      } else {
        contentEl.innerHTML = `<p class="component-drawer__hint" data-ref="drawer-canvas-hint">${escapeHtml(t('canvas.upload_hint'))}</p>`;
      }
      return;
    }

    let warningText = '';
    if (state.isOutOfBounds) {
      warningText = t('canvas.out_of_bounds_error');
    } else if (state.overlapCount > 0) {
      warningText = t('canvas.overlap_error', { count: state.overlapCount });
    } else if (state.pixelCount === 0) {
      warningText = t('canvas.no_opaque_pixels');
    } else if (state.isOverPixelLimit) {
      warningText = t('canvas.pixel_limit_error', { max: state.maxPixels.toLocaleString() });
    } else if (state.isInvalidLink) {
      warningText = t('canvas.invalid_link_error');
    }

    const hasPanelForm = Boolean(contentEl.querySelector('[data-ref="drawer-canvas-meta-list"]'));
    if (!hasPanelForm) {
      contentEl.innerHTML = `
        <div class="component-drawer__filename" data-ref="drawer-canvas-filename"></div>
        <div class="component-drawer__meta-list" data-ref="drawer-canvas-meta-list">
          <div class="component-drawer__meta-row">
            <span class="component-drawer__meta-label">${escapeHtml(t('canvas.dimensions_label'))}</span>
            <span class="component-drawer__meta-value" data-ref="drawer-canvas-size-val"></span>
          </div>
          <div class="component-drawer__meta-row">
            <span class="component-drawer__meta-label">${escapeHtml(t('canvas.position_label'))}</span>
            <span class="component-drawer__meta-value" data-ref="drawer-canvas-pos-val"></span>
          </div>
          <div class="component-drawer__meta-row">
            <span class="component-drawer__meta-label">${escapeHtml(t('canvas.pixels_label'))}</span>
            <span class="component-drawer__meta-value" data-ref="drawer-canvas-pixels-val"></span>
          </div>
          <div class="component-drawer__meta-row">
            <span class="component-drawer__meta-label">${escapeHtml(t('canvas.unit_price_label'))}</span>
            <span class="component-drawer__meta-value" data-ref="drawer-canvas-unit-val"></span>
          </div>
          <div class="component-drawer__meta-row is-hidden" data-ref="drawer-canvas-discount-row">
            <span class="component-drawer__meta-label" data-ref="drawer-canvas-discount-label"></span>
            <span class="component-badge component-badge--success component-badge--pill" data-ref="drawer-canvas-discount-badge"></span>
          </div>
          <div class="component-drawer__meta-row">
            <span class="component-drawer__meta-label">${escapeHtml(t('canvas.price_label'))}</span>
            <span class="component-drawer__meta-value" data-ref="drawer-canvas-price-val"></span>
          </div>
        </div>
        <div class="component-drawer__fields" data-ref="drawer-canvas-fields">
          <div class="component-drawer__field" data-ref="drawer-canvas-bg-field">
            <div class="component-drawer__field-head">
              <span class="component-drawer__field-label">${escapeHtml(t('canvas.bg_color_label'))}</span>
              <span class="component-drawer__color-hex" data-ref="drawer-canvas-bg-hex"></span>
            </div>
            <div class="component-drawer__color-row" data-ref="drawer-canvas-bg-swatches">
              <button type="button" class="component-color-swatch" data-ref="btn-canvas-bg-swatch" data-bg-color="#FFFFFF" style="background-color:#FFFFFF;" aria-label="${escapeHtml(t('canvas.bg_color_swatch_label', { color: '#FFFFFF' }))}"></button>
              <button type="button" class="component-color-swatch" data-ref="btn-canvas-bg-swatch" data-bg-color="#111827" style="background-color:#111827;" aria-label="${escapeHtml(t('canvas.bg_color_swatch_label', { color: '#111827' }))}"></button>
              <button type="button" class="component-color-swatch" data-ref="btn-canvas-bg-swatch" data-bg-color="#F3F4F6" style="background-color:#F3F4F6;" aria-label="${escapeHtml(t('canvas.bg_color_swatch_label', { color: '#F3F4F6' }))}"></button>
              <button type="button" class="component-color-swatch" data-ref="btn-canvas-bg-swatch" data-bg-color="#FEF3C7" style="background-color:#FEF3C7;" aria-label="${escapeHtml(t('canvas.bg_color_swatch_label', { color: '#FEF3C7' }))}"></button>
              <button type="button" class="component-color-swatch" data-ref="btn-canvas-bg-swatch" data-bg-color="#DBEAFE" style="background-color:#DBEAFE;" aria-label="${escapeHtml(t('canvas.bg_color_swatch_label', { color: '#DBEAFE' }))}"></button>
              <button type="button" class="component-color-swatch" data-ref="btn-canvas-bg-swatch" data-bg-color="#FCE7F3" style="background-color:#FCE7F3;" aria-label="${escapeHtml(t('canvas.bg_color_swatch_label', { color: '#FCE7F3' }))}"></button>
              <label class="component-color-swatch component-color-swatch--picker" data-ref="btn-canvas-bg-picker-wrap" data-tooltip="${escapeHtml(t('canvas.bg_color_custom'))}">
                <input type="color" class="component-color-swatch__input" data-ref="input-canvas-bg-color" value="#FFFFFF" aria-label="${escapeHtml(t('canvas.bg_color_custom'))}" />
              </label>
            </div>
          </div>
          <label class="component-drawer__field">
            <span class="component-drawer__field-label">${escapeHtml(t('canvas.title_label'))}</span>
            <input type="text" class="component-drawer__input" data-ref="input-canvas-title" maxlength="120" placeholder="${escapeHtml(t('canvas.title_placeholder'))}" />
          </label>
          <label class="component-drawer__field">
            <span class="component-drawer__field-label">${escapeHtml(t('canvas.link_label'))}</span>
            <input type="url" class="component-drawer__input" data-ref="input-canvas-link" maxlength="512" placeholder="${escapeHtml(t('canvas.link_placeholder'))}" />
          </label>
        </div>
        <div class="component-banner component-banner--danger is-hidden" data-ref="drawer-canvas-error"></div>
        <p class="component-drawer__hint component-drawer__hint--warn is-hidden" data-ref="drawer-canvas-auth-hint">${escapeHtml(t('canvas.login_required_hint'))}</p>
        <div class="component-drawer__actions" data-ref="drawer-canvas-actions">
          <button type="button" class="component-button component-button--h34 component-button--black component-button--w-full" data-ref="btn-canvas-buy-space">
            ${escapeHtml(t('canvas.buy_space'))}
          </button>
          <button type="button" class="component-button component-button--h34 component-button--w-full" data-ref="btn-canvas-clear-placement">
            ${escapeHtml(t('canvas.clear_placement'))}
          </button>
        </div>
      `;

      const titleInputEl = contentEl.querySelector<HTMLInputElement>('[data-ref="input-canvas-title"]');
      const linkInputEl = contentEl.querySelector<HTMLInputElement>('[data-ref="input-canvas-link"]');
      const bgSwatchesWrapEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-bg-swatches"]');
      const bgColorInputEl = contentEl.querySelector<HTMLInputElement>('[data-ref="input-canvas-bg-color"]');

      bgSwatchesWrapEl?.addEventListener('click', (e: MouseEvent) => {
        const swatch = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-ref="btn-canvas-bg-swatch"]');
        const color = swatch?.getAttribute('data-bg-color');
        if (color) {
          this.canvasDrawerHandlers?.onBackgroundColorChange(color);
        }
      });

      bgColorInputEl?.addEventListener('input', () => {
        if (bgColorInputEl.value) {
          this.canvasDrawerHandlers?.onBackgroundColorChange(bgColorInputEl.value);
        }
      });

      const emitMetadata = () => {
        this.canvasDrawerHandlers?.onMetadataChange({
          linkUrl: linkInputEl?.value || '',
          title: titleInputEl?.value || '',
        });
      };

      titleInputEl?.addEventListener('input', emitMetadata);
      linkInputEl?.addEventListener('input', emitMetadata);

      const buyBtn = contentEl.querySelector<HTMLButtonElement>('[data-ref="btn-canvas-buy-space"]');
      buyBtn?.addEventListener('click', () => {
        if (window.innerWidth <= 768) {
          this.setDrawerOpen(false);
        }
        this.canvasDrawerHandlers?.onBuySpace();
      });

      const clearBtn = contentEl.querySelector<HTMLButtonElement>('[data-ref="btn-canvas-clear-placement"]');
      clearBtn?.addEventListener('click', () => {
        this.canvasDrawerHandlers?.onClearPlacement();
      });
    }

    const fileNameEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-filename"]');
    const sizeValEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-size-val"]');
    const posValEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-pos-val"]');
    const pixelsValEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-pixels-val"]');
    const unitValEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-unit-val"]');
    const discountRowEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-discount-row"]');
    const discountLabelEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-discount-label"]');
    const discountBadgeEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-discount-badge"]');
    const priceValEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-price-val"]');
    const errorEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-error"]');
    const authHintEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-auth-hint"]');
    const buyBtnEl = contentEl.querySelector<HTMLButtonElement>('[data-ref="btn-canvas-buy-space"]');
    const titleInput = contentEl.querySelector<HTMLInputElement>('[data-ref="input-canvas-title"]');
    const linkInput = contentEl.querySelector<HTMLInputElement>('[data-ref="input-canvas-link"]');
    const bgFieldEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-bg-field"]');
    const bgHexEl = contentEl.querySelector<HTMLElement>('[data-ref="drawer-canvas-bg-hex"]');
    const bgColorInput = contentEl.querySelector<HTMLInputElement>('[data-ref="input-canvas-bg-color"]');
    const bgPickerWrap = contentEl.querySelector<HTMLElement>('[data-ref="btn-canvas-bg-picker-wrap"]');
    const normalizedBg = (state.backgroundColor || '#FFFFFF').toUpperCase();

    bgFieldEl?.classList.toggle('is-hidden', !state.hasTransparency);

    if (bgHexEl) {
      bgHexEl.textContent = normalizedBg;
    }
    if (bgColorInput && document.activeElement !== bgColorInput) {
      bgColorInput.value = normalizedBg.toLowerCase();
    }
    let matchedPreset = false;
    contentEl.querySelectorAll<HTMLButtonElement>('[data-ref="btn-canvas-bg-swatch"]').forEach((btn) => {
      const swatchColor = (btn.getAttribute('data-bg-color') || '').toUpperCase();
      const isMatch = swatchColor === normalizedBg;
      if (isMatch) matchedPreset = true;
      btn.classList.toggle('is-active', isMatch);
    });
    bgPickerWrap?.classList.toggle('is-active', !matchedPreset);

    if (fileNameEl) {
      fileNameEl.textContent = state.fileName;
      fileNameEl.title = state.fileName;
    }
    if (sizeValEl) {
      sizeValEl.textContent = t('canvas.dimensions_value', { height: state.height, width: state.width });
    }
    if (posValEl) {
      posValEl.textContent = `(${state.x}, ${state.y})`;
    }
    if (pixelsValEl) {
      pixelsValEl.textContent = String(state.pixelCount);
    }
    if (unitValEl) {
      unitValEl.textContent = `USD ${formatUnitUsdFromCents(state.effectivePricePerPixelCents)}`;
    }
    if (discountRowEl) {
      if (state.discountPercent > 0) {
        discountRowEl.classList.remove('is-hidden');
        if (discountLabelEl) {
          discountLabelEl.textContent = t('canvas.discount_label', { percent: state.discountPercent });
        }
        if (discountBadgeEl) {
          discountBadgeEl.textContent = t('canvas.discount_badge', { percent: state.discountPercent });
        }
      } else {
        discountRowEl.classList.add('is-hidden');
      }
    }
    if (priceValEl) {
      if (state.discountPercent > 0 && state.subtotalCents > state.amountCents) {
        priceValEl.innerHTML = `<span class="component-drawer__price-wrap"><span class="component-drawer__meta-value--strike">USD ${escapeHtml(formatUsdFromCents(state.subtotalCents))}</span><span>USD ${escapeHtml(formatUsdFromCents(state.amountCents))}</span></span>`;
      } else {
        priceValEl.textContent = `USD ${formatUsdFromCents(state.amountCents)}`;
      }
    }
    if (titleInput && document.activeElement !== titleInput) {
      titleInput.value = state.title;
    }
    if (linkInput && document.activeElement !== linkInput) {
      linkInput.value = state.linkUrl;
    }
    if (errorEl) {
      if (warningText) {
        errorEl.textContent = warningText;
        errorEl.classList.remove('is-hidden');
      } else {
        errorEl.textContent = '';
        errorEl.classList.add('is-hidden');
      }
    }
    if (authHintEl) {
      authHintEl.classList.toggle('is-hidden', state.isAuthenticated);
    }
    if (buyBtnEl) {
      if (!state.isAuthenticated) {
        buyBtnEl.textContent = t('canvas.login_to_buy');
        buyBtnEl.disabled = false;
      } else {
        buyBtnEl.textContent = t('canvas.buy_space');
        buyBtnEl.disabled = !state.canBuy;
      }
    }
  }

  public toggleDrawer(): void {
    this.setDrawerOpen(!this.isDrawerOpen);
  }

  private getCanvasNavIcon(canvasType?: CanvasType): string {
    if (canvasType === 'place') {
      return 'palette';
    }
    if (canvasType === 'secret') {
      return 'auto_awesome';
    }
    return 'grid_view';
  }

  private async loadGeneralDrawerCanvases(): Promise<void> {
    const lang = i18n.getLanguage();
    if (this.generalDrawerCanvasesLoading && this.generalDrawerCanvasesLang === lang) {
      return;
    }
    if (this.generalDrawerCanvases !== null && this.generalDrawerCanvasesLang === lang) {
      return;
    }

    this.generalDrawerCanvasesLoading = true;
    this.generalDrawerCanvasesLang = lang;
    this.generalDrawerCanvasesError = false;

    try {
      const preloaded = typeof window !== 'undefined' ? window.__INITIAL_CANVASES__ : null;
      if (preloaded && Array.isArray(preloaded.canvases) && preloaded.lang === lang) {
        this.generalDrawerCanvases = preloaded.canvases.filter((c) => !c.is_closed);
      } else {
        const res = await getCachedApi<CanvasListResponse>(
          `/api/canvases?lang=${encodeURIComponent(lang)}&limit=24&offset=0`,
          30000
        );
        if (i18n.getLanguage() !== lang) {
          return;
        }
        if (res.ok && Array.isArray(res.canvases)) {
          this.generalDrawerCanvases = res.canvases.filter((c) => !c.is_closed);
        } else {
          this.generalDrawerCanvases = [];
          this.generalDrawerCanvasesError = true;
        }
      }
    } catch {
      if (i18n.getLanguage() !== lang) {
        return;
      }
      this.generalDrawerCanvases = [];
      this.generalDrawerCanvasesError = true;
    } finally {
      this.generalDrawerCanvasesLoading = false;
    }

    if (this.currentDrawerMode === 'general' && this.isDrawerOpen) {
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
      if (window.innerWidth <= 768) {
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

  private renderDrawerNavButton(params: { href: string; icon: string; isActive: boolean; name: string; ref: string }): string {
    return `
      <button type="button" class="component-menu__item component-menu__item${params.isActive ? ' is-active' : ''}" data-ref="${params.ref}" data-route="${params.href}">
        <div class="component-menu__item-icon">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#${params.icon}"></use></svg>
        </div>
        <span class="component-menu__item-text">${params.name}</span>
      </button>
    `;
  }

  private renderDrawerContent(): void {
    if (!this.drawerBodyEl) return;

    if (this.secretCountryDropdown) {
      this.secretCountryDropdown.destroy();
      this.secretCountryDropdown = null;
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
        bodyHtml += `</div>`;
        this.drawerBodyEl.innerHTML = bodyHtml;

        if (this.drawerFooterEl) {
          this.drawerFooterEl.innerHTML = '';
          this.drawerFooterEl.classList.add('is-hidden');
        }
      }
    } else if (this.currentDrawerMode === 'canvas') {
      let html = `<div class="component-drawer__group" data-ref="drawer-canvas-group">`;
      html += `<div class="component-drawer__title">${escapeHtml(t('drawer.canvas_tools'))}</div>`;
      html += `<div class="component-drawer__panel" data-ref="drawer-canvas-placement-panel"></div>`;
      html += `</div>`;
      this.drawerBodyEl.innerHTML = html;

      this.renderCanvasDrawerSupportAction();
      this.syncCanvasDrawerPanel();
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
        { href: '/help/refunds', icon: 'receipt_long', name: t('drawer.refunds') },
      ];

      let html = `<div class="component-drawer__group" data-ref="drawer-help-support-group">`;
      html += `<div class="component-drawer__title">${t('drawer.help_support')}</div>`;
      html += this.renderDrawerNavButton({
        href: '/help/faq',
        icon: 'help',
        isActive: this.currentPath === '/help/faq',
        name: t('drawer.faq'),
        ref: 'btn-nav-faq',
      });
      html += `</div>`;

      html += `<div class="component-drawer__group" data-ref="drawer-help-group">`;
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

      const currentLang = i18n.getLanguage();
      let html = `<div class="component-drawer__group" data-ref="drawer-active-canvases-group">`;
      html += `<div class="component-drawer__title">${escapeHtml(t('drawer.active_canvases'))}</div>`;

      if (this.generalDrawerCanvases === null || this.generalDrawerCanvasesLang !== currentLang) {
        html += `<div class="component-menu__empty" data-ref="drawer-canvases-loading">${escapeHtml(t('home.canvases_loading'))}</div>`;
        if (this.isDrawerOpen) {
          void this.loadGeneralDrawerCanvases();
        }
      } else if (this.generalDrawerCanvasesError) {
        html += `<div class="component-menu__empty" data-ref="drawer-canvases-error">${escapeHtml(t('home.canvases_error'))}</div>`;
      } else if (this.generalDrawerCanvases.length === 0) {
        html += `<div class="component-menu__empty" data-ref="drawer-canvases-empty">${escapeHtml(t('home.canvases_empty'))}</div>`;
      } else {
        for (const canvas of this.generalDrawerCanvases) {
          html += this.renderDrawerNavButton({
            href: `/c/${encodeURIComponent(canvas.uuid)}`,
            icon: this.getCanvasNavIcon(canvas.canvas_type),
            isActive: this.currentPath === `/c/${canvas.uuid}`,
            name: escapeHtml(canvas.name),
            ref: `btn-nav-canvas-${escapeHtml(canvas.uuid)}`,
          });
        }
      }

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
    const isHomeRoute = !targetRoute.isNotFound && targetRoute.path === '/';
    const homeTagline = isHomeRoute ? t('seo.home_tagline') : '';
    const titleSuffix = t('seo.title_suffix');
    const localizedTitle = targetRoute.isNotFound
      ? t('seo.not_found_title')
      : this.getLocalizedTitle(targetRoute.path);
    const fullTitle = isHomeRoute && homeTagline && homeTagline !== 'seo.home_tagline'
      ? `${titleSuffix} — ${homeTagline}`
      : `${localizedTitle} - ${titleSuffix}`;
    document.title = fullTitle;
    document.documentElement.lang = i18n.getLanguage();

    if (typeof window === 'undefined') return;

    const localizedPath = i18n.localizePath(targetRoute.path, i18n.getLanguage());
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

    let altEn = document.querySelector<HTMLLinkElement>('link[rel="alternate"][hreflang="en"]');
    if (!altEn) {
      altEn = document.createElement('link');
      altEn.rel = 'alternate';
      altEn.hreflang = 'en';
      document.head.appendChild(altEn);
    }
    altEn.href = `${window.location.origin}${i18n.localizePath(targetRoute.path, 'en')}`;

    let altDefault = document.querySelector<HTMLLinkElement>('link[rel="alternate"][hreflang="x-default"]');
    if (!altDefault) {
      altDefault = document.createElement('link');
      altDefault.rel = 'alternate';
      altDefault.hreflang = 'x-default';
      document.head.appendChild(altDefault);
    }
    altDefault.href = `${window.location.origin}${i18n.localizePath(targetRoute.path, 'es')}`;

    const desc = targetRoute.isNotFound
      ? t('seo.not_found_description')
      : this.getLocalizedDescription(targetRoute.path);
    const isNoIndexRoute = targetRoute.isNotFound || targetRoute.path === '/c' || targetRoute.path.startsWith('/c/');
    let metaRobots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (metaRobots) {
      metaRobots.content = isNoIndexRoute ? 'noindex, nofollow' : 'index, follow';
    }
    let metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (metaDesc) {
      metaDesc.content = desc;
    }
    let ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
    if (ogTitle) {
      ogTitle.content = fullTitle;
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

  private getLocalizedTitle(path: string): string {
    if (path.startsWith('/c/')) {
      return t('seo.canvas_title');
    }
    switch (path) {
      case '/': return t('seo.home_title');
      case '/publications': return t('seo.publications_title');
      case '/settings/account': return t('seo.account_title');
      case '/settings/security': return t('seo.security_title');
      case '/settings/accessibility': return t('seo.accessibility_title');
      case '/settings/billing': return t('seo.billing_title');
      case '/settings/purchases': return t('seo.purchases_title');
      case '/settings/guest': return t('seo.settings_title');
      case '/pricing': return t('seo.pricing_title');
      case '/checkout': return t('checkout.title');
      case '/support': return t('seo.support_title');
      case '/login': return t('seo.login_title');
      case '/register': return t('seo.register_title');
      case '/forgot-password': return t('seo.forgot_password_title');
      case '/reset-password': return t('seo.reset_password_title');
      case '/help':
      case '/help/terms': return t('seo.terms_title');
      case '/help/faq': return t('seo.faq_title');
      case '/help/privacy': return t('seo.privacy_title');
      case '/help/cookies': return t('seo.cookies_title');
      case '/help/refunds': return t('seo.refunds_title');
      case '/help/security': return t('seo.security_policy_title');
      default: return t('home.brand_name');
    }
  }

  private getLocalizedDescription(path: string): string {
    if (path.startsWith('/c/')) {
      return t('seo.canvas_description');
    }
    switch (path) {
      case '/': return t('seo.home_description');
      case '/publications': return t('seo.publications_description');
      case '/pricing': return t('seo.pricing_description');
      case '/support': return t('seo.support_description');
      case '/help':
      case '/help/terms': return t('seo.terms_description');
      case '/help/faq': return t('seo.faq_description');
      case '/help/privacy': return t('seo.privacy_description');
      case '/help/cookies': return t('seo.cookies_description');
      case '/help/refunds': return t('seo.refunds_description');
      case '/help/security': return t('seo.security_policy_description');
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
