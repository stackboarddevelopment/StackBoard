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

type TeamSplitMode = 'by_size' | 'by_teams';

interface StoredTeamGeneratorState {
  color: DisplayColorSelection;
  count: number;
  font: DisplayFontSelection;
  fontSizePx?: number;
  mode: TeamSplitMode;
  names: string[];
}

const STORAGE_KEY = 'boardstack_app_one_team_generator_state';
const DEFAULT_NAMES = ['Ana', 'Carlos', 'Sofía', 'Mateo', 'Lucía', 'Diego', 'Valentina', 'Javier'];
const QUICK_COUNTS = [2, 3, 4, 5, 6];

function parseNamesText(raw: string): string[] {
  return raw
    .split(/[\r\n,;]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function loadTeamState(): StoredTeamGeneratorState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        color: { ...DEFAULT_DISPLAY_COLOR },
        count: 2,
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 24,
        mode: 'by_teams',
        names: [...DEFAULT_NAMES],
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredTeamGeneratorState>;
    const names = Array.isArray(parsed.names)
      ? parsed.names.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
      : [...DEFAULT_NAMES];
    const mode: TeamSplitMode = parsed.mode === 'by_size' ? 'by_size' : 'by_teams';
    const count = typeof parsed.count === 'number' && parsed.count >= 2
      ? Math.min(20, Math.floor(parsed.count))
      : 2;
    return {
      color: normalizeDisplayColor(parsed.color),
      count,
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 24,
      mode,
      names,
    };
  } catch {
    return {
      color: { ...DEFAULT_DISPLAY_COLOR },
      count: 2,
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 24,
      mode: 'by_teams',
      names: [...DEFAULT_NAMES],
    };
  }
}

function saveTeamState(state: StoredTeamGeneratorState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('team_generator', state);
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

function buildBalancedTeams(names: string[], mode: TeamSplitMode, count: number): string[][] {
  const shuffled = shuffleArray(names);
  const teamTotal = mode === 'by_size'
    ? Math.max(1, Math.ceil(shuffled.length / Math.max(1, count)))
    : Math.max(1, Math.min(shuffled.length, count));

  const teams: string[][] = Array.from({ length: teamTotal }, () => []);
  shuffled.forEach((person, idx) => {
    teams[idx % teamTotal].push(person);
  });
  return teams;
}

async function createTeamGeneratorView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'team-generator-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  const state = loadTeamState();
  const initialFontPx = typeof state.fontSizePx === 'number' ? state.fontSizePx : 24;
  let generatedTeams: string[][] = [];
  let drawerDropdowns: SelectDropdownInstance[] = [];

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="team-generator-block">
      <div class="component-block__header" data-ref="team-generator-header">
        <div class="component-title-badge" data-ref="team-generator-title-badge">
          <h1 class="component-title-badge__text" data-ref="team-generator-title">${i18n.t('team_generator.title')}</h1>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="team-generator-scrollable">
        <div class="component-toolbar-wrap" data-ref="tg-toolbar-wrap">
          <div class="component-toolbar" data-ref="tg-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-tg-generate" data-tooltip="${i18n.t('team_generator.generate_button')}" aria-label="${i18n.t('team_generator.generate_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#play_arrow"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-tg-add" data-tooltip="${i18n.t('team_generator.edit_list')}" aria-label="${i18n.t('team_generator.edit_list')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#add"></use></svg>
            </button>
            <button type="button" class="component-toolbar-select" data-ref="btn-tg-count" data-tooltip="${i18n.t('team_generator.count_tooltip')}" aria-label="${i18n.t('team_generator.count_tooltip')}">
              <span class="component-toolbar-select__text" data-ref="tg-count-label">${i18n.t('team_generator.teams_short', { count: state.count })}</span>
            </button>
            <div class="component-toolbar__divider" aria-hidden="true"></div>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-tg-color" data-tooltip="${i18n.t('team_generator.color_button')}" aria-label="${i18n.t('team_generator.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('tg', state.font)}
            ${renderFontStepperMarkup('tg', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-tg-fullscreen" data-tooltip="${i18n.t('team_generator.fullscreen')}" aria-label="${i18n.t('team_generator.fullscreen')}">
              <svg class="component-icon" data-ref="icon-tg-fullscreen" aria-hidden="true"><use href="/icons.svg?v=4#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-tg-share" data-tooltip="${i18n.t('team_generator.share')}" aria-label="${i18n.t('team_generator.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="tg-stage-section">
          <div class="component-display" data-ref="tg-empty-display">
            <p class="component-display__value" data-ref="tg-placeholder-text">${i18n.t('team_generator.ready_placeholder')}</p>
          </div>
          <div class="component-grid component-grid--world is-hidden" data-ref="tg-teams-grid"></div>
        </div>

        <div class="component-section" data-ref="tg-participants-section">
          <div class="component-badge-group--wrap" data-ref="tg-participants-list"></div>
        </div>
      </div>
    </div>
  `;

  const tgBlock = container.querySelector<HTMLElement>('[data-ref="team-generator-block"]');
  const emptyDisplayEl = container.querySelector<HTMLElement>('[data-ref="tg-empty-display"]');
  const placeholderTextEl = container.querySelector<HTMLElement>('[data-ref="tg-placeholder-text"]');
  const teamsGridEl = container.querySelector<HTMLElement>('[data-ref="tg-teams-grid"]');
  const participantsListEl = container.querySelector<HTMLElement>('[data-ref="tg-participants-list"]');

  const btnGenerate = container.querySelector<HTMLButtonElement>('[data-ref="btn-tg-generate"]');
  const btnAdd = container.querySelector<HTMLButtonElement>('[data-ref="btn-tg-add"]');
  const btnCount = container.querySelector<HTMLButtonElement>('[data-ref="btn-tg-count"]');
  const countLabelEl = container.querySelector<HTMLElement>('[data-ref="tg-count-label"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-tg-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-tg-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-tg-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-tg-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-tg-share"]');

  const fontStepper = bindFontStepper(container, 'tg', placeholderTextEl, {
    defaultPx: initialFontPx,
    maxPx: 64,
    minPx: 14,
    onChange: (px) => {
      state.fontSizePx = px;
      saveTeamState(state);
      applyTeamsTypography();
    },
    stepPx: 2,
  });

  const destroyDrawerDropdowns = () => {
    for (const ctrl of drawerDropdowns) {
      ctrl.destroy();
    }
    drawerDropdowns = [];
  };

  const applyTeamsTypography = () => {
    const px = fontStepper.getPx();
    applyDisplayColor(placeholderTextEl, state.color);
    applyDisplayFont(placeholderTextEl, state.font);
    if (!teamsGridEl) return;
    teamsGridEl.querySelectorAll<HTMLElement>('[data-ref="tg-team-title"]').forEach((el) => {
      el.style.fontSize = `${px}px`;
      applyDisplayColor(el, state.color);
      applyDisplayFont(el, state.font);
    });
  };

  const renderTeams = () => {
    if (!teamsGridEl || !emptyDisplayEl) return;

    if (generatedTeams.length === 0) {
      emptyDisplayEl.classList.remove('is-hidden');
      teamsGridEl.classList.add('is-hidden');
      teamsGridEl.innerHTML = '';
      applyTeamsTypography();
      fontStepper.refresh();
      return;
    }

    emptyDisplayEl.classList.add('is-hidden');
    teamsGridEl.classList.remove('is-hidden');

    const copyLabel = escapeHtml(i18n.t('team_generator.copy_team'));
    teamsGridEl.innerHTML = generatedTeams.map((members, idx) => {
      const teamTitle = i18n.t('team_generator.team_name', { index: idx + 1 });
      const membersMarkup = members.map((member) => {
        return `<span class="component-badge component-badge--sm" data-ref="tg-member-badge">${escapeHtml(member)}</span>`;
      }).join('');

      return `
        <div class="component-card component-card--compact" data-ref="tg-team-card" data-team-index="${idx}">
          <div class="component-card__floating-actions" data-ref="tg-team-floating-actions">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-tg-copy-team" data-copy-team="${idx}" data-tooltip="${copyLabel}" aria-label="${copyLabel}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#content_copy"></use></svg>
            </button>
          </div>
          <div class="component-drawer__header-row" data-ref="tg-team-header">
            <h3 class="component-card__title" data-ref="tg-team-title">${escapeHtml(teamTitle)}</h3>
            <span class="component-badge component-badge--sm" data-ref="tg-team-count">${members.length}</span>
          </div>
          <div class="component-badge-group--wrap" data-ref="tg-team-members">
            ${membersMarkup}
          </div>
        </div>
      `;
    }).join('');

    teamsGridEl.querySelectorAll<HTMLButtonElement>('[data-copy-team]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const idx = Number(btn.getAttribute('data-copy-team'));
        const members = generatedTeams[idx];
        if (!members) return;
        const header = i18n.t('team_generator.team_name', { index: idx + 1 });
        try {
          await navigator.clipboard.writeText(`${header}: ${members.join(', ')}`);
          toast.success(i18n.t('team_generator.copy_team_toast'));
        } catch {
          toast.error(i18n.t('common.error'));
        }
      });
    });

    applyTeamsTypography();
  };

  const renderParticipants = () => {
    if (!participantsListEl) return;

    if (state.names.length === 0) {
      participantsListEl.innerHTML = `<p class="component-subtitle" data-ref="tg-empty-list">${i18n.t('team_generator.empty_list')}</p>`;
      return;
    }

    const removeLabel = escapeHtml(i18n.t('team_generator.remove_person'));
    participantsListEl.innerHTML = state.names.map((name, idx) => {
      return `
        <span class="component-badge component-badge--sm" data-ref="tg-person-badge">
          <span>${escapeHtml(name)}</span>
          <button type="button" class="component-badge__remove" data-ref="btn-tg-remove-person" data-remove-index="${idx}" aria-label="${removeLabel}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#close"></use></svg>
          </button>
        </span>
      `;
    }).join('');

    participantsListEl.querySelectorAll<HTMLButtonElement>('[data-remove-index]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(btn.getAttribute('data-remove-index'));
        if (!Number.isFinite(idx) || idx < 0 || idx >= state.names.length) return;
        state.names.splice(idx, 1);
        saveTeamState(state);
        renderParticipants();
      });
    });
  };

  const handleGenerate = () => {
    if (state.names.length < 2) {
      toast.error(i18n.t('team_generator.not_enough_people'));
      return;
    }
    generatedTeams = buildBalancedTeams(state.names, state.mode, state.count);
    playSoundOnce('chime');
    renderTeams();
  };

  const openListDrawer = () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      const modeOptions: SelectDropdownOption[] = [
        { label: i18n.t('team_generator.mode_by_teams'), value: 'by_teams' },
        { label: i18n.t('team_generator.mode_by_size'), value: 'by_size' },
      ];
      const countOptions: SelectDropdownOption[] = [2, 3, 4, 5, 6, 8, 10, 12].map((n) => ({
        label: String(n),
        value: String(n),
      }));

      bodyEl.innerHTML = `
        <div class="component-drawer__section" data-ref="drawer-tg-section">
          <div class="component-drawer__title" data-ref="drawer-tg-title">${i18n.t('team_generator.drawer_title')}</div>
          <div class="component-form-group" data-ref="tg-form-group-names">
            <label class="component-form-label" for="field-tg-names">${i18n.t('team_generator.field_names')}</label>
            <textarea id="field-tg-names" class="field__input--simple component-textarea" data-ref="textarea-tg-names" placeholder="${escapeHtml(i18n.t('team_generator.field_names_placeholder'))}">${escapeHtml(state.names.join('\n'))}</textarea>
          </div>
          <div class="component-form-group" data-ref="tg-form-group-upload">
            <input type="file" accept=".txt,.csv,text/plain" class="is-hidden" data-ref="input-tg-file" />
            <button type="button" class="component-button component-button--h34" data-ref="btn-tg-upload-txt">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#upload_file"></use></svg>
              <span>${i18n.t('team_generator.upload_txt')}</span>
            </button>
          </div>
          <div class="component-form-group" data-ref="tg-form-group-mode">
            <span class="component-form-label">${i18n.t('team_generator.field_mode')}</span>
            ${renderSelectDropdownMarkup({
              ariaLabel: i18n.t('team_generator.field_mode'),
              options: modeOptions,
              ref: 'dropdown-tg-mode',
              value: state.mode,
            })}
          </div>
          <div class="component-form-group" data-ref="tg-form-group-count">
            <span class="component-form-label">${i18n.t('team_generator.count_label')}</span>
            ${renderSelectDropdownMarkup({
              ariaLabel: i18n.t('team_generator.count_label'),
              options: countOptions,
              ref: 'dropdown-tg-count',
              value: String(state.count),
            })}
          </div>
        </div>
      `;

      const textareaEl = bodyEl.querySelector<HTMLTextAreaElement>('[data-ref="textarea-tg-names"]');
      const fileInputEl = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-tg-file"]');
      const btnUpload = bodyEl.querySelector<HTMLButtonElement>('[data-ref="btn-tg-upload-txt"]');

      const modeDropdown = bindSelectDropdown(bodyEl, {
        ariaLabel: i18n.t('team_generator.field_mode'),
        options: modeOptions,
        ref: 'dropdown-tg-mode',
        value: state.mode,
      });

      const countDropdown = bindSelectDropdown(bodyEl, {
        ariaLabel: i18n.t('team_generator.count_label'),
        options: countOptions,
        ref: 'dropdown-tg-count',
        value: String(state.count),
      });

      drawerDropdowns = [modeDropdown, countDropdown];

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
          toast.success(i18n.t('team_generator.loaded_file_toast', { count: parsed.length }));
        } catch {
          toast.error(i18n.t('common.error'));
        } finally {
          fileInputEl.value = '';
        }
      });

      if (footerEl) {
        footerEl.classList.remove('is-hidden');
        footerEl.innerHTML = `
          <div class="component-drawer__actions" data-ref="drawer-tg-actions">
            <button type="button" class="component-button component-button--h34" data-ref="btn-tg-clear">${i18n.t('team_generator.clear_list')}</button>
            <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-tg-accept">${i18n.t('common.accept')}</button>
          </div>
        `;

        const btnClear = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-tg-clear"]');
        const btnAccept = footerEl.querySelector<HTMLButtonElement>('[data-ref="btn-tg-accept"]');

        btnClear?.addEventListener('click', () => {
          if (textareaEl) {
            textareaEl.value = '';
            textareaEl.focus();
          }
        });

        btnAccept?.addEventListener('click', () => {
          const parsedNames = parseNamesText(textareaEl?.value || '');
          state.names = parsedNames;
          state.mode = modeDropdown.getValue() === 'by_size' ? 'by_size' : 'by_teams';
          state.count = Math.max(2, Number(countDropdown.getValue()) || 2);
          saveTeamState(state);
          if (countLabelEl) {
            countLabelEl.textContent = i18n.t('team_generator.teams_short', { count: state.count });
          }
          renderParticipants();
          if (state.names.length >= 2) {
            generatedTeams = buildBalancedTeams(state.names, state.mode, state.count);
          } else {
            generatedTeams = [];
          }
          renderTeams();
          toast.success(i18n.t('team_generator.saved_toast', { count: parsedNames.length }));
          destroyDrawerDropdowns();
          layoutNav.clearCustomDrawer(true);
        });
      }
    });
  };

  btnGenerate?.addEventListener('click', handleGenerate);
  btnAdd?.addEventListener('click', openListDrawer);

  btnCount?.addEventListener('click', () => {
    const idx = QUICK_COUNTS.indexOf(state.count);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % QUICK_COUNTS.length;
    state.count = QUICK_COUNTS[nextIdx];
    saveTeamState(state);
    if (countLabelEl) {
      countLabelEl.textContent = i18n.t('team_generator.teams_short', { count: state.count });
    }
    if (generatedTeams.length > 0 && state.names.length >= 2) {
      generatedTeams = buildBalancedTeams(state.names, state.mode, state.count);
      renderTeams();
    }
  });

  btnColor?.addEventListener('click', () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveTeamState(state);
        applyTeamsTypography();
      });
    });
  });

  btnFont?.addEventListener('click', () => {
    destroyDrawerDropdowns();
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveTeamState(state);
        syncFontToolbarLabel(container, 'tg', selection);
        applyTeamsTypography();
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
      const label = isFs ? i18n.t('team_generator.exit_fullscreen') : i18n.t('team_generator.fullscreen');
      btnFullscreen.setAttribute('data-tooltip', label);
      btnFullscreen.setAttribute('aria-label', label);
    }
  };

  btnFullscreen?.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (tgBlock && tgBlock.requestFullscreen) {
        await tgBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const text = generatedTeams.length > 0
      ? generatedTeams
          .map((members, idx) => `${i18n.t('team_generator.team_name', { index: idx + 1 })}: ${members.join(', ')}`)
          .join('\n')
      : i18n.t('team_generator.title');
    try {
      await navigator.clipboard.writeText(`${text}\n${window.location.href}`);
      toast.success(i18n.t('team_generator.shared_toast'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  renderParticipants();
  renderTeams();

  registerViewCleanup(container, () => {
    fontStepper.destroy();
    destroyDrawerDropdowns();
    layoutNav.clearCustomDrawer(false);
    document.removeEventListener('fullscreenchange', syncFullscreenIcon);
  });

  return container;
}

export {
  createTeamGeneratorView
};
