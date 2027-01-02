(function initModalSystem() {
  const ICON_CLOSE = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z"/></svg>';
  let activeModals = [];

  function translate(key, params) {
    if (window.i18n && typeof window.i18n.t === 'function') {
      return window.i18n.t(key, params);
    }
    return key;
  }

  function escapeText(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function closeAllModals() {
    const copy = [...activeModals];
    copy.forEach((m) => m.close());
    activeModals = [];
  }

  function openModal(options = {}) {
    const {
      bodyHtml = '',
      cancelText = translate('common.cancel'),
      confirmClass = 'component-button--black',
      confirmText = translate('common.confirm'),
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
    backdrop.className = 'component-modal-backdrop';
    backdrop.setAttribute('data-ref', 'modal-backdrop');

    backdrop.innerHTML = `
      <div class="component-modal-container component-modal-container--${escapeText(size)}" data-ref="modal-container">
        <button type="button" class="component-modal-close" data-ref="btn-modal-close" aria-label="${escapeText(translate('common.close'))}">
          ${ICON_CLOSE}
        </button>
        <div class="component-modal-card component-modal-card--${escapeText(size)}" data-ref="modal-card">
          <div class="component-modal-card__header" data-ref="modal-header">
            <h2 class="component-modal-card__title" data-ref="modal-title">${escapeText(title)}</h2>
            ${description ? `<p class="component-modal-card__desc" data-ref="modal-desc">${escapeText(description)}</p>` : ''}
          </div>
          <div class="component-modal-card__body" data-ref="modal-body"></div>
          <div class="component-modal-card__footer" data-ref="modal-footer">
            <div class="component-banner component-banner--danger is-hidden" data-ref="modal-error"></div>
            <div class="component-modal-card__actions" data-ref="modal-actions">
              ${showCancel ? `<button type="button" class="component-button component-button--h36 component-button--secondary" data-ref="btn-modal-cancel">${escapeText(cancelText)}</button>` : ''}
              ${showConfirm ? `<button type="button" class="component-button component-button--h36 ${escapeText(confirmClass)}" data-ref="btn-modal-confirm">${escapeText(confirmText)}</button>` : ''}
            </div>
          </div>
        </div>
      </div>
    `;

    const card = backdrop.querySelector('[data-ref="modal-card"]');
    const bodyEl = backdrop.querySelector('[data-ref="modal-body"]');
    const closeBtn = backdrop.querySelector('[data-ref="btn-modal-close"]');
    const cancelBtn = backdrop.querySelector('[data-ref="btn-modal-cancel"]');
    const confirmBtn = backdrop.querySelector('[data-ref="btn-modal-confirm"]');
    const errorBanner = backdrop.querySelector('[data-ref="modal-error"]');

    if (bodyEl && bodyHtml) {
      if (typeof bodyHtml === 'string') {
        bodyEl.innerHTML = bodyHtml;
      } else if (bodyHtml instanceof HTMLElement) {
        bodyEl.appendChild(bodyHtml);
      }
    }

    let isClosing = false;
    let confirmHandler = onConfirm;

    const modalInstance = {
      backdrop,
      body: bodyEl,
      cancelBtn,
      card,
      clearError() {
        if (errorBanner) {
          errorBanner.textContent = '';
          errorBanner.classList.add('is-hidden');
        }
      },
      close() {
        if (isClosing) return;
        isClosing = true;
        backdrop.classList.remove('is-visible');
        document.removeEventListener('keydown', handleKeyDown);
        setTimeout(() => {
          if (backdrop.parentNode) {
            backdrop.parentNode.removeChild(backdrop);
          }
          activeModals = activeModals.filter((m) => m !== modalInstance);
          if (activeModals.length === 0) {
            document.body.classList.remove('modal-open');
          }
          if (typeof onClose === 'function') {
            onClose();
          }
        }, 220);
      },
      closeBtn,
      confirmBtn,
      errorBanner,
      setConfirmLoading(loading) {
        if (!confirmBtn) return;
        if (loading) {
          confirmBtn.disabled = true;
          if (!confirmBtn.hasAttribute('data-original-text')) {
            confirmBtn.setAttribute('data-original-text', confirmBtn.textContent || confirmText);
          }
          confirmBtn.innerHTML = '<span class="component-spinner component-spinner--sm" data-ref="modal-spinner" aria-hidden="true"></span>';
        } else {
          confirmBtn.disabled = false;
          confirmBtn.textContent = confirmBtn.getAttribute('data-original-text') || confirmText;
          confirmBtn.removeAttribute('data-original-text');
        }
      },
      setOnConfirm(fn) {
        confirmHandler = fn;
      },
      showError(message) {
        if (errorBanner) {
          errorBanner.textContent = message;
          errorBanner.classList.remove('is-hidden');
        }
      },
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && activeModals[activeModals.length - 1] === modalInstance) {
        e.preventDefault();
        modalInstance.close();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    closeBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      modalInstance.close();
    });

    cancelBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      if (typeof onCancel === 'function') {
        onCancel(modalInstance);
      }
      modalInstance.close();
    });

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        e.preventDefault();
        modalInstance.close();
      }
    });

    confirmBtn?.addEventListener('click', async (e) => {
      e.preventDefault();
      if (confirmBtn.disabled) return;
      if (typeof confirmHandler !== 'function') {
        modalInstance.close();
        return;
      }
      modalInstance.setConfirmLoading(true);
      try {
        const result = await confirmHandler(modalInstance);
        if (result !== false) {
          modalInstance.close();
        } else {
          modalInstance.setConfirmLoading(false);
        }
      } catch {
        modalInstance.setConfirmLoading(false);
        modalInstance.showError(translate('common.error'));
      }
    });

    document.body.appendChild(backdrop);
    document.body.classList.add('modal-open');
    activeModals.push(modalInstance);

    requestAnimationFrame(() => {
      backdrop.classList.add('is-visible');
      const firstInput = backdrop.querySelector('input:not([type="hidden"]), select, textarea');
      if (firstInput) {
        firstInput.focus();
      }
    });

    return modalInstance;
  }

  function openConfirmModal(options = {}) {
    const {
      cancelText = translate('common.cancel'),
      confirmClass = options.isDanger ? 'component-button--danger' : 'component-button--black',
      confirmText = translate('common.confirm'),
      description = '',
      onCancel = null,
      onConfirm = null,
      title = translate('modal.are_you_sure'),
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

  function openDeleteConfirmModal(options = {}) {
    return openConfirmModal({
      cancelText: options.cancelText || translate('common.cancel'),
      confirmClass: 'component-button--danger',
      confirmText: options.confirmText || translate('common.delete'),
      description: options.description || translate('modal.delete_confirm_desc'),
      isDanger: true,
      onConfirm: options.onConfirm,
      title: options.title || translate('modal.delete_confirm_title'),
    });
  }

  function openAlertModal(options = {}) {
    return openModal({
      confirmClass: 'component-button--black',
      confirmText: options.buttonText || translate('common.accept'),
      description: options.description || '',
      onClose: options.onClose || null,
      showCancel: false,
      showConfirm: true,
      size: 'sm',
      title: options.title || '',
    });
  }

  window.openModal = openModal;
  window.openConfirmModal = openConfirmModal;
  window.openDeleteConfirmModal = openDeleteConfirmModal;
  window.openAlertModal = openAlertModal;
  window.closeAllModals = closeAllModals;
})();
