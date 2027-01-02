import {
  closeAllModals,
  openConfirmModal,
  openCustomModal,
  openModal,
} from './components/modal.component.js';
import { createHelpView } from './views/help.view.js';
import { createHomeView } from './views/home.view.js';
import { createPaymentCheckoutView } from './views/payment-checkout.view.js';
import { createRaffleDetailView } from './views/raffle-detail.view.js';
import { createVerifierView } from './views/verifier.view.js';
import { i18n, t } from './i18n/i18n.service.js';
import { initImageLoader } from './services/image-loader.service.js';
import { initTooltips } from './services/tooltip.service.js';
import {
  openAlertModal,
  openDeleteConfirmModal,
  openPromptModal,
} from './components/modal-dialogs.js';
import { showToast, toast } from './services/toast.service.js';

declare global {
  interface Window {
    closeAllModals: typeof closeAllModals;
    i18n: typeof i18n;
    openAlertModal: typeof openAlertModal;
    openConfirmModal: typeof openConfirmModal;
    openCustomModal: typeof openCustomModal;
    openDeleteConfirmModal: typeof openDeleteConfirmModal;
    openModal: typeof openModal;
    openPromptModal: typeof openPromptModal;
    showToast: typeof showToast;
    t: typeof t;
    toast: typeof toast;
  }
}

const HELP_ROUTE_PATTERN = /^\/(?:ayuda|help)(?:\/([a-z0-9-]+))?$/i;
const PAYMENT_ROUTE_PATTERN = /^\/pago\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const UUID_ROUTE_PATTERN = /^\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

if (typeof window !== 'undefined') {
  window.toast = toast;
  window.showToast = showToast;
  window.openModal = openModal;
  window.openConfirmModal = openConfirmModal;
  window.openPromptModal = openPromptModal;
  window.openAlertModal = openAlertModal;
  window.openDeleteConfirmModal = openDeleteConfirmModal;
  window.closeAllModals = closeAllModals;
  window.openCustomModal = openCustomModal;
  window.i18n = i18n;
  window.t = t;
}

let activeRouteToken = 0;

function navigate(cleanPathWithQuery: string): void {
  const qIndex = cleanPathWithQuery.indexOf('?');
  const rawPath = qIndex >= 0 ? cleanPathWithQuery.slice(0, qIndex) : cleanPathWithQuery;
  const query = qIndex >= 0 ? cleanPathWithQuery.slice(qIndex) : '';
  const localizedPath = `${i18n.localizePath(rawPath)}${query}`;
  const currentFull = `${window.location.pathname}${window.location.search}`;
  if (currentFull !== localizedPath) {
    window.history.pushState({}, '', localizedPath);
  }
  void renderCurrentRoute();
}

async function renderCurrentRoute(): Promise<void> {
  const viewContainer = document.querySelector<HTMLElement>('[data-ref="view-container"]');
  if (!viewContainer) return;

  const currentToken = ++activeRouteToken;
  const { cleanPath } = i18n.stripLanguage(window.location.pathname);
  const normalized = cleanPath.replace(/\/+$/, '') || '/';
  const helpMatch = normalized.match(HELP_ROUTE_PATTERN);
  const paymentMatch = normalized.match(PAYMENT_ROUTE_PATTERN);
  const uuidMatch = normalized.match(UUID_ROUTE_PATTERN);

  let nextView: HTMLElement;
  if (normalized === '/verificar') {
    nextView = await createVerifierView(navigate);
  } else if (helpMatch) {
    nextView = await createHelpView(helpMatch[1], navigate);
  } else if (paymentMatch) {
    nextView = await createPaymentCheckoutView(paymentMatch[1], navigate);
  } else if (uuidMatch) {
    nextView = await createRaffleDetailView(uuidMatch[1], navigate);
  } else {
    document.title = 'Sorteos Capital';
    nextView = await createHomeView(navigate);
  }

  if (currentToken !== activeRouteToken) {
    return;
  }

  viewContainer.innerHTML = '';
  viewContainer.appendChild(nextView);

  const scrollBody = document.querySelector<HTMLElement>('[data-ref="scrollable-body"]');
  if (scrollBody) {
    scrollBody.scrollTop = 0;
  }
  const innerScroll = viewContainer.querySelector<HTMLElement>('.component-block__scrollable');
  if (innerScroll) {
    innerScroll.scrollTop = 0;
  }
}

async function bootstrap(): Promise<void> {
  document.documentElement.setAttribute('data-theme', 'light');
  document.documentElement.classList.remove('dark');
  i18n.init();
  initImageLoader();
  initTooltips();
  i18n.translateDocument(document.body);

  window.addEventListener('popstate', () => {
    void renderCurrentRoute();
  });

  await renderCurrentRoute();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void bootstrap();
  });
} else {
  void bootstrap();
}

export {
  closeAllModals,
  openAlertModal,
  openConfirmModal,
  openCustomModal,
  openDeleteConfirmModal,
  openModal,
  openPromptModal,
  showToast,
  toast
};
