import {
  STAMP_MAX_DIMENSION,
  STAMP_MIN_DIMENSION,
  loadImageFromFile,
} from '../utils/image-stamp.util.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from './modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface StampPickerModalOptions {
  onImageReady: (file: File, img: HTMLImageElement) => void;
}

function openStampPickerModal(options: StampPickerModalOptions): void {
  let selectedFile: File | null = null;
  let loadedImage: HTMLImageElement | null = null;
  let isDecoding = false;

  const modal = openModal({
    bodyHtml: `
      <div class="component-stack" data-ref="stamp-picker-form">
        <div class="component-field-group">
          <label class="component-field-label" for="field-stamp-file">${escapeHtml(i18n.t('stamp.pick_label'))}</label>
          <button
            type="button"
            class="component-dropdown__trigger component-dropdown__trigger--full"
            data-ref="stamp-pick-btn"
          >
            <span class="component-dropdown__trigger-left">
              <span class="component-icon component-dropdown__trigger-icon">photo_library</span>
              <span class="component-dropdown__trigger-text" data-ref="stamp-pick-label">${escapeHtml(i18n.t('stamp.pick_btn'))}</span>
            </span>
            <span class="component-icon component-dropdown__trigger-icon">upload</span>
          </button>
          <div class="component-field-hint">${escapeHtml(i18n.t('stamp.pick_hint', { max: STAMP_MAX_DIMENSION, min: STAMP_MIN_DIMENSION }))}</div>
          <input
            id="field-stamp-file"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            style="display: none;"
            data-ref="stamp-file-input"
          />
        </div>
      </div>
    `,
    cancelText: i18n.t('common.cancel'),
    confirmClass: 'component-button--black',
    confirmText: i18n.t('stamp.confirm_pick_btn'),
    description: i18n.t('stamp.modal_desc'),
    showCancel: true,
    showConfirm: true,
    size: 'sm',
    title: i18n.t('stamp.modal_title'),
    onConfirm(inst) {
      inst.clearError();
      if (isDecoding) {
        return false;
      }
      if (!selectedFile || !loadedImage) {
        inst.showError(i18n.t('stamp.invalid_image'));
        return false;
      }
      options.onImageReady(selectedFile, loadedImage);
      return true;
    },
  });

  renderIcons(modal.body);

  const fileInput = modal.body.querySelector<HTMLInputElement>('[data-ref="stamp-file-input"]');
  const pickBtn = modal.body.querySelector<HTMLButtonElement>('[data-ref="stamp-pick-btn"]');
  const pickLabel = modal.body.querySelector<HTMLElement>('[data-ref="stamp-pick-label"]');

  pickBtn?.addEventListener('click', () => {
    fileInput?.click();
  });

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) {
      return;
    }
    modal.clearError();
    isDecoding = true;
    if (pickLabel) {
      pickLabel.textContent = file.name;
    }
    try {
      const img = await loadImageFromFile(file);
      selectedFile = file;
      loadedImage = img;
      modal.close();
      options.onImageReady(file, img);
    } catch {
      selectedFile = null;
      loadedImage = null;
      modal.showError(i18n.t('stamp.invalid_image'));
      toast.error(i18n.t('stamp.invalid_image'));
    } finally {
      isDecoding = false;
    }
  });
}

export { openStampPickerModal };

export type { StampPickerModalOptions };
