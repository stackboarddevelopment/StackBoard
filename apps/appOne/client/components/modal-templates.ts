import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';

function renderPromptModalBody(placeholder = '', defaultValue = '', inputType = 'text'): string {
  const displayPlaceholder = placeholder || i18n.t('modal.enter_value');
  return `
    <div class="component-form-group" data-ref="modal-prompt-fields">
      <label class="component-field" data-ref="field-prompt-input">
        <input type="${inputType}" class="component-field__input" data-ref="input-prompt-value" placeholder=" " value="${escapeHtml(defaultValue)}" />
        <span class="component-field__label" data-ref="label-prompt-input">${escapeHtml(displayPlaceholder)}</span>
      </label>
    </div>
  `;
}

function renderMessageModalBody(message: string): string {
  return `
    <div class="component-modal__message" data-ref="modal-message">
      ${escapeHtml(message)}
    </div>
  `;
}

export {
  renderMessageModalBody,
  renderPromptModalBody
};
