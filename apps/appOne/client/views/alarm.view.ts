import {
  AlarmSoundId,
  getAlarmSoundLabel,
  playSoundOnce,
} from '../utils/alarm-sound.util.js';
import {
  applyDisplayColor,
  DEFAULT_DISPLAY_COLOR,
  DisplayColorSelection,
  normalizeDisplayColor,
  renderColorPickerDrawer,
} from '../utils/colors.util.js';
import {
  applyDisplayFont,
  DEFAULT_DISPLAY_FONT,
  DisplayFontSelection,
  normalizeDisplayFont,
  renderFontPickerDrawer,
  renderFontToolbarButtonMarkup,
  syncFontToolbarLabel,
} from '../utils/google-fonts.util.js';
import {
  bindCustomSoundControls,
  buildSoundDropdownOptions,
  renderCustomSoundControlsMarkup,
} from '../utils/sound-picker-drawer.util.js';
import { bindFontStepper, renderFontStepperMarkup } from '../utils/font-stepper.util.js';
import {
  bindSelectDropdown,
  renderSelectDropdownMarkup,
  SelectDropdownInstance,
  SelectDropdownOption,
} from '../utils/select-dropdown.util.js';
import { escapeHtml, registerViewCleanup } from '../utils/dom.util.js';
import {
  formatToolLimitBadge,
  getToolLimits,
  syncToolStateToCloud,
} from '../services/tool-sync.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { layoutNav } from '../components/layout-nav.component.js';
import { pushAlertNotification } from '../services/alert-dock.service.js';
import { toast } from '../services/toast.service.js';

interface AlarmEntry {
  enabled: boolean;
  hour: number;
  key: string;
  lastTriggeredKey?: string;
  minute: number;
  repeat: boolean;
  sound: AlarmSoundId;
  title: string;
}

interface StoredAlarmState {
  alarms: AlarmEntry[];
  color: DisplayColorSelection;
  font: DisplayFontSelection;
  fontSizePx?: number;
}

const STORAGE_KEY = 'boardstack_app_one_alarm_state';

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

function formatAlarmTime(hour: number, minute: number): string {
  return `${padTwo(hour)}:${padTwo(minute)}`;
}

function formatCurrentTime(date: Date): string {
  return `${padTwo(date.getHours())}:${padTwo(date.getMinutes())}:${padTwo(date.getSeconds())}`;
}

function formatCurrentDate(date: Date): string {
  try {
    return new Intl.DateTimeFormat(i18n.getLanguage(), {
      day: 'numeric',
      month: 'long',
      weekday: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return '';
  }
}

function loadAlarmState(): StoredAlarmState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        alarms: [],
        color: { ...DEFAULT_DISPLAY_COLOR },
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 84,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredAlarmState>;
    return {
      alarms: Array.isArray(parsed.alarms) ? parsed.alarms : [],
      color: normalizeDisplayColor(parsed.color),
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 84,
    };
  } catch {
    return {
      alarms: [],
      color: { ...DEFAULT_DISPLAY_COLOR },
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 84,
    };
  }
}

function saveAlarmState(state: StoredAlarmState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('alarm', state);
}

function generateAlarmKey(): string {
  return `alarm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getSoundLabel(soundId: AlarmSoundId): string {
  return getAlarmSoundLabel(soundId);
}

function getNextAlarmLabel(alarms: AlarmEntry[], now: Date): string {
  const active = alarms.filter((a) => a.enabled);
  if (active.length === 0) {
    return i18n.t('alarm.no_active_alarm');
  }
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  let bestAlarm = active[0];
  let bestDiff = 24 * 60 + 1;
  for (const alarm of active) {
    const alarmMinutes = alarm.hour * 60 + alarm.minute;
    let diff = alarmMinutes - nowMinutes;
    if (diff <= 0) {
      diff += 24 * 60;
    }
    if (diff < bestDiff) {
      bestDiff = diff;
      bestAlarm = alarm;
    }
  }
  return i18n.t('alarm.next_alarm', { time: formatAlarmTime(bestAlarm.hour, bestAlarm.minute) });
}

async function createAlarmView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'alarm-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  const state = loadAlarmState();
  const initialFontPx = typeof state.fontSizePx === 'number' ? state.fontSizePx : 84;
  let drawerDropdowns: SelectDropdownInstance[] = [];

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="alarm-block">
      <div class="component-block__header" data-ref="alarm-header">
        <div class="component-title-badge" data-ref="alarm-title-badge">
          <h1 class="component-title-badge__text" data-ref="alarm-title">${i18n.t('alarm.title')}</h1>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="alarm-scrollable">
        <div class="component-toolbar-wrap" data-ref="alarm-toolbar-wrap">
          <div class="component-toolbar" data-ref="alarm-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-alarm-add" data-tooltip="${i18n.t('alarm.add_alarm')}" aria-label="${i18n.t('alarm.add_alarm')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#add"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-alarm-color" data-tooltip="${i18n.t('alarm.color_button')}" aria-label="${i18n.t('alarm.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('alarm', state.font)}
            ${renderFontStepperMarkup('alarm', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-alarm-fullscreen" data-tooltip="${i18n.t('alarm.fullscreen')}" aria-label="${i18n.t('alarm.fullscreen')}">
              <svg class="component-icon" data-ref="icon-alarm-fullscreen" aria-hidden="true"><use href="/icons.svg?v=3#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-alarm-share" data-tooltip="${i18n.t('alarm.share')}" aria-label="${i18n.t('alarm.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="alarm-stage-section">
          <div class="component-display" data-ref="alarm-main-display">
            <p class="component-display__label" data-ref="alarm-next-label"></p>
            <p class="component-display__value" data-ref="alarm-main-time">${i18n.t('clock.time_placeholder')}</p>
            <p class="component-display__meta" data-ref="alarm-main-date"></p>
          </div>
        </div>

        <div class="component-section" data-ref="alarm-list-section">
          <div class="component-grid component-grid--world" data-ref="alarm-cards-grid"></div>
        </div>
      </div>
    </div>
  `;

  const alarmBlock = container.querySelector<HTMLElement>('[data-ref="alarm-block"]');
  const nextLabelEl = container.querySelector<HTMLElement>('[data-ref="alarm-next-label"]');
  const mainTimeEl = container.querySelector<HTMLElement>('[data-ref="alarm-main-time"]');
  const mainDateEl = container.querySelector<HTMLElement>('[data-ref="alarm-main-date"]');
  const alarmsGridEl = container.querySelector<HTMLElement>('[data-ref="alarm-cards-grid"]');

  const btnAdd = container.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-add"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-alarm-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-share"]');

  const fontStepper = bindFontStepper(container, 'alarm', mainTimeEl, {
    defaultPx: initialFontPx,
    onChange: (px) => {
      state.fontSizePx = px;
      saveAlarmState(state);
    },
  });

  const destroyDrawerDropdowns = () => {
    for (const ctrl of drawerDropdowns) {
      ctrl.destroy();
    }
    drawerDropdowns = [];
  };

  const triggerRingingModal = (alarm: AlarmEntry) => {
    pushAlertNotification({
      icon: 'alarm',
      repeat: alarm.repeat,
      sound: alarm.sound,
      title: alarm.title || i18n.t('alarm.modal_ringing_title'),
    });
  };

  const renderAlarms = () => {
    if (!alarmsGridEl) return;

    if (state.alarms.length === 0) {
      alarmsGridEl.innerHTML = `<p class="component-subtitle" data-ref="alarm-list-empty">${i18n.t('alarm.empty_list')}</p>`;
      return;
    }

    alarmsGridEl.innerHTML = state.alarms.map((alarm) => {
      const mutedClass = alarm.enabled ? '' : ' component-card--muted';
      const statusLabel = alarm.enabled ? i18n.t('alarm.enabled_label') : i18n.t('alarm.paused_label');
      const statusActive = alarm.enabled ? ' is-active' : '';
      const soundMeta = alarm.repeat
        ? `${getSoundLabel(alarm.sound)} • ${i18n.t('alarm.repeat_badge')}`
        : getSoundLabel(alarm.sound);

      return `
        <div class="component-card component-card--compact${mutedClass}" data-ref="alarm-card" data-alarm-key="${escapeHtml(alarm.key)}">
          <div class="component-card__floating-actions" data-ref="alarm-card-floating-actions">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-alarm-edit" data-tooltip="${escapeHtml(i18n.t('alarm.edit'))}" aria-label="${escapeHtml(i18n.t('alarm.edit'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#edit"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-alarm-delete" data-tooltip="${escapeHtml(i18n.t('alarm.remove'))}" aria-label="${escapeHtml(i18n.t('alarm.remove'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#delete"></use></svg>
            </button>
          </div>
          <h3 class="component-card__title" data-ref="alarm-card-title">${escapeHtml(alarm.title)}</h3>
          <p class="component-card__meta" data-ref="alarm-card-meta">${escapeHtml(soundMeta)}</p>
          <div class="component-card__footer-row" data-ref="alarm-card-footer">
            <p class="component-card__value" data-ref="alarm-card-time">${formatAlarmTime(alarm.hour, alarm.minute)}</p>
            <button type="button" class="component-badge component-badge--sm${statusActive}" data-ref="btn-alarm-toggle">${escapeHtml(statusLabel)}</button>
          </div>
        </div>
      `;
    }).join('');

    alarmsGridEl.querySelectorAll<HTMLElement>('[data-alarm-key]').forEach((cardEl) => {
      const key = cardEl.getAttribute('data-alarm-key') || '';
      const btnEdit = cardEl.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-edit"]');
      const btnDelete = cardEl.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-delete"]');
      const btnToggle = cardEl.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-toggle"]');

      btnEdit?.addEventListener('click', (e) => {
        e.stopPropagation();
        const item = state.alarms.find((a) => a.key === key);
        if (item) {
          openAlarmFormDrawer(item);
        }
      });

      btnDelete?.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = state.alarms.findIndex((a) => a.key === key);
        if (idx !== -1) {
          state.alarms.splice(idx, 1);
          saveAlarmState(state);
          renderAlarms();
          tickAlarmClock();
          toast.success(i18n.t('alarm.deleted_toast'));
        }
      });

      btnToggle?.addEventListener('click', (e) => {
        e.stopPropagation();
        const item = state.alarms.find((a) => a.key === key);
        if (item) {
          item.enabled = !item.enabled;
          saveAlarmState(state);
          renderAlarms();
          tickAlarmClock();
        }
      });
    });
  };

  const openColorDrawer = () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveAlarmState(state);
        applyDisplayColor(mainTimeEl, state.color);
      });
    });
  };

  const openFontDrawer = () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveAlarmState(state);
        syncFontToolbarLabel(container, 'alarm', selection);
        applyDisplayFont(mainTimeEl, state.font);
        fontStepper.refresh();
      });
    });
  };

  const openAlarmFormDrawer = (existing?: AlarmEntry) => {
    destroyDrawerDropdowns();
    const editingKey = existing ? existing.key : null;
    const now = new Date();
    const initialHour = existing ? existing.hour : now.getHours();
    const initialMinute = existing ? existing.minute : (now.getMinutes() + 1) % 60;
    const initialSound: AlarmSoundId = existing ? existing.sound : 'classic';
    const initialRepeat = existing ? existing.repeat : true;
    const initialTitle = existing ? existing.title : '';

    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      const hourOptions: SelectDropdownOption[] = Array.from({ length: 24 }, (_, h) => ({
        label: padTwo(h),
        value: String(h),
      }));

      const minuteOptions: SelectDropdownOption[] = Array.from({ length: 60 }, (_, m) => ({
        label: padTwo(m),
        value: String(m),
      }));

      const soundOptions: SelectDropdownOption[] = buildSoundDropdownOptions();
      const limits = getToolLimits();
      const alarmLimitLabel = formatToolLimitBadge(state.alarms.length, limits.alarms);

      bodyEl.innerHTML = `
        <div class="component-drawer__section" data-ref="drawer-alarm-form-section">
          <div class="component-drawer__switch-row" data-ref="drawer-alarm-header-row">
            <div class="component-drawer__title" data-ref="drawer-alarm-form-title">${existing ? i18n.t('alarm.drawer_edit_title') : i18n.t('alarm.drawer_add_title')}</div>
            <span class="component-badge component-badge--sm" data-ref="drawer-alarm-limit-badge">${escapeHtml(alarmLimitLabel)}</span>
          </div>
          <div class="component-form-row" data-ref="alarm-form-time-row">
            <div class="component-form-group" data-ref="alarm-form-group-hours">
              <span class="component-form-label">${i18n.t('alarm.field_hours')}</span>
              ${renderSelectDropdownMarkup({
                ariaLabel: i18n.t('alarm.field_hours'),
                options: hourOptions,
                ref: 'dropdown-alarm-hours',
                value: String(initialHour),
              })}
            </div>
            <div class="component-form-group" data-ref="alarm-form-group-minutes">
              <span class="component-form-label">${i18n.t('alarm.field_minutes')}</span>
              ${renderSelectDropdownMarkup({
                ariaLabel: i18n.t('alarm.field_minutes'),
                options: minuteOptions,
                ref: 'dropdown-alarm-minutes',
                value: String(initialMinute),
              })}
            </div>
          </div>
          <div class="component-form-group" data-ref="alarm-form-group-sound">
            <span class="component-form-label">${i18n.t('alarm.field_sound')}</span>
            <div class="component-form-inline" data-ref="alarm-sound-row">
              ${renderSelectDropdownMarkup({
                ariaLabel: i18n.t('alarm.field_sound'),
                icon: 'notifications',
                options: soundOptions,
                ref: 'dropdown-alarm-sound',
                value: initialSound,
              })}
              <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-alarm-preview-sound" data-tooltip="${escapeHtml(i18n.t('alarm.preview_sound'))}" aria-label="${escapeHtml(i18n.t('alarm.preview_sound'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#volume_up"></use></svg>
              </button>
            </div>
          </div>
          ${renderCustomSoundControlsMarkup('alarm')}
          <div class="component-drawer__switch-row" data-ref="alarm-form-group-repeat">
            <span class="component-form-label">${i18n.t('alarm.field_repeat')}</span>
            <label class="component-switch" aria-label="${escapeHtml(i18n.t('alarm.field_repeat'))}">
              <input type="checkbox" data-ref="switch-alarm-repeat"${initialRepeat ? ' checked' : ''} />
              <span class="component-switch__slider"></span>
            </label>
          </div>
          <div class="component-form-group" data-ref="alarm-form-group-title">
            <label class="component-form-label" for="field-alarm-title">${i18n.t('alarm.field_title')}</label>
            <input id="field-alarm-title" class="field__input--simple" data-ref="input-alarm-title" type="text" maxlength="80" placeholder="${escapeHtml(i18n.t('alarm.field_title_placeholder'))}" value="${escapeHtml(initialTitle)}" autocomplete="off" />
          </div>
        </div>
      `;

      const hoursDropdown = bindSelectDropdown(bodyEl, {
        ariaLabel: i18n.t('alarm.field_hours'),
        options: hourOptions,
        ref: 'dropdown-alarm-hours',
        value: String(initialHour),
      });

      const minutesDropdown = bindSelectDropdown(bodyEl, {
        ariaLabel: i18n.t('alarm.field_minutes'),
        options: minuteOptions,
        ref: 'dropdown-alarm-minutes',
        value: String(initialMinute),
      });

      const soundDropdown = bindSelectDropdown(bodyEl, {
        ariaLabel: i18n.t('alarm.field_sound'),
        icon: 'notifications',
        options: soundOptions,
        ref: 'dropdown-alarm-sound',
        value: initialSound,
      });

      drawerDropdowns = [hoursDropdown, minutesDropdown, soundDropdown];
      bindCustomSoundControls(bodyEl, 'alarm', soundDropdown);

      const previewBtn = bodyEl.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-preview-sound"]');
      const repeatInput = bodyEl.querySelector<HTMLInputElement>('[data-ref="switch-alarm-repeat"]');
      const titleInput = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-alarm-title"]');

      previewBtn?.addEventListener('click', () => {
        const chosenSound = (soundDropdown.getValue() || 'classic') as AlarmSoundId;
        playSoundOnce(chosenSound);
      });

      if (footerEl) {
        footerEl.classList.remove('is-hidden');
        footerEl.innerHTML = `
          <div class="component-drawer__actions" data-ref="drawer-alarm-form-actions">
            <button type="button" class="component-button component-button--h34" data-ref="btn-alarm-form-cancel">${i18n.t('common.cancel')}</button>
            <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-alarm-form-accept">${i18n.t('common.accept')}</button>
          </div>
        `;

        const btnCancel = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-form-cancel"]');
        const btnAccept = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-alarm-form-accept"]');

        btnCancel?.addEventListener('click', () => {
          destroyDrawerDropdowns();
          layoutNav.clearCustomDrawer(true);
        });

        btnAccept?.addEventListener('click', () => {
          const hour = Number(hoursDropdown.getValue() || 0);
          const minute = Number(minutesDropdown.getValue() || 0);
          const sound = (soundDropdown.getValue() || 'classic') as AlarmSoundId;
          const repeat = Boolean(repeatInput?.checked);
          const cleanTitle = (titleInput?.value || '').trim() || i18n.t('alarm.default_title');

          if (editingKey) {
            const idx = state.alarms.findIndex((a) => a.key === editingKey);
            if (idx !== -1) {
              state.alarms[idx] = {
                ...state.alarms[idx],
                hour,
                lastTriggeredKey: undefined,
                minute,
                repeat,
                sound,
                title: cleanTitle,
              };
              saveAlarmState(state);
              renderAlarms();
              tickAlarmClock();
              toast.success(i18n.t('alarm.updated_toast'));
            }
          } else {
            const currentLimits = getToolLimits();
            if (state.alarms.length >= currentLimits.alarms) {
              toast.warning(i18n.t('tools_sync.limit_reached_alarms', { max: currentLimits.alarms }));
              return;
            }
            state.alarms.push({
              enabled: true,
              hour,
              key: generateAlarmKey(),
              minute,
              repeat,
              sound,
              title: cleanTitle,
            });
            saveAlarmState(state);
            renderAlarms();
            tickAlarmClock();
            toast.success(i18n.t('alarm.added_toast'));
          }

          destroyDrawerDropdowns();
          layoutNav.clearCustomDrawer(true);
        });
      }

      setTimeout(() => titleInput?.focus(), 60);
    });
  };

  const tickAlarmClock = () => {
    const now = new Date();
    if (mainTimeEl) {
      mainTimeEl.textContent = formatCurrentTime(now);
    }
    if (mainDateEl) {
      mainDateEl.textContent = formatCurrentDate(now);
    }
    if (nextLabelEl) {
      nextLabelEl.textContent = getNextAlarmLabel(state.alarms, now);
    }

    const minuteStamp = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
    let triggeredAny = false;
    for (const alarm of state.alarms) {
      if (
        alarm.enabled &&
        alarm.hour === now.getHours() &&
        alarm.minute === now.getMinutes() &&
        alarm.lastTriggeredKey !== minuteStamp
      ) {
        alarm.lastTriggeredKey = minuteStamp;
        triggeredAny = true;
        triggerRingingModal(alarm);
      }
    }
    if (triggeredAny) {
      saveAlarmState(state);
    }
  };

  btnAdd?.addEventListener('click', () => {
    openAlarmFormDrawer();
  });

  btnColor?.addEventListener('click', () => {
    openColorDrawer();
  });

  btnFont?.addEventListener('click', () => {
    openFontDrawer();
  });

  const syncFullscreenIcon = () => {
    const isFs = Boolean(document.fullscreenElement);
    const useEl = iconFullscreen?.querySelector('use');
    if (useEl) {
      useEl.setAttribute('href', isFs ? '/icons.svg?v=3#fullscreen_exit' : '/icons.svg?v=3#fullscreen');
    }
    if (btnFullscreen) {
      const label = isFs ? i18n.t('alarm.exit_fullscreen') : i18n.t('alarm.fullscreen');
      btnFullscreen.setAttribute('data-tooltip', label);
      btnFullscreen.setAttribute('aria-label', label);
    }
  };

  btnFullscreen?.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (alarmBlock && alarmBlock.requestFullscreen) {
        await alarmBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const summary = nextLabelEl?.textContent || i18n.t('alarm.title');
    const shareText = `${i18n.t('alarm.title')}: ${summary} - ${window.location.href}`;
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success(i18n.t('alarm.shared_toast'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  applyDisplayColor(mainTimeEl, state.color);
  applyDisplayFont(mainTimeEl, state.font);
  renderAlarms();
  tickAlarmClock();

  const timerId = window.setInterval(tickAlarmClock, 1000);

  registerViewCleanup(container, () => {
    window.clearInterval(timerId);
    fontStepper.destroy();
    destroyDrawerDropdowns();
    layoutNav.clearCustomDrawer(false);
    document.removeEventListener('fullscreenchange', syncFullscreenIcon);
  });

  return container;
}

export {
  createAlarmView
};
