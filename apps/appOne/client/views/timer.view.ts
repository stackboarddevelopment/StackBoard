import {
  AlarmSoundId,
  playAlarmSound,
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

type TimerMode = 'countdown' | 'datetime';
type TimerOnZeroAction = 'restart' | 'stop';

interface TimerEntry {
  durationMs: number;
  endTimestamp: number | null;
  hasTriggered?: boolean;
  key: string;
  mode: TimerMode;
  onZero: TimerOnZeroAction;
  remainingMs: number;
  repeat: boolean;
  running: boolean;
  showMessage: boolean;
  sound: AlarmSoundId;
  targetIso: string | null;
  title: string;
}

interface StoredTimerState {
  activeKey: string | null;
  color: DisplayColorSelection;
  font: DisplayFontSelection;
  fontSizePx?: number;
  timers: TimerEntry[];
}

const STORAGE_KEY = 'boardstack_app_one_timer_state';

function padTwo(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, '0');
}

function formatDurationMs(totalMs: number): string {
  const safeSeconds = Math.max(0, Math.ceil(totalMs / 1000));
  const days = Math.floor(safeSeconds / 86400);
  const hours = Math.floor((safeSeconds % 86400) / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  const hms = `${padTwo(hours)}:${padTwo(minutes)}:${padTwo(seconds)}`;
  if (days > 0) {
    return `${days}${i18n.t('timer.days_short')} ${hms}`;
  }
  return hms;
}

function getTimerCurrentMs(timer: TimerEntry, nowMs: number): number {
  if (timer.mode === 'datetime' && timer.targetIso) {
    const targetMs = new Date(timer.targetIso).getTime();
    if (!Number.isFinite(targetMs)) return 0;
    return Math.abs(targetMs - nowMs);
  }
  if (timer.running && timer.endTimestamp !== null) {
    return Math.max(0, timer.endTimestamp - nowMs);
  }
  return Math.max(0, timer.remainingMs);
}

function getTimerMetaLabel(timer: TimerEntry, nowMs: number): string {
  if (timer.mode === 'datetime' && timer.targetIso) {
    const targetMs = new Date(timer.targetIso).getTime();
    const formatted = Number.isFinite(targetMs)
      ? new Date(targetMs).toLocaleString(i18n.getLanguage(), {
          day: '2-digit',
          hour: '2-digit',
          hour12: false,
          minute: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : timer.targetIso;
    const prefix = Number.isFinite(targetMs) && targetMs < nowMs
      ? i18n.t('timer.since_prefix')
      : i18n.t('timer.until_prefix');
    return `${prefix} ${formatted}`;
  }
  const onZeroLabel = timer.onZero === 'restart'
    ? i18n.t('timer.on_zero_restart')
    : i18n.t('timer.on_zero_stop');
  return `${formatDurationMs(timer.durationMs)} • ${onZeroLabel}`;
}

function loadTimerState(): StoredTimerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        activeKey: null,
        color: { ...DEFAULT_DISPLAY_COLOR },
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 84,
        timers: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredTimerState>;
    const timers = Array.isArray(parsed.timers) ? parsed.timers : [];
    const activeKey = typeof parsed.activeKey === 'string' && timers.some((t) => t.key === parsed.activeKey)
      ? parsed.activeKey
      : (timers[0]?.key || null);
    return {
      activeKey,
      color: normalizeDisplayColor(parsed.color),
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 84,
      timers,
    };
  } catch {
    return {
      activeKey: null,
      color: { ...DEFAULT_DISPLAY_COLOR },
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 84,
      timers: [],
    };
  }
}

function saveTimerState(state: StoredTimerState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('timer', state);
}

function generateTimerKey(): string {
  return `timer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function splitDateTimeLocal(iso: string | null): { date: string; time: string } {
  const base = iso ? new Date(iso) : new Date(Date.now() + 60 * 60 * 1000);
  const d = Number.isFinite(base.getTime()) ? base : new Date(Date.now() + 60 * 60 * 1000);
  const year = d.getFullYear();
  const month = padTwo(d.getMonth() + 1);
  const day = padTwo(d.getDate());
  const hour = padTwo(d.getHours());
  const minute = padTwo(d.getMinutes());
  return {
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}`,
  };
}

async function createTimerView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'timer-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  const state = loadTimerState();
  const initialFontPx = typeof state.fontSizePx === 'number' ? state.fontSizePx : 84;
  let drawerDropdowns: SelectDropdownInstance[] = [];

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="timer-block">
      <div class="component-block__header" data-ref="timer-header">
        <div class="component-title-badge" data-ref="timer-title-badge">
          <h1 class="component-title-badge__text" data-ref="timer-title">${i18n.t('timer.title')}</h1>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="timer-scrollable">
        <div class="component-toolbar-wrap" data-ref="timer-toolbar-wrap">
          <div class="component-toolbar" data-ref="timer-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-timer-add" data-tooltip="${i18n.t('timer.add_timer')}" aria-label="${i18n.t('timer.add_timer')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#add"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-timer-color" data-tooltip="${i18n.t('timer.color_button')}" aria-label="${i18n.t('timer.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('timer', state.font)}
            ${renderFontStepperMarkup('timer', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-timer-fullscreen" data-tooltip="${i18n.t('timer.fullscreen')}" aria-label="${i18n.t('timer.fullscreen')}">
              <svg class="component-icon" data-ref="icon-timer-fullscreen" aria-hidden="true"><use href="/icons.svg?v=3#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-timer-share" data-tooltip="${i18n.t('timer.share')}" aria-label="${i18n.t('timer.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="timer-stage-section">
          <div class="component-display" data-ref="timer-main-display">
            <p class="component-display__label" data-ref="timer-main-label"></p>
            <p class="component-display__value" data-ref="timer-main-time">00:00:00</p>
            <p class="component-display__meta" data-ref="timer-main-meta"></p>
            <div class="component-display__actions is-hidden" data-ref="timer-main-actions">
              <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-timer-main-toggle">${i18n.t('timer.start')}</button>
              <button type="button" class="component-button component-button--h34" data-ref="btn-timer-main-reset">${i18n.t('timer.reset')}</button>
            </div>
          </div>
        </div>

        <div class="component-section" data-ref="timer-list-section">
          <div class="component-grid component-grid--world" data-ref="timer-cards-grid"></div>
        </div>
      </div>
    </div>
  `;

  const timerBlock = container.querySelector<HTMLElement>('[data-ref="timer-block"]');
  const mainLabelEl = container.querySelector<HTMLElement>('[data-ref="timer-main-label"]');
  const mainTimeEl = container.querySelector<HTMLElement>('[data-ref="timer-main-time"]');
  const mainMetaEl = container.querySelector<HTMLElement>('[data-ref="timer-main-meta"]');
  const mainActionsEl = container.querySelector<HTMLElement>('[data-ref="timer-main-actions"]');
  const btnMainToggle = container.querySelector<HTMLButtonElement>('[data-ref="btn-timer-main-toggle"]');
  const btnMainReset = container.querySelector<HTMLButtonElement>('[data-ref="btn-timer-main-reset"]');
  const timersGridEl = container.querySelector<HTMLElement>('[data-ref="timer-cards-grid"]');

  const btnAdd = container.querySelector<HTMLButtonElement>('[data-ref="btn-timer-add"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-timer-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-timer-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-timer-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-timer-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-timer-share"]');

  const fontStepper = bindFontStepper(container, 'timer', mainTimeEl, {
    defaultPx: initialFontPx,
    onChange: (px) => {
      state.fontSizePx = px;
      saveTimerState(state);
    },
  });

  const destroyDrawerDropdowns = () => {
    for (const ctrl of drawerDropdowns) {
      ctrl.destroy();
    }
    drawerDropdowns = [];
  };

  const getActiveTimer = (): TimerEntry | null => {
    if (state.timers.length === 0) return null;
    const found = state.timers.find((t) => t.key === state.activeKey);
    if (found) return found;
    state.activeKey = state.timers[0].key;
    return state.timers[0];
  };

  const triggerTimerComplete = (timer: TimerEntry) => {
    if (timer.showMessage) {
      pushAlertNotification({
        icon: 'hourglass_empty',
        repeat: timer.repeat,
        sound: timer.sound,
        title: timer.title || i18n.t('timer.modal_done_title'),
      });
    } else {
      playAlarmSound(timer.sound, timer.repeat);
      toast.info(i18n.t('timer.completed_toast', { title: timer.title }));
    }
  };

  const toggleCountdownTimer = (timer: TimerEntry) => {
    if (timer.mode !== 'countdown') return;
    const nowMs = Date.now();
    if (timer.running) {
      timer.remainingMs = timer.endTimestamp !== null ? Math.max(0, timer.endTimestamp - nowMs) : timer.remainingMs;
      timer.endTimestamp = null;
      timer.running = false;
    } else {
      const baseMs = timer.remainingMs > 0 ? timer.remainingMs : timer.durationMs;
      timer.remainingMs = baseMs;
      timer.endTimestamp = nowMs + baseMs;
      timer.running = true;
      timer.hasTriggered = false;
    }
    saveTimerState(state);
    renderMainStage();
    renderTimers();
    tickTimers();
  };

  const resetCountdownTimer = (timer: TimerEntry) => {
    if (timer.mode !== 'countdown') return;
    timer.running = false;
    timer.endTimestamp = null;
    timer.remainingMs = timer.durationMs;
    timer.hasTriggered = false;
    saveTimerState(state);
    renderMainStage();
    renderTimers();
    tickTimers();
  };

  const renderMainStage = () => {
    const active = getActiveTimer();
    const nowMs = Date.now();
    applyDisplayColor(mainTimeEl, state.color);
    applyDisplayFont(mainTimeEl, state.font);

    if (!active) {
      if (mainLabelEl) mainLabelEl.textContent = i18n.t('timer.title');
      if (mainTimeEl) mainTimeEl.textContent = '00:00:00';
      if (mainMetaEl) mainMetaEl.textContent = i18n.t('timer.empty_stage');
      mainActionsEl?.classList.add('is-hidden');
      return;
    }

    if (mainLabelEl) mainLabelEl.textContent = active.title;
    if (mainTimeEl) mainTimeEl.textContent = formatDurationMs(getTimerCurrentMs(active, nowMs));
    if (mainMetaEl) mainMetaEl.textContent = getTimerMetaLabel(active, nowMs);

    if (active.mode === 'countdown') {
      mainActionsEl?.classList.remove('is-hidden');
      if (btnMainToggle) {
        btnMainToggle.textContent = active.running ? i18n.t('timer.pause') : i18n.t('timer.start');
      }
    } else {
      mainActionsEl?.classList.add('is-hidden');
    }
  };

  const renderTimers = () => {
    if (!timersGridEl) return;

    if (state.timers.length === 0) {
      timersGridEl.innerHTML = `<p class="component-subtitle" data-ref="timer-list-empty">${i18n.t('timer.empty_list')}</p>`;
      return;
    }

    const nowMs = Date.now();
    timersGridEl.innerHTML = state.timers.map((timer) => {
      const isSelected = timer.key === state.activeKey;
      const metaText = getTimerMetaLabel(timer, nowMs);
      const timeText = formatDurationMs(getTimerCurrentMs(timer, nowMs));
      const controlsMarkup = timer.mode === 'countdown'
        ? `
          <div class="component-card__actions-inline" data-ref="timer-card-controls">
            <button type="button" class="component-badge component-badge--sm${timer.running ? ' is-active' : ''}" data-ref="btn-timer-card-toggle">${timer.running ? i18n.t('timer.pause') : i18n.t('timer.start')}</button>
            <button type="button" class="component-badge component-badge--sm" data-ref="btn-timer-card-reset">${i18n.t('timer.reset')}</button>
          </div>
        `
        : `<span class="component-badge component-badge--sm${isSelected ? ' is-active' : ''}" data-ref="timer-card-mode-badge">${i18n.t('timer.mode_datetime')}</span>`;

      return `
        <div class="component-card component-card--compact" data-ref="timer-card" data-timer-key="${escapeHtml(timer.key)}">
          <div class="component-card__floating-actions" data-ref="timer-card-floating-actions">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-timer-pin" data-tooltip="${escapeHtml(i18n.t('timer.pin'))}" aria-label="${escapeHtml(i18n.t('timer.pin'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#push_pin"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-timer-edit" data-tooltip="${escapeHtml(i18n.t('timer.edit'))}" aria-label="${escapeHtml(i18n.t('timer.edit'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#edit"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-timer-delete" data-tooltip="${escapeHtml(i18n.t('timer.remove'))}" aria-label="${escapeHtml(i18n.t('timer.remove'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#delete"></use></svg>
            </button>
          </div>
          <h3 class="component-card__title" data-ref="timer-card-title">${escapeHtml(timer.title)}</h3>
          <p class="component-card__meta" data-ref="timer-card-meta">${escapeHtml(metaText)}</p>
          <div class="component-card__footer-row" data-ref="timer-card-footer">
            <p class="component-card__value" data-ref="timer-card-time">${escapeHtml(timeText)}</p>
            ${controlsMarkup}
          </div>
        </div>
      `;
    }).join('');

    timersGridEl.querySelectorAll<HTMLElement>('[data-timer-key]').forEach((cardEl) => {
      const key = cardEl.getAttribute('data-timer-key') || '';
      const btnPin = cardEl.querySelector<HTMLButtonElement>('[data-ref="btn-timer-pin"]');
      const btnEdit = cardEl.querySelector<HTMLButtonElement>('[data-ref="btn-timer-edit"]');
      const btnDelete = cardEl.querySelector<HTMLButtonElement>('[data-ref="btn-timer-delete"]');
      const btnToggle = cardEl.querySelector<HTMLButtonElement>('[data-ref="btn-timer-card-toggle"]');
      const btnReset = cardEl.querySelector<HTMLButtonElement>('[data-ref="btn-timer-card-reset"]');

      btnPin?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.activeKey = key;
        saveTimerState(state);
        renderMainStage();
        renderTimers();
        toast.success(i18n.t('timer.pinned_toast'));
      });

      btnEdit?.addEventListener('click', (e) => {
        e.stopPropagation();
        const found = state.timers.find((t) => t.key === key);
        if (found) {
          openTimerFormDrawer(found);
        }
      });

      btnDelete?.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = state.timers.findIndex((t) => t.key === key);
        if (idx !== -1) {
          state.timers.splice(idx, 1);
          if (state.activeKey === key) {
            state.activeKey = state.timers[0]?.key || null;
          }
          saveTimerState(state);
          renderMainStage();
          renderTimers();
          toast.success(i18n.t('timer.deleted_toast'));
        }
      });

      btnToggle?.addEventListener('click', (e) => {
        e.stopPropagation();
        const found = state.timers.find((t) => t.key === key);
        if (found) {
          toggleCountdownTimer(found);
        }
      });

      btnReset?.addEventListener('click', (e) => {
        e.stopPropagation();
        const found = state.timers.find((t) => t.key === key);
        if (found) {
          resetCountdownTimer(found);
        }
      });
    });
  };

  const openColorDrawer = () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveTimerState(state);
        applyDisplayColor(mainTimeEl, state.color);
      });
    });
  };

  const openFontDrawer = () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveTimerState(state);
        syncFontToolbarLabel(container, 'timer', selection);
        applyDisplayFont(mainTimeEl, state.font);
        fontStepper.refresh();
      });
    });
  };

  const openTimerFormDrawer = (existing?: TimerEntry) => {
    destroyDrawerDropdowns();
    const editingKey = existing ? existing.key : null;
    let selectedMode: TimerMode = existing ? existing.mode : 'countdown';

    const existingSecondsTotal = existing ? Math.floor(existing.durationMs / 1000) : 300;
    let draftHours = Math.floor(existingSecondsTotal / 3600);
    let draftMinutes = Math.floor((existingSecondsTotal % 3600) / 60);
    let draftSeconds = existingSecondsTotal % 60;
    let draftOnZero: TimerOnZeroAction = existing ? existing.onZero : 'stop';

    const splitDt = splitDateTimeLocal(existing ? existing.targetIso : null);
    let draftDate = splitDt.date;
    let draftTime = splitDt.time;

    let draftSound: AlarmSoundId = existing ? existing.sound : 'classic';
    let draftRepeat = existing ? existing.repeat : true;
    let draftTitle = existing ? existing.title : '';
    let draftShowMessage = existing ? existing.showMessage : true;

    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      const renderForm = () => {
        destroyDrawerDropdowns();

        const onZeroOptions: SelectDropdownOption[] = [
          { label: i18n.t('timer.on_zero_stop'), value: 'stop' },
          { label: i18n.t('timer.on_zero_restart'), value: 'restart' },
        ];

        const soundOptions: SelectDropdownOption[] = buildSoundDropdownOptions();
        const limits = getToolLimits();
        const timerLimitLabel = formatToolLimitBadge(state.timers.length, limits.timers);

        const modeFieldsMarkup = selectedMode === 'countdown'
          ? `
            <div class="component-form-row component-form-row--3" data-ref="timer-form-duration-row">
              <div class="component-form-group" data-ref="timer-form-group-hours">
                <label class="component-form-label" for="field-timer-hours">${i18n.t('timer.field_hours')}</label>
                <input id="field-timer-hours" class="field__input--simple" data-ref="input-timer-hours" type="number" min="0" max="99" value="${draftHours}" />
              </div>
              <div class="component-form-group" data-ref="timer-form-group-minutes">
                <label class="component-form-label" for="field-timer-minutes">${i18n.t('timer.field_minutes')}</label>
                <input id="field-timer-minutes" class="field__input--simple" data-ref="input-timer-minutes" type="number" min="0" max="59" value="${draftMinutes}" />
              </div>
              <div class="component-form-group" data-ref="timer-form-group-seconds">
                <label class="component-form-label" for="field-timer-seconds">${i18n.t('timer.field_seconds')}</label>
                <input id="field-timer-seconds" class="field__input--simple" data-ref="input-timer-seconds" type="number" min="0" max="59" value="${draftSeconds}" />
              </div>
            </div>
            <div class="component-form-group" data-ref="timer-form-group-on-zero">
              <span class="component-form-label">${i18n.t('timer.field_on_zero')}</span>
              ${renderSelectDropdownMarkup({
                ariaLabel: i18n.t('timer.field_on_zero'),
                options: onZeroOptions,
                ref: 'dropdown-timer-on-zero',
                value: draftOnZero,
              })}
            </div>
          `
          : `
            <div class="component-form-row" data-ref="timer-form-datetime-row">
              <div class="component-form-group" data-ref="timer-form-group-date">
                <label class="component-form-label" for="field-timer-date">${i18n.t('timer.field_date')}</label>
                <input id="field-timer-date" class="field__input--simple" data-ref="input-timer-date" type="date" value="${escapeHtml(draftDate)}" />
              </div>
              <div class="component-form-group" data-ref="timer-form-group-time">
                <label class="component-form-label" for="field-timer-time">${i18n.t('timer.field_time')}</label>
                <input id="field-timer-time" class="field__input--simple" data-ref="input-timer-time" type="time" value="${escapeHtml(draftTime)}" />
              </div>
            </div>
          `;

        bodyEl.innerHTML = `
          <div class="component-drawer__section" data-ref="drawer-timer-form-section">
            <div class="component-drawer__switch-row" data-ref="drawer-timer-header-row">
              <div class="component-drawer__title" data-ref="drawer-timer-form-title">${existing ? i18n.t('timer.drawer_edit_title') : i18n.t('timer.drawer_add_title')}</div>
              <span class="component-badge component-badge--sm" data-ref="drawer-timer-limit-badge">${escapeHtml(timerLimitLabel)}</span>
            </div>
            <div class="component-badge-group component-badge-group--tabs" data-ref="timer-mode-tabs">
              <button type="button" class="component-badge component-badge--sm${selectedMode === 'countdown' ? ' is-active' : ''}" data-ref="btn-timer-mode-countdown" data-timer-mode="countdown">${i18n.t('timer.mode_countdown')}</button>
              <button type="button" class="component-badge component-badge--sm${selectedMode === 'datetime' ? ' is-active' : ''}" data-ref="btn-timer-mode-datetime" data-timer-mode="datetime">${i18n.t('timer.mode_datetime')}</button>
            </div>
            ${modeFieldsMarkup}
            <div class="component-form-group" data-ref="timer-form-group-sound">
              <span class="component-form-label">${i18n.t('timer.field_sound')}</span>
              <div class="component-form-inline" data-ref="timer-sound-row">
                ${renderSelectDropdownMarkup({
                  ariaLabel: i18n.t('timer.field_sound'),
                  icon: 'notifications',
                  options: soundOptions,
                  ref: 'dropdown-timer-sound',
                  value: draftSound,
                })}
                <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-timer-preview-sound" data-tooltip="${escapeHtml(i18n.t('timer.preview_sound'))}" aria-label="${escapeHtml(i18n.t('timer.preview_sound'))}">
                  <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#volume_up"></use></svg>
                </button>
              </div>
            </div>
            ${renderCustomSoundControlsMarkup('timer')}
            <div class="component-drawer__switch-row" data-ref="timer-form-group-repeat">
              <span class="component-form-label">${i18n.t('timer.field_repeat')}</span>
              <label class="component-switch" aria-label="${escapeHtml(i18n.t('timer.field_repeat'))}">
                <input type="checkbox" data-ref="switch-timer-repeat"${draftRepeat ? ' checked' : ''} />
                <span class="component-switch__slider"></span>
              </label>
            </div>
            <div class="component-drawer__switch-row" data-ref="timer-form-group-show-message">
              <span class="component-form-label">${i18n.t('timer.field_show_message')}</span>
              <label class="component-switch" aria-label="${escapeHtml(i18n.t('timer.field_show_message'))}">
                <input type="checkbox" data-ref="switch-timer-show-message"${draftShowMessage ? ' checked' : ''} />
                <span class="component-switch__slider"></span>
              </label>
            </div>
            <div class="component-form-group" data-ref="timer-form-group-title">
              <label class="component-form-label" for="field-timer-title">${i18n.t('timer.field_title')}</label>
              <input id="field-timer-title" class="field__input--simple" data-ref="input-timer-title" type="text" maxlength="80" placeholder="${escapeHtml(i18n.t('timer.field_title_placeholder'))}" value="${escapeHtml(draftTitle)}" autocomplete="off" />
            </div>
          </div>
        `;

        const activeCtrls: SelectDropdownInstance[] = [];
        let onZeroDropdown: SelectDropdownInstance | null = null;

        if (selectedMode === 'countdown') {
          onZeroDropdown = bindSelectDropdown(bodyEl, {
            ariaLabel: i18n.t('timer.field_on_zero'),
            onChange: (val) => {
              draftOnZero = val === 'restart' ? 'restart' : 'stop';
            },
            options: onZeroOptions,
            ref: 'dropdown-timer-on-zero',
            value: draftOnZero,
          });
          activeCtrls.push(onZeroDropdown);
        }

        const soundDropdown = bindSelectDropdown(bodyEl, {
          ariaLabel: i18n.t('timer.field_sound'),
          icon: 'notifications',
          onChange: (val) => {
            draftSound = (val || 'classic') as AlarmSoundId;
          },
          options: soundOptions,
          ref: 'dropdown-timer-sound',
          value: draftSound,
        });
        activeCtrls.push(soundDropdown);
        drawerDropdowns = activeCtrls;
        bindCustomSoundControls(bodyEl, 'timer', soundDropdown, (nextId) => {
          draftSound = nextId;
        });

        const captureDraft = () => {
          const hEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-timer-hours"]');
          const mEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-timer-minutes"]');
          const sEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-timer-seconds"]');
          const dateEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-timer-date"]');
          const timeEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-timer-time"]');
          const repeatEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="switch-timer-repeat"]');
          const showMsgEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="switch-timer-show-message"]');
          const titleEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-timer-title"]');

          if (hEl) draftHours = Math.max(0, Math.min(99, Number(hEl.value) || 0));
          if (mEl) draftMinutes = Math.max(0, Math.min(59, Number(mEl.value) || 0));
          if (sEl) draftSeconds = Math.max(0, Math.min(59, Number(sEl.value) || 0));
          if (onZeroDropdown) draftOnZero = onZeroDropdown.getValue() === 'restart' ? 'restart' : 'stop';
          if (dateEl) draftDate = dateEl.value;
          if (timeEl) draftTime = timeEl.value;
          draftSound = (soundDropdown.getValue() || 'classic') as AlarmSoundId;
          if (repeatEl) draftRepeat = repeatEl.checked;
          if (showMsgEl) draftShowMessage = showMsgEl.checked;
          if (titleEl) draftTitle = titleEl.value;
        };

        bodyEl.querySelectorAll<HTMLButtonElement>('[data-timer-mode]').forEach((tabBtn) => {
          tabBtn.addEventListener('click', () => {
            captureDraft();
            const nextMode = tabBtn.getAttribute('data-timer-mode');
            if (nextMode === 'countdown' || nextMode === 'datetime') {
              selectedMode = nextMode;
              renderForm();
            }
          });
        });

        const previewBtn = bodyEl.querySelector<HTMLButtonElement>('[data-ref="btn-timer-preview-sound"]');
        previewBtn?.addEventListener('click', () => {
          captureDraft();
          playSoundOnce(draftSound);
        });

        if (footerEl) {
          footerEl.classList.remove('is-hidden');
          footerEl.innerHTML = `
            <div class="component-drawer__actions" data-ref="drawer-timer-form-actions">
              <button type="button" class="component-button component-button--h34" data-ref="btn-timer-form-cancel">${i18n.t('common.cancel')}</button>
              <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-timer-form-accept">${i18n.t('common.accept')}</button>
            </div>
          `;

          const btnCancel = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-timer-form-cancel"]');
          const btnAccept = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-timer-form-accept"]');

          btnCancel?.addEventListener('click', () => {
            destroyDrawerDropdowns();
            layoutNav.clearCustomDrawer(true);
          });

          btnAccept?.addEventListener('click', () => {
            captureDraft();
            const cleanTitle = draftTitle.trim() || i18n.t('timer.default_title');
            const nowMs = Date.now();

            let nextEntry: TimerEntry;

            if (selectedMode === 'countdown') {
              const durationMs = ((draftHours * 3600) + (draftMinutes * 60) + draftSeconds) * 1000;
              if (durationMs <= 0) {
                toast.error(i18n.t('timer.validation_duration'));
                return;
              }
              nextEntry = {
                durationMs,
                endTimestamp: nowMs + durationMs,
                hasTriggered: false,
                key: editingKey || generateTimerKey(),
                mode: 'countdown',
                onZero: draftOnZero,
                remainingMs: durationMs,
                repeat: draftRepeat,
                running: true,
                showMessage: draftShowMessage,
                sound: draftSound,
                targetIso: null,
                title: cleanTitle,
              };
            } else {
              if (!draftDate || !draftTime) {
                toast.error(i18n.t('timer.validation_datetime'));
                return;
              }
              const parsedDate = new Date(`${draftDate}T${draftTime}:00`);
              if (!Number.isFinite(parsedDate.getTime())) {
                toast.error(i18n.t('timer.validation_datetime'));
                return;
              }
              const isAlreadyPast = parsedDate.getTime() <= nowMs;
              nextEntry = {
                durationMs: 0,
                endTimestamp: null,
                hasTriggered: isAlreadyPast,
                key: editingKey || generateTimerKey(),
                mode: 'datetime',
                onZero: 'stop',
                remainingMs: 0,
                repeat: draftRepeat,
                running: true,
                showMessage: draftShowMessage,
                sound: draftSound,
                targetIso: parsedDate.toISOString(),
                title: cleanTitle,
              };
            }

            if (editingKey) {
              const idx = state.timers.findIndex((t) => t.key === editingKey);
              if (idx !== -1) {
                state.timers[idx] = nextEntry;
                toast.success(i18n.t('timer.updated_toast'));
              }
            } else {
              const currentLimits = getToolLimits();
              if (state.timers.length >= currentLimits.timers) {
                toast.warning(i18n.t('tools_sync.limit_reached_timers', { max: currentLimits.timers }));
                return;
              }
              state.timers.push(nextEntry);
              state.activeKey = nextEntry.key;
              toast.success(i18n.t('timer.added_toast'));
            }

            saveTimerState(state);
            renderMainStage();
            renderTimers();
            tickTimers();
            destroyDrawerDropdowns();
            layoutNav.clearCustomDrawer(true);
          });
        }
      };

      renderForm();
    });
  };

  const tickTimers = () => {
    const nowMs = Date.now();
    let changed = false;

    for (const timer of state.timers) {
      if (timer.mode === 'countdown' && timer.running && timer.endTimestamp !== null) {
        const left = timer.endTimestamp - nowMs;
        if (left <= 0) {
          if (timer.onZero === 'restart' && timer.durationMs > 0) {
            timer.endTimestamp = nowMs + timer.durationMs;
            timer.remainingMs = timer.durationMs;
            changed = true;
            triggerTimerComplete(timer);
          } else {
            timer.running = false;
            timer.endTimestamp = null;
            timer.remainingMs = 0;
            timer.hasTriggered = true;
            changed = true;
            triggerTimerComplete(timer);
          }
        }
      } else if (timer.mode === 'datetime' && timer.targetIso && !timer.hasTriggered) {
        const targetMs = new Date(timer.targetIso).getTime();
        if (Number.isFinite(targetMs) && nowMs >= targetMs) {
          timer.hasTriggered = true;
          changed = true;
          triggerTimerComplete(timer);
        }
      }
    }

    if (changed) {
      saveTimerState(state);
      renderMainStage();
      renderTimers();
      return;
    }

    const active = getActiveTimer();
    if (active && mainTimeEl) {
      mainTimeEl.textContent = formatDurationMs(getTimerCurrentMs(active, nowMs));
    }
    if (active && mainMetaEl) {
      mainMetaEl.textContent = getTimerMetaLabel(active, nowMs);
    }

    if (!timersGridEl) return;
    timersGridEl.querySelectorAll<HTMLElement>('[data-timer-key]').forEach((cardEl) => {
      const key = cardEl.getAttribute('data-timer-key') || '';
      const timer = state.timers.find((t) => t.key === key);
      if (!timer) return;
      const timeEl = cardEl.querySelector<HTMLElement>('[data-ref="timer-card-time"]');
      if (timeEl) {
        timeEl.textContent = formatDurationMs(getTimerCurrentMs(timer, nowMs));
      }
    });
  };

  btnMainToggle?.addEventListener('click', () => {
    const active = getActiveTimer();
    if (active) {
      toggleCountdownTimer(active);
    }
  });

  btnMainReset?.addEventListener('click', () => {
    const active = getActiveTimer();
    if (active) {
      resetCountdownTimer(active);
    }
  });

  btnAdd?.addEventListener('click', () => {
    openTimerFormDrawer();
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
      const label = isFs ? i18n.t('timer.exit_fullscreen') : i18n.t('timer.fullscreen');
      btnFullscreen.setAttribute('data-tooltip', label);
      btnFullscreen.setAttribute('aria-label', label);
    }
  };

  btnFullscreen?.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (timerBlock && timerBlock.requestFullscreen) {
        await timerBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const active = getActiveTimer();
    const label = active ? active.title : i18n.t('timer.title');
    const timeText = mainTimeEl?.textContent || '00:00:00';
    const shareText = `${label}: ${timeText} - ${window.location.href}`;
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success(i18n.t('timer.shared_toast'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  renderMainStage();
  renderTimers();
  tickTimers();

  const timerId = window.setInterval(tickTimers, 500);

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
  createTimerView
};
