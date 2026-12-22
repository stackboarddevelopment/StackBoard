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

type CoinSide = 'heads' | 'tails';

interface CoinFlipHistoryItem {
  id: number;
  sides: CoinSide[];
}

interface StoredCoinFlipState {
  color: DisplayColorSelection;
  count: number;
  font: DisplayFontSelection;
  fontSizePx?: number;
  soundEnabled: boolean;
}

interface CoinRuntime {
  angleY: number;
  side: CoinSide;
}

const STORAGE_KEY = 'boardstack_app_one_coin_flip_state';
const QUICK_COUNTS = [1, 2, 3, 4, 5];
const MAX_HISTORY_ITEMS = 30;
const FLIP_DURATION_MS = 1050;
const STAGGER_MS = 70;

const HEADS_SVG_MARKUP = `
  <svg class="component-coin-svg" viewBox="0 0 120 120" fill="none" aria-hidden="true">
    <circle cx="60" cy="60" r="54" stroke="currentColor" stroke-width="3"/>
    <circle cx="60" cy="60" r="45" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.35" stroke-dasharray="3 4"/>
    <path d="M60 28 L68 50 L90 58 L68 66 L60 88 L52 66 L30 58 L52 50 Z" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="60" cy="58" r="4.5" fill="currentColor"/>
  </svg>
`;

const TAILS_SVG_MARKUP = `
  <svg class="component-coin-svg" viewBox="0 0 120 120" fill="none" aria-hidden="true">
    <circle cx="60" cy="60" r="54" stroke="currentColor" stroke-width="3"/>
    <circle cx="60" cy="60" r="45" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.35" stroke-dasharray="3 4"/>
    <path d="M40 40 L80 80 M80 40 L40 80" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
    <rect x="52" y="52" width="16" height="16" rx="3" transform="rotate(45 60 60)" stroke="currentColor" stroke-width="2.2" fill="currentColor"/>
  </svg>
`;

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

function playCoinTone(type: 'launch' | 'land'): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  if (type === 'launch') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480, now);
    osc.frequency.exponentialRampToValueAtTime(2420, now + 0.08);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  } else {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.06);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }
}

function loadCoinFlipState(): StoredCoinFlipState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        color: { ...DEFAULT_DISPLAY_COLOR },
        count: 1,
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 36,
        soundEnabled: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredCoinFlipState>;
    const count = typeof parsed.count === 'number' && parsed.count >= 1
      ? Math.min(5, Math.floor(parsed.count))
      : 1;
    return {
      color: normalizeDisplayColor(parsed.color),
      count,
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 36,
      soundEnabled: parsed.soundEnabled !== false,
    };
  } catch {
    return {
      color: { ...DEFAULT_DISPLAY_COLOR },
      count: 1,
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 36,
      soundEnabled: true,
    };
  }
}

function saveCoinFlipState(state: StoredCoinFlipState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('coin_flip', state);
}

function getCoinStrokeColor(color: DisplayColorSelection): string {
  if (color.mode === 'solid' && color.value) {
    return color.value;
  }
  if (color.mode === 'gradient' && color.value) {
    const match = color.value.match(/#[0-9a-fA-F]{3,8}/);
    if (match) return match[0];
  }
  return 'var(--text-primary, #111827)';
}

async function createCoinFlipView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const state = loadCoinFlipState();
  const initialFontPx = state.fontSizePx ?? 36;
  let coins: CoinRuntime[] = Array.from({ length: state.count }, () => ({ angleY: 0, side: 'heads' }));
  let history: CoinFlipHistoryItem[] = [];
  let nextFlipId = 1;
  let totalHeads = 0;
  let totalTails = 0;
  let isFlipping = false;
  let hasFlippedOnce = false;
  let activeTimers: number[] = [];

  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'coin-flip-layout');

  const soundTooltip = state.soundEnabled ? i18n.t('coin_flip.sound_on') : i18n.t('coin_flip.sound_off');

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="coin-flip-block">
      <div class="component-block__header" data-ref="coin-flip-header">
        <div class="component-block__title-wrap" data-ref="coin-flip-title-wrap">
          <h1 class="component-title" data-ref="coin-flip-title">${i18n.t('coin_flip.title')}</h1>
        </div>
      </div>

      <div class="component-block__body" data-ref="coin-flip-body">
        <div class="component-toolbar-wrap" data-ref="coin-flip-toolbar-wrap">
          <div class="component-toolbar" data-ref="coin-flip-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cf-flip" data-tooltip="${i18n.t('coin_flip.flip')}" aria-label="${i18n.t('coin_flip.flip')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#play_arrow"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cf-reset" data-tooltip="${i18n.t('coin_flip.reset')}" aria-label="${i18n.t('coin_flip.reset')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#refresh"></use></svg>
            </button>
            <button type="button" class="component-toolbar-select" data-ref="btn-cf-count" data-tooltip="${i18n.t('coin_flip.count_tooltip')}" aria-label="${i18n.t('coin_flip.count_tooltip')}">
              <span class="component-toolbar-select__text" data-ref="cf-count-label">${state.count}×</span>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only${state.soundEnabled ? ' is-active' : ''}" data-ref="btn-cf-sound" data-tooltip="${soundTooltip}" aria-label="${soundTooltip}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#volume_up"></use></svg>
            </button>
            <div class="component-toolbar__divider" aria-hidden="true"></div>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cf-color" data-tooltip="${i18n.t('clock.color_button')}" aria-label="${i18n.t('clock.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('cf', state.font)}
            ${renderFontStepperMarkup('cf', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cf-fullscreen" data-tooltip="${i18n.t('clock.fullscreen')}" aria-label="${i18n.t('clock.fullscreen')}">
              <svg class="component-icon" data-ref="icon-cf-fullscreen" aria-hidden="true"><use href="/icons.svg?v=4#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cf-share" data-tooltip="${i18n.t('clock.share')}" aria-label="${i18n.t('clock.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="cf-stage-section">
          <div class="component-coin-grid" data-ref="cf-coins-grid"></div>
          <div class="component-coin-result is-muted" data-ref="cf-result-text">${i18n.t('coin_flip.ready')}</div>
        </div>

        <div class="component-section" data-ref="cf-history-section">
          <div class="component-badge-group--wrap" data-ref="cf-history-list"></div>
        </div>
      </div>
    </div>
  `;

  const cfBlock = container.querySelector<HTMLElement>('[data-ref="coin-flip-block"]');
  const coinsGridEl = container.querySelector<HTMLElement>('[data-ref="cf-coins-grid"]');
  const resultTextEl = container.querySelector<HTMLElement>('[data-ref="cf-result-text"]');
  const historyListEl = container.querySelector<HTMLElement>('[data-ref="cf-history-list"]');

  const btnFlip = container.querySelector<HTMLButtonElement>('[data-ref="btn-cf-flip"]');
  const btnReset = container.querySelector<HTMLButtonElement>('[data-ref="btn-cf-reset"]');
  const btnCount = container.querySelector<HTMLButtonElement>('[data-ref="btn-cf-count"]');
  const countLabelEl = container.querySelector<HTMLElement>('[data-ref="cf-count-label"]');
  const btnSound = container.querySelector<HTMLButtonElement>('[data-ref="btn-cf-sound"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-cf-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-cf-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-cf-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-cf-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-cf-share"]');

  const clearPendingTimers = () => {
    for (const id of activeTimers) {
      window.clearTimeout(id);
    }
    activeTimers = [];
  };

  const applyCoinVisuals = () => {
    const px = fontStepper.getPx();
    const coinPx = Math.max(88, Math.min(200, Math.round(px * 3.4)));
    if (coinsGridEl) {
      coinsGridEl.style.setProperty('--coin-size', `${state.count > 2 ? Math.min(coinPx, 132) : coinPx}px`);
      const strokeColor = getCoinStrokeColor(state.color);
      coinsGridEl.querySelectorAll<HTMLElement>('[data-ref="cf-coin-front"], [data-ref="cf-coin-back"]').forEach((faceEl) => {
        faceEl.style.color = strokeColor;
      });
    }
    if (resultTextEl) {
      resultTextEl.style.fontSize = `${px}px`;
      applyDisplayColor(resultTextEl, state.color);
      applyDisplayFont(resultTextEl, state.font);
    }
  };

  const fontStepper = bindFontStepper(container, 'cf', resultTextEl, {
    defaultPx: initialFontPx,
    maxPx: 64,
    minPx: 18,
    onChange: (px) => {
      state.fontSizePx = px;
      saveCoinFlipState(state);
      applyCoinVisuals();
    },
    stepPx: 2,
  });

  const renderCoinsDom = () => {
    if (!coinsGridEl) return;
    const strokeColor = getCoinStrokeColor(state.color);
    coinsGridEl.innerHTML = coins
      .map((coin, index) => `
        <div class="component-coin-slot" data-ref="cf-coin-slot" data-coin-index="${index}">
          <div class="component-coin-stage" data-ref="cf-coin-stage" role="button" tabindex="0" aria-label="${i18n.t('coin_flip.flip')}">
            <div class="component-coin-lift" data-ref="cf-coin-lift">
              <div class="component-coin-flipper" data-ref="cf-coin-flipper" style="transform: rotateY(${coin.angleY}deg);">
                <div class="component-coin-face component-coin-face--front" data-ref="cf-coin-front" style="color: ${strokeColor};">
                  ${HEADS_SVG_MARKUP}
                </div>
                <div class="component-coin-face component-coin-face--back" data-ref="cf-coin-back" style="color: ${strokeColor};">
                  ${TAILS_SVG_MARKUP}
                </div>
              </div>
            </div>
          </div>
          <div class="component-coin-shadow" data-ref="cf-coin-shadow" aria-hidden="true"></div>
        </div>
      `)
      .join('');

    coinsGridEl.querySelectorAll<HTMLElement>('[data-ref="cf-coin-stage"]').forEach((stageEl) => {
      stageEl.addEventListener('click', () => {
        triggerFlip();
      });
      stageEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerFlip();
        }
      });
    });

    applyCoinVisuals();
  };

  const renderHistory = () => {
    if (!historyListEl) return;
    const total = totalHeads + totalTails;
    if (total === 0) {
      historyListEl.innerHTML = `<span class="component-card__meta" data-ref="cf-history-empty">${i18n.t('coin_flip.empty_history')}</span>`;
      return;
    }

    const headsPct = Math.round((totalHeads / total) * 100);
    const tailsPct = 100 - headsPct;

    const statsMarkup = `
      <span class="component-badge component-badge--sm${totalHeads >= totalTails ? ' is-active' : ''}" data-ref="cf-stat-heads">${i18n.t('coin_flip.stats_heads', { count: totalHeads, pct: headsPct })}</span>
      <span class="component-badge component-badge--sm${totalTails > totalHeads ? ' is-active' : ''}" data-ref="cf-stat-tails">${i18n.t('coin_flip.stats_tails', { count: totalTails, pct: tailsPct })}</span>
      <span class="component-badge component-badge--sm" data-ref="cf-stat-total">${i18n.t('coin_flip.stats_total', { count: total })}</span>
    `;

    const itemsMarkup = history
      .map((entry) => {
        const label = entry.sides.length === 1
          ? (entry.sides[0] === 'heads' ? i18n.t('coin_flip.heads') : i18n.t('coin_flip.tails'))
          : entry.sides.map((s) => (s === 'heads' ? i18n.t('coin_flip.heads')[0] : i18n.t('coin_flip.tails')[0])).join(' · ');
        return `<span class="component-badge component-badge--sm" data-ref="cf-history-badge">#${entry.id} · ${label}</span>`;
      })
      .join('');

    historyListEl.innerHTML = statsMarkup + itemsMarkup;
  };

  const formatResultLabel = (sides: CoinSide[]): string => {
    if (sides.length === 1) {
      return sides[0] === 'heads' ? i18n.t('coin_flip.heads') : i18n.t('coin_flip.tails');
    }
    const h = sides.filter((s) => s === 'heads').length;
    const t = sides.length - h;
    return i18n.t('coin_flip.multi_result', { heads: h, tails: t });
  };

  const triggerFlip = () => {
    if (isFlipping || !coinsGridEl) return;
    isFlipping = true;
    clearPendingTimers();

    if (resultTextEl) {
      resultTextEl.textContent = i18n.t('coin_flip.flipping');
      resultTextEl.classList.add('is-muted');
    }

    const nextSides: CoinSide[] = [];
    const slotEls = Array.from(coinsGridEl.querySelectorAll<HTMLElement>('[data-ref="cf-coin-slot"]'));

    slotEls.forEach((slotEl, idx) => {
      const side: CoinSide = Math.random() < 0.5 ? 'heads' : 'tails';
      nextSides.push(side);

      const coin = coins[idx];
      const baseSpins = 4 * 360;
      const currentMod = ((coin.angleY % 360) + 360) % 360;
      const targetMod = side === 'heads' ? 0 : 180;
      const deltaMod = (targetMod - currentMod + 360) % 360;
      const nextAngle = coin.angleY + baseSpins + deltaMod;
      coin.angleY = nextAngle;
      coin.side = side;

      const flipperEl = slotEl.querySelector<HTMLElement>('[data-ref="cf-coin-flipper"]');

      const startTimer = window.setTimeout(() => {
        if (state.soundEnabled && idx === 0) {
          playCoinTone('launch');
        }
        slotEl.classList.remove('is-flipping');
        void slotEl.offsetWidth;
        slotEl.classList.add('is-flipping');
        if (flipperEl) {
          flipperEl.style.transform = `rotateY(${nextAngle}deg)`;
        }
      }, idx * STAGGER_MS);

      activeTimers.push(startTimer);
    });

    const totalDelay = (slotEls.length - 1) * STAGGER_MS + FLIP_DURATION_MS;
    const finishTimer = window.setTimeout(() => {
      slotEls.forEach((slotEl) => slotEl.classList.remove('is-flipping'));
      if (state.soundEnabled) {
        playCoinTone('land');
      }
      hasFlippedOnce = true;
      isFlipping = false;

      nextSides.forEach((s) => {
        if (s === 'heads') {
          totalHeads += 1;
        } else {
          totalTails += 1;
        }
      });

      history.unshift({ id: nextFlipId, sides: nextSides });
      nextFlipId += 1;
      if (history.length > MAX_HISTORY_ITEMS) {
        history = history.slice(0, MAX_HISTORY_ITEMS);
      }

      if (resultTextEl) {
        resultTextEl.textContent = formatResultLabel(nextSides);
        resultTextEl.classList.remove('is-muted');
      }
      renderHistory();
    }, totalDelay);

    activeTimers.push(finishTimer);
  };

  btnFlip?.addEventListener('click', triggerFlip);

  btnReset?.addEventListener('click', () => {
    clearPendingTimers();
    isFlipping = false;
    hasFlippedOnce = false;
    history = [];
    nextFlipId = 1;
    totalHeads = 0;
    totalTails = 0;
    coins = Array.from({ length: state.count }, () => ({ angleY: 0, side: 'heads' }));
    renderCoinsDom();
    if (resultTextEl) {
      resultTextEl.textContent = i18n.t('coin_flip.ready');
      resultTextEl.classList.add('is-muted');
    }
    renderHistory();
    toast.success(i18n.t('coin_flip.reset_done'));
  });

  btnCount?.addEventListener('click', () => {
    if (isFlipping) return;
    const idx = QUICK_COUNTS.indexOf(state.count);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % QUICK_COUNTS.length;
    state.count = QUICK_COUNTS[nextIdx];
    saveCoinFlipState(state);
    if (countLabelEl) {
      countLabelEl.textContent = `${state.count}×`;
    }
    coins = Array.from({ length: state.count }, () => ({ angleY: 0, side: 'heads' }));
    renderCoinsDom();
    if (resultTextEl && !hasFlippedOnce) {
      resultTextEl.textContent = i18n.t('coin_flip.ready');
      resultTextEl.classList.add('is-muted');
    }
  });

  btnSound?.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    saveCoinFlipState(state);
    btnSound.classList.toggle('is-active', state.soundEnabled);
    const label = state.soundEnabled ? i18n.t('coin_flip.sound_on') : i18n.t('coin_flip.sound_off');
    btnSound.setAttribute('data-tooltip', label);
    btnSound.setAttribute('aria-label', label);
    if (state.soundEnabled) {
      playCoinTone('launch');
    }
  });

  btnColor?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveCoinFlipState(state);
        applyCoinVisuals();
      });
    });
  });

  btnFont?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveCoinFlipState(state);
        syncFontToolbarLabel(container, 'cf', selection);
        applyCoinVisuals();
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
      } else if (cfBlock && cfBlock.requestFullscreen) {
        await cfBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const summary = hasFlippedOnce && resultTextEl ? resultTextEl.textContent || '' : i18n.t('coin_flip.title');
    try {
      await navigator.clipboard.writeText(`${summary}\n${window.location.href}`);
      toast.success(i18n.t('coin_flip.copied_link'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  renderCoinsDom();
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
  createCoinFlipView
};
