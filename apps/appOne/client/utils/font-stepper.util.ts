import { escapeHtml } from './dom.util.js';
import { i18n } from '../i18n/i18n.service.js';

interface FontStepperOptions {
  defaultPx?: number;
  maxPx?: number;
  minPx?: number;
  onChange?: (px: number) => void;
  stepPx?: number;
}

interface FontStepperController {
  destroy: () => void;
  getPx: () => number;
  refresh: () => void;
  setPx: (px: number) => void;
}

function renderFontStepperMarkup(prefix: string, initialPx: number): string {
  const decLabel = escapeHtml(i18n.t('toolbar.decrease_font'));
  const incLabel = escapeHtml(i18n.t('toolbar.increase_font'));
  return `
    <div class="component-stepper" data-ref="${prefix}-font-stepper">
      <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-${prefix}-font-dec" data-tooltip="${decLabel}" aria-label="${decLabel}">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#chevron_left"></use></svg>
      </button>
      <span class="component-stepper__value" data-ref="${prefix}-font-value">${initialPx}px</span>
      <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-${prefix}-font-inc" data-tooltip="${incLabel}" aria-label="${incLabel}">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#chevron_right"></use></svg>
      </button>
    </div>
  `;
}

function bindFontStepper(
  root: HTMLElement,
  prefix: string,
  targetEl: HTMLElement | null,
  options: FontStepperOptions = {}
): FontStepperController {
  const minPx = options.minPx ?? 24;
  const maxPx = options.maxPx ?? 160;
  const stepPx = options.stepPx ?? 8;
  let preferredPx = Math.max(minPx, Math.min(maxPx, options.defaultPx ?? 84));
  let effectivePx = preferredPx;

  const decBtn = root.querySelector<HTMLButtonElement>(`[data-ref="btn-${prefix}-font-dec"]`);
  const incBtn = root.querySelector<HTMLButtonElement>(`[data-ref="btn-${prefix}-font-inc"]`);
  const valueEl = root.querySelector<HTMLElement>(`[data-ref="${prefix}-font-value"]`);
  const stageEl = targetEl?.closest<HTMLElement>('.component-section--stage') || targetEl?.parentElement || null;

  const computeFittedPx = (): number => {
    if (!targetEl || !stageEl) return preferredPx;
    const availableWidth = stageEl.clientWidth - 48;
    if (availableWidth <= 0) return preferredPx;

    targetEl.style.whiteSpace = 'nowrap';
    targetEl.style.fontSize = `${preferredPx}px`;
    const measuredWidth = targetEl.scrollWidth;

    if (measuredWidth <= availableWidth || measuredWidth <= 0) {
      return preferredPx;
    }

    const ratio = availableWidth / measuredWidth;
    return Math.max(minPx, Math.floor(preferredPx * ratio));
  };

  const apply = (notify = false) => {
    effectivePx = computeFittedPx();
    if (targetEl) {
      targetEl.style.fontSize = `${effectivePx}px`;
    }
    if (valueEl) {
      valueEl.textContent = `${effectivePx}px`;
    }
    if (decBtn) {
      decBtn.disabled = effectivePx <= minPx;
    }
    if (incBtn) {
      incBtn.disabled = preferredPx >= maxPx;
    }
    if (notify) {
      options.onChange?.(preferredPx);
    }
  };

  decBtn?.addEventListener('click', () => {
    const base = Math.min(preferredPx, effectivePx);
    if (base <= minPx) return;
    preferredPx = Math.max(minPx, base - stepPx);
    apply(true);
  });

  incBtn?.addEventListener('click', () => {
    if (preferredPx >= maxPx) return;
    preferredPx = Math.min(maxPx, preferredPx + stepPx);
    apply(true);
  });

  let resizeObserver: ResizeObserver | null = null;
  let rafId: number | null = null;

  const scheduleFit = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
    }
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      apply(false);
    });
  };

  if (typeof ResizeObserver !== 'undefined' && stageEl) {
    resizeObserver = new ResizeObserver(scheduleFit);
    resizeObserver.observe(stageEl);
  }

  window.addEventListener('resize', scheduleFit);
  scheduleFit();

  return {
    destroy: () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      resizeObserver?.disconnect();
      resizeObserver = null;
      window.removeEventListener('resize', scheduleFit);
    },
    getPx: () => preferredPx,
    refresh: () => {
      scheduleFit();
    },
    setPx: (px: number) => {
      preferredPx = Math.max(minPx, Math.min(maxPx, px));
      apply(false);
    },
  };
}

export {
  bindFontStepper,
  renderFontStepperMarkup
};

export type {
  FontStepperController,
  FontStepperOptions
};
