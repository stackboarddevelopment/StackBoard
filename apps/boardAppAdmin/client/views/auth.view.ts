import { getTurnstileToken, resetTurnstile } from '../services/turnstile.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { postApi, setAuthState } from '../services/api.service.js';
import { renderIcons } from '../services/icon.service.js';

function setupPasswordToggle(toggleBtn: HTMLElement | null, input: HTMLInputElement | null): void {
  if (!toggleBtn || !input) return;
  toggleBtn.addEventListener('click', (e) => {
    e.preventDefault();
    input.type = input.type === 'password' ? 'text' : 'password';
  });
}

function setButtonLoading(btn: HTMLElement | null, isLoading: boolean): void {
  if (!btn) return;
  const buttonEl = btn as HTMLButtonElement;
  if (isLoading) {
    if (!btn.hasAttribute('data-original-html')) {
      btn.setAttribute('data-original-html', btn.innerHTML);
    }
    btn.classList.add('is-loading');
    buttonEl.disabled = true;
    btn.innerHTML = `<span class="component-spinner" data-ref="btn-spinner" aria-hidden="true"></span>`;
  } else {
    const orig = btn.getAttribute('data-original-html');
    if (orig !== null) {
      btn.innerHTML = orig;
      btn.removeAttribute('data-original-html');
    }
    btn.classList.remove('is-loading');
    buttonEl.disabled = false;
  }
}

class LoginViewController {
  private container: HTMLElement;
  private currentTempToken: string | null = null;
  private onNavigate: (path: string) => void;

  constructor(container: HTMLElement, onNavigate: (path: string) => void) {
    this.container = container;
    this.onNavigate = onNavigate;
  }

  public init(): void {
    const mainStep = this.container.querySelector<HTMLElement>('[data-ref="login-step-main"]');
    const twoFaStep = this.container.querySelector<HTMLElement>('[data-ref="login-step-2fa"]');
    const emailInput = this.container.querySelector<HTMLInputElement>('[data-ref="login-email"]');
    const passwordInput = this.container.querySelector<HTMLInputElement>('[data-ref="login-password"]');
    const togglePasswordBtn = this.container.querySelector<HTMLElement>('[data-ref="toggle-login-password"]');
    const submitBtn = this.container.querySelector<HTMLElement>('[data-ref="btn-submit-login"]');
    const forgotBtn = this.container.querySelector<HTMLElement>('[data-ref="btn-forgot-password"]');
    const errorBanner = this.container.querySelector<HTMLElement>('[data-ref="login-error"]');

    const twoFaCodeInput = this.container.querySelector<HTMLInputElement>('[data-ref="login-2fa-code"]');
    const submitTwoFaBtn = this.container.querySelector<HTMLElement>('[data-ref="btn-submit-2fa"]');
    const backToCredsBtn = this.container.querySelector<HTMLElement>('[data-ref="btn-back-to-credentials"]');
    const twoFaErrorBanner = this.container.querySelector<HTMLElement>('[data-ref="login-2fa-error"]');

    setupPasswordToggle(togglePasswordBtn, passwordInput);

    const showError = (msg: string) => {
      if (errorBanner) {
        errorBanner.textContent = msg;
        errorBanner.classList.remove('is-hidden');
      }
    };

    const hideError = () => {
      if (errorBanner) {
        errorBanner.textContent = '';
        errorBanner.classList.add('is-hidden');
      }
    };

    const showTwoFaError = (msg: string) => {
      if (twoFaErrorBanner) {
        twoFaErrorBanner.textContent = msg;
        twoFaErrorBanner.classList.remove('is-hidden');
      }
    };

    const hideTwoFaError = () => {
      if (twoFaErrorBanner) {
        twoFaErrorBanner.textContent = '';
        twoFaErrorBanner.classList.add('is-hidden');
      }
    };

    const showTwoFaStep = (tempToken: string) => {
      this.currentTempToken = tempToken;
      hideError();
      hideTwoFaError();
      mainStep?.classList.add('is-hidden');
      twoFaStep?.classList.remove('is-hidden');
      if (twoFaCodeInput) {
        twoFaCodeInput.value = '';
        setTimeout(() => twoFaCodeInput.focus(), 50);
      }
    };

    const showMainStep = () => {
      this.currentTempToken = null;
      hideError();
      hideTwoFaError();
      twoFaStep?.classList.add('is-hidden');
      mainStep?.classList.remove('is-hidden');
      if (passwordInput) {
        passwordInput.value = '';
      }
    };

    const params = new URLSearchParams(window.location.search);
    const err = params.get('error');
    if (err) {
      if (err === 'admin_access_denied') {
        showError(i18n.t('auth.admin_access_denied'));
      } else if (err === 'session_expired') {
        showError(i18n.t('auth.session_expired'));
      }
    }

    const requires2FA = params.get('requires2FA');
    const tokenFromUrl = params.get('tempToken');
    if (requires2FA === 'true' && tokenFromUrl) {
      showTwoFaStep(tokenFromUrl);
    }

    forgotBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      this.onNavigate('/forgot-password');
    });

    backToCredsBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      showMainStep();
    });

    const doLogin = async () => {
      if (submitBtn?.classList.contains('is-loading')) return;
      hideError();
      const email = emailInput?.value.trim() || '';
      const password = passwordInput?.value || '';

      if (!email || !password) {
        showError(i18n.t('auth.email_and_password_required'));
        return;
      }

      setButtonLoading(submitBtn, true);
      try {
        const turnstileToken = await getTurnstileToken();
        const res = await postApi('/api/auth/login', { email, password, turnstileToken });
        if (res.requires2FA && res.tempToken) {
          showTwoFaStep(res.tempToken);
          return;
        }

        if (res.ok && res.user) {
          setAuthState(res.user, res.accounts || [], res.adminContext || null);
          this.onNavigate('/');
        } else {
          resetTurnstile();
          showError(res.error || i18n.t('auth.invalid_credentials'));
        }
      } catch {
        resetTurnstile();
        showError(i18n.t('auth.connection_error'));
      } finally {
        setButtonLoading(submitBtn, false);
      }
    };

    const doSubmit2FA = async () => {
      if (submitTwoFaBtn?.classList.contains('is-loading')) return;
      hideTwoFaError();
      const code = twoFaCodeInput?.value.trim() || '';
      if (!code) {
        showTwoFaError(i18n.t('auth.two_factor_code_required'));
        return;
      }

      if (!this.currentTempToken) {
        showMainStep();
        showError(i18n.t('auth.session_expired'));
        return;
      }

      setButtonLoading(submitTwoFaBtn, true);
      try {
        const turnstileToken = await getTurnstileToken();
        const res = await postApi('/api/auth/login', {
          tempToken: this.currentTempToken,
          turnstileToken,
          twoFactorCode: code,
        });

        if (res.ok && res.user) {
          setAuthState(res.user, res.accounts || [], res.adminContext || null);
          this.onNavigate('/');
        } else {
          showTwoFaError(res.error || i18n.t('auth.two_factor_invalid'));
        }
      } catch {
        showTwoFaError(i18n.t('auth.connection_error'));
      } finally {
        setButtonLoading(submitTwoFaBtn, false);
      }
    };

    submitBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      void doLogin();
    });

    passwordInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void doLogin();
      }
    });

    submitTwoFaBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      void doSubmit2FA();
    });

    twoFaCodeInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void doSubmit2FA();
      }
    });
  }
}

class ForgotPasswordViewController {
  private container: HTMLElement;
  private onNavigate: (path: string) => void;

  constructor(container: HTMLElement, onNavigate: (path: string) => void) {
    this.container = container;
    this.onNavigate = onNavigate;
  }

  public init(): void {
    const emailInput = this.container.querySelector<HTMLInputElement>('[data-ref="forgot-email"]');
    const submitBtn = this.container.querySelector<HTMLElement>('[data-ref="btn-submit-forgot"]');
    const toLoginBtn = this.container.querySelector<HTMLElement>('[data-ref="btn-forgot-to-login"]');
    const errorBanner = this.container.querySelector<HTMLElement>('[data-ref="forgot-error"]');
    const successBanner = this.container.querySelector<HTMLElement>('[data-ref="forgot-success"]');

    toLoginBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      this.onNavigate('/login');
    });

    submitBtn?.addEventListener('click', async (e) => {
      e.preventDefault();
      if (submitBtn.classList.contains('is-loading')) return;
      errorBanner?.classList.add('is-hidden');
      successBanner?.classList.add('is-hidden');

      const email = emailInput?.value.trim() || '';
      if (!email) {
        if (errorBanner) {
          errorBanner.textContent = i18n.t('auth.enter_email');
          errorBanner.classList.remove('is-hidden');
        }
        return;
      }

      setButtonLoading(submitBtn, true);
      try {
        const turnstileToken = await getTurnstileToken();
        const res = await postApi('/api/auth/forgot-password', { email, turnstileToken });
        if (res.ok) {
          if (successBanner) {
            successBanner.textContent = res.message || i18n.t('auth.reset_link_sent');
            successBanner.classList.remove('is-hidden');
          }
        } else {
          resetTurnstile();
          if (errorBanner) {
            errorBanner.textContent = res.error || i18n.t('auth.error_processing_request');
            errorBanner.classList.remove('is-hidden');
          }
        }
      } catch {
        resetTurnstile();
        if (errorBanner) {
          errorBanner.textContent = i18n.t('auth.connection_error');
          errorBanner.classList.remove('is-hidden');
        }
      } finally {
        setButtonLoading(submitBtn, false);
      }
    });
  }
}

class ResetPasswordViewController {
  private container: HTMLElement;
  private onNavigate: (path: string) => void;

  constructor(container: HTMLElement, onNavigate: (path: string) => void) {
    this.container = container;
    this.onNavigate = onNavigate;
  }

  public init(): void {
    const passwordInput = this.container.querySelector<HTMLInputElement>('[data-ref="reset-password"]');
    const togglePasswordBtn = this.container.querySelector<HTMLElement>('[data-ref="toggle-reset-password"]');
    const confirmPasswordInput = this.container.querySelector<HTMLInputElement>('[data-ref="reset-password-confirm"]');
    const toggleConfirmPasswordBtn = this.container.querySelector<HTMLElement>('[data-ref="toggle-reset-password-confirm"]');
    const submitBtn = this.container.querySelector<HTMLElement>('[data-ref="btn-submit-reset"]');
    const toLoginBtn = this.container.querySelector<HTMLElement>('[data-ref="btn-reset-to-login"]');
    const errorBanner = this.container.querySelector<HTMLElement>('[data-ref="reset-error"]');
    const successBanner = this.container.querySelector<HTMLElement>('[data-ref="reset-success"]');

    setupPasswordToggle(togglePasswordBtn, passwordInput);
    setupPasswordToggle(toggleConfirmPasswordBtn, confirmPasswordInput);

    toLoginBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      this.onNavigate('/login');
    });

    submitBtn?.addEventListener('click', async (e) => {
      e.preventDefault();
      if (submitBtn.classList.contains('is-loading')) return;
      errorBanner?.classList.add('is-hidden');
      successBanner?.classList.add('is-hidden');

      const params = new URLSearchParams(window.location.search);
      const email = params.get('email') || '';
      const token = params.get('token') || '';

      const newPassword = passwordInput?.value || '';
      const confirmPassword = confirmPasswordInput?.value || '';

      if (!email || !token) {
        if (errorBanner) {
          errorBanner.textContent = i18n.t('auth.invalid_reset_link');
          errorBanner.classList.remove('is-hidden');
        }
        return;
      }

      if (newPassword.length < 8) {
        if (errorBanner) {
          errorBanner.textContent = i18n.t('auth.password_min_length');
          errorBanner.classList.remove('is-hidden');
        }
        return;
      }

      if (newPassword !== confirmPassword) {
        if (errorBanner) {
          errorBanner.textContent = i18n.t('auth.passwords_dont_match');
          errorBanner.classList.remove('is-hidden');
        }
        return;
      }

      setButtonLoading(submitBtn, true);
      try {
        const turnstileToken = await getTurnstileToken();
        const res = await postApi('/api/auth/reset-password', {
          confirmPassword,
          email,
          newPassword,
          token,
          turnstileToken,
        });

        if (res.ok) {
          if (successBanner) {
            successBanner.textContent = res.message || i18n.t('auth.password_updated_success');
            successBanner.classList.remove('is-hidden');
          }
        } else {
          resetTurnstile();
          if (errorBanner) {
            errorBanner.textContent = res.error || i18n.t('auth.error_resetting_password');
            errorBanner.classList.remove('is-hidden');
          }
        }
      } catch {
        resetTurnstile();
        if (errorBanner) {
          errorBanner.textContent = i18n.t('auth.connection_error');
          errorBanner.classList.remove('is-hidden');
        }
      } finally {
        setButtonLoading(submitBtn, false);
      }
    });
  }
}

async function createLoginView(onNavigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--auth';
  container.setAttribute('data-ref', 'login-wrapper');
  container.innerHTML = `
    <a class="component-brand component-image-host" data-ref="login-home-link" data-img-host="true" data-img-state="loading" href="/" aria-label="${i18n.t('nav.home')}" title="${i18n.t('seo.title_suffix')}">
      <img class="component-brand__img component-image" data-ref="logo-img" data-fallback="default" data-img-state="loading" width="211" height="38" alt="${i18n.t('seo.title_suffix')}" src="/logo.svg" />
    </a>
    <div class="component-card component-card--auth" data-ref="login-card">
      <div data-ref="login-step-main">
        <div class="component-card__header" data-ref="login-header">
          <h1 class="component-card__title" data-ref="login-title">${i18n.t('auth.admin_login_title')}</h1>
          <p class="component-card__subtitle" data-ref="login-subtitle">${i18n.t('auth.admin_login_subtitle')}</p>
        </div>
        <div class="component-card__body" data-ref="login-form">
          <label class="component-field" data-ref="field-login-email">
            <input class="component-field__input" data-ref="login-email" type="email" maxlength="254" placeholder=" " autocomplete="email" />
            <span class="component-field__label" data-ref="label-login-email">${i18n.t('auth.email')}</span>
          </label>
          <label class="component-field" data-ref="field-login-password">
            <input class="component-field__input component-field__input--has-action" data-ref="login-password" type="password" maxlength="128" placeholder=" " autocomplete="current-password" />
            <span class="component-field__label" data-ref="label-login-password">${i18n.t('auth.password')}</span>
            <button type="button" class="component-field__action" data-ref="toggle-login-password" aria-label="${i18n.t('auth.cancel_password_toggle')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#visibility"></use></svg>
            </button>
          </label>
          <div class="component-link-row" data-ref="login-forgot-row">
            <a class="component-link" data-ref="btn-forgot-password" href="/forgot-password">${i18n.t('auth.forgot_password')}</a>
          </div>
          <button type="button" class="component-button component-button--h55 component-button--black component-button--w-full" data-ref="btn-submit-login">
            ${i18n.t('auth.submit_login')}
          </button>
          <div class="component-banner component-banner--danger is-hidden" data-ref="login-error"></div>
        </div>
      </div>
      <div class="is-hidden" data-ref="login-step-2fa">
        <div class="component-card__header" data-ref="login-2fa-header">
          <h1 class="component-card__title" data-ref="login-2fa-title">${i18n.t('auth.two_factor_title')}</h1>
          <p class="component-card__subtitle" data-ref="login-2fa-subtitle">${i18n.t('auth.two_factor_subtitle')}</p>
        </div>
        <div class="component-card__body" data-ref="login-2fa-form">
          <label class="component-field" data-ref="field-login-2fa-code">
            <input class="component-field__input" data-ref="login-2fa-code" type="text" maxlength="20" placeholder=" " autocomplete="one-time-code" />
            <span class="component-field__label" data-ref="label-login-2fa-code">${i18n.t('auth.two_factor_code_placeholder')}</span>
          </label>
          <button type="button" class="component-button component-button--h55 component-button--black component-button--w-full" data-ref="btn-submit-2fa">
            ${i18n.t('auth.verify_and_login')}
          </button>
          <button type="button" class="component-button component-button--h55 component-button--w-full" data-ref="btn-back-to-credentials">
            ${i18n.t('auth.back_to_login')}
          </button>
          <div class="component-banner component-banner--danger is-hidden" data-ref="login-2fa-error"></div>
        </div>
      </div>
    </div>
  `;
  renderIcons(container);
  const controller = new LoginViewController(container, onNavigate);
  controller.init();
  return container;
}

async function createForgotPasswordView(onNavigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--auth';
  container.setAttribute('data-ref', 'forgot-wrapper');
  container.innerHTML = `
    <a class="component-brand component-image-host" data-ref="forgot-home-link" data-img-host="true" data-img-state="loading" href="/" aria-label="${i18n.t('nav.home')}" title="${i18n.t('seo.title_suffix')}">
      <img class="component-brand__img component-image" data-ref="logo-img" data-fallback="default" data-img-state="loading" width="211" height="38" alt="${i18n.t('seo.title_suffix')}" src="/logo.svg" />
    </a>
    <div class="component-card component-card--auth" data-ref="forgot-card">
      <div class="component-card__header" data-ref="forgot-header">
        <h1 class="component-card__title" data-ref="forgot-title">${i18n.t('auth.forgot_title')}</h1>
        <p class="component-card__subtitle" data-ref="forgot-subtitle">${i18n.t('auth.forgot_subtitle')}</p>
      </div>
      <div class="component-card__body" data-ref="forgot-form">
        <label class="component-field" data-ref="field-forgot-email">
          <input class="component-field__input" data-ref="forgot-email" type="email" maxlength="254" placeholder=" " autocomplete="email" />
          <span class="component-field__label" data-ref="label-forgot-email">${i18n.t('auth.email')}</span>
        </label>
        <button type="button" class="component-button component-button--h55 component-button--black component-button--w-full" data-ref="btn-submit-forgot">
          ${i18n.t('auth.submit_forgot')}
        </button>
        <div class="component-banner component-banner--danger is-hidden" data-ref="forgot-error"></div>
        <div class="component-banner component-banner--success is-hidden" data-ref="forgot-success"></div>
        <p class="component-note" data-ref="forgot-footer">
          <span>${i18n.t('auth.remember_password')}</span>
          <a class="component-link component-link--primary" data-ref="btn-forgot-to-login" href="/login">${i18n.t('auth.submit_login')}</a>
        </p>
      </div>
    </div>
  `;
  renderIcons(container);
  const controller = new ForgotPasswordViewController(container, onNavigate);
  controller.init();
  return container;
}

async function createResetPasswordView(onNavigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--auth';
  container.setAttribute('data-ref', 'reset-wrapper');
  container.innerHTML = `
    <a class="component-brand component-image-host" data-ref="reset-home-link" data-img-host="true" data-img-state="loading" href="/" aria-label="${i18n.t('nav.home')}" title="${i18n.t('seo.title_suffix')}">
      <img class="component-brand__img component-image" data-ref="logo-img" data-fallback="default" data-img-state="loading" width="211" height="38" alt="${i18n.t('seo.title_suffix')}" src="/logo.svg" />
    </a>
    <div class="component-card component-card--auth" data-ref="reset-card">
      <div class="component-card__header" data-ref="reset-header">
        <h1 class="component-card__title" data-ref="reset-title">${i18n.t('auth.reset_title')}</h1>
        <p class="component-card__subtitle" data-ref="reset-subtitle">${i18n.t('auth.reset_subtitle')}</p>
      </div>
      <div class="component-card__body" data-ref="reset-form">
        <label class="component-field" data-ref="field-reset-password">
          <input class="component-field__input component-field__input--has-action" data-ref="reset-password" type="password" maxlength="128" placeholder=" " autocomplete="new-password" />
          <span class="component-field__label" data-ref="label-reset-password">${i18n.t('auth.new_password')}</span>
          <button type="button" class="component-field__action" data-ref="toggle-reset-password" aria-label="${i18n.t('auth.cancel_password_toggle')}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#visibility"></use></svg>
          </button>
        </label>
        <label class="component-field" data-ref="field-reset-password-confirm">
          <input class="component-field__input component-field__input--has-action" data-ref="reset-password-confirm" type="password" maxlength="128" placeholder=" " autocomplete="new-password" />
          <span class="component-field__label" data-ref="label-reset-password-confirm">${i18n.t('auth.new_password_confirm')}</span>
          <button type="button" class="component-field__action" data-ref="toggle-reset-password-confirm" aria-label="${i18n.t('auth.cancel_password_toggle')}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#visibility"></use></svg>
          </button>
        </label>
        <button type="button" class="component-button component-button--h55 component-button--black component-button--w-full" data-ref="btn-submit-reset">
          ${i18n.t('auth.submit_reset')}
        </button>
        <div class="component-banner component-banner--danger is-hidden" data-ref="reset-error"></div>
        <div class="component-banner component-banner--success is-hidden" data-ref="reset-success"></div>
        <p class="component-note" data-ref="reset-footer">
          <a class="component-link component-link--primary" data-ref="btn-reset-to-login" href="/login">${i18n.t('auth.back_to_login')}</a>
        </p>
      </div>
    </div>
  `;
  renderIcons(container);
  const controller = new ResetPasswordViewController(container, onNavigate);
  controller.init();
  return container;
}

export {
  createForgotPasswordView,
  createLoginView,
  createResetPasswordView
};
