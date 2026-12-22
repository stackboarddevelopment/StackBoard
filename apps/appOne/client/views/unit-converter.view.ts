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
import { syncToolStateToCloud } from '../services/tool-sync.service.js';
import { toast } from '../services/toast.service.js';

type UnitCategoryId = 'area' | 'data' | 'length' | 'speed' | 'temperature' | 'weight';

interface UnitDefinition {
  factor?: number;
  id: string;
  labelKey: string;
  symbol: string;
}

interface StoredConverterState {
  category: UnitCategoryId;
  color: DisplayColorSelection;
  font: DisplayFontSelection;
  fontSizePx?: number;
  fromUnit: string;
  inputValue: string;
  toUnit: string;
}

const STORAGE_KEY = 'boardstack_app_one_unit_converter_state';

const CATEGORY_ORDER: UnitCategoryId[] = [
  'length',
  'weight',
  'temperature',
  'speed',
  'area',
  'data',
];

const UNITS_BY_CATEGORY: Record<UnitCategoryId, UnitDefinition[]> = {
  area: [
    { factor: 0.000001, id: 'mm2', labelKey: 'unit_converter.units.mm2', symbol: 'mm²' },
    { factor: 0.0001, id: 'cm2', labelKey: 'unit_converter.units.cm2', symbol: 'cm²' },
    { factor: 1, id: 'm2', labelKey: 'unit_converter.units.m2', symbol: 'm²' },
    { factor: 10000, id: 'ha', labelKey: 'unit_converter.units.ha', symbol: 'ha' },
    { factor: 1000000, id: 'km2', labelKey: 'unit_converter.units.km2', symbol: 'km²' },
    { factor: 0.09290304, id: 'ft2', labelKey: 'unit_converter.units.ft2', symbol: 'ft²' },
    { factor: 4046.8564224, id: 'ac', labelKey: 'unit_converter.units.ac', symbol: 'ac' },
  ],
  data: [
    { factor: 1, id: 'b', labelKey: 'unit_converter.units.b', symbol: 'B' },
    { factor: 1024, id: 'kb', labelKey: 'unit_converter.units.kb', symbol: 'KB' },
    { factor: 1048576, id: 'mb', labelKey: 'unit_converter.units.mb', symbol: 'MB' },
    { factor: 1073741824, id: 'gb', labelKey: 'unit_converter.units.gb', symbol: 'GB' },
    { factor: 1099511627776, id: 'tb', labelKey: 'unit_converter.units.tb', symbol: 'TB' },
    { factor: 1125899906842624, id: 'pb', labelKey: 'unit_converter.units.pb', symbol: 'PB' },
  ],
  length: [
    { factor: 0.001, id: 'mm', labelKey: 'unit_converter.units.mm', symbol: 'mm' },
    { factor: 0.01, id: 'cm', labelKey: 'unit_converter.units.cm', symbol: 'cm' },
    { factor: 1, id: 'm', labelKey: 'unit_converter.units.m', symbol: 'm' },
    { factor: 1000, id: 'km', labelKey: 'unit_converter.units.km', symbol: 'km' },
    { factor: 0.0254, id: 'in', labelKey: 'unit_converter.units.in', symbol: 'in' },
    { factor: 0.3048, id: 'ft', labelKey: 'unit_converter.units.ft', symbol: 'ft' },
    { factor: 0.9144, id: 'yd', labelKey: 'unit_converter.units.yd', symbol: 'yd' },
    { factor: 1609.344, id: 'mi', labelKey: 'unit_converter.units.mi', symbol: 'mi' },
  ],
  speed: [
    { factor: 1, id: 'ms', labelKey: 'unit_converter.units.ms', symbol: 'm/s' },
    { factor: 1 / 3.6, id: 'kmh', labelKey: 'unit_converter.units.kmh', symbol: 'km/h' },
    { factor: 0.44704, id: 'mph', labelKey: 'unit_converter.units.mph', symbol: 'mph' },
    { factor: 0.5144444444, id: 'kn', labelKey: 'unit_converter.units.kn', symbol: 'kn' },
  ],
  temperature: [
    { id: 'c', labelKey: 'unit_converter.units.c', symbol: '°C' },
    { id: 'f', labelKey: 'unit_converter.units.f', symbol: '°F' },
    { id: 'k', labelKey: 'unit_converter.units.k', symbol: 'K' },
  ],
  weight: [
    { factor: 0.000001, id: 'mg', labelKey: 'unit_converter.units.mg', symbol: 'mg' },
    { factor: 0.001, id: 'g', labelKey: 'unit_converter.units.g', symbol: 'g' },
    { factor: 1, id: 'kg', labelKey: 'unit_converter.units.kg', symbol: 'kg' },
    { factor: 1000, id: 't', labelKey: 'unit_converter.units.t', symbol: 't' },
    { factor: 0.028349523125, id: 'oz', labelKey: 'unit_converter.units.oz', symbol: 'oz' },
    { factor: 0.45359237, id: 'lb', labelKey: 'unit_converter.units.lb', symbol: 'lb' },
  ],
};

const DEFAULT_PAIRS: Record<UnitCategoryId, [string, string]> = {
  area: ['m2', 'ft2'],
  data: ['gb', 'mb'],
  length: ['m', 'cm'],
  speed: ['kmh', 'mph'],
  temperature: ['c', 'f'],
  weight: ['kg', 'lb'],
};

function convertUnitValue(
  category: UnitCategoryId,
  value: number,
  fromId: string,
  toId: string
): number {
  if (!Number.isFinite(value)) return 0;
  if (fromId === toId) return value;

  if (category === 'temperature') {
    let celsius = value;
    if (fromId === 'f') {
      celsius = (value - 32) * (5 / 9);
    } else if (fromId === 'k') {
      celsius = value - 273.15;
    }

    if (toId === 'f') {
      return (celsius * 9) / 5 + 32;
    }
    if (toId === 'k') {
      return celsius + 273.15;
    }
    return celsius;
  }

  const units = UNITS_BY_CATEGORY[category];
  const fromDef = units.find((u) => u.id === fromId);
  const toDef = units.find((u) => u.id === toId);
  if (!fromDef?.factor || !toDef?.factor) return value;

  return (value * fromDef.factor) / toDef.factor;
}

function formatConvertedNumber(val: number): string {
  if (!Number.isFinite(val)) return '0';
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e12 || (abs > 0 && abs < 1e-6)) {
    return Number(val.toPrecision(6)).toString();
  }
  const rounded = Number(val.toPrecision(10));
  return String(rounded);
}

function loadConverterState(): StoredConverterState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        category: 'length',
        color: { ...DEFAULT_DISPLAY_COLOR },
        font: { ...DEFAULT_DISPLAY_FONT },
        fontSizePx: 52,
        fromUnit: 'm',
        inputValue: '1',
        toUnit: 'cm',
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredConverterState>;
    const category: UnitCategoryId = CATEGORY_ORDER.includes(parsed.category as UnitCategoryId)
      ? (parsed.category as UnitCategoryId)
      : 'length';
    const units = UNITS_BY_CATEGORY[category];
    const [defFrom, defTo] = DEFAULT_PAIRS[category];
    const fromUnit = units.some((u) => u.id === parsed.fromUnit) ? String(parsed.fromUnit) : defFrom;
    const toUnit = units.some((u) => u.id === parsed.toUnit) ? String(parsed.toUnit) : defTo;
    return {
      category,
      color: normalizeDisplayColor(parsed.color),
      font: normalizeDisplayFont(parsed.font),
      fontSizePx: typeof parsed.fontSizePx === 'number' ? parsed.fontSizePx : 52,
      fromUnit,
      inputValue: typeof parsed.inputValue === 'string' ? parsed.inputValue : '1',
      toUnit,
    };
  } catch {
    return {
      category: 'length',
      color: { ...DEFAULT_DISPLAY_COLOR },
      font: { ...DEFAULT_DISPLAY_FONT },
      fontSizePx: 52,
      fromUnit: 'm',
      inputValue: '1',
      toUnit: 'cm',
    };
  }
}

function saveConverterState(state: StoredConverterState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncToolStateToCloud('unit_converter', state);
}

function buildUnitOptions(category: UnitCategoryId): SelectDropdownOption[] {
  return UNITS_BY_CATEGORY[category].map((u) => ({
    label: `${i18n.t(u.labelKey)} (${u.symbol})`,
    value: u.id,
  }));
}

async function createUnitConverterView(_navigate?: (path: string) => void): Promise<HTMLElement> {
  const state = loadConverterState();
  const initialFontPx = state.fontSizePx ?? 52;

  let fromDropdown: SelectDropdownInstance | null = null;
  let toDropdown: SelectDropdownInstance | null = null;

  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'unit-converter-layout');

  const initialOptions = buildUnitOptions(state.category);

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="unit-converter-block">
      <div class="component-block__header" data-ref="unit-converter-header">
        <div class="component-block__title-wrap" data-ref="unit-converter-title-wrap">
          <h1 class="component-title" data-ref="unit-converter-title">${i18n.t('unit_converter.title')}</h1>
        </div>
      </div>

      <div class="component-block__body" data-ref="unit-converter-body">
        <div class="component-toolbar-wrap" data-ref="unit-converter-toolbar-wrap">
          <div class="component-toolbar" data-ref="unit-converter-toolbar">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-uc-swap-top" data-tooltip="${i18n.t('unit_converter.swap')}" aria-label="${i18n.t('unit_converter.swap')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=5#swap_horiz"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-uc-copy" data-tooltip="${i18n.t('unit_converter.copy_result')}" aria-label="${i18n.t('unit_converter.copy_result')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=5#content_copy"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-uc-reset" data-tooltip="${i18n.t('unit_converter.reset')}" aria-label="${i18n.t('unit_converter.reset')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=5#refresh"></use></svg>
            </button>
            <div class="component-toolbar__divider" aria-hidden="true"></div>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-uc-color" data-tooltip="${i18n.t('clock.color_button')}" aria-label="${i18n.t('clock.color_button')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=5#palette"></use></svg>
            </button>
            ${renderFontToolbarButtonMarkup('uc', state.font)}
            ${renderFontStepperMarkup('uc', initialFontPx)}
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-uc-fullscreen" data-tooltip="${i18n.t('clock.fullscreen')}" aria-label="${i18n.t('clock.fullscreen')}">
              <svg class="component-icon" data-ref="icon-uc-fullscreen" aria-hidden="true"><use href="/icons.svg?v=5#fullscreen"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-uc-share" data-tooltip="${i18n.t('clock.share')}" aria-label="${i18n.t('clock.share')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=5#share"></use></svg>
            </button>
          </div>
        </div>

        <div class="component-section component-section--stage component-section--bordered" data-ref="uc-stage-section">
          <div class="component-converter-categories" data-ref="uc-categories">
            ${CATEGORY_ORDER.map((cat) => `
              <button type="button" class="component-badge component-badge--sm${state.category === cat ? ' is-active' : ''}" data-ref="btn-uc-category" data-category="${cat}">${i18n.t(`unit_converter.categories.${cat}`)}</button>
            `).join('')}
          </div>

          <div class="component-converter-hero" data-ref="uc-hero">
            <div class="component-converter-hero__value" data-ref="uc-hero-value"></div>
            <div class="component-converter-hero__formula" data-ref="uc-hero-formula"></div>
          </div>

          <div class="component-converter-row" data-ref="uc-controls-row">
            <div class="component-converter-col" data-ref="uc-col-from">
              <label class="component-form-label" for="field-uc-from">${i18n.t('unit_converter.from_label')}</label>
              <input id="field-uc-from" class="field__input--simple" data-ref="input-uc-from" type="number" step="any" placeholder="${escapeHtml(i18n.t('unit_converter.value_placeholder'))}" value="${escapeHtml(state.inputValue)}" />
              ${renderSelectDropdownMarkup({
                ariaLabel: i18n.t('unit_converter.from_label'),
                options: initialOptions,
                ref: 'dropdown-uc-from',
                value: state.fromUnit,
              })}
            </div>

            <div class="component-converter-swap" data-ref="uc-swap-wrap">
              <button type="button" class="component-button component-button--h34 component-button--icon-only" data-ref="btn-uc-swap" data-tooltip="${i18n.t('unit_converter.swap')}" aria-label="${i18n.t('unit_converter.swap')}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=5#swap_horiz"></use></svg>
              </button>
            </div>

            <div class="component-converter-col" data-ref="uc-col-to">
              <label class="component-form-label" for="field-uc-to">${i18n.t('unit_converter.to_label')}</label>
              <input id="field-uc-to" class="field__input--simple" data-ref="input-uc-to" type="number" step="any" placeholder="${escapeHtml(i18n.t('unit_converter.value_placeholder'))}" />
              ${renderSelectDropdownMarkup({
                ariaLabel: i18n.t('unit_converter.to_label'),
                options: initialOptions,
                ref: 'dropdown-uc-to',
                value: state.toUnit,
              })}
            </div>
          </div>
        </div>

        <div class="component-section" data-ref="uc-equivalents-section">
          <div class="component-grid component-grid--world" data-ref="uc-equivalents-grid"></div>
        </div>
      </div>
    </div>
  `;

  const ucBlock = container.querySelector<HTMLElement>('[data-ref="unit-converter-block"]');
  const categoriesEl = container.querySelector<HTMLElement>('[data-ref="uc-categories"]');
  const heroValueEl = container.querySelector<HTMLElement>('[data-ref="uc-hero-value"]');
  const heroFormulaEl = container.querySelector<HTMLElement>('[data-ref="uc-hero-formula"]');
  const inputFromEl = container.querySelector<HTMLInputElement>('[data-ref="input-uc-from"]');
  const inputToEl = container.querySelector<HTMLInputElement>('[data-ref="input-uc-to"]');
  const equivalentsGridEl = container.querySelector<HTMLElement>('[data-ref="uc-equivalents-grid"]');

  const btnSwapTop = container.querySelector<HTMLButtonElement>('[data-ref="btn-uc-swap-top"]');
  const btnSwap = container.querySelector<HTMLButtonElement>('[data-ref="btn-uc-swap"]');
  const btnCopy = container.querySelector<HTMLButtonElement>('[data-ref="btn-uc-copy"]');
  const btnReset = container.querySelector<HTMLButtonElement>('[data-ref="btn-uc-reset"]');
  const btnColor = container.querySelector<HTMLButtonElement>('[data-ref="btn-uc-color"]');
  const btnFont = container.querySelector<HTMLButtonElement>('[data-ref="btn-uc-font"]');
  const btnFullscreen = container.querySelector<HTMLButtonElement>('[data-ref="btn-uc-fullscreen"]');
  const iconFullscreen = container.querySelector<SVGElement>('[data-ref="icon-uc-fullscreen"]');
  const btnShare = container.querySelector<HTMLButtonElement>('[data-ref="btn-uc-share"]');

  const applyTypography = () => {
    const px = fontStepper.getPx();
    if (heroValueEl) {
      heroValueEl.style.fontSize = `${px}px`;
      applyDisplayColor(heroValueEl, state.color);
      applyDisplayFont(heroValueEl, state.font);
    }
  };

  const fontStepper = bindFontStepper(container, 'uc', heroValueEl, {
    defaultPx: initialFontPx,
    maxPx: 88,
    minPx: 20,
    onChange: (px) => {
      state.fontSizePx = px;
      saveConverterState(state);
      applyTypography();
    },
    stepPx: 2,
  });

  const getUnitDef = (unitId: string): UnitDefinition => {
    const units = UNITS_BY_CATEGORY[state.category];
    return units.find((u) => u.id === unitId) || units[0];
  };

  const renderEquivalents = (baseNum: number) => {
    if (!equivalentsGridEl) return;
    const units = UNITS_BY_CATEGORY[state.category];
    equivalentsGridEl.innerHTML = units
      .map((u) => {
        const converted = convertUnitValue(state.category, baseNum, state.fromUnit, u.id);
        const formatted = formatConvertedNumber(converted);
        const isActiveTarget = u.id === state.toUnit;
        return `
          <div class="component-card component-card--compact component-card--clickable${isActiveTarget ? ' is-active' : ''}" data-ref="uc-equiv-card" data-unit-id="${escapeHtml(u.id)}" data-copy-val="${escapeHtml(`${formatted} ${u.symbol}`)}">
            <p class="component-card__meta" data-ref="uc-equiv-label">${escapeHtml(i18n.t(u.labelKey))} (${escapeHtml(u.symbol)})</p>
            <p class="component-card__value" data-ref="uc-equiv-val">${escapeHtml(formatted)}</p>
          </div>
        `;
      })
      .join('');

    equivalentsGridEl.querySelectorAll<HTMLElement>('[data-ref="uc-equiv-card"]').forEach((card) => {
      card.addEventListener('click', async () => {
        const unitId = card.getAttribute('data-unit-id');
        const copyVal = card.getAttribute('data-copy-val') || '';
        if (unitId && unitId !== state.toUnit) {
          state.toUnit = unitId;
          toDropdown?.setValue(unitId);
          saveConverterState(state);
          updateFromLeft();
        }
        try {
          await navigator.clipboard.writeText(copyVal);
          toast.success(i18n.t('unit_converter.copied_value'));
        } catch {}
      });
    });
  };

  const updateHeroAndGrid = (numFrom: number, numTo: number) => {
    const fromDef = getUnitDef(state.fromUnit);
    const toDef = getUnitDef(state.toUnit);
    const formattedFrom = formatConvertedNumber(numFrom);
    const formattedTo = formatConvertedNumber(numTo);

    if (heroValueEl) {
      heroValueEl.textContent = `${formattedTo} ${toDef.symbol}`;
    }
    if (heroFormulaEl) {
      heroFormulaEl.textContent = `${formattedFrom} ${i18n.t(fromDef.labelKey)} = ${formattedTo} ${i18n.t(toDef.labelKey)}`;
    }
    renderEquivalents(numFrom);
    applyTypography();
  };

  const updateFromLeft = () => {
    const raw = (inputFromEl?.value ?? state.inputValue).trim();
    const numFrom = raw === '' ? 0 : Number(raw);
    const safeFrom = Number.isFinite(numFrom) ? numFrom : 0;
    const converted = convertUnitValue(state.category, safeFrom, state.fromUnit, state.toUnit);
    const formattedTo = formatConvertedNumber(converted);
    if (inputToEl && document.activeElement !== inputToEl) {
      inputToEl.value = raw === '' ? '' : formattedTo;
    }
    updateHeroAndGrid(safeFrom, converted);
  };

  const updateFromRight = () => {
    const raw = (inputToEl?.value ?? '').trim();
    const numTo = raw === '' ? 0 : Number(raw);
    const safeTo = Number.isFinite(numTo) ? numTo : 0;
    const convertedFrom = convertUnitValue(state.category, safeTo, state.toUnit, state.fromUnit);
    const formattedFrom = formatConvertedNumber(convertedFrom);
    state.inputValue = raw === '' ? '' : formattedFrom;
    if (inputFromEl && document.activeElement !== inputFromEl) {
      inputFromEl.value = state.inputValue;
    }
    saveConverterState(state);
    updateHeroAndGrid(convertedFrom, safeTo);
  };

  fromDropdown = bindSelectDropdown(container, {
    ariaLabel: i18n.t('unit_converter.from_label'),
    onChange: (val) => {
      state.fromUnit = val;
      saveConverterState(state);
      updateFromLeft();
    },
    options: initialOptions,
    ref: 'dropdown-uc-from',
    value: state.fromUnit,
  });

  toDropdown = bindSelectDropdown(container, {
    ariaLabel: i18n.t('unit_converter.to_label'),
    onChange: (val) => {
      state.toUnit = val;
      saveConverterState(state);
      updateFromLeft();
    },
    options: initialOptions,
    ref: 'dropdown-uc-to',
    value: state.toUnit,
  });

  inputFromEl?.addEventListener('input', () => {
    state.inputValue = inputFromEl.value;
    saveConverterState(state);
    updateFromLeft();
  });

  inputToEl?.addEventListener('input', () => {
    updateFromRight();
  });

  const handleSwap = () => {
    const prevFrom = state.fromUnit;
    state.fromUnit = state.toUnit;
    state.toUnit = prevFrom;
    fromDropdown?.setValue(state.fromUnit);
    toDropdown?.setValue(state.toUnit);
    saveConverterState(state);
    updateFromLeft();
  };

  btnSwapTop?.addEventListener('click', handleSwap);
  btnSwap?.addEventListener('click', handleSwap);

  categoriesEl?.querySelectorAll<HTMLButtonElement>('[data-ref="btn-uc-category"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextCat = btn.getAttribute('data-category') as UnitCategoryId | null;
      if (!nextCat || !CATEGORY_ORDER.includes(nextCat) || nextCat === state.category) return;
      state.category = nextCat;
      const [defFrom, defTo] = DEFAULT_PAIRS[nextCat];
      state.fromUnit = defFrom;
      state.toUnit = defTo;
      saveConverterState(state);

      categoriesEl.querySelectorAll<HTMLButtonElement>('[data-ref="btn-uc-category"]').forEach((b) => {
        b.classList.toggle('is-active', b.getAttribute('data-category') === nextCat);
      });

      const nextOpts = buildUnitOptions(nextCat);
      fromDropdown?.setOptions(nextOpts, defFrom);
      toDropdown?.setOptions(nextOpts, defTo);
      updateFromLeft();
    });
  });

  btnCopy?.addEventListener('click', async () => {
    const text = heroValueEl?.textContent || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(i18n.t('unit_converter.copied_value'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  btnReset?.addEventListener('click', () => {
    const [defFrom, defTo] = DEFAULT_PAIRS[state.category];
    state.fromUnit = defFrom;
    state.toUnit = defTo;
    state.inputValue = '1';
    if (inputFromEl) inputFromEl.value = '1';
    fromDropdown?.setValue(defFrom);
    toDropdown?.setValue(defTo);
    saveConverterState(state);
    updateFromLeft();
  });

  btnColor?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderColorPickerDrawer(bodyEl, footerEl, state.color, (selection) => {
        state.color = selection;
        saveConverterState(state);
        applyTypography();
      });
    });
  });

  btnFont?.addEventListener('click', () => {
    layoutNav.openCustomDrawer((bodyEl, footerEl) => {
      renderFontPickerDrawer(bodyEl, footerEl, state.font, (selection) => {
        state.font = selection;
        saveConverterState(state);
        syncFontToolbarLabel(container, 'uc', selection);
        applyTypography();
      });
    });
  });

  const syncFullscreenIcon = () => {
    const isFs = Boolean(document.fullscreenElement);
    const useEl = iconFullscreen?.querySelector('use');
    if (useEl) {
      useEl.setAttribute('href', isFs ? '/icons.svg?v=5#fullscreen_exit' : '/icons.svg?v=5#fullscreen');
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
      } else if (ucBlock && ucBlock.requestFullscreen) {
        await ucBlock.requestFullscreen();
      }
    } catch {}
  });

  document.addEventListener('fullscreenchange', syncFullscreenIcon);

  btnShare?.addEventListener('click', async () => {
    const summary = heroFormulaEl?.textContent || i18n.t('unit_converter.title');
    try {
      await navigator.clipboard.writeText(`${summary}\n${window.location.href}`);
      toast.success(i18n.t('unit_converter.copied_link'));
    } catch {
      toast.error(i18n.t('common.error'));
    }
  });

  updateFromLeft();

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
  createUnitConverterView
};
