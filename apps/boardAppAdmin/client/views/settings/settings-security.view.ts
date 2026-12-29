import { currentUser, getApi, postApi } from '../../services/api.service.js';
import { escapeHtml } from '../../utils/dom.util.js';
import { i18n } from '../../i18n/i18n.service.js';
import { open2FAModal } from '../../components/modal.component.js';
import {
  openDisable2FAModal,
  openVerifyPasswordModal,
  setupNewPasswordModalStep,
} from '../../components/modal-dialogs.js';
import { renderIcons } from '../../services/icon.service.js';
import { toast } from '../../services/toast.service.js';

interface SecurityAccountInfo {
  email: string;
  google_connected: boolean;
  has_password: boolean;
  id: number;
  two_factor_enabled: boolean;
  username: string;
}

async function createSettingsSecurityView(_navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--narrow';
  container.setAttribute('data-ref', 'settings-security-layout');

  let hasPassword = Boolean(currentUser?.has_password);
  let is2faEnabled = Boolean(currentUser?.two_factor_enabled);

  try {
    const res = await getApi<{ account?: SecurityAccountInfo; ok?: boolean }>('/api/settings/security/status');
    if (res.ok && res.account) {
      hasPassword = Boolean(res.account.has_password);
      is2faEnabled = Boolean(res.account.two_factor_enabled);
      if (currentUser) {
        currentUser.has_password = hasPassword;
        currentUser.two_factor_enabled = is2faEnabled;
      }
    }
  } catch {}

  container.innerHTML = `
    <div class="component-header" data-ref="settings-header">
      <h1 class="component-title" data-ref="settings-title">${escapeHtml(i18n.t('settings.security.title'))}</h1>
      <p class="component-subtitle" data-ref="settings-subtitle">${escapeHtml(i18n.t('settings.security.subtitle'))}</p>
    </div>

    <div class="component-group" data-ref="group-auth-methods">
      <div class="component-item" data-ref="item-password">
        <div class="component-item__content" data-ref="item-password-content">
          <div class="component-item__icon-box" data-ref="item-password-icon-box">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#lock"></use></svg>
          </div>
          <div class="component-item__text" data-ref="item-password-text">
            <h2 class="component-item__title" data-ref="item-password-title">${escapeHtml(i18n.t('settings.security.password_title'))}</h2>
            <p class="component-item__desc" data-ref="item-password-desc">${escapeHtml(i18n.t('settings.security.password_desc'))}</p>
          </div>
        </div>
        <div class="component-item__actions" data-ref="item-password-actions">
          <button type="button" class="component-button component-button--h34" data-ref="btn-change-password">
            ${escapeHtml(hasPassword ? i18n.t('settings.security.change_password') : i18n.t('settings.security.create_password'))}
          </button>
        </div>
      </div>

      <hr class="component-divider" />

      <div class="component-item" data-ref="item-2fa">
        <div class="component-item__content" data-ref="item-2fa-content">
          <div class="component-item__icon-box" data-ref="item-2fa-icon-box">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#shield"></use></svg>
          </div>
          <div class="component-item__text" data-ref="item-2fa-text">
            <div class="component-inline-row">
              <h2 class="component-item__title" data-ref="item-2fa-title">${escapeHtml(i18n.t('settings.security.two_factor'))}</h2>
              <span class="component-badge component-badge--sm ${is2faEnabled ? 'component-badge--success' : 'component-badge--neutral'}" data-ref="badge-2fa-status">
                ${escapeHtml(is2faEnabled ? i18n.t('settings.security.status_2fa_enabled') : i18n.t('settings.security.status_2fa_disabled'))}
              </span>
            </div>
            <p class="component-item__desc" data-ref="item-2fa-desc">${escapeHtml(i18n.t('settings.security.two_factor_desc'))}</p>
          </div>
        </div>
        <div class="component-item__actions" data-ref="item-2fa-actions">
          <button type="button" class="component-button component-button--h34 ${is2faEnabled ? 'component-button--danger' : ''}" data-ref="btn-configure-2fa">
            ${escapeHtml(is2faEnabled ? i18n.t('settings.security.disable_2fa') : i18n.t('settings.security.setup_2fa'))}
          </button>
        </div>
      </div>
    </div>
  `;

  renderIcons(container);

  const btnChangePwd = container.querySelector<HTMLButtonElement>('[data-ref="btn-change-password"]');
  const badge2FA = container.querySelector<HTMLElement>('[data-ref="badge-2fa-status"]');
  const btn2FA = container.querySelector<HTMLButtonElement>('[data-ref="btn-configure-2fa"]');

  const update2FAUi = (enabled: boolean) => {
    is2faEnabled = enabled;
    if (currentUser) currentUser.two_factor_enabled = enabled;
    if (badge2FA) {
      badge2FA.textContent = enabled
        ? i18n.t('settings.security.status_2fa_enabled')
        : i18n.t('settings.security.status_2fa_disabled');
      badge2FA.className = `component-badge component-badge--sm ${enabled ? 'component-badge--success' : 'component-badge--neutral'}`;
    }
    if (btn2FA) {
      btn2FA.textContent = enabled
        ? i18n.t('settings.security.disable_2fa')
        : i18n.t('settings.security.setup_2fa');
      btn2FA.className = `component-button component-button--h34 ${enabled ? 'component-button--danger' : ''}`;
    }
  };

  btnChangePwd?.addEventListener('click', (e) => {
    e.preventDefault();
    const hadPassword = hasPassword;

    openVerifyPasswordModal({
      description: hadPassword ? i18n.t('modal.verify_identity_desc') : i18n.t('modal.verify_identity_google_desc'),
      hasPassword: hadPassword,
      onConfirm: async (payload, inst) => {
        inst.clearError();

        const currentPassword = payload.password;
        let securityTicket = payload.securityTicket;

        if (!securityTicket) {
          if (!currentPassword) {
            inst.showError(i18n.t('modal.enter_current_password_prompt'));
            return false;
          }

          inst.setConfirmLoading(true);
          try {
            const verifyRes = await postApi<{ error?: string; ok?: boolean; securityTicket?: string }>(
              '/api/settings/password/verify',
              { currentPassword }
            );
            if (!verifyRes.ok) {
              inst.setConfirmLoading(false);
              inst.showError(verifyRes.error || i18n.t('settings.security.wrong_current_password'));
              return false;
            }
            securityTicket = verifyRes.securityTicket;
          } catch {
            inst.setConfirmLoading(false);
            inst.showError(i18n.t('auth.connection_error'));
            return false;
          }
        }

        setupNewPasswordModalStep(inst, {
          onConfirm: async (newPassword, step2Inst) => {
            step2Inst.clearError();
            step2Inst.setConfirmLoading(true);

            try {
              const updateRes = await postApi<{ error?: string; ok?: boolean }>('/api/settings/password', {
                currentPassword,
                newPassword,
                securityTicket,
              });
              if (!updateRes.ok) {
                step2Inst.setConfirmLoading(false);
                step2Inst.showError(
                  updateRes.error ||
                    (hadPassword
                      ? i18n.t('settings.security.error_updating_password')
                      : i18n.t('settings.security.error_creating_password'))
                );
                return false;
              }

              hasPassword = true;
              if (currentUser) currentUser.has_password = true;
              if (btnChangePwd) btnChangePwd.textContent = i18n.t('settings.security.change_password');
              step2Inst.close();
              toast.success(
                hadPassword
                  ? i18n.t('settings.security.password_updated_success')
                  : i18n.t('settings.security.password_created_success')
              );
              return true;
            } catch {
              step2Inst.setConfirmLoading(false);
              step2Inst.showError(i18n.t('auth.connection_error'));
              return false;
            }
          },
        });

        return false;
      },
      title: i18n.t('modal.verify_identity_title'),
    });
  });

  btn2FA?.addEventListener('click', (e) => {
    e.preventDefault();
    if (is2faEnabled) {
      openDisable2FAModal({
        hasPassword,
        onConfirm: async (credential, inst) => {
          inst.clearError();
          inst.setConfirmLoading(true, i18n.t('settings.security.deactivating'));

          try {
            const isCodeOnly = /^\d{6}$/.test(credential.trim()) || /^[a-zA-Z0-9-]{8,12}$/.test(credential.trim());
            const res = await postApi<{ error?: string; ok?: boolean }>('/api/settings/2fa/disable', {
              code: credential,
              password: isCodeOnly ? undefined : credential,
            });

            if (res.ok) {
              inst.close();
              update2FAUi(false);
              toast.success(i18n.t('settings.security.disable_2fa_success'));
              return true;
            }
            inst.setConfirmLoading(false);
            inst.showError(res.error || i18n.t('settings.security.error_disabling_2fa'));
            return false;
          } catch {
            inst.setConfirmLoading(false);
            inst.showError(i18n.t('auth.connection_error'));
            return false;
          }
        },
      });
    } else {
      void open2FAModal({
        onSuccess: () => {
          update2FAUi(true);
        },
      });
    }
  });

  return container;
}

export {
  createSettingsSecurityView
};
