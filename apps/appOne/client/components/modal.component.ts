import type { ConfirmModalOptions, ModalInstance, ModalOptions } from '../types/common.types.js';
import { escapeHtml, hideElement, setupSheetDragToDismiss, showElement, toggleElement } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';

let activeModals: ModalInstance[] = [];

function closeAllModals(): void {
  const modalsToClose = [...activeModals];
  for (const modal of modalsToClose) {
    modal.close();
  }
  activeModals = [];
}

function openModal(options: ModalOptions = {}): ModalInstance {
  let {
    bodyHtml = '',
    cancelText = i18n.t('common.cancel'),
    confirmClass = 'component-button--black',
    confirmText = i18n.t('common.confirm'),
    description = '',
    onCancel = null,
    onClose = null,
    onConfirm = null,
    showCancel = true,
    showConfirm = true,
    size = 'sm',
    title = '',
  } = options;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('data-ref', 'modal-backdrop');

  backdrop.innerHTML = `
    <div class="modal-container" data-ref="modal-container">
      <button type="button" class="modal-close-btn" data-ref="btn-modal-close" aria-label="${i18n.t('common.close')}">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
      </button>
      <div class="modal-card modal-card--${size}" data-ref="modal-card">
        <div class="modal-card__drag-zone" data-ref="modal-drag-zone" aria-hidden="true">
          <div class="modal-card__drag-handle"></div>
        </div>
        <div class="modal-card__header" data-ref="modal-header">
          <h2 class="modal-card__title" data-ref="modal-title">${escapeHtml(title)}</h2>
          ${description ? `<p class="modal-card__desc" data-ref="modal-desc">${escapeHtml(description)}</p>` : ''}
        </div>
        <div class="modal-card__body" data-ref="modal-body"></div>
        <div class="modal-card__footer" data-ref="modal-footer">
          <div class="component-banner component-banner--danger is-hidden" data-ref="modal-error"></div>
          <div class="modal-card__actions" data-ref="modal-actions">
            ${showCancel ? `<button type="button" class="component-button component-button--h34" data-ref="btn-modal-cancel">${escapeHtml(cancelText)}</button>` : ''}
            ${showConfirm ? `<button type="button" class="component-button component-button--h34 ${confirmClass}" data-ref="btn-modal-confirm">${escapeHtml(confirmText)}</button>` : ''}
          </div>
        </div>
      </div>
    </div>
  `;

  const bodyContainer = backdrop.querySelector<HTMLElement>('[data-ref="modal-body"]');
  if (bodyContainer) {
    if (typeof bodyHtml === 'string') {
      bodyContainer.innerHTML = bodyHtml;
    } else if (bodyHtml instanceof HTMLElement) {
      bodyContainer.appendChild(bodyHtml);
    }
  }

  renderIcons(backdrop);

  const card = backdrop.querySelector<HTMLElement>('[data-ref="modal-card"]');
  const closeBtn = backdrop.querySelector<HTMLElement>('[data-ref="btn-modal-close"]');
  const cancelBtn = backdrop.querySelector<HTMLElement>('[data-ref="btn-modal-cancel"]');
  const confirmBtn = backdrop.querySelector<HTMLButtonElement>('[data-ref="btn-modal-confirm"]');
  const errorBanner = backdrop.querySelector<HTMLElement>('[data-ref="modal-error"]');
  const titleEl = backdrop.querySelector<HTMLElement>('[data-ref="modal-title"]');
  const descEl = backdrop.querySelector<HTMLElement>('[data-ref="modal-desc"]');
  const dragZone = backdrop.querySelector<HTMLElement>('[data-ref="modal-drag-zone"]');

  let isClosing = false;
  let dragCleanup: (() => void) | null = null;

  const modalInstance: ModalInstance = {
    backdrop,
    body: bodyContainer || document.createElement('div'),
    btnCancel: cancelBtn as any,
    btnConfirm: confirmBtn,
    cancelBtn,
    card,
    clearError() {
      if (errorBanner) {
        errorBanner.textContent = '';
        hideElement(errorBanner);
      }
    },
    close() {
      if (isClosing) return;
      isClosing = true;

      backdrop.classList.remove('is-visible');
      document.removeEventListener('keydown', handleKeyDown);
      if (dragCleanup) {
        dragCleanup();
        dragCleanup = null;
      }

      setTimeout(() => {
        if (backdrop.parentNode) {
          backdrop.parentNode.removeChild(backdrop);
        }
        activeModals = activeModals.filter((m) => m !== modalInstance);
        if (activeModals.length === 0 && document.querySelectorAll('.modal-backdrop.is-visible').length === 0) {
          document.body.classList.remove('modal-open');
        }
        if (onClose) {
          onClose();
        }
      }, 200);
    },
    closeBtn,
    confirmBtn,
    errorBanner,
    setBody(newBody: HTMLElement | string) {
      if (!bodyContainer) return;
      if (typeof newBody === 'string') {
        bodyContainer.innerHTML = newBody;
      } else if (newBody instanceof HTMLElement) {
        bodyContainer.innerHTML = '';
        bodyContainer.appendChild(newBody);
      }
      renderIcons(bodyContainer);
    },
    setConfirmLoading(isLoading: boolean, loadingText = i18n.t('common.loading')) {
      if (!confirmBtn) return;
      if (isLoading) {
        confirmBtn.disabled = true;
        confirmBtn.setAttribute('data-original-text', confirmBtn.textContent || '');
        confirmBtn.textContent = loadingText;
      } else {
        confirmBtn.disabled = false;
        confirmBtn.textContent = confirmBtn.getAttribute('data-original-text') || confirmText;
      }
    },
    setConfirmText(newText: string) {
      confirmText = newText;
      if (confirmBtn) {
        confirmBtn.textContent = newText;
      }
    },
    setConfirmVisible(visible: boolean) {
      if (confirmBtn) {
        toggleElement(confirmBtn, visible);
      }
    },
    setDescription(newDesc: string) {
      if (descEl) {
        descEl.innerHTML = newDesc;
        showElement(descEl);
      }
    },
    setOnConfirm(fn: ((inst: ModalInstance) => boolean | Promise<boolean | void> | void) | null) {
      onConfirm = fn;
    },
    setTitle(newTitle: string) {
      if (titleEl) {
        titleEl.textContent = newTitle;
      }
    },
    showError(message: string) {
      if (errorBanner) {
        errorBanner.textContent = message;
        showElement(errorBanner);
      }
    },
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      modalInstance.close();
    }
  };

  document.addEventListener('keydown', handleKeyDown);

  closeBtn?.addEventListener('click', () => {
    modalInstance.close();
  });

  cancelBtn?.addEventListener('click', () => {
    if (onCancel) {
      onCancel(modalInstance);
    }
    modalInstance.close();
  });

  confirmBtn?.addEventListener('click', async () => {
    if (onConfirm) {
      const shouldClose = await onConfirm(modalInstance);
      if (shouldClose !== false) {
        modalInstance.close();
      }
    } else {
      modalInstance.close();
    }
  });

  backdrop.addEventListener('click', (e: MouseEvent) => {
    if (e.target === backdrop) {
      modalInstance.close();
    }
  });

  document.body.appendChild(backdrop);
  document.body.classList.add('modal-open');
  activeModals.push(modalInstance);

  requestAnimationFrame(() => {
    backdrop.classList.add('is-visible');
    const firstInput = backdrop.querySelector<HTMLInputElement>('input:not([type="hidden"]), select, textarea');
    if (firstInput) {
      firstInput.focus();
    }
  });

  if (dragZone && card) {
    dragCleanup = setupSheetDragToDismiss(dragZone, card, backdrop, () => modalInstance.close());
  }

  return modalInstance;
}

function openConfirmModal(options: ConfirmModalOptions = {}): ModalInstance {
  const {
    cancelText = i18n.t('common.cancel'),
    confirmClass = options.isDanger ? 'component-button--danger' : 'component-button--black',
    confirmText = i18n.t('common.confirm'),
    description = '',
    onCancel = null,
    onConfirm = null,
    title = i18n.t('modal.are_you_sure'),
  } = options;

  return openModal({
    cancelText,
    confirmClass,
    confirmText,
    description,
    onCancel,
    onConfirm,
    showCancel: true,
    showConfirm: true,
    size: 'sm',
    title,
  });
}

function openCustomModal(options: {
  backdropClass?: string;
  backdropRef?: string;
  contentHtml: string;
  onClose?: () => void;
}): ModalInstance {
  const {
    backdropClass = 'modal-backdrop',
    backdropRef = 'modal-backdrop',
    contentHtml,
    onClose = null,
  } = options;

  const backdrop = document.createElement('div');
  backdrop.className = backdropClass;
  backdrop.setAttribute('data-ref', backdropRef);
  backdrop.innerHTML = contentHtml;

  renderIcons(backdrop);

  const card = backdrop.querySelector<HTMLElement>('[data-ref*="modal-card"]') || backdrop.querySelector<HTMLElement>('.modal-card');
  const closeBtn = backdrop.querySelector<HTMLElement>('[data-ref="btn-modal-close"]');
  const dragZone = backdrop.querySelector<HTMLElement>('[data-ref*="drag-zone"]');
  const bodyContainer = backdrop.querySelector<HTMLElement>('[data-ref*="body"]') || card || backdrop;
  const confirmBtn = backdrop.querySelector<HTMLButtonElement>('[data-ref*="confirm"], [data-ref*="submit"], [data-ref*="action"]');
  const cancelBtn = backdrop.querySelector<HTMLElement>('[data-ref*="cancel"]');
  const errorBanner = backdrop.querySelector<HTMLElement>('[data-ref*="error"]');

  let isClosing = false;
  let dragCleanup: (() => void) | null = null;

  const modalInstance: ModalInstance = {
    backdrop,
    body: bodyContainer,
    btnCancel: cancelBtn as any,
    btnConfirm: confirmBtn,
    cancelBtn,
    card,
    clearError() {
      if (errorBanner) {
        errorBanner.textContent = '';
        hideElement(errorBanner);
      }
    },
    close() {
      if (isClosing) return;
      isClosing = true;

      backdrop.classList.remove('is-visible');
      document.removeEventListener('keydown', handleKeyDown);
      if (dragCleanup) {
        dragCleanup();
        dragCleanup = null;
      }

      setTimeout(() => {
        if (backdrop.parentNode) {
          backdrop.parentNode.removeChild(backdrop);
        }
        activeModals = activeModals.filter((m) => m !== modalInstance);
        if (activeModals.length === 0 && document.querySelectorAll('.modal-backdrop.is-visible').length === 0) {
          document.body.classList.remove('modal-open');
        }
        if (onClose) {
          onClose();
        }
      }, 200);
    },
    closeBtn,
    confirmBtn,
    errorBanner,
    setBody(newBody: HTMLElement | string) {
      if (typeof newBody === 'string') {
        bodyContainer.innerHTML = newBody;
      } else if (newBody instanceof HTMLElement) {
        bodyContainer.innerHTML = '';
        bodyContainer.appendChild(newBody);
      }
      renderIcons(bodyContainer);
    },
    setConfirmLoading(isLoading: boolean, loadingText = i18n.t('common.loading')) {
      if (!confirmBtn) return;
      if (isLoading) {
        confirmBtn.disabled = true;
        confirmBtn.setAttribute('data-original-text', confirmBtn.textContent || '');
        confirmBtn.textContent = loadingText;
      } else {
        confirmBtn.disabled = false;
        confirmBtn.textContent = confirmBtn.getAttribute('data-original-text') || '';
      }
    },
    setConfirmText(newText: string) {
      if (confirmBtn) {
        confirmBtn.textContent = newText;
      }
    },
    setConfirmVisible(visible: boolean) {
      if (confirmBtn) {
        toggleElement(confirmBtn, visible);
      }
    },
    setDescription() {},
    setOnConfirm() {},
    setTitle() {},
    showError(message: string) {
      if (errorBanner) {
        errorBanner.textContent = message;
        showElement(errorBanner);
      }
    },
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      modalInstance.close();
    }
  };

  document.addEventListener('keydown', handleKeyDown);

  closeBtn?.addEventListener('click', (e: MouseEvent) => {
    e.preventDefault();
    modalInstance.close();
  });

  backdrop.addEventListener('click', (e: MouseEvent) => {
    if (e.target === backdrop) {
      e.preventDefault();
      modalInstance.close();
    }
  });

  document.body.appendChild(backdrop);
  document.body.classList.add('modal-open');
  activeModals.push(modalInstance);

  requestAnimationFrame(() => {
    backdrop.classList.add('is-visible');
    const firstInput = backdrop.querySelector<HTMLInputElement>('input:not([type="hidden"]), select, textarea');
    if (firstInput) {
      firstInput.focus();
    }
  });

  if (dragZone && card) {
    dragCleanup = setupSheetDragToDismiss(dragZone, card, backdrop, () => modalInstance.close());
  }

  return modalInstance;
}

export {
  closeAllModals,
  openConfirmModal,
  openCustomModal,
  openModal,
  setupSheetDragToDismiss
};