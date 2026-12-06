import { i18n } from '../i18n/i18n.service.js';
import { renderEmptyState } from '../utils/dom.util.js';

async function createNotFoundView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'not-found-layout');

  renderEmptyState({
    container,
    dataRef: 'not-found-state',
    desc: i18n.t('not_found.description'),
    graphicType: 'not_found',
    title: i18n.t('not_found.title'),
  });

  return container;
}

export {
  createNotFoundView
};
