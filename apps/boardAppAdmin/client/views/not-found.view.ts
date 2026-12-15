import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';

interface NotFoundViewOptions {
  isAuthenticated: boolean;
  requestedPath?: string;
}

async function createNotFoundView(
  navigate: (path: string) => void,
  options: NotFoundViewOptions = { isAuthenticated: true }
): Promise<HTMLElement> {
  const container = document.createElement('div');
  const isAuthenticated = Boolean(options.isAuthenticated);
  container.className = isAuthenticated
    ? 'component-container component-container--centered'
    : 'component-container component-container--auth';
  container.setAttribute('data-ref', 'not-found-layout');

  const brandHtml = isAuthenticated
    ? ''
    : `
      <a class="component-brand component-image-host" data-ref="not-found-brand-link" data-img-host="true" data-img-state="loading" href="/login" aria-label="${i18n.t('nav.login')}" title="${i18n.t('seo.title_suffix')}">
        <img class="component-brand__img component-image" data-ref="logo-img" data-fallback="default" data-img-state="loading" width="211" height="38" alt="${i18n.t('seo.title_suffix')}" src="/logo.svg" />
      </a>
    `;

  const pathBadgeHtml = options.requestedPath
    ? `<code class="component-badge component-badge--mono" data-ref="not-found-path">${escapeHtml(options.requestedPath)}</code>`
    : '';

  const primaryTarget = isAuthenticated ? '/' : '/login';
  const primaryIcon = isAuthenticated ? 'home' : 'login';
  const primaryLabel = isAuthenticated ? i18n.t('not_found.back_console') : i18n.t('not_found.back_login');

  container.innerHTML = `
    ${brandHtml}
    <div class="component-empty-state component-empty-state--page" data-ref="not-found-state">
      <div class="component-empty-state-graphic component-empty-state-graphic--compact" data-ref="not-found-graphic">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#link_off"></use></svg>
      </div>
      <div class="component-empty-state__code" data-ref="not-found-code">${i18n.t('not_found.code')}</div>
      <h1 class="component-empty-state-title component-empty-state-title--lg" data-ref="not-found-title">${i18n.t('not_found.title')}</h1>
      <p class="component-empty-state-desc" data-ref="not-found-desc">${i18n.t('not_found.description')}</p>
      ${pathBadgeHtml}
      <div class="component-empty-state__actions" data-ref="not-found-actions">
        <button type="button" class="component-button component-button--h40 component-button--black" data-ref="btn-not-found-primary">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#${primaryIcon}"></use></svg>
          <span>${primaryLabel}</span>
        </button>
        <button type="button" class="component-button component-button--h40 component-button--secondary" data-ref="btn-not-found-back">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#arrow_back"></use></svg>
          <span>${i18n.t('not_found.go_back')}</span>
        </button>
      </div>
    </div>
  `;

  renderIcons(container);

  const primaryBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-not-found-primary"]');
  const backBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-not-found-back"]');

  primaryBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    navigate(primaryTarget);
  });

  backBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
      return;
    }
    navigate(primaryTarget);
  });

  return container;
}

export {
  createNotFoundView
};

export type {
  NotFoundViewOptions
};
