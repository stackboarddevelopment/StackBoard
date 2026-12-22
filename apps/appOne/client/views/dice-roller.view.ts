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
import { i18n } from '../i18n/i18n.service.js';
import { layoutNav } from '../components/layout-nav.component.js';
import { registerViewCleanup } from '../utils/dom.util.js';
import { syncToolStateToCloud } from '../services/tool-sync.service.js';
import { toast } from '../services/toast.service.js';

type DieSides = 4 | 6 | 8 | 10 | 12 | 20;

interface DiceHistoryEntry {
  id: number;
  sides: DieSides;
  total: number;
  values: number[];
}

interface StoredDiceState {
  color: DisplayColorSelection;
  count: number;
  font: DisplayFontSelection;
  fontSizePx?: number;
  sides: DieSides;
  soundEnabled: boolean;
}

const STORAGE_KEY = 'boardstack_app_one_dice_roller_state';
const DIE_TYPES: DieSides[] = [4, 6, 8, 10, 12, 20];
const QUICK_COUNTS = [1, 2, 3, 4, 5, 6];
const MAX_HISTORY_ITEMS = 30;
const ROLL_TICKS = 10;
const ROLL_STEP_MS = 65;

const D6_PIPS: Record<number, Array<[number, number]>> = {
  1: [[60, 60]],
  2: [[38, 38], [82, 82]],
  3: [[38, 38], [60, 60], [82, 82]],
  4: [[38, 38], [82, 38], [38, 82], [82, 82]],
  5: [[38, 38], [82, 38], [60, 60], [38, 82], [82, 82]],
  6: [[38, 34], [82, 34], [38, 60], [82, 60], [38, 86], [82, 86]],
};

let sharedAudioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  try {
    if (!sharedAudioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playDiceTone(kind: 'land' | 'tick'): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  if (kind === 'tick') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320 + Math.random() * 180, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.04, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);
  } else {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.08);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }
}

function loadDiceState(): StoredDiceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        color: { ...DEFAULT_DISPLAY_COLOR },
        count: 1,
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 36,
        sides: 6,
        soundEnabled: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredDiceState>;
    const sides: DieSides = DIE_TYPES.includes(parsed.sides as DieSides) ? (parsed.sides as DieSides) : 6;
    const count = typeof parsed.count === 'number' && parsed.count >= 1
      ? Math.min(6, Math.floor(parsed.count))
      : 1;
    return {
      color: normalizeDisplayColor(parsed.color),
      count,
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 36,
      sides,
      soundEnabled: parsed.soundEnabled !== false,
    };
  } catch {
    return {
      color: { ...DEFAULT_DISPLAY_COLOR },
      count: 1,
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 36,
      sides: 6,
      soundEnabled: true,
    };
  }
}

function saveDiceState(state: StoredDiceState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('dice_roller', state);
}

function getStrokeColor(color: DisplayColorSelection): string {
  if (color.mode === 'solid' && color.value) {
    return color.value;
  }
  if (color.mode === 'gradient' && color.value) {
    const match = color.value.match(/#[0-9a-fA-F]{3,8}/);
    if (match) return match[0];
  }
  return 'var(--text-primary, #111827)';
}

function rollSingleDie(sides: DieSides): number {
  return Math.floor(Math.random() * sides) + 1;
}

function renderDieSvg(sides: DieSides, value: number, fontFamily: string): string {
  if (sides === 6) {
    const pips = D6_PIPS[value] || D6_PIPS[1];
    const pipsMarkup = pips
      .map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="7.5" fill="currentColor"/>`)
      .join('');
    return `
      <svg class="component-dice-svg" viewBox="0 0 120 120" fill="none" aria-hidden="true">
        <rect x="10" y="10" width="100" height="100" rx="20" stroke="currentColor" stroke-width="3" fill="var(--bg-surface, #ffffff)"/>
        ${pipsMarkup}
      </svg>
    `;
  }

  let shapeMarkup = '';
  let textY = 66;
  let fontSize = 34;

  if (sides === 4) {
    shapeMarkup = `
      <polygon points="60,10 110,100 10,100" stroke="currentColor" stroke-width="3" stroke-linejoin="round" fill="var(--bg-surface, #ffffff)"/>
      <line x1="60" y1="10" x2="60" y2="38" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.28"/>
      <line x1="10" y1="100" x2="38" y2="82" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.28"/>
      <line x1="110" y1="100" x2="82" y2="82" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.28"/>
    `;
    textY = 82;
    fontSize = 32;
  } else if (sides === 8) {
    shapeMarkup = `
      <polygon points="60,8 110,60 60,112 10,60" stroke="currentColor" stroke-width="3" stroke-linejoin="round" fill="var(--bg-surface, #ffffff)"/>
      <polygon points="60,26 92,60 60,94 28,60" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.25" fill="none"/>
    `;
    textY = 68;
  } else if (sides === 10) {
    shapeMarkup = `
      <polygon points="60,8 106,50 92,98 60,112 28,98 14,50" stroke="currentColor" stroke-width="3" stroke-linejoin="round" fill="var(--bg-surface, #ffffff)"/>
      <line x1="14" y1="50" x2="106" y2="50" stroke="currentColor" stroke-width="1.1" stroke-opacity="0.22"/>
    `;
    textY = 74;
    fontSize = 32;
  } else if (sides === 12) {
    shapeMarkup = `
      <polygon points="60,8 109,44 90,102 30,102 11,44" stroke="currentColor" stroke-width="3" stroke-linejoin="round" fill="var(--bg-surface, #ffffff)"/>
      <polygon points="60,22 95,48 82,90 38,90 25,48" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.24" fill="none"/>
    `;
    textY = 70;
    fontSize = 31;
  } else {
    shapeMarkup = `
      <polygon points="60,8 105,34 105,86 60,112 15,86 15,34" stroke="currentColor" stroke-width="3" stroke-linejoin="round" fill="var(--bg-surface, #ffffff)"/>
      <polygon points="60,22 93,82 27,82" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.24" fill="none"/>
    `;
    textY = 70;
    fontSize = 30;
  }

  return `
    <svg class="component-dice-svg" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      ${shapeMarkup}
      <text x="60" y="${textY}" text-anchor="middle" fill="currentColor" font-size="${fontSize}" font-weight="700" font-family="${fontFamily}">${value}</text>
    </svg>
  `;
}

async function createDiceRollerView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const state = loadDiceState();
  const initialFontPx = state.fontSizePx ?? 36;

  let currentValues: number[] = Array.from({ length: state.count }, () => state.sides);
  let history: DiceHistoryEntry[] = [];
  let nextRollId = 1;
  let isRolling = false;
  let hasRolledOnce = false;
  let activeTimers: number[] = [];

  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'dice-roller-layout');

  const soundTooltip = state.soundEnabled ? i18n.t('dice_roller.sound_on') : i18n.t('dice_roller.sound_off');

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="dice-roller-block">
      <div class="component-block__header" data-ref="dice-roller-header">
        <div class="component-block__title-wrap" data-ref="dice-roller-title-wrap">
          <h1 class="component-title" data-ref="dice-roller-title">${i18n.t('dice_roller.title')}</h1>
        </div>
      </div>

      <div class="component-block__body" data-ref="dice-roller-body">
        <div class="component-toolbar-wrap" data-ref="dice-roller-toolbar-wrap">
          <div class="component-toolbar" data-ref="dice-roller-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-dice-roll" data-tooltip="${i18n.t('dice_roller.roll')}" aria-label="${i18n.t('dice_roller.roll')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#play_arrow"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-dice-reset" data-tooltip="${i18n.t('dice_roller.reset')}" aria-label="${i18n.t('dice_roller.reset')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#refresh"></use></svg>
            </button>
            <button type="button" class="component-toolbar-select" data-ref="btn-dice-count" data-tooltip="${i18n.t('dice_roller.count_tooltip')}" aria-label="${i18n.t('dice_roller.count_tooltip')}">
              <span class="component-toolbar-select__text" data-ref="dice-count-label">${state.count}×</span>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only${state.soundEnabled ? ' is-active' : ''}" data-ref="btn-dice-sound" data-tooltip="${soundTooltip}" aria-label="${soundTooltip}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#volume_up"></use></svg>
            </button>
            <div class="component-toolbar__divider" aria-hidden="true"></div>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-dice-color" data-tooltip="${i18n.t('clock.color_button')}" aria-label="${i18n.t('clock.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('dice', state.font)}
            ${renderFontStepperMarkup('dice', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-dice-fullscreen" data-tooltip="${i18n.t('clock.fullscreen')}" aria-label="${i18n.t('clock.fullscreen')}">
              <svg class="component-icon" data-ref="icon-dice-fullscreen" aria-hidden="true"><use href="/icons.svg?v=4#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-dice-share" data-tooltip="${i18n.t('clock.share')}" aria-label="${i18n.t('clock.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="dice-stage-section">
          <div class="component-dice-grid" data-ref="dice-grid"></div>
          <div class="component-dice-result is-muted" data-ref="dice-result-text">${i18n.t('dice_roller.ready')}</div>
          <div class="component-dice-types" data-ref="dice-types">
            ${DIE_TYPES.map((sides) => `
              <button type="button" class="component-badge component-badge--sm${state.sides === sides ? ' is-active' : ''}" data-ref="btn-dice-type" data-sides="${sides}">D${sides}</button>
            `).join('')}
          </div>
        </div>

        <div class="component-section" data-ref="dice-history-section">
          <div class="component-badge-group--wrap" data-ref="dice-history-list"></div>
        </div>
      </div>
    </div>
  `;

  const diceBlock = container.querySelector<HTMLElement>('[data-ref="dice-roller-block"]');
  const diceGridEl = container.querySelector<HTMLElement>('[data-ref="dice-grid"]');
  const resultTextEl = container.querySelector<HTMLElement>('[data-ref="dice-result-text"]');
  const diceTypesEl = container.querySelector<HTMLElement>('[data-ref="dice-types"]');
  const historyListEl = container.querySelector<HTMLElement>('[data-ref="dice-history-list"]');

  const btnRoll = container.querySelector<HTMLButtonElement>('[data-ref="btn-dice-roll"]');
  const btnReset = container.querySelector<HTMLButtonElement>('[data-ref="btn-dice-reset"]');
  const btnCount = container.querySelector<HTMLButtonElement>('[data-ref="btn-dice-count"]');
  const countLabelEl = container.querySelector<HTMLElement>('[data-ref="dice-count-label"]');
  const btnSound = container.querySelector<HTMLButtonElement>('[data-ref="btn-dice-sound"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-dice-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-dice-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-dice-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-dice-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-dice-share"]');

  const clearPendingTimers = () => {
    for (const id of activeTimers) {
      window.clearTimeout(id);
    }
    activeTimers = [];
  };

  const applyVisuals = () => {
    const px = fontStepper.getPx();
    const diePx = Math.max(84, Math.min(184, Math.round(px * 3.3)));
    const strokeColor = getStrokeColor(state.color);

    if (diceGridEl) {
      diceGridEl.style.setProperty('--dice-size', `${state.count > 3 ? Math.min(diePx, 112) : diePx}px`);
      diceGridEl.querySelectorAll<HTMLElement>('[data-ref="dice-die"]').forEach((el) => {
        el.style.color = strokeColor;
      });
    }
    if (resultTextEl) {
      resultTextEl.style.fontSize = `${px}px`;
      applyDisplayColor(resultTextEl, state.color);
      applyDisplayFont(resultTextEl, state.font);
    }
  };

  const fontStepper = bindFontStepper(container, 'dice', resultTextEl, {
    defaultPx: initialFontPx,
    maxPx: 64,
    minPx: 18,
    onChange: (px) => {
      state.fontSizePx = px;
      saveDiceState(state);
      applyVisuals();
    },
    stepPx: 2,
  });

  const renderDice = (rolling: boolean, landed: boolean) => {
    if (!diceGridEl) return;
    const strokeColor = getStrokeColor(state.color);
    const fontFamily = state.font.family ? `'${state.font.family}', sans-serif` : 'inherit';
    const animClass = rolling ? ' is-rolling' : (landed ? ' is-landed' : '');

    diceGridEl.innerHTML = currentValues
      .map((val, idx) => `
        <div class="component-dice-slot${rolling ? ' is-rolling' : ''}" data-ref="dice-slot" data-die-index="${idx}">
          <div class="component-dice-die${animClass}" data-ref="dice-die" role="button" tabindex="0" aria-label="${i18n.t('dice_roller.roll')}" style="color: ${strokeColor};">
            ${renderDieSvg(state.sides, val, fontFamily)}
          </div>
          <div class="component-dice-shadow" data-ref="dice-shadow" aria-hidden="true"></div>
        </div>
      `)
      .join('');

    diceGridEl.querySelectorAll<HTMLElement>('[data-ref="dice-die"]').forEach((dieEl) => {
      dieEl.addEventListener('click', triggerRoll);
      dieEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerRoll();
        }
      });
    });

    applyVisuals();
  };

  const renderHistory = () => {
    if (!historyListEl) return;
    if (history.length === 0) {
      historyListEl.innerHTML = `<span class="component-card__meta" data-ref="dice-history-empty">${i18n.t('dice_roller.empty_history')}</span>`;
      return;
    }

    const totalSum = history.reduce((acc, item) => acc + item.total, 0);
    const avg = (totalSum / history.length).toFixed(1);
    const maxVal = history.reduce((m, item) => Math.max(m, item.total), 0);

    const statsMarkup = `
      <span class="component-badge component-badge--sm is-active" data-ref="dice-stat-rolls">${i18n.t('dice_roller.stat_rolls', { count: history.length })}</span>
      <span class="component-badge component-badge--sm" data-ref="dice-stat-avg">${i18n.t('dice_roller.stat_avg', { avg })}</span>
      <span class="component-badge component-badge--sm" data-ref="dice-stat-max">${i18n.t('dice_roller.stat_max', { max: maxVal })}</span>
    `;

    const itemsMarkup = history
      .map((entry) => {
        const prefix = entry.values.length > 1 ? `${entry.values.length}×D${entry.sides}` : `D${entry.sides}`;
        const detail = entry.values.length > 1 ? `${entry.total} (${entry.values.join('+')})` : String(entry.total);
        return `<span class="component-badge component-badge--sm" data-ref="dice-history-badge">#${entry.id} · ${prefix} · ${detail}</span>`;
      })
      .join('');

    historyListEl.innerHTML = statsMarkup + itemsMarkup;
  };

  const formatResultText = (values: number[]): string => {
    const total = values.reduce((a, b) => a + b, 0);
    if (values.length === 1) {
      return String(total);
    }
    return `${values.join(' + ')} = ${total}`;
  };

  const triggerRoll = () => {
    if (isRolling) return;
    isRolling = true;
    clearPendingTimers();

    if (resultTextEl) {
      resultTextEl.textContent = i18n.t('dice_roller.rolling');
      resultTextEl.classList.add('is-muted');
    }

    for (let step = 0; step < ROLL_TICKS; step += 1) {
      const delay = step * ROLL_STEP_MS;
      const timer = window.setTimeout(() => {
        currentValues = Array.from({ length: state.count }, () => rollSingleDie(state.sides));
        renderDice(true, false);
        if (state.soundEnabled && step % 2 === 0) {
          playDiceTone('tick');
        }
      }, delay);
      activeTimers.push(timer);
    }

    const finalTimer = window.setTimeout(() => {
      const finalValues = Array.from({ length: state.count }, () => rollSingleDie(state.sides));
      const total = finalValues.reduce((a, b) => a + b, 0);
      currentValues = finalValues;
      isRolling = false;
      hasRolledOnce = true;

      if (state.soundEnabled) {
        playDiceTone('land');
      }

      history.unshift({
        id: nextRollId,
        sides: state.sides,
        total,
        values: finalValues,
      });
      nextRollId += 1;
      if (history.length > MAX_HISTORY_ITEMS) {
        history = history.slice(0, MAX_HISTORY_ITEMS);
      }

      renderDice(false, true);
      if (resultTextEl) {
        resultTextEl.textContent = formatResultText(finalValues);
        resultTextEl.classList.remove('is-muted');
      }
      renderHistory();
    }, ROLL_TICKS * ROLL_STEP_MS + 40);

    activeTimers.push(finalTimer);
  };

  diceTypesEl?.querySelectorAll<HTMLButtonElement>('[data-ref="btn-dice-type"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isRolling) return;
      const nextSides = Number(btn.getAttribute('data-sides')) as DieSides;
      if (!DIE_TYPES.includes(nextSides)) return;
      state.sides = nextSides;
      saveDiceState(state);
      diceTypesEl.querySelectorAll<HTMLButtonElement>('[data-ref="btn-dice-type"]').forEach((b) => {
        b.classList.toggle('is-active', Number(b.getAttribute('data-sides')) === nextSides);
      });
      currentValues = Array.from({ length: state.count }, () => state.sides);
      renderDice(false, false);
      if (resultTextEl && !hasRolledOnce) {
        resultTextEl.textContent = i18n.t('dice_roller.ready');
        resultTextEl.classList.add('is-muted');
      }
    });
  });

  btnRoll?.addEventListener('click', triggerRoll);

  btnReset?.addEventListener('click', () => {
    clearPendingTimers();
    isRolling = false;
    hasRolledOnce = false;
    history = [];
    nextRollId = 1;
    currentValues = Array.from({ length: state.count }, () => state.sides);
    renderDice(false, false);
    if (resultTextEl) {
      resultTextEl.textContent = i18n.t('dice_roller.ready');
      resultTextEl.classList.add('is-muted');
    }
    renderHistory();
    toast.success(i18n.t('dice_roller.reset_done'));
  });

  btnCount?.addEventListener('click', () => {
    if (isRolling) return;
    const idx = QUICK_COUNTS.indexOf(state.count);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % QUICK_COUNTS.length;
    state.count = QUICK_COUNTS[nextIdx];
    saveDiceState(state);
    if (countLabelEl) {
      countLabelEl.textContent = `${state.count}×`;
    }
    currentValues = Array.from({ length: state.count }, () => state.sides);
    renderDice(false, false);
  });

  btnSound?.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    saveDiceState(state);
    btnSound.classList.toggle('is-active', state.soundEnabled);
    const label = state.soundEnabled ? i18n.t('dice_roller.sound_on') : i18n.t('dice_roller.sound_off');
    btnSound.setAttribute('data-tooltip', label);
    btnSound.setAttribute('aria-label', label);
    if (state.soundEnabled) {
      playDiceTone('tick');
    }
  });

  btnColor?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveDiceState(state);
        applyVisuals();
      });
    });
  });

  btnFont?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveDiceState(state);
        syncFontToolbarLabel(container, 'dice', selection);
        renderDice(false, false);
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
      const label = isFs ? i18n.t('clock.exit_fullscreen') : i18n.t('clock.fullscreen');
      btnFullscreen.setAttribute('data-tooltip', label);
      btnFullscreen.setAttribute('aria-label', label);
    }
  };

  btnFullscreen?.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (diceBlock && diceBlock.requestFullscreen) {
        await diceBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const summary = hasRolledOnce && resultTextEl ? resultTextEl.textContent || '' : i18n.t('dice_roller.title');
    try {
      await navigator.clipboard.writeText(`${summary}\n${window.location.href}`);
      toast.success(i18n.t('dice_roller.copied_link'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  renderDice(false, false);
  renderHistory();

  registerViewCleanup(container, () => {
    clearPendingTimers();
    fontStepper.destroy();
    layoutNav.clearCustomDrawer(false);
    document.removeEventListener('fullscreenchange', syncFullscreenIcon);
  });

  return container;
}

export {
  createDiceRollerView
};
