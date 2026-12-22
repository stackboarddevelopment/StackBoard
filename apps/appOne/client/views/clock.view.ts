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
import { bindFontStepper, renderFontStepperMarkup } from '../utils/font-stepper.util.js';
import {
  bindSelectDropdown,
  renderSelectDropdownMarkup,
  SelectDropdownInstance,
  SelectDropdownOption,
} from '../utils/select-dropdown.util.js';
import {
  COUNTRY_TIMEZONES,
  formatTimezoneOffset,
  getAllSupportedTimezones,
  getCountryByTimezone,
} from '../utils/timezones.util.js';
import { escapeHtml, registerViewCleanup, setupDropdown } from '../utils/dom.util.js';
import {
  formatToolLimitBadge,
  getToolLimits,
  syncToolStateToCloud,
} from '../services/tool-sync.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { layoutNav } from '../components/layout-nav.component.js';
import { toast } from '../services/toast.service.js';

interface ClockEntry {
  country: string;
  key: string;
  timezone: string;
  title: string;
}

interface StoredClockState {
  color: DisplayColorSelection;
  font: DisplayFontSelection;
  fontSizePx?: number;
  mainClock: ClockEntry;
  worldClocks: ClockEntry[];
}

const STORAGE_KEY = 'boardstack_app_one_clock_state';

function createDefaultState(): StoredClockState {
  const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return {
    color: { ...DEFAULT_DISPLAY_COLOR },
    font: { ...DEFAULT_DISPLAY_FONT },
    fontSizePx: 84,
    mainClock: {
      country: getCountryByTimezone(localTz),
      key: 'local',
      timezone: localTz,
      title: i18n.t('clock.local_zone'),
    },
    worldClocks: [
      {
        country: i18n.t('clock.cities.new_york_country'),
        key: 'new-york',
        timezone: 'America/New_York',
        title: i18n.t('clock.cities.new_york'),
      },
      {
        country: i18n.t('clock.cities.london_country'),
        key: 'london',
        timezone: 'Europe/London',
        title: i18n.t('clock.cities.london'),
      },
      {
        country: i18n.t('clock.cities.madrid_country'),
        key: 'madrid',
        timezone: 'Europe/Madrid',
        title: i18n.t('clock.cities.madrid'),
      },
      {
        country: i18n.t('clock.cities.paris_country'),
        key: 'paris',
        timezone: 'Europe/Paris',
        title: i18n.t('clock.cities.paris'),
      },
      {
        country: i18n.t('clock.cities.tokyo_country'),
        key: 'tokyo',
        timezone: 'Asia/Tokyo',
        title: i18n.t('clock.cities.tokyo'),
      },
      {
        country: i18n.t('clock.cities.mexico_city_country'),
        key: 'mexico-city',
        timezone: 'America/Mexico_City',
        title: i18n.t('clock.cities.mexico_city'),
      },
      {
        country: i18n.t('clock.cities.buenos_aires_country'),
        key: 'buenos-aires',
        timezone: 'America/Argentina/Buenos_Aires',
        title: i18n.t('clock.cities.buenos_aires'),
      },
      {
        country: i18n.t('clock.cities.los_angeles_country'),
        key: 'los-angeles',
        timezone: 'America/Los_Angeles',
        title: i18n.t('clock.cities.los_angeles'),
      },
    ],
  };
}

function loadClockState(): StoredClockState {
  const fallback = createDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredClockState>;
    if (!parsed || !parsed.mainClock || !Array.isArray(parsed.worldClocks)) {
      return fallback;
    }
    return {
      color: normalizeDisplayColor(parsed.color),
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 84,
      mainClock: parsed.mainClock,
      worldClocks: parsed.worldClocks,
    };
  } catch {
    return fallback;
  }
}

function saveClockState(state: StoredClockState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('clock', state);
}

function formatClockTime(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat(i18n.getLanguage(), {
      hour: '2-digit',
      hour12: false,
      minute: '2-digit',
      second: '2-digit',
      timeZone: timezone,
    }).format(date);
  } catch {
    return i18n.t('clock.time_placeholder');
  }
}

function formatClockDate(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat(i18n.getLanguage(), {
      day: 'numeric',
      month: 'long',
      timeZone: timezone,
      weekday: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return '';
  }
}

function generateClockKey(): string {
  return `clock-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function createClockView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'clock-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  const state = loadClockState();
  const initialFontPx = typeof state.fontSizePx === 'number' ? state.fontSizePx : 84;
  const allTimezones = getAllSupportedTimezones();
  let activeDropdowns: Array<{ destroy: () => void }> = [];
  let drawerDropdowns: SelectDropdownInstance[] = [];

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="clock-block">
      <div class="component-block__header" data-ref="clock-header">
        <div class="component-title-badge" data-ref="clock-title-badge">
          <h1 class="component-title-badge__text" data-ref="clock-title">${i18n.t('clock.title')}</h1>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="clock-scrollable">
        <div class="component-toolbar-wrap" data-ref="clock-toolbar-wrap">
          <div class="component-toolbar" data-ref="clock-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-clock-add" data-tooltip="${i18n.t('clock.add_clock')}" aria-label="${i18n.t('clock.add_clock')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#add"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-clock-color" data-tooltip="${i18n.t('clock.color_button')}" aria-label="${i18n.t('clock.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('clock', state.font)}
            ${renderFontStepperMarkup('clock', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-clock-fullscreen" data-tooltip="${i18n.t('clock.fullscreen')}" aria-label="${i18n.t('clock.fullscreen')}">
              <svg class="component-icon" data-ref="icon-clock-fullscreen" aria-hidden="true"><use href="/icons.svg?v=3#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-clock-share" data-tooltip="${i18n.t('clock.share')}" aria-label="${i18n.t('clock.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="clock-local-section">
          <div class="component-display" data-ref="clock-local-display">
            <p class="component-display__label" data-ref="clock-local-label"></p>
            <p class="component-display__value" data-ref="clock-local-time">${i18n.t('clock.time_placeholder')}</p>
            <p class="component-display__meta" data-ref="clock-local-date"></p>
            <p class="component-display__meta" data-ref="clock-local-zone"></p>
          </div>
        </div>

        <div class="component-section" data-ref="clock-world-section">
          <div class="component-grid component-grid--world" data-ref="clock-world-grid"></div>
        </div>
      </div>
    </div>
  `;

  const clockBlock = container.querySelector<HTMLElement>('[data-ref="clock-block"]');
  const mainLabelEl = container.querySelector<HTMLElement>('[data-ref="clock-local-label"]');
  const mainTimeEl = container.querySelector<HTMLElement>('[data-ref="clock-local-time"]');
  const mainDateEl = container.querySelector<HTMLElement>('[data-ref="clock-local-date"]');
  const mainZoneEl = container.querySelector<HTMLElement>('[data-ref="clock-local-zone"]');
  const worldGridEl = container.querySelector<HTMLElement>('[data-ref="clock-world-grid"]');

  const btnAdd = container.querySelector<HTMLButtonElement>('[data-ref="btn-clock-add"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-clock-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-clock-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-clock-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-clock-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-clock-share"]');

  const fontStepper = bindFontStepper(container, 'clock', mainTimeEl, {
    defaultPx: initialFontPx,
    onChange: (px) => {
      state.fontSizePx = px;
      saveClockState(state);
    },
  });

  const destroyCardDropdowns = () => {
    for (const ctrl of activeDropdowns) {
      ctrl.destroy();
    }
    activeDropdowns = [];
  };

  const destroyDrawerDropdowns = () => {
    for (const ctrl of drawerDropdowns) {
      ctrl.destroy();
    }
    drawerDropdowns = [];
  };

  const renderMainClockMeta = () => {
    if (mainLabelEl) {
      mainLabelEl.textContent = state.mainClock.title;
    }
    if (mainZoneEl) {
      const offset = formatTimezoneOffset(state.mainClock.timezone);
      const parts = [state.mainClock.country, state.mainClock.timezone, offset].filter(Boolean);
      mainZoneEl.textContent = parts.join(' • ');
    }
    applyDisplayColor(mainTimeEl, state.color);
    applyDisplayFont(mainTimeEl, state.font);
  };

  const tickClocks = () => {
    const now = new Date();
    if (mainTimeEl) {
      mainTimeEl.textContent = formatClockTime(now, state.mainClock.timezone);
    }
    if (mainDateEl) {
      mainDateEl.textContent = formatClockDate(now, state.mainClock.timezone);
    }
    if (!worldGridEl) return;
    worldGridEl.querySelectorAll<HTMLElement>('[data-clock-key]').forEach((cardEl) => {
      const tz = cardEl.getAttribute('data-timezone') || 'UTC';
      const timeEl = cardEl.querySelector<HTMLElement>('[data-ref="world-clock-time"]');
      if (timeEl) {
        timeEl.textContent = formatClockTime(now, tz);
      }
    });
  };

  const openColorDrawer = () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveClockState(state);
        renderMainClockMeta();
      });
    });
  };

  const openFontDrawer = () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveClockState(state);
        syncFontToolbarLabel(container, 'clock', selection);
        renderMainClockMeta();
        fontStepper.refresh();
      });
    });
  };

  const buildTimezoneOptions = (countryValue: string): SelectDropdownOption[] => {
    const entry = COUNTRY_TIMEZONES.find((c) => c.country === countryValue);
    const list = entry ? entry.timezones : allTimezones;
    return list.map((tz) => {
      const offset = formatTimezoneOffset(tz);
      return {
        label: offset ? `${tz} (${offset})` : tz,
        value: tz,
      };
    });
  };

  const openClockFormDrawer = (existing?: ClockEntry) => {
    destroyDrawerDropdowns();
    const editingKey = existing ? existing.key : null;

    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      const initialCountry = existing ? existing.country : '';
      const initialTimezone = existing ? existing.timezone : allTimezones[0] || 'UTC';
      const initialTitle = existing ? existing.title : '';

      const countryOptions: SelectDropdownOption[] = [
        { label: i18n.t('clock.all_countries'), value: '' },
        ...COUNTRY_TIMEZONES.map((entry) => ({ label: entry.country, value: entry.country })),
      ];
      const initialTzOptions = buildTimezoneOptions(initialCountry);

      const limits = getToolLimits();
      const clockLimitLabel = formatToolLimitBadge(state.worldClocks.length, limits.clocks);

      bodyEl.innerHTML = `
        <div class="component-drawer__section" data-ref="drawer-clock-form-section">
          <div class="component-drawer__switch-row" data-ref="drawer-clock-header-row">
            <div class="component-drawer__title" data-ref="drawer-clock-form-title">${existing ? i18n.t('clock.drawer_edit_title') : i18n.t('clock.drawer_add_title')}</div>
            <span class="component-badge component-badge--sm" data-ref="drawer-clock-limit-badge">${escapeHtml(clockLimitLabel)}</span>
          </div>
          <div class="component-form-group" data-ref="clock-form-group-title">
            <label class="component-form-label" for="field-clock-title">${i18n.t('clock.field_title')}</label>
            <input id="field-clock-title" class="field__input--simple" data-ref="input-clock-title" type="text" maxlength="80" placeholder="${escapeHtml(i18n.t('clock.field_title_placeholder'))}" value="${escapeHtml(initialTitle)}" autocomplete="off" />
          </div>
          <div class="component-form-group" data-ref="clock-form-group-country">
            <span class="component-form-label">${i18n.t('clock.field_country')}</span>
            ${renderSelectDropdownMarkup({
              ariaLabel: i18n.t('clock.field_country'),
              icon: 'language',
              options: countryOptions,
              ref: 'dropdown-clock-country',
              searchable: true,
              value: initialCountry,
            })}
          </div>
          <div class="component-form-group" data-ref="clock-form-group-timezone">
            <span class="component-form-label">${i18n.t('clock.field_timezone')}</span>
            ${renderSelectDropdownMarkup({
              ariaLabel: i18n.t('clock.field_timezone'),
              icon: 'schedule',
              options: initialTzOptions,
              ref: 'dropdown-clock-timezone',
              searchable: true,
              value: initialTimezone,
            })}
          </div>
        </div>
      `;

      const titleInput = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-clock-title"]');

      let tzDropdown: SelectDropdownInstance | null = null;
      const countryDropdown = bindSelectDropdown(bodyEl, {
        ariaLabel: i18n.t('clock.field_country'),
        icon: 'language',
        onChange: (nextCountry) => {
          const nextOpts = buildTimezoneOptions(nextCountry);
          tzDropdown?.setOptions(nextOpts, nextOpts[0]?.value);
        },
        options: countryOptions,
        ref: 'dropdown-clock-country',
        searchable: true,
        value: initialCountry,
      });

      tzDropdown = bindSelectDropdown(bodyEl, {
        ariaLabel: i18n.t('clock.field_timezone'),
        icon: 'schedule',
        onChange: (nextTz) => {
          if (!countryDropdown.getValue()) {
            const matched = getCountryByTimezone(nextTz);
            if (COUNTRY_TIMEZONES.some((c) => c.country === matched)) {
              countryDropdown.setValue(matched);
            }
          }
        },
        options: initialTzOptions,
        ref: 'dropdown-clock-timezone',
        searchable: true,
        value: initialTimezone,
      });

      drawerDropdowns = [countryDropdown, tzDropdown];

      if (footerEl) {
        footerEl.classList.remove('is-hidden');
        footerEl.innerHTML = `
          <div class="component-drawer__actions" data-ref="drawer-clock-form-actions">
            <button type="button" class="component-button component-button--h34" data-ref="btn-clock-form-cancel">${i18n.t('common.cancel')}</button>
            <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-clock-form-save">${existing ? i18n.t('clock.save_changes') : i18n.t('clock.add_clock')}</button>
          </div>
        `;

        const btnCancel = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-clock-form-cancel"]');
        const btnSave = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-clock-form-save"]');

        btnCancel?.addEventListener('click', () => {
          destroyDrawerDropdowns();
          layoutNav.clearCustomDrawer(true);
        });

        btnSave?.addEventListener('click', () => {
          const cleanTitle = (titleInput?.value || '').trim();
          const selectedTz = (tzDropdown?.getValue() || '').trim();
          if (!cleanTitle || !selectedTz) {
            toast.error(i18n.t('clock.validation_required'));
            return;
          }
          const selectedCountry = countryDropdown.getValue().trim() || getCountryByTimezone(selectedTz);

          if (editingKey) {
            const idx = state.worldClocks.findIndex((item) => item.key === editingKey);
            if (idx !== -1) {
              state.worldClocks[idx] = {
                country: selectedCountry,
                key: editingKey,
                timezone: selectedTz,
                title: cleanTitle,
              };
              saveClockState(state);
              renderWorldClocks();
              tickClocks();
              toast.success(i18n.t('clock.updated_toast'));
            }
          } else {
            const currentLimits = getToolLimits();
            if (state.worldClocks.length >= currentLimits.clocks) {
              toast.warning(i18n.t('tools_sync.limit_reached_clocks', { max: currentLimits.clocks }));
              return;
            }
            state.worldClocks.push({
              country: selectedCountry,
              key: generateClockKey(),
              timezone: selectedTz,
              title: cleanTitle,
            });
            saveClockState(state);
            renderWorldClocks();
            tickClocks();
            toast.success(i18n.t('clock.added_toast'));
          }

          destroyDrawerDropdowns();
          layoutNav.clearCustomDrawer(true);
        });
      }

      setTimeout(() => titleInput?.focus(), 60);
    });
  };

  const renderWorldClocks = () => {
    destroyCardDropdowns();
    if (!worldGridEl) return;

    if (state.worldClocks.length === 0) {
      worldGridEl.innerHTML = `<p class="component-subtitle" data-ref="clock-world-empty">${i18n.t('clock.empty_world')}</p>`;
      return;
    }

    worldGridEl.innerHTML = state.worldClocks.map((item) => {
      return `
        <div class="component-card component-card--compact" data-ref="world-clock-card" data-clock-key="${escapeHtml(item.key)}" data-timezone="${escapeHtml(item.timezone)}">
          <div class="component-card__floating-actions" data-ref="world-clock-floating-actions">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-clock-pin" data-tooltip="${escapeHtml(i18n.t('clock.pin'))}" aria-label="${escapeHtml(i18n.t('clock.pin'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#push_pin"></use></svg>
            </button>
            <div class="component-dropdown" data-ref="world-clock-dropdown">
              <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="world-clock-menu-trigger" data-tooltip="${escapeHtml(i18n.t('clock.more_options'))}" aria-label="${escapeHtml(i18n.t('clock.more_options'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#more_vert"></use></svg>
              </button>
              <div class="component-menu-backdrop" data-ref="world-clock-menu-backdrop">
                <div class="component-menu component-menu--dropdown component-menu--w-200 component-menu--h-auto" data-ref="world-clock-dropdown-menu">
                  <div class="component-menu__list" data-ref="world-clock-menu-list">
                    <button type="button" class="component-menu__item" data-ref="btn-clock-move-first" data-action="move-first">
                      <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg?v=3#arrow_upward"></use></svg>
                      <span class="component-menu__item-text">${i18n.t('clock.move_first')}</span>
                    </button>
                    <button type="button" class="component-menu__item" data-ref="btn-clock-edit" data-action="edit">
                      <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg?v=3#edit"></use></svg>
                      <span class="component-menu__item-text">${i18n.t('clock.edit')}</span>
                    </button>
                    <div class="component-menu__divider"></div>
                    <button type="button" class="component-menu__item component-menu__item--danger" data-ref="btn-clock-delete" data-action="delete">
                      <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg?v=3#delete"></use></svg>
                      <span class="component-menu__item-text">${i18n.t('clock.remove')}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <h3 class="component-card__title" data-ref="world-clock-title">${escapeHtml(item.title)}</h3>
          <p class="component-card__meta" data-ref="world-clock-country">${escapeHtml(item.country)}</p>
          <p class="component-card__value" data-ref="world-clock-time">${i18n.t('clock.time_placeholder')}</p>
        </div>
      `;
    }).join('');

    worldGridEl.querySelectorAll<HTMLElement>('[data-clock-key]').forEach((cardEl) => {
      const key = cardEl.getAttribute('data-clock-key') || '';
      const pinBtn = cardEl.querySelector<HTMLButtonElement>('[data-ref="btn-clock-pin"]');
      const dropdownWrapper = cardEl.querySelector<HTMLElement>('[data-ref="world-clock-dropdown"]');

      pinBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = state.worldClocks.findIndex((item) => item.key === key);
        if (idx === -1) return;
        const previousMain = state.mainClock;
        state.mainClock = state.worldClocks[idx];
        state.worldClocks[idx] = previousMain;
        saveClockState(state);
        renderMainClockMeta();
        renderWorldClocks();
        tickClocks();
        toast.success(i18n.t('clock.pinned_toast'));
      });

      const dropdownCtrl = setupDropdown(dropdownWrapper, {
        onClose: () => {
          cardEl.classList.remove('is-menu-open');
        },
        onOpen: () => {
          cardEl.classList.add('is-menu-open');
        },
        onSelect: (_val, itemEl) => {
          const action = itemEl.getAttribute('data-action');
          const idx = state.worldClocks.findIndex((item) => item.key === key);
          if (idx === -1) return;

          if (action === 'move-first') {
            if (idx > 0) {
              const [moved] = state.worldClocks.splice(idx, 1);
              state.worldClocks.unshift(moved);
              saveClockState(state);
              renderWorldClocks();
              tickClocks();
            }
            toast.success(i18n.t('clock.moved_first_toast'));
          } else if (action === 'edit') {
            openClockFormDrawer(state.worldClocks[idx]);
          } else if (action === 'delete') {
            state.worldClocks.splice(idx, 1);
            saveClockState(state);
            renderWorldClocks();
            tickClocks();
            toast.success(i18n.t('clock.deleted_toast'));
          }
        },
      });

      activeDropdowns.push(dropdownCtrl);
    });
  };

  btnAdd?.addEventListener('click', () => {
    openClockFormDrawer();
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
      const label = isFs ? i18n.t('clock.exit_fullscreen') : i18n.t('clock.fullscreen');
      btnFullscreen.setAttribute('data-tooltip', label);
      btnFullscreen.setAttribute('aria-label', label);
    }
  };

  btnFullscreen?.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (clockBlock && clockBlock.requestFullscreen) {
        await clockBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const timeText = mainTimeEl?.textContent || '';
    const shareText = `${state.mainClock.title} (${state.mainClock.timezone}): ${timeText} - ${window.location.href}`;
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success(i18n.t('clock.shared_toast'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  renderMainClockMeta();
  renderWorldClocks();
  tickClocks();

  const timerId = window.setInterval(tickClocks, 1000);

  registerViewCleanup(container, () => {
    window.clearInterval(timerId);
    fontStepper.destroy();
    destroyCardDropdowns();
    destroyDrawerDropdowns();
    layoutNav.clearCustomDrawer(false);
    document.removeEventListener('fullscreenchange', syncFullscreenIcon);
  });

  return container;
}

export {
  createClockView
};
