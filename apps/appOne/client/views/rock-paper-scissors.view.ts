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

type RpsMove = 'paper' | 'rock' | 'scissors';
type RpsMode = 'cpu' | 'random';
type RpsOutcome = 'draw' | 'lose' | 'win';

interface RpsHistoryEntry {
  cpuMove?: RpsMove;
  id: number;
  mode: RpsMode;
  outcome?: RpsOutcome;
  playerMove: RpsMove;
}

interface StoredRpsState {
  color: DisplayColorSelection;
  font: DisplayFontSelection;
  fontSizePx?: number;
  mode: RpsMode;
  soundEnabled: boolean;
}

const STORAGE_KEY = 'boardstack_app_one_rps_state';
const MOVES: RpsMove[] = ['rock', 'paper', 'scissors'];
const MAX_HISTORY_ITEMS = 30;
const SHAKE_STEP_MS = 260;
const SHAKE_TOTAL_MS = 780;

const MOVE_SVG: Record<RpsMove, string> = {
  paper: `
    <svg class="component-rps-svg" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="54" stroke="currentColor" stroke-width="2.8"/>
      <circle cx="60" cy="60" r="46" stroke="currentColor" stroke-width="1.1" stroke-opacity="0.3" stroke-dasharray="3 4"/>
      <path d="M44 62 V38 C44 35.5 46 34 48 34 C50 34 52 35.5 52 38 V54" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M52 54 V33 C52 30.5 54 29 56 29 C58 29 60 30.5 60 33 V54" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M60 54 V35 C60 32.5 62 31 64 31 C66 31 68 32.5 68 35 V55" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M68 55 V42 C68 39.5 70 38 72 38 C74 38 76 39.5 76 42 V66 C76 78 68 86 58 86 C48 86 42 79 39 71 L35 60 C34 57.5 35.5 55 38 54.5 C40.5 54 42.5 55.5 44 58 V62" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `,
  rock: `
    <svg class="component-rps-svg" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="54" stroke="currentColor" stroke-width="2.8"/>
      <circle cx="60" cy="60" r="46" stroke="currentColor" stroke-width="1.1" stroke-opacity="0.3" stroke-dasharray="3 4"/>
      <path d="M40 58 V49 C40 46 42.5 44 45 44 C47.5 44 49.5 46 49.5 49 V55" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M49.5 55 V46 C49.5 43 52 41 54.5 41 C57 41 59 43 59 46 V55" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M59 55 V47 C59 44 61.5 42 64 42 C66.5 42 68.5 44 68.5 47 V56" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M68.5 56 V50 C68.5 47.5 70.5 45.5 73 45.5 C75.5 45.5 77.5 47.5 77.5 50 V66 C77.5 77 69.5 85 58.5 85 C47.5 85 40 77.5 40 66 V58 Z" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M44 65 C48 61 56 60 62 63" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    </svg>
  `,
  scissors: `
    <svg class="component-rps-svg" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="54" stroke="currentColor" stroke-width="2.8"/>
      <circle cx="60" cy="60" r="46" stroke="currentColor" stroke-width="1.1" stroke-opacity="0.3" stroke-dasharray="3 4"/>
      <path d="M47 58 L41 35 C40.4 32.6 42 30.2 44.4 29.8 C46.8 29.4 49 31 49.6 33.4 L55 54" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M56 54 L63 32 C63.8 29.6 66.2 28.4 68.6 29.2 C71 30 72.2 32.4 71.4 34.8 L65 56" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M65 56 C67 54 71 54 73 56.5 C75 59 75.5 62 75 67 C74 78 66.5 85 57 85 C47 85 41 78 41 68 V60 C41 57 43.5 55 46.5 55.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M53 64 C57 62 63 62 67 65" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    </svg>
  `,
};

const MINI_MOVE_SVG: Record<RpsMove, string> = {
  paper: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 12V6a1.5 1.5 0 0 1 3 0v5"/><path d="M10 11V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M13 11V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M16 12V8.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-1.5a5.5 5.5 0 0 1-5-3.2L5 13.5a1.5 1.5 0 0 1 2.7-1.3"/></svg>',
  rock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12V9.5a1.5 1.5 0 0 1 3 0V11"/><path d="M9 11V8.5a1.5 1.5 0 0 1 3 0V11"/><path d="M12 11V9a1.5 1.5 0 0 1 3 0v2"/><path d="M15 11v-1a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-.5A5.5 5.5 0 0 1 6 14.5V12Z"/></svg>',
  scissors: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 12 7 5.5a1.5 1.5 0 0 1 2.9-.8L11.5 11"/><path d="M12 11 14 4.8a1.5 1.5 0 0 1 2.9.9L15 12"/><path d="M15 12a2.5 2.5 0 0 1 3 2.5A6 6 0 0 1 12 20h-.5A5.5 5.5 0 0 1 6 14.5v-1.2a1.8 1.8 0 0 1 3-.8"/></svg>',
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

function playRpsTone(kind: 'draw' | 'lose' | 'shake' | 'win'): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  const triggerNote = (freq: number, startOffset: number, duration: number, type: OscillatorType, vol: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(vol, now + startOffset + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.01);
  };

  if (kind === 'shake') {
    triggerNote(260, 0, 0.06, 'triangle', 0.07);
  } else if (kind === 'win') {
    triggerNote(587.33, 0, 0.12, 'sine', 0.08);
    triggerNote(880, 0.09, 0.18, 'sine', 0.09);
  } else if (kind === 'lose') {
    triggerNote(392, 0, 0.12, 'triangle', 0.07);
    triggerNote(293.66, 0.09, 0.18, 'triangle', 0.07);
  } else {
    triggerNote(440, 0, 0.14, 'sine', 0.07);
  }
}

function loadRpsState(): StoredRpsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        color: { ...DEFAULT_DISPLAY_COLOR },
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 36,
        mode: 'cpu',
        soundEnabled: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredRpsState>;
    return {
      color: normalizeDisplayColor(parsed.color),
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 36,
      mode: parsed.mode === 'random' ? 'random' : 'cpu',
      soundEnabled: parsed.soundEnabled !== false,
    };
  } catch {
    return {
      color: { ...DEFAULT_DISPLAY_COLOR },
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 36,
      mode: 'cpu',
      soundEnabled: true,
    };
  }
}

function saveRpsState(state: StoredRpsState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('rps', state);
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

function pickRandomMove(): RpsMove {
  return MOVES[Math.floor(Math.random() * MOVES.length)];
}

function resolveOutcome(player: RpsMove, cpu: RpsMove): RpsOutcome {
  if (player === cpu) return 'draw';
  if (
    (player === 'rock' && cpu === 'scissors') ||
    (player === 'paper' && cpu === 'rock') ||
    (player === 'scissors' && cpu === 'paper')
  ) {
    return 'win';
  }
  return 'lose';
}

function getMoveLabel(move: RpsMove): string {
  if (move === 'rock') return i18n.t('rps.rock');
  if (move === 'paper') return i18n.t('rps.paper');
  return i18n.t('rps.scissors');
}

async function createRockPaperScissorsView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const state = loadRpsState();
  const initialFontPx = state.fontSizePx ?? 36;

  let playerMove: RpsMove = 'rock';
  let cpuMove: RpsMove = 'rock';
  let lastOutcome: RpsOutcome | null = null;
  let hasPlayedOnce = false;
  let isPlaying = false;
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let moveCounts: Record<RpsMove, number> = { paper: 0, rock: 0, scissors: 0 };
  let history: RpsHistoryEntry[] = [];
  let nextRoundId = 1;
  let activeTimers: number[] = [];

  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'rps-layout');

  const soundTooltip = state.soundEnabled ? i18n.t('rps.sound_on') : i18n.t('rps.sound_off');
  const modeLabel = state.mode === 'cpu' ? i18n.t('rps.mode_cpu') : i18n.t('rps.mode_random');

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="rps-block">
      <div class="component-block__header" data-ref="rps-header">
        <div class="component-block__title-wrap" data-ref="rps-title-wrap">
          <h1 class="component-title" data-ref="rps-title">${i18n.t('rps.title')}</h1>
        </div>
      </div>

      <div class="component-block__body" data-ref="rps-body">
        <div class="component-toolbar-wrap" data-ref="rps-toolbar-wrap">
          <div class="component-toolbar" data-ref="rps-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-rps-play" data-tooltip="${i18n.t('rps.play')}" aria-label="${i18n.t('rps.play')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#play_arrow"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-rps-reset" data-tooltip="${i18n.t('rps.reset')}" aria-label="${i18n.t('rps.reset')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#refresh"></use></svg>
            </button>
            <button type="button" class="component-toolbar-select" data-ref="btn-rps-mode" data-tooltip="${i18n.t('rps.mode_tooltip')}" aria-label="${i18n.t('rps.mode_tooltip')}">
              <span class="component-toolbar-select__text" data-ref="rps-mode-label">${modeLabel}</span>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only${state.soundEnabled ? ' is-active' : ''}" data-ref="btn-rps-sound" data-tooltip="${soundTooltip}" aria-label="${soundTooltip}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#volume_up"></use></svg>
            </button>
            <div class="component-toolbar__divider" aria-hidden="true"></div>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-rps-color" data-tooltip="${i18n.t('clock.color_button')}" aria-label="${i18n.t('clock.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('rps', state.font)}
            ${renderFontStepperMarkup('rps', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-rps-fullscreen" data-tooltip="${i18n.t('clock.fullscreen')}" aria-label="${i18n.t('clock.fullscreen')}">
              <svg class="component-icon" data-ref="icon-rps-fullscreen" aria-hidden="true"><use href="/icons.svg?v=4#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-rps-share" data-tooltip="${i18n.t('clock.share')}" aria-label="${i18n.t('clock.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="rps-stage-section">
          <div class="component-rps-arena" data-ref="rps-arena"></div>
          <div class="component-rps-result is-muted" data-ref="rps-result-text">${state.mode === 'cpu' ? i18n.t('rps.ready_cpu') : i18n.t('rps.ready_random')}</div>
          <div class="component-rps-choices${state.mode === 'random' ? ' is-hidden' : ''}" data-ref="rps-choices">
            ${MOVES.map((m) => `
              <button type="button" class="component-rps-choice" data-ref="btn-rps-choice" data-move="${m}">
                <span class="component-rps-choice__icon">${MINI_MOVE_SVG[m]}</span>
                <span>${getMoveLabel(m)}</span>
              </button>
            `).join('')}
          </div>
        </div>

        <div class="component-section" data-ref="rps-history-section">
          <div class="component-badge-group--wrap" data-ref="rps-history-list"></div>
        </div>
      </div>
    </div>
  `;

  const rpsBlock = container.querySelector<HTMLElement>('[data-ref="rps-block"]');
  const arenaEl = container.querySelector<HTMLElement>('[data-ref="rps-arena"]');
  const resultTextEl = container.querySelector<HTMLElement>('[data-ref="rps-result-text"]');
  const choicesEl = container.querySelector<HTMLElement>('[data-ref="rps-choices"]');
  const historyListEl = container.querySelector<HTMLElement>('[data-ref="rps-history-list"]');

  const btnPlay = container.querySelector<HTMLButtonElement>('[data-ref="btn-rps-play"]');
  const btnReset = container.querySelector<HTMLButtonElement>('[data-ref="btn-rps-reset"]');
  const btnMode = container.querySelector<HTMLButtonElement>('[data-ref="btn-rps-mode"]');
  const modeLabelEl = container.querySelector<HTMLElement>('[data-ref="rps-mode-label"]');
  const btnSound = container.querySelector<HTMLButtonElement>('[data-ref="btn-rps-sound"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-rps-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-rps-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-rps-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-rps-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-rps-share"]');

  const clearPendingTimers = () => {
    for (const id of activeTimers) {
      window.clearTimeout(id);
    }
    activeTimers = [];
  };

  const applyVisuals = () => {
    const px = fontStepper.getPx();
    const handPx = Math.max(88, Math.min(180, Math.round(px * 3.4)));
    const strokeColor = getStrokeColor(state.color);

    if (arenaEl) {
      arenaEl.style.setProperty('--rps-size', `${handPx}px`);
      arenaEl.querySelectorAll<HTMLElement>('[data-ref="rps-hand-player"], [data-ref="rps-hand-cpu"]').forEach((el) => {
        el.style.color = strokeColor;
      });
    }
    if (resultTextEl) {
      resultTextEl.style.fontSize = `${px}px`;
      applyDisplayColor(resultTextEl, state.color);
      applyDisplayFont(resultTextEl, state.font);
    }
  };

  const fontStepper = bindFontStepper(container, 'rps', resultTextEl, {
    defaultPx: initialFontPx,
    maxPx: 64,
    minPx: 18,
    onChange: (px) => {
      state.fontSizePx = px;
      saveRpsState(state);
      applyVisuals();
    },
    stepPx: 2,
  });

  const renderArena = (shaking: boolean, revealed: boolean) => {
    if (!arenaEl) return;
    const strokeColor = getStrokeColor(state.color);
    const showPlayerMove: RpsMove = shaking ? 'rock' : playerMove;
    const showCpuMove: RpsMove = shaking ? 'rock' : cpuMove;

    const animClass = shaking ? ' is-shaking' : (revealed ? ' is-revealed' : '');
    const playerDim = !shaking && hasPlayedOnce && state.mode === 'cpu' && lastOutcome === 'lose' ? ' is-dimmed' : '';
    const cpuDim = !shaking && hasPlayedOnce && state.mode === 'cpu' && lastOutcome === 'win' ? ' is-dimmed' : '';

    if (state.mode === 'random') {
      arenaEl.innerHTML = `
        <div class="component-rps-fighter" data-ref="rps-fighter-player">
          <div class="component-rps-hand${animClass}" data-ref="rps-hand-player" role="button" tabindex="0" aria-label="${i18n.t('rps.play')}" style="color: ${strokeColor};">
            ${MOVE_SVG[showPlayerMove]}
          </div>
        </div>
      `;
    } else {
      arenaEl.innerHTML = `
        <div class="component-rps-fighter" data-ref="rps-fighter-player">
          <div class="component-rps-hand${animClass}${playerDim}" data-ref="rps-hand-player" role="button" tabindex="0" aria-label="${i18n.t('rps.play')}" style="color: ${strokeColor};">
            ${MOVE_SVG[showPlayerMove]}
          </div>
          <span class="component-rps-fighter__label" data-ref="rps-label-you">${i18n.t('rps.you')}</span>
        </div>
        <div class="component-rps-vs" data-ref="rps-vs">${i18n.t('rps.vs')}</div>
        <div class="component-rps-fighter" data-ref="rps-fighter-cpu">
          <div class="component-rps-hand component-rps-hand--mirrored${animClass}${cpuDim}" data-ref="rps-hand-cpu" style="color: ${strokeColor};">
            ${MOVE_SVG[showCpuMove]}
          </div>
          <span class="component-rps-fighter__label" data-ref="rps-label-cpu">${i18n.t('rps.cpu')}</span>
        </div>
      `;
    }

    const playerHandEl = arenaEl.querySelector<HTMLElement>('[data-ref="rps-hand-player"]');
    playerHandEl?.addEventListener('click', () => {
      startRound(pickRandomMove());
    });
    playerHandEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        startRound(pickRandomMove());
      }
    });

    applyVisuals();
  };

  const setChoicesState = (disabled: boolean, selectedMove?: RpsMove) => {
    choicesEl?.querySelectorAll<HTMLButtonElement>('[data-ref="btn-rps-choice"]').forEach((btn) => {
      btn.disabled = disabled;
      const move = btn.getAttribute('data-move') as RpsMove | null;
      btn.classList.toggle('is-selected', Boolean(selectedMove && move === selectedMove));
    });
  };

  const renderHistory = () => {
    if (!historyListEl) return;
    if (history.length === 0) {
      historyListEl.innerHTML = `<span class="component-card__meta" data-ref="rps-history-empty">${i18n.t('rps.empty_history')}</span>`;
      return;
    }

    let statsMarkup = '';
    if (state.mode === 'cpu') {
      statsMarkup = `
        <span class="component-badge component-badge--sm${wins > losses ? ' is-active' : ''}" data-ref="rps-stat-wins">${i18n.t('rps.stat_wins', { count: wins })}</span>
        <span class="component-badge component-badge--sm" data-ref="rps-stat-draws">${i18n.t('rps.stat_draws', { count: draws })}</span>
        <span class="component-badge component-badge--sm${losses > wins ? ' is-active' : ''}" data-ref="rps-stat-losses">${i18n.t('rps.stat_losses', { count: losses })}</span>
      `;
    } else {
      statsMarkup = MOVES.map((m) => `
        <span class="component-badge component-badge--sm" data-ref="rps-stat-${m}">${i18n.t('rps.stat_move', { count: moveCounts[m], move: getMoveLabel(m) })}</span>
      `).join('');
    }

    const itemsMarkup = history
      .map((entry) => {
        if (entry.mode === 'cpu' && entry.cpuMove && entry.outcome) {
          const outcomeText = entry.outcome === 'win'
            ? i18n.t('rps.win')
            : entry.outcome === 'lose'
              ? i18n.t('rps.lose')
              : i18n.t('rps.draw');
          return `<span class="component-badge component-badge--sm" data-ref="rps-history-badge">#${entry.id} · ${getMoveLabel(entry.playerMove)} vs ${getMoveLabel(entry.cpuMove)} · ${outcomeText}</span>`;
        }
        return `<span class="component-badge component-badge--sm" data-ref="rps-history-badge">#${entry.id} · ${getMoveLabel(entry.playerMove)}</span>`;
      })
      .join('');

    historyListEl.innerHTML = statsMarkup + itemsMarkup;
  };

  const startRound = (chosenMove: RpsMove) => {
    if (isPlaying) return;
    isPlaying = true;
    clearPendingTimers();
    setChoicesState(true, chosenMove);

    const nextCpuMove = pickRandomMove();
    if (resultTextEl) {
      resultTextEl.textContent = i18n.t('rps.shaking');
      resultTextEl.classList.add('is-muted');
    }

    renderArena(true, false);

    if (state.soundEnabled) {
      for (let i = 0; i < 3; i += 1) {
        const t = window.setTimeout(() => playRpsTone('shake'), i * SHAKE_STEP_MS);
        activeTimers.push(t);
      }
    }

    const finishTimer = window.setTimeout(() => {
      playerMove = chosenMove;
      cpuMove = nextCpuMove;
      hasPlayedOnce = true;
      isPlaying = false;
      moveCounts[chosenMove] += 1;

      if (state.mode === 'cpu') {
        const outcome = resolveOutcome(chosenMove, nextCpuMove);
        lastOutcome = outcome;
        if (outcome === 'win') {
          wins += 1;
        } else if (outcome === 'lose') {
          losses += 1;
        } else {
          draws += 1;
        }
        if (state.soundEnabled) {
          playRpsTone(outcome);
        }
        if (resultTextEl) {
          resultTextEl.textContent = outcome === 'win'
            ? i18n.t('rps.win')
            : outcome === 'lose'
              ? i18n.t('rps.lose')
              : i18n.t('rps.draw');
          resultTextEl.classList.remove('is-muted');
        }
        history.unshift({
          cpuMove: nextCpuMove,
          id: nextRoundId,
          mode: 'cpu',
          outcome,
          playerMove: chosenMove,
        });
      } else {
        lastOutcome = null;
        if (state.soundEnabled) {
          playRpsTone('win');
        }
        if (resultTextEl) {
          resultTextEl.textContent = getMoveLabel(chosenMove);
          resultTextEl.classList.remove('is-muted');
        }
        history.unshift({
          id: nextRoundId,
          mode: 'random',
          playerMove: chosenMove,
        });
      }

      nextRoundId += 1;
      if (history.length > MAX_HISTORY_ITEMS) {
        history = history.slice(0, MAX_HISTORY_ITEMS);
      }

      renderArena(false, true);
      setChoicesState(false, chosenMove);
      renderHistory();
    }, SHAKE_TOTAL_MS);

    activeTimers.push(finishTimer);
  };

  choicesEl?.querySelectorAll<HTMLButtonElement>('[data-ref="btn-rps-choice"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const move = btn.getAttribute('data-move') as RpsMove | null;
      if (move) {
        startRound(move);
      }
    });
  });

  btnPlay?.addEventListener('click', () => {
    startRound(pickRandomMove());
  });

  btnReset?.addEventListener('click', () => {
    clearPendingTimers();
    isPlaying = false;
    hasPlayedOnce = false;
    lastOutcome = null;
    playerMove = 'rock';
    cpuMove = 'rock';
    wins = 0;
    draws = 0;
    losses = 0;
    moveCounts = { paper: 0, rock: 0, scissors: 0 };
    history = [];
    nextRoundId = 1;
    setChoicesState(false);
    renderArena(false, false);
    if (resultTextEl) {
      resultTextEl.textContent = state.mode === 'cpu' ? i18n.t('rps.ready_cpu') : i18n.t('rps.ready_random');
      resultTextEl.classList.add('is-muted');
    }
    renderHistory();
    toast.success(i18n.t('rps.reset_done'));
  });

  btnMode?.addEventListener('click', () => {
    if (isPlaying) return;
    state.mode = state.mode === 'cpu' ? 'random' : 'cpu';
    saveRpsState(state);
    if (modeLabelEl) {
      modeLabelEl.textContent = state.mode === 'cpu' ? i18n.t('rps.mode_cpu') : i18n.t('rps.mode_random');
    }
    choicesEl?.classList.toggle('is-hidden', state.mode === 'random');
    hasPlayedOnce = false;
    lastOutcome = null;
    playerMove = 'rock';
    cpuMove = 'rock';
    setChoicesState(false);
    renderArena(false, false);
    if (resultTextEl) {
      resultTextEl.textContent = state.mode === 'cpu' ? i18n.t('rps.ready_cpu') : i18n.t('rps.ready_random');
      resultTextEl.classList.add('is-muted');
    }
    renderHistory();
  });

  btnSound?.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    saveRpsState(state);
    btnSound.classList.toggle('is-active', state.soundEnabled);
    const label = state.soundEnabled ? i18n.t('rps.sound_on') : i18n.t('rps.sound_off');
    btnSound.setAttribute('data-tooltip', label);
    btnSound.setAttribute('aria-label', label);
    if (state.soundEnabled) {
      playRpsTone('shake');
    }
  });

  btnColor?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveRpsState(state);
        applyVisuals();
      });
    });
  });

  btnFont?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveRpsState(state);
        syncFontToolbarLabel(container, 'rps', selection);
        applyVisuals();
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
      } else if (rpsBlock && rpsBlock.requestFullscreen) {
        await rpsBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const summary = hasPlayedOnce && resultTextEl ? resultTextEl.textContent || '' : i18n.t('rps.title');
    try {
      await navigator.clipboard.writeText(`${summary}\n${window.location.href}`);
      toast.success(i18n.t('rps.copied_link'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  renderArena(false, false);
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
  createRockPaperScissorsView
};
