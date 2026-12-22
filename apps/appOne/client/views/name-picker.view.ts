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
import { escapeHtml, registerViewCleanup } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { layoutNav } from '../components/layout-nav.component.js';
import { playSoundOnce } from '../utils/alarm-sound.util.js';
import { syncToolStateToCloud } from '../services/tool-sync.service.js';
import { toast } from '../services/toast.service.js';

interface StoredNamePickerState {
  color: DisplayColorSelection;
  font: DisplayFontSelection;
  fontSizePx?: number;
  names: string[];
  pickCount: number;
  removeWinner: boolean;
}

const STORAGE_KEY = 'boardstack_app_one_name_picker_state';
const DEFAULT_NAMES = ['Ana', 'Carlos', 'Sofía', 'Mateo', 'Lucía', 'Diego', 'Valentina', 'Javier'];
const PICK_COUNT_STEPS = [1, 2, 3, 4, 5, 10];

function parseNamesText(raw: string): string[] {
  return raw
    .split(/[\r\n,;]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function loadNamePickerState(): StoredNamePickerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        color: { ...DEFAULT_DISPLAY_COLOR },
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 72,
        names: [...DEFAULT_NAMES],
        pickCount: 1,
        removeWinner: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredNamePickerState>;
    const names = Array.isArray(parsed.names)
      ? parsed.names.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
      : [...DEFAULT_NAMES];
    const pickCount = typeof parsed.pickCount === 'number' && parsed.pickCount >= 1
      ? Math.min(50, Math.floor(parsed.pickCount))
      : 1;
    return {
      color: normalizeDisplayColor(parsed.color),
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 72,
      names,
      pickCount,
      removeWinner: Boolean(parsed.removeWinner),
    };
  } catch {
    return {
      color: { ...DEFAULT_DISPLAY_COLOR },
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 72,
      names: [...DEFAULT_NAMES],
      pickCount: 1,
      removeWinner: false,
    };
  }
}

function saveNamePickerState(state: StoredNamePickerState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('name_picker', state);
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

async function createNamePickerView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'name-picker-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  const state = loadNamePickerState();
  const initialFontPx = typeof state.fontSizePx === 'number' ? state.fontSizePx : 72;
  let isPicking = false;
  let animTimerId: number | null = null;
  let lastWinners: string[] = [];
  let highlightedIndex = -1;
  let drawerDropdowns: SelectDropdownInstance[] = [];

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="name-picker-block">
      <div class="component-block__header" data-ref="name-picker-header">
        <div class="component-title-badge" data-ref="name-picker-title-badge">
          <h1 class="component-title-badge__text" data-ref="name-picker-title">${i18n.t('name_picker.title')}</h1>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="name-picker-scrollable">
        <div class="component-toolbar-wrap" data-ref="name-picker-toolbar-wrap">
          <div class="component-toolbar" data-ref="name-picker-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-np-pick" data-tooltip="${i18n.t('name_picker.pick_button')}" aria-label="${i18n.t('name_picker.pick_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#play_arrow"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-np-add" data-tooltip="${i18n.t('name_picker.edit_list')}" aria-label="${i18n.t('name_picker.edit_list')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#add"></use></svg>
            </button>
            <button type="button" class="component-toolbar-select" data-ref="btn-np-count" data-tooltip="${i18n.t('name_picker.count_tooltip')}" aria-label="${i18n.t('name_picker.count_tooltip')}">
              <span class="component-toolbar-select__text" data-ref="np-count-label">${state.pickCount}x</span>
            </button>
            <div class="component-toolbar__divider" aria-hidden="true"></div>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-np-color" data-tooltip="${i18n.t('name_picker.color_button')}" aria-label="${i18n.t('name_picker.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('np', state.font)}
            ${renderFontStepperMarkup('np', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-np-fullscreen" data-tooltip="${i18n.t('name_picker.fullscreen')}" aria-label="${i18n.t('name_picker.fullscreen')}">
              <svg class="component-icon" data-ref="icon-np-fullscreen" aria-hidden="true"><use href="/icons.svg?v=4#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-np-share" data-tooltip="${i18n.t('name_picker.share')}" aria-label="${i18n.t('name_picker.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="np-stage-section">
          <div class="component-display" data-ref="np-main-display">
            <p class="component-display__label is-hidden" data-ref="np-stage-label"></p>
            <p class="component-display__value" data-ref="np-main-value">${i18n.t('name_picker.ready_placeholder')}</p>
            <div class="component-winners-grid is-hidden" data-ref="np-winners-grid"></div>
          </div>
        </div>

        <div class="component-section" data-ref="np-badges-section">
          <div class="component-badge-group--wrap" data-ref="np-badges-list"></div>
        </div>
      </div>
    </div>
  `;

  const pickerBlock = container.querySelector<HTMLElement>('[data-ref="name-picker-block"]');
  const stageLabelEl = container.querySelector<HTMLElement>('[data-ref="np-stage-label"]');
  const mainValueEl = container.querySelector<HTMLElement>('[data-ref="np-main-value"]');
  const winnersGridEl = container.querySelector<HTMLElement>('[data-ref="np-winners-grid"]');
  const badgesListEl = container.querySelector<HTMLElement>('[data-ref="np-badges-list"]');

  const btnPick = container.querySelector<HTMLButtonElement>('[data-ref="btn-np-pick"]');
  const btnAdd = container.querySelector<HTMLButtonElement>('[data-ref="btn-np-add"]');
  const btnCount = container.querySelector<HTMLButtonElement>('[data-ref="btn-np-count"]');
  const countLabelEl = container.querySelector<HTMLElement>('[data-ref="np-count-label"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-np-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-np-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-np-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-np-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-np-share"]');

  const fontStepper = bindFontStepper(container, 'np', mainValueEl, {
    defaultPx: initialFontPx,
    onChange: (px) => {
      state.fontSizePx = px;
      saveNamePickerState(state);
      applyMultiWinnerStyles();
    },
  });

  const destroyDrawerDropdowns = () => {
    for (const ctrl of drawerDropdowns) {
      ctrl.destroy();
    }
    drawerDropdowns = [];
  };

  const stopAnimation = () => {
    if (animTimerId !== null) {
      window.clearTimeout(animTimerId);
      animTimerId = null;
    }
    isPicking = false;
    if (btnPick) btnPick.disabled = false;
  };

  const applyMultiWinnerStyles = () => {
    if (!winnersGridEl) return;
    const basePx = Math.max(18, Math.min(38, Math.round(fontStepper.getPx() * 0.42)));
    winnersGridEl.querySelectorAll<HTMLElement>('[data-ref="np-winner-name"]').forEach((el) => {
      el.style.fontSize = `${basePx}px`;
      applyDisplayColor(el, state.color);
      applyDisplayFont(el, state.font);
    });
  };

  const renderStage = () => {
    applyDisplayColor(mainValueEl, state.color);
    applyDisplayFont(mainValueEl, state.font);

    if (lastWinners.length > 1 && !isPicking) {
      mainValueEl?.classList.add('is-hidden');
      winnersGridEl?.classList.remove('is-hidden');
      if (stageLabelEl) {
        stageLabelEl.textContent = i18n.t('name_picker.winners_multiple', { count: lastWinners.length });
        stageLabelEl.classList.remove('is-hidden');
      }
      if (winnersGridEl) {
        winnersGridEl.innerHTML = lastWinners.map((name, idx) => {
          return `
            <div class="component-winner-pill" data-ref="np-winner-pill-${idx}">
              <span class="component-winner-pill__rank">#${idx + 1}</span>
              <span class="component-winner-pill__name" data-ref="np-winner-name">${escapeHtml(name)}</span>
            </div>
          `;
        }).join('');
        applyMultiWinnerStyles();
      }
      return;
    }

    winnersGridEl?.classList.add('is-hidden');
    mainValueEl?.classList.remove('is-hidden');

    if (isPicking) {
      if (stageLabelEl) {
        stageLabelEl.textContent = i18n.t('name_picker.picking_label');
        stageLabelEl.classList.remove('is-hidden');
      }
    } else if (lastWinners.length === 1) {
      if (stageLabelEl) {
        stageLabelEl.textContent = i18n.t('name_picker.winner_single');
        stageLabelEl.classList.remove('is-hidden');
      }
      if (mainValueEl) {
        mainValueEl.textContent = lastWinners[0];
      }
    } else {
      stageLabelEl?.classList.add('is-hidden');
      if (mainValueEl) {
        mainValueEl.textContent = i18n.t('name_picker.ready_placeholder');
      }
    }

    fontStepper.refresh();
  };

  const renderBadges = () => {
    if (!badgesListEl) return;

    if (state.names.length === 0) {
      badgesListEl.innerHTML = `<p class="component-subtitle" data-ref="np-empty-list">${i18n.t('name_picker.empty_list')}</p>`;
      return;
    }

    const removeLabel = escapeHtml(i18n.t('name_picker.remove_name'));
    badgesListEl.innerHTML = state.names.map((name, idx) => {
      const isActive = isPicking
        ? idx === highlightedIndex
        : lastWinners.includes(name);
      return `
        <span class="component-badge component-badge--sm${isActive ? ' is-active' : ''}" data-ref="np-name-badge" data-name-index="${idx}">
          <span>${escapeHtml(name)}</span>
          <button type="button" class="component-badge__remove" data-ref="btn-np-remove-name" data-remove-index="${idx}" aria-label="${removeLabel}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#close"></use></svg>
          </button>
        </span>
      `;
    }).join('');

    badgesListEl.querySelectorAll<HTMLButtonElement>('[data-remove-index]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isPicking) return;
        const idx = Number(btn.getAttribute('data-remove-index'));
        if (!Number.isFinite(idx) || idx < 0 || idx >= state.names.length) return;
        state.names.splice(idx, 1);
        saveNamePickerState(state);
        renderBadges();
      });
    });
  };

  const highlightBadgeIndex = (idx: number) => {
    highlightedIndex = idx;
    if (!badgesListEl) return;
    badgesListEl.querySelectorAll<HTMLElement>('[data-name-index]').forEach((el) => {
      const elIdx = Number(el.getAttribute('data-name-index'));
      el.classList.toggle('is-active', elIdx === idx);
    });
  };

  const runPickAnimation = () => {
    if (isPicking) return;
    if (state.names.length === 0) {
      toast.error(i18n.t('name_picker.not_enough_names'));
      return;
    }

    const effectiveCount = Math.min(state.pickCount, state.names.length);
    const chosenWinners = shuffleArray(state.names).slice(0, effectiveCount);

    isPicking = true;
    lastWinners = [];
    if (btnPick) btnPick.disabled = true;
    renderStage();

    const totalSteps = 22;
    let step = 0;

    const nextTick = () => {
      step += 1;
      const randIdx = Math.floor(Math.random() * state.names.length);
      highlightBadgeIndex(randIdx);

      if (mainValueEl) {
        mainValueEl.textContent = state.names[randIdx];
      }

      if (step >= totalSteps) {
        isPicking = false;
        animTimerId = null;
        highlightedIndex = -1;
        lastWinners = chosenWinners;

        if (state.removeWinner) {
          const remaining = [...state.names];
          for (const winner of chosenWinners) {
            const idx = remaining.indexOf(winner);
            if (idx !== -1) {
              remaining.splice(idx, 1);
            }
          }
          state.names = remaining;
          saveNamePickerState(state);
        }

        if (btnPick) btnPick.disabled = false;
        playSoundOnce('chime');
        renderStage();
        renderBadges();
        return;
      }

      const progress = step / totalSteps;
      const delayMs = Math.round(45 + progress * progress * 220);
      animTimerId = window.setTimeout(nextTick, delayMs);
    };

    nextTick();
  };

  const openListDrawer = () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      const countOptions: SelectDropdownOption[] = [1, 2, 3, 4, 5, 6, 8, 10].map((n) => ({
        label: String(n),
        value: String(n),
      }));

      bodyEl.innerHTML = `
        <div class="component-drawer__section" data-ref="drawer-np-section">
          <div class="component-drawer__title" data-ref="drawer-np-title">${i18n.t('name_picker.drawer_title')}</div>
          <div class="component-form-group" data-ref="np-form-group-names">
            <label class="component-form-label" for="field-np-names">${i18n.t('name_picker.field_names')}</label>
            <textarea id="field-np-names" class="field__input--simple component-textarea" data-ref="textarea-np-names" placeholder="${escapeHtml(i18n.t('name_picker.field_names_placeholder'))}">${escapeHtml(state.names.join('\n'))}</textarea>
          </div>
          <div class="component-form-group" data-ref="np-form-group-upload">
            <input type="file" accept=".txt,.csv,text/plain" class="is-hidden" data-ref="input-np-file" />
            <button type="button" class="component-button component-button--h34" data-ref="btn-np-upload-txt">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#upload_file"></use></svg>
              <span>${i18n.t('name_picker.upload_txt')}</span>
            </button>
          </div>
          <div class="component-form-group" data-ref="np-form-group-count">
            <span class="component-form-label">${i18n.t('name_picker.count_label')}</span>
            ${renderSelectDropdownMarkup({
              ariaLabel: i18n.t('name_picker.count_label'),
              options: countOptions,
              ref: 'dropdown-np-count',
              value: String(state.pickCount),
            })}
          </div>
          <div class="component-drawer__switch-row" data-ref="np-form-group-remove-winner">
            <span class="component-form-label">${i18n.t('name_picker.field_remove_winner')}</span>
            <label class="component-switch" aria-label="${escapeHtml(i18n.t('name_picker.field_remove_winner'))}">
              <input type="checkbox" data-ref="switch-np-remove-winner"${state.removeWinner ? ' checked' : ''} />
              <span class="component-switch__slider"></span>
            </label>
          </div>
        </div>
      `;

      const textareaEl = bodyEl.querySelector<HTMLTextAreaElement>('[data-ref="textarea-np-names"]');
      const fileInputEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-np-file"]');
      const btnUpload = bodyEl.querySelector<HTMLButtonElement>('[data-ref="btn-np-upload-txt"]');
      const removeWinnerSwitch = bodyEl.querySelector<HTMLInputElement>('[data-ref="switch-np-remove-winner"]');

      const countDropdown = bindSelectDropdown(bodyEl, {
        ariaLabel: i18n.t('name_picker.count_label'),
        options: countOptions,
        ref: 'dropdown-np-count',
        value: String(state.pickCount),
      });
      drawerDropdowns = [countDropdown];

      btnUpload?.addEventListener('click', () => {
        fileInputEl?.click();
      });

      fileInputEl?.addEventListener('change', async () => {
        const file = fileInputEl.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = parseNamesText(text);
          if (textareaEl) {
            const existing = parseNamesText(textareaEl.value);
            const merged = existing.length > 0 ? [...existing, ...parsed] : parsed;
            textareaEl.value = merged.join('\n');
          }
          toast.success(i18n.t('name_picker.loaded_file_toast', { count: parsed.length }));
        } catch {
          toast.error(i18n.t('common.error'));
        } finally {
          fileInputEl.value = '';
        }
      });

      if (footerEl) {
        footerEl.classList.remove('is-hidden');
        footerEl.innerHTML = `
          <div class="component-drawer__actions" data-ref="drawer-np-actions">
            <button type="button" class="component-button component-button--h34" data-ref="btn-np-clear">${i18n.t('name_picker.clear_list')}</button>
            <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-np-accept">${i18n.t('common.accept')}</button>
          </div>
        `;

        const btnClear = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-np-clear"]');
        const btnAccept = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-np-accept"]');

        btnClear?.addEventListener('click', () => {
          if (textareaEl) {
            textareaEl.value = '';
            textareaEl.focus();
          }
        });

        btnAccept?.addEventListener('click', () => {
          const parsedNames = parseNamesText(textareaEl?.value || '');
          state.names = parsedNames;
          state.pickCount = Math.max(1, Number(countDropdown.getValue()) || 1);
          state.removeWinner = Boolean(removeWinnerSwitch?.checked);
          saveNamePickerState(state);
          if (countLabelEl) {
            countLabelEl.textContent = `${state.pickCount}x`;
          }
          lastWinners = [];
          renderStage();
          renderBadges();
          toast.success(i18n.t('name_picker.saved_toast', { count: parsedNames.length }));
          destroyDrawerDropdowns();
          layoutNav.clearCustomDrawer(true);
        });
      }
    });
  };

  btnPick?.addEventListener('click', runPickAnimation);
  btnAdd?.addEventListener('click', openListDrawer);

  btnCount?.addEventListener('click', () => {
    const idx = PICK_COUNT_STEPS.indexOf(state.pickCount);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % PICK_COUNT_STEPS.length;
    state.pickCount = PICK_COUNT_STEPS[nextIdx];
    saveNamePickerState(state);
    if (countLabelEl) {
      countLabelEl.textContent = `${state.pickCount}x`;
    }
  });

  btnColor?.addEventListener('click', () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveNamePickerState(state);
        renderStage();
      });
    });
  });

  btnFont?.addEventListener('click', () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveNamePickerState(state);
        syncFontToolbarLabel(container, 'np', selection);
        renderStage();
      });
    });
  });

  const syncFullscreenIcon = () => {
    const isFs = Boolean(document.fullscreenElement);
    const useEl = iconFullscreen?.querySelector('use');
    if (useEl) {
      useEl.setAttribute('href', isFs ? '/icons.svg?v=4#fullscreen_exit' : '/icons.svg?v=4#fullscreen');
    }
    if (btnFullscreen) {
      const label = isFs ? i18n.t('name_picker.exit_fullscreen') : i18n.t('name_picker.fullscreen');
      btnFullscreen.setAttribute('data-tooltip', label);
      btnFullscreen.setAttribute('aria-label', label);
    }
  };

  btnFullscreen?.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (pickerBlock && pickerBlock.requestFullscreen) {
        await pickerBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const resultText = lastWinners.length > 0 ? lastWinners.join(', ') : i18n.t('name_picker.title');
    const shareText = `${i18n.t('name_picker.title')}: ${resultText} - ${window.location.href}`;
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success(i18n.t('name_picker.shared_toast'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  renderStage();
  renderBadges();

  registerViewCleanup(container, () => {
    stopAnimation();
    fontStepper.destroy();
    destroyDrawerDropdowns();
    layoutNav.clearCustomDrawer(false);
    document.removeEventListener('fullscreenchange', syncFullscreenIcon);
  });

  return container;
}

export {
  createNamePickerView
};
