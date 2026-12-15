import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';

function renderPromptModalBody(placeholder = '', defaultValue = '', inputType = 'text'): string {
  const displayPlaceholder = placeholder || i18n.t('modal.enter_value');
  return `
    <div class="component-modal-form-vertical" data-ref="modal-prompt-fields">
      <label class="component-field" data-ref="field-prompt-input">
        <input type="${inputType}" class="component-field__input" data-ref="input-prompt-value" placeholder=" " value="${escapeHtml(defaultValue)}" />
        <span class="component-field__label" data-ref="label-prompt-input">${escapeHtml(displayPlaceholder)}</span>
      </label>
    </div>
  `;
}

function renderMessageModalBody(message: string): string {
  return `
    <div class="component-modal-card__message" data-ref="modal-message">
      ${escapeHtml(message)}
    </div>
  `;
}

function renderVerifyEmailCodeModalBody(): string {
  return `
    <div class="component-modal-form-vertical" data-ref="modal-verify-email-code-fields">
      <label class="component-field" data-ref="field-email-code">
        <input class="component-field__input" data-ref="input-email-code" type="text" maxlength="6" placeholder=" " autocomplete="one-time-code" inputmode="numeric" />
        <span class="component-field__label" data-ref="label-email-code">${escapeHtml(i18n.t('auth.digit_code'))}</span>
      </label>
    </div>
  `;
}

function renderIdentityVerificationModalBody(extraWarningHtml = '', hasPassword = true): string {
  return `
    <div class="component-modal-form-vertical" data-ref="modal-identity-verify-fields">
      ${extraWarningHtml}
      <div class="component-badge-group" data-ref="verify-method-badges">
        ${hasPassword ? `
          <button type="button" class="component-badge component-badge--interactive" data-ref="badge-verify-password">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#lock"></use></svg>
            <span>${escapeHtml(i18n.t('modal.verify_with_password'))}</span>
          </button>
        ` : ''}
        <button type="button" class="component-badge component-badge--interactive" data-ref="badge-verify-google">
          <svg class="component-icon component-icon--colored" aria-hidden="true"><use href="/icons.svg#google_colored"></use></svg>
          <span>${escapeHtml(i18n.t('modal.verify_with_google'))}</span>
        </button>
      </div>
      ${hasPassword ? `
        <div class="is-hidden" data-ref="panel-verify-password">
          <label class="component-field" data-ref="field-modal-password">
            <input type="password" class="component-field__input component-field__input--has-action" data-ref="input-modal-password" maxlength="128" placeholder=" " autocomplete="current-password" />
            <span class="component-field__label" data-ref="label-modal-password">${escapeHtml(i18n.t('modal.confirm_current_password'))}</span>
            <button type="button" class="component-field__action" data-ref="btn-toggle-modal-password" aria-label="${escapeHtml(i18n.t('auth.cancel_password_toggle'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#visibility"></use></svg>
            </button>
          </label>
        </div>
      ` : ''}
      <div class="is-hidden" data-ref="panel-verify-google">
        <div class="component-verify-status" data-ref="google-verify-status-box">
          <span class="component-spinner" data-ref="google-verify-spinner" aria-hidden="true"></span>
          <span data-ref="google-verify-waiting-text">${escapeHtml(i18n.t('modal.google_verify_waiting'))}</span>
          <button type="button" class="component-button component-button--h34" data-ref="btn-reopen-google-verify">
            ${escapeHtml(i18n.t('modal.google_verify_reopen'))}
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderVerifyPasswordModalBody(hasPassword = true): string {
  return renderIdentityVerificationModalBody('', hasPassword);
}

function renderNewPasswordModalBody(): string {
  return `
    <div class="component-modal-form-vertical" data-ref="modal-new-password-fields">
      <label class="component-field" data-ref="field-new-password">
        <input type="password" class="component-field__input component-field__input--has-action" data-ref="input-new-password" maxlength="128" placeholder=" " autocomplete="new-password" />
        <span class="component-field__label" data-ref="label-new-password">${escapeHtml(i18n.t('auth.new_password'))}</span>
        <button type="button" class="component-field__action" data-ref="btn-toggle-new-password" aria-label="${escapeHtml(i18n.t('auth.cancel_password_toggle'))}">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#visibility"></use></svg>
        </button>
      </label>
      <label class="component-field" data-ref="field-confirm-password">
        <input type="password" class="component-field__input component-field__input--has-action" data-ref="input-confirm-password" maxlength="128" placeholder=" " autocomplete="new-password" />
        <span class="component-field__label" data-ref="label-confirm-password">${escapeHtml(i18n.t('auth.new_password_confirm'))}</span>
        <button type="button" class="component-field__action" data-ref="btn-toggle-confirm-password" aria-label="${escapeHtml(i18n.t('auth.cancel_password_toggle'))}">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#visibility"></use></svg>
        </button>
      </label>
    </div>
  `;
}

function renderDisable2FAModalBody(hasPassword = true): string {
  return `
    <div class="component-modal-form-vertical" data-ref="modal-disable-2fa-fields">
      <label class="component-field" data-ref="field-disable-2fa-credential">
        ${hasPassword ? `
          <input type="password" class="component-field__input" data-ref="input-disable-2fa-code" maxlength="128" placeholder=" " />
          <span class="component-field__label" data-ref="label-disable-2fa-code">${escapeHtml(i18n.t('modal.password_or_code'))}</span>
        ` : `
          <input type="text" class="component-field__input" data-ref="input-disable-2fa-code" maxlength="32" placeholder=" " autocomplete="one-time-code" />
          <span class="component-field__label" data-ref="label-disable-2fa-code">${escapeHtml(i18n.t('auth.two_factor_code_placeholder'))}</span>
        `}
      </label>
    </div>
  `;
}

function renderTwoFactorModalContent(): string {
  return `
    <div class="component-modal-container" data-ref="modal-2fa-container">
      <button type="button" class="component-modal-close-btn" data-ref="btn-modal-close" aria-label="${escapeHtml(i18n.t('common.close'))}">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
      </button>
      <div class="component-modal-card component-modal-card--split" data-ref="modal-card-2fa">
        <div class="component-modal-card__drag-zone" data-ref="modal-drag-zone" aria-hidden="true">
          <div class="component-modal-card__drag-handle"></div>
        </div>
        <div class="component-modal-split__left" data-ref="modal-split-left">
          <div class="component-modal-split__stage" data-ref="stage-1-container">
            <div class="component-modal-split__content" data-ref="stage-1-content">
              <div class="component-modal-split__header" data-ref="stage-1-header">
                <h2 class="component-modal-split__title" data-ref="stage-1-title">${escapeHtml(i18n.t('modal.scan_qr_title'))}</h2>
                <p class="component-modal-split__desc" data-ref="stage-1-desc">${escapeHtml(i18n.t('modal.scan_qr_desc'))}</p>
              </div>

              <div class="component-modal-split__form" data-ref="stage-1-form">
                <label class="component-field" data-ref="field-modal-2fa-code">
                  <input class="component-field__input" data-ref="input-modal-2fa-code" type="text" maxlength="6" placeholder=" " autocomplete="one-time-code" inputmode="numeric" />
                  <span class="component-field__label" data-ref="label-modal-2fa-code">${escapeHtml(i18n.t('auth.digit_code'))}</span>
                </label>

                <button type="button" class="component-modal-split__link-toggle" data-ref="btn-toggle-secret">
                  <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#key"></use></svg>
                  <span data-ref="toggle-secret-text">${escapeHtml(i18n.t('modal.see_secret_key'))}</span>
                </button>

                <div class="component-modal-split__secret-box is-hidden" data-ref="box-secret-key">
                  <code class="component-modal-split__secret-value" data-ref="text-secret-value"></code>
                  <button type="button" class="component-modal-split__secret-copy" data-ref="btn-copy-secret" title="${escapeHtml(i18n.t('common.copy'))}" aria-label="${escapeHtml(i18n.t('common.copy'))}">
                    <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#content_copy"></use></svg>
                  </button>
                </div>
              </div>
            </div>

            <div class="component-modal-split__actions" data-ref="stage-1-actions">
              <button type="button" class="component-button component-button--h44 component-button--black component-button--w-full" data-ref="btn-continue-2fa">${escapeHtml(i18n.t('common.confirm'))}</button>
              <div class="component-banner component-banner--danger component-banner--mt-sm is-hidden" data-ref="modal-2fa-error"></div>
            </div>
          </div>

          <div class="component-modal-split__stage is-hidden" data-ref="stage-2-container">
            <div class="component-modal-split__content" data-ref="stage-2-content">
              <div class="component-modal-split__header" data-ref="stage-2-header">
                <h2 class="component-modal-split__title" data-ref="stage-2-title">${escapeHtml(i18n.t('modal.recovery_codes_title'))}</h2>
                <p class="component-modal-split__desc" data-ref="stage-2-desc">${escapeHtml(i18n.t('modal.recovery_codes_desc'))}</p>
              </div>

              <div class="component-backup-codes-grid" data-ref="backup-codes-grid"></div>
            </div>

            <div class="component-modal-split__backup-actions" data-ref="stage-2-actions">
              <button type="button" class="component-button component-button--h36" data-ref="btn-copy-backup-codes">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#content_copy"></use></svg>
                <span data-ref="btn-copy-text">${escapeHtml(i18n.t('modal.copy_all'))}</span>
              </button>
              <button type="button" class="component-button component-button--h36 component-button--black" data-ref="btn-finish-2fa">${escapeHtml(i18n.t('modal.finish'))}</button>
            </div>
          </div>
        </div>

        <div class="component-modal-split__right" data-ref="modal-split-right">
          <div class="component-modal-split__visual-stage component-modal-split__visual-stage--qr" data-ref="visual-stage-1">
            <div class="component-modal-split__qr-canvas" data-ref="qr-container"></div>
          </div>

          <div class="component-modal-split__visual-stage component-image-host is-hidden" data-ref="visual-stage-2" data-img-host="true" data-img-state="loading">
            <img class="component-modal-split__illustration component-image" data-ref="two-factor-shield-img" data-fallback="default" data-img-state="loading" src="/images/modals/two-factor-backup-banner.svg" alt="${escapeHtml(i18n.t('settings.security.two_factor_alt'))}" />
          </div>
        </div>
      </div>
    </div>
  `;
}

export {
  renderDisable2FAModalBody,
  renderIdentityVerificationModalBody,
  renderMessageModalBody,
  renderNewPasswordModalBody,
  renderPromptModalBody,
  renderTwoFactorModalContent,
  renderVerifyEmailCodeModalBody,
  renderVerifyPasswordModalBody
};
