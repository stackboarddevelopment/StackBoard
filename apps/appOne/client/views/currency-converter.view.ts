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
import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { layoutNav } from '../components/layout-nav.component.js';
import { syncToolStateToCloud } from '../services/tool-sync.service.js';
import { toast } from '../services/toast.service.js';

interface CurrencyRatesResponse {
  base?: string;
  currencies?: Record<string, string>;
  date?: string;
  error?: string;
  ok?: boolean;
  rates?: Record<string, number>;
}

interface StoredCurrencyState {
  amount: string;
  color: DisplayColorSelection;
  font: DisplayFontSelection;
  fontSizePx?: number;
  fromCurrency: string;
  toCurrency: string;
}

const STORAGE_KEY = 'boardstack_app_one_currency_converter_state';

const QUICK_PAIRS: Array<[string, string]> = [
  ['USD', 'MXN'],
  ['EUR', 'USD'],
  ['EUR', 'MXN'],
  ['USD', 'EUR'],
  ['GBP', 'USD'],
  ['USD', 'JPY'],
];

const POPULAR_CURRENCIES = [
  'USD',
  'EUR',
  'MXN',
  'GBP',
  'JPY',
  'CAD',
  'CHF',
  'AUD',
  'BRL',
  'CNY',
  'KRW',
  'INR',
];

function loadCurrencyState(): StoredCurrencyState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        amount: '100',
        color: { ...DEFAULT_DISPLAY_COLOR },
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 52,
        fromCurrency: 'USD',
        toCurrency: 'MXN',
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredCurrencyState>;
    return {
      amount: typeof parsed.amount === 'string' ? parsed.amount : '100',
      color: normalizeDisplayColor(parsed.color),
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 52,
      fromCurrency: typeof parsed.fromCurrency === 'string' && parsed.fromCurrency.length === 3 ? parsed.fromCurrency : 'USD',
      toCurrency: typeof parsed.toCurrency === 'string' && parsed.toCurrency.length === 3 ? parsed.toCurrency : 'MXN',
    };
  } catch {
    return {
      amount: '100',
      color: { ...DEFAULT_DISPLAY_COLOR },
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 52,
      fromCurrency: 'USD',
      toCurrency: 'MXN',
    };
  }
}

function saveCurrencyState(state: StoredCurrencyState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('currency_converter', state);
}

function convertCurrency(
  amount: number,
  fromCode: string,
  toCode: string,
  rates: Record<string, number>
): number {
  if (!Number.isFinite(amount)) return 0;
  if (fromCode === toCode) return amount;
  const fromRate = rates[fromCode];
  const toRate = rates[toCode];
  if (!fromRate || !toRate) return 0;
  return (amount / fromRate) * toRate;
}

function formatMoneyValue(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  try {
    return new Intl.NumberFormat(i18n.getLanguage(), {
      maximumFractionDigits: decimals,
      minimumFractionDigits: decimals,
    }).format(value);
  } catch {
    return value.toFixed(decimals);
  }
}

function formatPlainInput(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Number(value.toFixed(4)));
}

function formatUnitRate(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value >= 100) return value.toFixed(2);
  if (value >= 1) return value.toFixed(4);
  return value.toFixed(6);
}

async function createCurrencyConverterView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const state = loadCurrencyState();
  const initialFontPx = state.fontSizePx ?? 52;

  let currencies: Record<string, string> = {};
  let rates: Record<string, number> = {};
  let ratesDate = '';
  let isLoaded = false;

  let fromDropdown: SelectDropdownInstance | null = null;
  let toDropdown: SelectDropdownInstance | null = null;

  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'currency-converter-layout');

  const initialOptions: SelectDropdownOption[] = [
    { label: state.fromCurrency, value: state.fromCurrency },
    { label: state.toCurrency, value: state.toCurrency },
  ];

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="currency-converter-block">
      <div class="component-block__header" data-ref="currency-converter-header">
        <div class="component-block__title-wrap" data-ref="currency-converter-title-wrap">
          <h1 class="component-title" data-ref="currency-converter-title">${i18n.t('currency_converter.title')}</h1>
        </div>
      </div>

      <div class="component-block__body" data-ref="currency-converter-body">
        <div class="component-toolbar-wrap" data-ref="currency-converter-toolbar-wrap">
          <div class="component-toolbar" data-ref="currency-converter-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cc-swap-top" data-tooltip="${i18n.t('currency_converter.swap')}" aria-label="${i18n.t('currency_converter.swap')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=6#swap_horiz"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cc-copy" data-tooltip="${i18n.t('currency_converter.copy_result')}" aria-label="${i18n.t('currency_converter.copy_result')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=6#content_copy"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cc-refresh" data-tooltip="${i18n.t('currency_converter.refresh')}" aria-label="${i18n.t('currency_converter.refresh')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=6#refresh"></use></svg>
            </button>
            <div class="component-toolbar__divider" aria-hidden="true"></div>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cc-color" data-tooltip="${i18n.t('clock.color_button')}" aria-label="${i18n.t('clock.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=6#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('cc', state.font)}
            ${renderFontStepperMarkup('cc', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cc-fullscreen" data-tooltip="${i18n.t('clock.fullscreen')}" aria-label="${i18n.t('clock.fullscreen')}">
              <svg class="component-icon" data-ref="icon-cc-fullscreen" aria-hidden="true"><use href="/icons.svg?v=6#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-cc-share" data-tooltip="${i18n.t('clock.share')}" aria-label="${i18n.t('clock.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=6#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="cc-stage-section">
          <div class="component-converter-categories" data-ref="cc-quick-pairs">
            ${QUICK_PAIRS.map(([fromCode, toCode]) => `
              <button type="button" class="component-badge component-badge--sm${state.fromCurrency === fromCode && state.toCurrency === toCode ? ' is-active' : ''}" data-ref="btn-cc-pair" data-from="${fromCode}" data-to="${toCode}">${fromCode} → ${toCode}</button>
            `).join('')}
          </div>

          <div class="component-converter-hero" data-ref="cc-hero">
            <div class="component-converter-hero__value" data-ref="cc-hero-value">${i18n.t('currency_converter.loading')}</div>
            <div class="component-converter-hero__formula" data-ref="cc-hero-formula"></div>
          </div>

          <div class="component-converter-row" data-ref="cc-controls-row">
            <div class="component-converter-col" data-ref="cc-col-from">
              <label class="component-form-label" for="field-cc-from">${i18n.t('currency_converter.from_label')}</label>
              <input id="field-cc-from" class="field__input--simple" data-ref="input-cc-from" type="number" step="any" placeholder="${escapeHtml(i18n.t('currency_converter.amount_placeholder'))}" value="${escapeHtml(state.amount)}" />
              ${renderSelectDropdownMarkup({
                ariaLabel: i18n.t('currency_converter.from_label'),
                options: initialOptions,
                ref: 'dropdown-cc-from',
                searchable: true,
                value: state.fromCurrency,
              })}
            </div>

            <div class="component-converter-swap" data-ref="cc-swap-wrap">
              <button type="button" class="component-button component-button--h34 component-button--icon-only" data-ref="btn-cc-swap" data-tooltip="${i18n.t('currency_converter.swap')}" aria-label="${i18n.t('currency_converter.swap')}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=6#swap_horiz"></use></svg>
              </button>
            </div>

            <div class="component-converter-col" data-ref="cc-col-to">
              <label class="component-form-label" for="field-cc-to">${i18n.t('currency_converter.to_label')}</label>
              <input id="field-cc-to" class="field__input--simple" data-ref="input-cc-to" type="number" step="any" placeholder="${escapeHtml(i18n.t('currency_converter.amount_placeholder'))}" />
              ${renderSelectDropdownMarkup({
                ariaLabel: i18n.t('currency_converter.to_label'),
                options: initialOptions,
                ref: 'dropdown-cc-to',
                searchable: true,
                value: state.toCurrency,
              })}
            </div>
          </div>
        </div>

        <div class="component-section" data-ref="cc-equivalents-section">
          <div class="component-grid component-grid--world" data-ref="cc-equivalents-grid"></div>
        </div>
      </div>
    </div>
  `;

  const ccBlock = container.querySelector<HTMLElement>('[data-ref="currency-converter-block"]');
  const quickPairsEl = container.querySelector<HTMLElement>('[data-ref="cc-quick-pairs"]');
  const heroValueEl = container.querySelector<HTMLElement>('[data-ref="cc-hero-value"]');
  const heroFormulaEl = container.querySelector<HTMLElement>('[data-ref="cc-hero-formula"]');
  const inputFromEl = container.querySelector<HTMLInputElement>('[data-ref="input-cc-from"]');
  const inputToEl = container.querySelector<HTMLInputElement>('[data-ref="input-cc-to"]');
  const equivalentsGridEl = container.querySelector<HTMLElement>('[data-ref="cc-equivalents-grid"]');

  const btnSwapTop = container.querySelector<HTMLButtonElement>('[data-ref="btn-cc-swap-top"]');
  const btnSwap = container.querySelector<HTMLButtonElement>('[data-ref="btn-cc-swap"]');
  const btnCopy = container.querySelector<HTMLButtonElement>('[data-ref="btn-cc-copy"]');
  const btnRefresh = container.querySelector<HTMLButtonElement>('[data-ref="btn-cc-refresh"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-cc-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-cc-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-cc-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-cc-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-cc-share"]');

  const applyTypography = () => {
    const px = fontStepper.getPx();
    if (heroValueEl) {
      heroValueEl.style.fontSize = `${px}px`;
      applyDisplayColor(heroValueEl, state.color);
      applyDisplayFont(heroValueEl, state.font);
    }
  };

  const fontStepper = bindFontStepper(container, 'cc', heroValueEl, {
    defaultPx: initialFontPx,
    maxPx: 88,
    minPx: 20,
    onChange: (px) => {
      state.fontSizePx = px;
      saveCurrencyState(state);
      applyTypography();
    },
    stepPx: 2,
  });

  const syncQuickPairs = () => {
    quickPairsEl?.querySelectorAll<HTMLButtonElement>('[data-ref="btn-cc-pair"]').forEach((btn) => {
      const f = btn.getAttribute('data-from');
      const t = btn.getAttribute('data-to');
      btn.classList.toggle('is-active', f === state.fromCurrency && t === state.toCurrency);
    });
  };

  const renderEquivalents = (baseAmount: number) => {
    if (!equivalentsGridEl || !isLoaded) return;
    const targetList = POPULAR_CURRENCIES.filter((code) => Boolean(rates[code]));
    equivalentsGridEl.innerHTML = targetList
      .map((code) => {
        const val = convertCurrency(baseAmount, state.fromCurrency, code, rates);
        const formatted = formatMoneyValue(val, code === 'JPY' || code === 'KRW' ? 0 : 2);
        const name = currencies[code] || code;
        const isActiveTarget = code === state.toCurrency;
        return `
          <div class="component-card component-card--compact component-card--clickable${isActiveTarget ? ' is-active' : ''}" data-ref="cc-equiv-card" data-code="${escapeHtml(code)}" data-copy-val="${escapeHtml(`${formatted} ${code}`)}">
            <p class="component-card__meta" data-ref="cc-equiv-label">${escapeHtml(code)} · ${escapeHtml(name)}</p>
            <p class="component-card__value" data-ref="cc-equiv-val">${escapeHtml(formatted)}</p>
          </div>
        `;
      })
      .join('');

    equivalentsGridEl.querySelectorAll<HTMLElement>('[data-ref="cc-equiv-card"]').forEach((card) => {
      card.addEventListener('click', async () => {
        const code = card.getAttribute('data-code');
        const copyVal = card.getAttribute('data-copy-val') || '';
        if (code && code !== state.toCurrency) {
          state.toCurrency = code;
          toDropdown?.setValue(code);
          saveCurrencyState(state);
          syncQuickPairs();
          updateFromLeft();
        }
        try {
          await navigator.clipboard.writeText(copyVal);
          toast.success(i18n.t('currency_converter.copied_value'));
        } catch {}
      });
    });
  };

  const updateHeroAndGrid = (numFrom: number, numTo: number) => {
    if (!isLoaded) return;
    const toDecimals = state.toCurrency === 'JPY' || state.toCurrency === 'KRW' ? 0 : 2;
    const formattedTo = formatMoneyValue(numTo, toDecimals);
    const unitRate = convertCurrency(1, state.fromCurrency, state.toCurrency, rates);

    if (heroValueEl) {
      heroValueEl.textContent = `${formattedTo} ${state.toCurrency}`;
    }
    if (heroFormulaEl) {
      heroFormulaEl.textContent = i18n.t('currency_converter.rate_meta', {
        date: ratesDate || '-',
        from: state.fromCurrency,
        rate: formatUnitRate(unitRate),
        to: state.toCurrency,
      });
    }
    renderEquivalents(numFrom);
    applyTypography();
  };

  const updateFromLeft = () => {
    if (!isLoaded) return;
    const raw = (inputFromEl?.value ?? state.amount).trim();
    const numFrom = raw === '' ? 0 : Number(raw);
    const safeFrom = Number.isFinite(numFrom) ? numFrom : 0;
    const converted = convertCurrency(safeFrom, state.fromCurrency, state.toCurrency, rates);
    if (inputToEl && document.activeElement !== inputToEl) {
      inputToEl.value = raw === '' ? '' : formatPlainInput(converted);
    }
    updateHeroAndGrid(safeFrom, converted);
  };

  const updateFromRight = () => {
    if (!isLoaded) return;
    const raw = (inputToEl?.value ?? '').trim();
    const numTo = raw === '' ? 0 : Number(raw);
    const safeTo = Number.isFinite(numTo) ? numTo : 0;
    const convertedFrom = convertCurrency(safeTo, state.toCurrency, state.fromCurrency, rates);
    state.amount = raw === '' ? '' : formatPlainInput(convertedFrom);
    if (inputFromEl && document.activeElement !== inputFromEl) {
      inputFromEl.value = state.amount;
    }
    saveCurrencyState(state);
    updateHeroAndGrid(convertedFrom, safeTo);
  };

  fromDropdown = bindSelectDropdown(container, {
    ariaLabel: i18n.t('currency_converter.from_label'),
    onChange: (val) => {
      state.fromCurrency = val;
      saveCurrencyState(state);
      syncQuickPairs();
      updateFromLeft();
    },
    options: initialOptions,
    ref: 'dropdown-cc-from',
    searchable: true,
    value: state.fromCurrency,
  });

  toDropdown = bindSelectDropdown(container, {
    ariaLabel: i18n.t('currency_converter.to_label'),
    onChange: (val) => {
      state.toCurrency = val;
      saveCurrencyState(state);
      syncQuickPairs();
      updateFromLeft();
    },
    options: initialOptions,
    ref: 'dropdown-cc-to',
    searchable: true,
    value: state.toCurrency,
  });

  const loadRates = async (forceRefresh = false) => {
    const url = forceRefresh ? '/api/currency/rates?refresh=1' : '/api/currency/rates';
    const res = await getApi<CurrencyRatesResponse>(url);
    if (!res || !res.ok || !res.rates || Object.keys(res.rates).length === 0) {
      if (heroValueEl) {
        heroValueEl.textContent = i18n.t('currency_converter.load_error');
      }
      toast.error(i18n.t('currency_converter.load_error'));
      return;
    }

    rates = res.rates;
    currencies = res.currencies || {};
    ratesDate = res.date || '';
    isLoaded = true;

    const codes = Object.keys(rates).sort();
    if (!rates[state.fromCurrency]) {
      state.fromCurrency = rates.USD ? 'USD' : codes[0];
    }
    if (!rates[state.toCurrency]) {
      state.toCurrency = rates.MXN ? 'MXN' : (rates.EUR ? 'EUR' : codes[0]);
    }

    const options: SelectDropdownOption[] = codes.map((code) => ({
      label: currencies[code] ? `${code} — ${currencies[code]}` : code,
      value: code,
    }));

    fromDropdown?.setOptions(options, state.fromCurrency);
    toDropdown?.setOptions(options, state.toCurrency);
    syncQuickPairs();
    updateFromLeft();

    if (forceRefresh) {
      toast.success(i18n.t('currency_converter.refreshed'));
    }
  };

  inputFromEl?.addEventListener('input', () => {
    state.amount = inputFromEl.value;
    saveCurrencyState(state);
    updateFromLeft();
  });

  inputToEl?.addEventListener('input', () => {
    updateFromRight();
  });

  const handleSwap = () => {
    const prevFrom = state.fromCurrency;
    state.fromCurrency = state.toCurrency;
    state.toCurrency = prevFrom;
    fromDropdown?.setValue(state.fromCurrency);
    toDropdown?.setValue(state.toCurrency);
    saveCurrencyState(state);
    syncQuickPairs();
    updateFromLeft();
  };

  btnSwapTop?.addEventListener('click', handleSwap);
  btnSwap?.addEventListener('click', handleSwap);

  quickPairsEl?.querySelectorAll<HTMLButtonElement>('[data-ref="btn-cc-pair"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = btn.getAttribute('data-from');
      const t = btn.getAttribute('data-to');
      if (!f || !t) return;
      if (isLoaded && (!rates[f] || !rates[t])) return;
      state.fromCurrency = f;
      state.toCurrency = t;
      fromDropdown?.setValue(f);
      toDropdown?.setValue(t);
      saveCurrencyState(state);
      syncQuickPairs();
      updateFromLeft();
    });
  });

  btnCopy?.addEventListener('click', async () => {
    const text = heroValueEl?.textContent || '';
    if (!text || !isLoaded) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(i18n.t('currency_converter.copied_value'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  btnRefresh?.addEventListener('click', () => {
    void loadRates(true);
  });

  btnColor?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveCurrencyState(state);
        applyTypography();
      });
    });
  });

  btnFont?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveCurrencyState(state);
        syncFontToolbarLabel(container, 'cc', selection);
        applyTypography();
      });
    });
  });

  const syncFullscreenIcon = () => {
    const isFs = Boolean(document.fullscreenElement);
    const useEl = iconFullscreen?.querySelector('use');
    if (useEl) {
      useEl.setAttribute('href', isFs ? '/icons.svg?v=6#fullscreen_exit' : '/icons.svg?v=6#fullscreen');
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
      } else if (ccBlock && ccBlock.requestFullscreen) {
        await ccBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const summary = heroValueEl?.textContent || i18n.t('currency_converter.title');
    try {
      await navigator.clipboard.writeText(`${summary}\n${window.location.href}`);
      toast.success(i18n.t('currency_converter.copied_link'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  applyTypography();
  void loadRates(false);

  registerViewCleanup(container, () => {
    fromDropdown?.destroy();
    toDropdown?.destroy();
    fontStepper.destroy();
    layoutNav.clearCustomDrawer(false);
    document.removeEventListener('fullscreenchange', syncFullscreenIcon);
  });

  return container;
}

export {
  createCurrencyConverterView
};
