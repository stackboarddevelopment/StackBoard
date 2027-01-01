import {
  closeAllModals,
  openConfirmModal,
  openCustomModal,
  openModal,
} from './components/modal.component.js';
import { createHomeView } from './views/home.view.js';
import { i18n, t } from './i18n/i18n.service.js';
import { initImageLoader } from './services/image-loader.service.js';
import { initTooltips } from './services/tooltip.service.js';
import {
  openAlertModal,
  openDeleteConfirmModal,
  openPromptModal,
} from './components/modal-dialogs.js';
import { showToast, toast } from './services/toast.service.js';
import { themeService } from './services/theme.service.js';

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
    themeService: typeof themeService;
    toast: typeof toast;
  }
}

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
  window.themeService = themeService;
  window.i18n = i18n;
  window.t = t;
}

async function bootstrap(): Promise<void> {
  i18n.init();
  themeService.init();
  initImageLoader();
  initTooltips();
  i18n.translateDocument(document.body);

  const viewContainer = document.querySelector<HTMLElement>('[data-ref="view-container"]');
  if (viewContainer) {
    const homeView = await createHomeView();
    viewContainer.innerHTML = '';
    viewContainer.appendChild(homeView);
  }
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
