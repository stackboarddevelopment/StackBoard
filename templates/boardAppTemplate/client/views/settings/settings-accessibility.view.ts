import { getApi, getCachedPreferences, postApi, setCachedPreferences } from '../../services/api.service.js';
import { i18n } from '../../i18n/i18n.service.js';
import { registerViewCleanup, setupDropdown } from '../../utils/dom.util.js';
import { renderIcons } from '../../services/icon.service.js';
import { setToastPreferences, toast } from '../../services/toast.service.js';
import { themeService } from '../../services/theme.service.js';
import type { UserPreferences } from '../../types/auth.types.js';

function getThemeNames(): Record<string, string> {
  return {
    dark: i18n.t('settings.accessibility.theme_dark'),
    light: i18n.t('settings.accessibility.theme_light'),
    system: i18n.t('settings.accessibility.theme_system'),
  };
}

async function createSettingsAccessibilityView(_navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--narrow';
  container.setAttribute('data-ref', 'settings-accessibility-layout');

  const themeNames = getThemeNames();
  const cached = getCachedPreferences();

  let prefs: UserPreferences = cached
    ? { ...cached }
    : {
        extended_alerts: false,
        high_contrast: false,
        language: i18n.getLanguage(),
        reduce_motion: false,
        theme: themeService.getTheme(),
      };
  let persistedPrefs: UserPreferences = { ...prefs };

  container.innerHTML = `
    <div class="component-header" data-ref="settings-header">
      <h1 class="component-title" data-ref="settings-title">${i18n.t('settings.accessibility.title')}</h1>
      <p class="component-subtitle" data-ref="settings-subtitle">${i18n.t('settings.accessibility.subtitle')}</p>
    </div>

    <div class="component-group" data-ref="group-theme">
      <div class="component-item component-item--stacked" data-ref="item-theme">
        <div class="component-item__content" data-ref="item-theme-content">
          <div class="component-item__text" data-ref="item-theme-text">
            <h2 class="component-item__title" data-ref="item-theme-title">${i18n.t('settings.accessibility.theme')}</h2>
            <p class="component-item__desc" data-ref="item-theme-desc">${i18n.t('settings.accessibility.theme_desc')}</p>
          </div>
        </div>
        <div class="component-dropdown dropdown-wrapper" data-ref="dropdown-wrapper-theme">
          <button type="button" class="component-dropdown__trigger dropdown-trigger" data-ref="btn-trigger-theme" aria-label="${i18n.t('settings.accessibility.theme')}">
            <div class="component-dropdown__trigger-left dropdown-trigger__left">
              <svg class="component-icon component-dropdown__trigger-icon dropdown-trigger__icon" aria-hidden="true"><use href="/icons.svg#palette"></use></svg>
              <span class="component-dropdown__trigger-text dropdown-trigger__text" data-ref="theme-selected-text">${themeNames[prefs.theme] || themeNames.system}</span>
            </div>
            <svg class="component-icon component-dropdown__trigger-chevron dropdown-trigger__chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
          </button>
          <div class="component-menu-backdrop dropdown-backdrop" data-ref="dropdown-backdrop-theme">
            <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto menu-panel menu-panel--dropdown menu-panel--w-full menu-panel--h-auto" data-ref="dropdown-menu-theme">
              <div class="component-menu__list menu-panel__list" data-ref="list-themes">
                <button type="button" class="component-menu__item menu-item${prefs.theme === 'light' ? ' is-active' : ''}" data-ref="option-theme-light" data-value="light">
                  <svg class="component-icon component-menu__item-icon menu-item__icon" aria-hidden="true"><use href="/icons.svg#light_mode"></use></svg>
                  <span class="component-menu__item-text menu-item__text">${i18n.t('settings.accessibility.theme_light')}</span>
                </button>
                <button type="button" class="component-menu__item menu-item${prefs.theme === 'dark' ? ' is-active' : ''}" data-ref="option-theme-dark" data-value="dark">
                  <svg class="component-icon component-menu__item-icon menu-item__icon" aria-hidden="true"><use href="/icons.svg#dark_mode"></use></svg>
                  <span class="component-menu__item-text menu-item__text">${i18n.t('settings.accessibility.theme_dark')}</span>
                </button>
                <button type="button" class="component-menu__item menu-item${prefs.theme === 'system' ? ' is-active' : ''}" data-ref="option-theme-system" data-value="system">
                  <svg class="component-icon component-menu__item-icon menu-item__icon" aria-hidden="true"><use href="/icons.svg#desktop_windows"></use></svg>
                  <span class="component-menu__item-text menu-item__text">${i18n.t('settings.accessibility.theme_system')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="component-group" data-ref="group-accessibility-options">
      <div class="component-item" data-ref="item-high-contrast">
        <div class="component-item__content" data-ref="item-high-contrast-content">
          <div class="component-item__icon-box" data-ref="item-high-contrast-icon-box">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#contrast"></use></svg>
          </div>
          <div class="component-item__text" data-ref="item-high-contrast-text">
            <h2 class="component-item__title" data-ref="item-high-contrast-title">${i18n.t('settings.accessibility.high_contrast')}</h2>
            <p class="component-item__desc" data-ref="item-high-contrast-desc">${i18n.t('settings.accessibility.high_contrast_desc')}</p>
          </div>
        </div>
        <div class="component-item__actions" data-ref="item-high-contrast-actions">
          <label class="component-switch" aria-label="${i18n.t('settings.accessibility.high_contrast')}">
            <input type="checkbox" data-ref="switch-high-contrast" ${prefs.high_contrast ? 'checked' : ''} />
            <span class="component-switch__slider"></span>
          </label>
        </div>
      </div>

      <hr class="component-divider" />

      <div class="component-item" data-ref="item-reduce-motion">
        <div class="component-item__content" data-ref="item-reduce-motion-content">
          <div class="component-item__icon-box" data-ref="item-reduce-motion-icon-box">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#animation"></use></svg>
          </div>
          <div class="component-item__text" data-ref="item-reduce-motion-text">
            <h2 class="component-item__title" data-ref="item-reduce-motion-title">${i18n.t('settings.accessibility.reduce_motion')}</h2>
            <p class="component-item__desc" data-ref="item-reduce-motion-desc">${i18n.t('settings.accessibility.reduce_motion_desc')}</p>
          </div>
        </div>
        <div class="component-item__actions" data-ref="item-reduce-motion-actions">
          <label class="component-switch" aria-label="${i18n.t('settings.accessibility.reduce_motion')}">
            <input type="checkbox" data-ref="switch-reduce-motion" ${prefs.reduce_motion ? 'checked' : ''} />
            <span class="component-switch__slider"></span>
          </label>
        </div>
      </div>

      <hr class="component-divider" />

      <div class="component-item" data-ref="item-extended-alerts">
        <div class="component-item__content" data-ref="item-extended-alerts-content">
          <div class="component-item__icon-box" data-ref="item-extended-alerts-icon-box">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#notifications"></use></svg>
          </div>
          <div class="component-item__text" data-ref="item-extended-alerts-text">
            <h2 class="component-item__title" data-ref="item-extended-alerts-title">${i18n.t('settings.accessibility.extended_alerts')}</h2>
            <p class="component-item__desc" data-ref="item-extended-alerts-desc">${i18n.t('settings.accessibility.extended_alerts_desc')}</p>
          </div>
        </div>
        <div class="component-item__actions" data-ref="item-extended-alerts-actions">
          <label class="component-switch" aria-label="${i18n.t('settings.accessibility.extended_alerts')}">
            <input type="checkbox" data-ref="switch-extended-alerts" ${prefs.extended_alerts ? 'checked' : ''} />
            <span class="component-switch__slider"></span>
          </label>
        </div>
      </div>
    </div>
  `;

  renderIcons(container);

  const themeWrapper = container.querySelector<HTMLElement>('[data-ref="dropdown-wrapper-theme"]');
  const themeSelectedText = container.querySelector<HTMLElement>('[data-ref="theme-selected-text"]');
  const switchContrast = container.querySelector<HTMLInputElement>('[data-ref="switch-high-contrast"]');
  const switchMotion = container.querySelector<HTMLInputElement>('[data-ref="switch-reduce-motion"]');
  const switchAlerts = container.querySelector<HTMLInputElement>('[data-ref="switch-extended-alerts"]');

  const updateUI = () => {
    const currentNames = getThemeNames();
    if (themeSelectedText) {
      themeSelectedText.textContent = currentNames[prefs.theme] || currentNames.system;
    }
    if (themeWrapper) {
      themeWrapper.querySelectorAll('.component-menu__item, .menu-item').forEach((item) => {
        const val = item.getAttribute('data-value');
        item.classList.toggle('is-active', val === prefs.theme);
      });
    }
    if (switchContrast) switchContrast.checked = Boolean(prefs.high_contrast);
    if (switchMotion) switchMotion.checked = Boolean(prefs.reduce_motion);
    if (switchAlerts) switchAlerts.checked = Boolean(prefs.extended_alerts);
    if (prefs.high_contrast) {
      document.documentElement.setAttribute('data-contrast', 'high');
    } else {
      document.documentElement.removeAttribute('data-contrast');
    }
    if (prefs.reduce_motion) {
      document.documentElement.setAttribute('data-reduce-motion', 'true');
    } else {
      document.documentElement.removeAttribute('data-reduce-motion');
    }
  };

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingUpdates: Partial<UserPreferences> = {};

  const flushPreferences = async () => {
    const rawPending = { ...pendingUpdates };
    pendingUpdates = {};
    const toSend: Partial<UserPreferences> = {};

    if (rawPending.theme !== undefined && rawPending.theme !== persistedPrefs.theme) {
      toSend.theme = rawPending.theme;
    }
    if (rawPending.high_contrast !== undefined && rawPending.high_contrast !== persistedPrefs.high_contrast) {
      toSend.high_contrast = rawPending.high_contrast;
    }
    if (rawPending.reduce_motion !== undefined && rawPending.reduce_motion !== persistedPrefs.reduce_motion) {
      toSend.reduce_motion = rawPending.reduce_motion;
    }
    if (rawPending.extended_alerts !== undefined && rawPending.extended_alerts !== persistedPrefs.extended_alerts) {
      toSend.extended_alerts = rawPending.extended_alerts;
    }
    if (rawPending.language !== undefined && rawPending.language !== persistedPrefs.language) {
      toSend.language = rawPending.language;
    }

    if (Object.keys(toSend).length === 0) return;

    try {
      const res = await postApi('/api/settings/preferences', toSend);
      if (res.ok) {
        persistedPrefs = res.preferences
          ? { ...res.preferences }
          : { ...persistedPrefs, ...toSend };
        setCachedPreferences({ ...persistedPrefs });
        toast.success(i18n.t('common.preference_saved'));
      } else {
        prefs = { ...persistedPrefs, ...pendingUpdates };
        themeService.setTheme(prefs.theme);
        setToastPreferences({ extended_alerts: prefs.extended_alerts });
        updateUI();
        toast.error(res.error || i18n.t('common.preference_error'));
      }
    } catch {
      prefs = { ...persistedPrefs, ...pendingUpdates };
      themeService.setTheme(prefs.theme);
      setToastPreferences({ extended_alerts: prefs.extended_alerts });
      updateUI();
      toast.error(i18n.t('auth.connection_error'));
    }
  };

  const savePreference = (partial: Partial<UserPreferences>) => {
    prefs = { ...prefs, ...partial };
    pendingUpdates = { ...pendingUpdates, ...partial };
    if (saveTimer) {
      clearTimeout(saveTimer);
    }
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void flushPreferences();
    }, 250);
  };

  const themeDropdown = setupDropdown(themeWrapper, {
    onSelect: (val) => {
      const themeVal = (val as 'dark' | 'light' | 'system') || 'system';
      if (themeVal === prefs.theme) return;
      prefs.theme = themeVal;
      themeService.setTheme(themeVal);
      updateUI();
      savePreference({ theme: themeVal });
    },
  });

  switchContrast?.addEventListener('change', () => {
    const val = switchContrast.checked;
    prefs.high_contrast = val;
    if (val) {
      document.documentElement.setAttribute('data-contrast', 'high');
    } else {
      document.documentElement.removeAttribute('data-contrast');
    }
    savePreference({ high_contrast: val });
  });

  switchMotion?.addEventListener('change', () => {
    const val = switchMotion.checked;
    prefs.reduce_motion = val;
    if (val) {
      document.documentElement.setAttribute('data-reduce-motion', 'true');
    } else {
      document.documentElement.removeAttribute('data-reduce-motion');
    }
    savePreference({ reduce_motion: val });
  });

  switchAlerts?.addEventListener('change', () => {
    const val = switchAlerts.checked;
    prefs.extended_alerts = val;
    setToastPreferences({ extended_alerts: val });
    savePreference({ extended_alerts: val });
  });

  themeService.setTheme(prefs.theme);

  const unsubscribeTheme = themeService.onThemeChange((theme) => {
    prefs.theme = theme;
    updateUI();
  });

  if (!cached) {
    try {
      const res = await getApi('/api/settings/preferences');
      if (res.ok && res.preferences) {
        const fetched: UserPreferences = {
          extended_alerts: Boolean(res.preferences.extended_alerts),
          high_contrast: Boolean(res.preferences.high_contrast),
          language: res.preferences.language || 'es',
          reduce_motion: Boolean(res.preferences.reduce_motion),
          theme: res.preferences.theme || 'system',
        };
        persistedPrefs = { ...fetched };
        prefs = { ...fetched, ...pendingUpdates };
        setCachedPreferences({ ...fetched });
        themeService.setTheme(prefs.theme);
        setToastPreferences({ extended_alerts: prefs.extended_alerts });
        updateUI();
      }
    } catch {}
  } else {
    updateUI();
  }

  registerViewCleanup(container, () => {
    unsubscribeTheme();
    themeDropdown.destroy();
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
      void flushPreferences();
    }
  });

  return container;
}

export {
  createSettingsAccessibilityView
};

export type {
  UserPreferences
};
