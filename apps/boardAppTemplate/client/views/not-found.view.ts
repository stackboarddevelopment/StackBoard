import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';

async function createNotFoundView(navigate: (path: string) => void, requestedPath?: string): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--centered';
  container.setAttribute('data-ref', 'not-found-layout');

  const pathBadgeHtml = requestedPath
    ? `<code class="component-badge component-badge--mono" data-ref="not-found-path">${escapeHtml(requestedPath)}</code>`
    : '';

  container.innerHTML = `
    <div class="component-empty-state component-empty-state--page" data-ref="not-found-state">
      <div class="component-empty-state-graphic component-empty-state-graphic--compact" data-ref="not-found-graphic">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#link_off"></use></svg>
      </div>
      <div class="component-empty-state__code" data-ref="not-found-code">${i18n.t('not_found.code')}</div>
      <h1 class="component-empty-state-title component-empty-state-title--lg" data-ref="not-found-title">${i18n.t('not_found.title')}</h1>
      <p class="component-empty-state-desc" data-ref="not-found-desc">${i18n.t('not_found.description')}</p>
      ${pathBadgeHtml}
      <div class="component-empty-state__actions" data-ref="not-found-actions">
        <button type="button" class="component-button component-button--h40 component-button--black" data-ref="btn-not-found-home">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#home"></use></svg>
          <span>${i18n.t('not_found.back_home')}</span>
        </button>
        <button type="button" class="component-button component-button--h40 component-button--secondary" data-ref="btn-not-found-back">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#arrow_back"></use></svg>
          <span>${i18n.t('not_found.go_back')}</span>
        </button>
      </div>
    </div>
  `;

  renderIcons(container);

  const homeBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-not-found-home"]');
  const backBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-not-found-back"]');

  homeBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    navigate('/');
  });

  backBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
      return;
    }
    navigate('/');
  });

  return container;
}

export {
  createNotFoundView
};
