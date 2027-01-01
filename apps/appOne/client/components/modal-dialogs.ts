import type { ModalInstance, PromptModalOptions } from '../types/common.types.js';
import { i18n } from '../i18n/i18n.service.js';
import { openConfirmModal, openModal } from './modal.component.js';
import { renderPromptModalBody } from './modal-templates.js';

function openAlertModal(options: {
  buttonText?: string;
  description?: string;
  onClose?: () => void;
  title: string;
}): ModalInstance {
  const {
    buttonText = i18n.t('common.accept'),
    description = '',
    onClose = null,
    title,
  } = options;

  return openModal({
    confirmClass: 'component-button--black',
    confirmText: buttonText,
    description,
    onClose,
    showCancel: false,
    showConfirm: true,
    size: 'sm',
    title,
  });
}

function openDeleteConfirmModal(options: {
  cancelText?: string;
  confirmText?: string;
  description?: string;
  onConfirm: (inst: ModalInstance) => boolean | Promise<boolean | void> | void;
  title?: string;
}): ModalInstance {
  return openConfirmModal({
    cancelText: options.cancelText || i18n.t('common.cancel'),
    confirmClass: 'component-button--danger',
    confirmText: options.confirmText || i18n.t('common.delete'),
    description: options.description || i18n.t('modal.delete_confirm_desc'),
    isDanger: true,
    onConfirm: options.onConfirm,
    title: options.title || i18n.t('modal.delete_confirm_title'),
  });
}

function openPromptModal(options: PromptModalOptions): ModalInstance {
  const {
    cancelText = i18n.t('common.cancel'),
    confirmClass = 'component-button--black',
    confirmText = i18n.t('common.accept'),
    defaultValue = '',
    description = '',
    inputPlaceholder = '',
    inputType = 'text',
    onCancel = null,
    onConfirm,
    title,
  } = options;

  const modal = openModal({
    bodyHtml: renderPromptModalBody(inputPlaceholder, defaultValue, inputType),
    cancelText,
    confirmClass,
    confirmText,
    description,
    onCancel,
    onConfirm: async (inst) => {
      const input = inst.body.querySelector<HTMLInputElement>('[data-ref="input-prompt-value"]');
      const val = (input?.value || '').trim();
      return onConfirm(val, inst);
    },
    showCancel: true,
    showConfirm: true,
    size: 'sm',
    title,
  });

  const inputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-prompt-value"]');
  inputEl?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      modal.confirmBtn?.click();
    }
  });

  return modal;
}

export {
  openAlertModal,
  openDeleteConfirmModal,
  openPromptModal
};
