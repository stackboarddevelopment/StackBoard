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

type StopwatchPrecision = 1 | 2 | 3;

interface StopwatchLap {
  index: number;
  splitMs: number;
  totalMs: number;
}

interface StoredStopwatchState {
  color: DisplayColorSelection;
  font: DisplayFontSelection;
  fontSizePx?: number;
  precision: StopwatchPrecision;
}

const STORAGE_KEY = 'boardstack_app_one_stopwatch_state';

function padTwo(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, '0');
}

function formatStopwatchMs(ms: number, precision: StopwatchPrecision): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const hours = Math.floor(safeMs / 3600000);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);
  const remainderMs = safeMs % 1000;
  let frac = '';
  if (precision === 1) {
    frac = String(Math.floor(remainderMs / 100));
  } else if (precision === 2) {
    frac = String(Math.floor(remainderMs / 10)).padStart(2, '0');
  } else {
    frac = String(remainderMs).padStart(3, '0');
  }
  return `${padTwo(hours)}:${padTwo(minutes)}:${padTwo(seconds)}.${frac}`;
}

function getPrecisionLabel(precision: StopwatchPrecision): string {
  return `.${'0'.repeat(precision)}`;
}

function loadStopwatchState(): StoredStopwatchState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        color: { ...DEFAULT_DISPLAY_COLOR },
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 84,
        precision: 2,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredStopwatchState>;
    const precision: StopwatchPrecision = parsed.precision === 1 || parsed.precision === 3 ? parsed.precision : 2;
    return {
      color: normalizeDisplayColor(parsed.color),
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 84,
      precision,
    };
  } catch {
    return {
      color: { ...DEFAULT_DISPLAY_COLOR },
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 84,
      precision: 2,
    };
  }
}

function saveStopwatchState(state: StoredStopwatchState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('stopwatch', state);
}

async function createStopwatchView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'stopwatch-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  const state = loadStopwatchState();
  const initialFontPx = typeof state.fontSizePx === 'number' ? state.fontSizePx : 84;
  let isRunning = false;
  let accumulatedMs = 0;
  let startedAtMs = 0;
  let lastLapTotalMs = 0;
  let laps: StopwatchLap[] = [];
  let rafId: number | null = null;

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="stopwatch-block">
      <div class="component-block__header" data-ref="stopwatch-header">
        <div class="component-title-badge" data-ref="stopwatch-title-badge">
          <h1 class="component-title-badge__text" data-ref="stopwatch-title">${i18n.t('stopwatch.title')}</h1>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="stopwatch-scrollable">
        <div class="component-toolbar-wrap" data-ref="stopwatch-toolbar-wrap">
          <div class="component-toolbar" data-ref="stopwatch-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-stopwatch-start" data-tooltip="${i18n.t('stopwatch.start')}" aria-label="${i18n.t('stopwatch.start')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#play_arrow"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-stopwatch-pause" data-tooltip="${i18n.t('stopwatch.pause')}" aria-label="${i18n.t('stopwatch.pause')}" disabled>
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#pause"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-stopwatch-lap" data-tooltip="${i18n.t('stopwatch.lap')}" aria-label="${i18n.t('stopwatch.lap')}" disabled>
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#flag"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-stopwatch-cancel" data-tooltip="${i18n.t('stopwatch.cancel')}" aria-label="${i18n.t('stopwatch.cancel')}" disabled>
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#stop"></use></svg>
            </button>
            <div class="component-toolbar__divider" aria-hidden="true"></div>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-stopwatch-color" data-tooltip="${i18n.t('stopwatch.color_button')}" aria-label="${i18n.t('stopwatch.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#palette"></use></svg>
            </button>
            <button type="button" class="component-toolbar-select" data-ref="btn-stopwatch-precision" data-tooltip="${i18n.t('stopwatch.precision')}" aria-label="${i18n.t('stopwatch.precision')}">
              <span class="component-toolbar-select__text" data-ref="stopwatch-precision-label">${getPrecisionLabel(state.precision)}</span>
            </button>
            ${renderFontToolbarButtonMarkup('stopwatch', state.font)}
            ${renderFontStepperMarkup('stopwatch', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-stopwatch-fullscreen" data-tooltip="${i18n.t('stopwatch.fullscreen')}" aria-label="${i18n.t('stopwatch.fullscreen')}">
              <svg class="component-icon" data-ref="icon-stopwatch-fullscreen" aria-hidden="true"><use href="/icons.svg?v=4#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-stopwatch-share" data-tooltip="${i18n.t('stopwatch.share')}" aria-label="${i18n.t('stopwatch.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="stopwatch-stage-section">
          <div class="component-display" data-ref="stopwatch-main-display">
            <p class="component-display__value" data-ref="stopwatch-main-time">00:00:00.00</p>
          </div>
        </div>

        <div class="component-section component-section--flush" data-ref="stopwatch-laps-section">
          <div class="component-table-wrapper component-table-wrapper--flush" data-ref="stopwatch-laps-table-wrapper">
            <table class="component-table component-table--flush" data-ref="stopwatch-laps-table">
              <thead class="component-table__head" data-ref="stopwatch-laps-thead">
                <tr>
                  <th class="component-table__cell--pl20" data-ref="th-lap-index">${i18n.t('stopwatch.col_lap')}</th>
                  <th data-ref="th-lap-split">${i18n.t('stopwatch.col_split')}</th>
                  <th class="component-table__cell--pr20" data-ref="th-lap-total">${i18n.t('stopwatch.col_total')}</th>
                </tr>
              </thead>
              <tbody class="component-table__body" data-ref="stopwatch-laps-tbody"></tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  const stopwatchBlock = container.querySelector<HTMLElement>('[data-ref="stopwatch-block"]');
  const mainTimeEl = container.querySelector<HTMLElement>('[data-ref="stopwatch-main-time"]');
  const lapsTbodyEl = container.querySelector<HTMLElement>('[data-ref="stopwatch-laps-tbody"]');

  const btnStart = container.querySelector<HTMLButtonElement>('[data-ref="btn-stopwatch-start"]');
  const btnPause = container.querySelector<HTMLButtonElement>('[data-ref="btn-stopwatch-pause"]');
  const btnLap = container.querySelector<HTMLButtonElement>('[data-ref="btn-stopwatch-lap"]');
  const btnCancel = container.querySelector<HTMLButtonElement>('[data-ref="btn-stopwatch-cancel"]');

  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-stopwatch-color"]');
  const btnPrecision = container.querySelector<HTMLButtonElement>('[data-ref="btn-stopwatch-precision"]');
  const precisionLabelEl = container.querySelector<HTMLElement>('[data-ref="stopwatch-precision-label"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-stopwatch-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-stopwatch-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-stopwatch-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-stopwatch-share"]');

  const fontStepper = bindFontStepper(container, 'stopwatch', mainTimeEl, {
    defaultPx: initialFontPx,
    onChange: (px) => {
      state.fontSizePx = px;
      saveStopwatchState(state);
    },
  });

  const getElapsedMs = (): number => {
    if (!isRunning) return accumulatedMs;
    return accumulatedMs + (performance.now() - startedAtMs);
  };

  const stopFrameLoop = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const syncControls = () => {
    const hasElapsed = getElapsedMs() > 0 || laps.length > 0;
    if (btnStart) btnStart.disabled = isRunning;
    if (btnPause) btnPause.disabled = !isRunning;
    if (btnLap) btnLap.disabled = !isRunning;
    if (btnCancel) btnCancel.disabled = !hasElapsed;
  };

  const renderLaps = () => {
    if (!lapsTbodyEl) return;
    if (laps.length === 0) {
      lapsTbodyEl.innerHTML = `
        <tr data-ref="stopwatch-laps-empty-row">
          <td colspan="3" class="component-table__cell--pl20 component-table__cell--pr20" data-ref="stopwatch-laps-empty">
            <span class="component-subtitle">${i18n.t('stopwatch.empty_laps')}</span>
          </td>
        </tr>
      `;
      return;
    }

    lapsTbodyEl.innerHTML = [...laps].reverse().map((lap) => {
      return `
        <tr data-ref="stopwatch-lap-row-${lap.index}">
          <td class="component-table__cell--pl20" data-ref="lap-index-${lap.index}">#${lap.index}</td>
          <td data-ref="lap-split-${lap.index}">${formatStopwatchMs(lap.splitMs, state.precision)}</td>
          <td class="component-table__cell--pr20" data-ref="lap-total-${lap.index}">${formatStopwatchMs(lap.totalMs, state.precision)}</td>
        </tr>
      `;
    }).join('');
  };

  const updateDisplay = () => {
    if (mainTimeEl) {
      mainTimeEl.textContent = formatStopwatchMs(getElapsedMs(), state.precision);
    }
  };

  const frameLoop = () => {
    updateDisplay();
    if (isRunning) {
      rafId = window.requestAnimationFrame(frameLoop);
    } else {
      rafId = null;
    }
  };

  const handleStart = () => {
    if (isRunning) return;
    isRunning = true;
    startedAtMs = performance.now();
    syncControls();
    rafId = window.requestAnimationFrame(frameLoop);
  };

  const handlePause = () => {
    if (!isRunning) return;
    accumulatedMs = getElapsedMs();
    isRunning = false;
    stopFrameLoop();
    updateDisplay();
    syncControls();
  };

  const handleCancel = () => {
    isRunning = false;
    accumulatedMs = 0;
    startedAtMs = 0;
    lastLapTotalMs = 0;
    laps = [];
    stopFrameLoop();
    updateDisplay();
    renderLaps();
    syncControls();
  };

  const handleLap = () => {
    if (!isRunning) return;
    const totalMs = getElapsedMs();
    const splitMs = Math.max(0, totalMs - lastLapTotalMs);
    lastLapTotalMs = totalMs;
    laps.push({
      index: laps.length + 1,
      splitMs,
      totalMs,
    });
    renderLaps();
    syncControls();
  };

  btnStart?.addEventListener('click', handleStart);
  btnPause?.addEventListener('click', handlePause);
  btnLap?.addEventListener('click', handleLap);
  btnCancel?.addEventListener('click', handleCancel);

  btnPrecision?.addEventListener('click', () => {
    state.precision = state.precision === 3 ? 1 : ((state.precision + 1) as StopwatchPrecision);
    saveStopwatchState(state);
    if (precisionLabelEl) {
      precisionLabelEl.textContent = getPrecisionLabel(state.precision);
    }
    updateDisplay();
    renderLaps();
    fontStepper.refresh();
  });

  btnColor?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveStopwatchState(state);
        applyDisplayColor(mainTimeEl, state.color);
      });
    });
  });

  btnFont?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveStopwatchState(state);
        syncFontToolbarLabel(container, 'stopwatch', selection);
        applyDisplayFont(mainTimeEl, state.font);
        fontStepper.refresh();
      });
    });
  });

  const syncFullscreenIcon = () => {
    const isFs = Boolean(document.fullscreenElement);
    const useEl = iconFullscreen?.querySelector('use');
    if (useEl) {
      useEl.setAttribute('href', isFs ? '/icons.svg?v=3#fullscreen_exit' : '/icons.svg?v=3#fullscreen');
    }
    if (btnFullscreen) {
      const label = isFs ? i18n.t('stopwatch.exit_fullscreen') : i18n.t('stopwatch.fullscreen');
      btnFullscreen.setAttribute('data-tooltip', label);
      btnFullscreen.setAttribute('aria-label', label);
    }
  };

  btnFullscreen?.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (stopwatchBlock && stopwatchBlock.requestFullscreen) {
        await stopwatchBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const timeText = formatStopwatchMs(getElapsedMs(), state.precision);
    const shareText = `${i18n.t('stopwatch.title')}: ${timeText} - ${window.location.href}`;
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success(i18n.t('stopwatch.shared_toast'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  applyDisplayColor(mainTimeEl, state.color);
  applyDisplayFont(mainTimeEl, state.font);
  updateDisplay();
  renderLaps();
  syncControls();

  registerViewCleanup(container, () => {
    stopFrameLoop();
    fontStepper.destroy();
    layoutNav.clearCustomDrawer(false);
    document.removeEventListener('fullscreenchange', syncFullscreenIcon);
  });

  return container;
}

export {
  createStopwatchView
};
