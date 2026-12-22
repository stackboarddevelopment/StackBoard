import { escapeHtml } from './dom.util.js';
import { i18n } from '../i18n/i18n.service.js';

type DisplayColorMode = 'default' | 'gradient' | 'solid';

interface DisplayColorSelection {
  mode: DisplayColorMode;
  value: string;
}

const DEFAULT_DISPLAY_COLOR: DisplayColorSelection = {
  mode: 'default',
  value: 'default',
};

const SOLID_COLORS: string[] = [
  '#000b3d', '#00167a', '#0025cc', '#1f48ff', '#5271ff', '#99acff', '#c2cdff',
  '#020c45', '#2c0a71', '#4910bc', '#5e17eb', '#8c52ff', '#bea1f7', '#d8c7fa',
  '#200934', '#401268', '#6b1fad', '#9440dd', '#b174e7', '#cea8f0', '#e2cbf6',
  '#2b0934', '#561269', '#8f1eae', '#bc3fde', '#cb6ce6', '#e1a8f0', '#edcbf6',
  '#3d0026', '#7a004b', '#cc007e', '#ff1fa9', '#ff66c4', '#ff99d8', '#ffc2e8',
  '#330a0a', '#661414', '#ff2828', '#ff3a3a', '#ff5050', '#ffadad', '#ffd6d6',
  '#3d0000', '#7a0000', '#cc0000', '#ff3131', '#ff5757', '#ff9999', '#ffc2c2',
  '#3d1700', '#7a2f00', '#cc4e00', '#ff751f', '#ff914d', '#ffc099', '#ffd9c2',
  '#3d2500', '#7a4900', '#cc7a00', '#ffa51f', '#ffbd59', '#ffd699', '#ffe7c2',
  '#3d3100', '#7a6200', '#cca300', '#ffd21f', '#ffde59', '#ffeb99', '#fff3c2',
  '#233d00', '#457a00', '#74cc00', '#9eff1f', '#c1ff72', '#d3ff99', '#e4ffc2',
  '#17320b', '#2e6417', '#4ca626', '#7ed957', '#99e17a', '#bfecac', '#d9f4cd',
  '#003d20', '#007a3f', '#00bf63', '#1fff93', '#5cffb0', '#99ffce', '#c2ffe1',
  '#053827', '#0a714e', '#10bb82', '#31edae', '#69f2c4', '#a1f7da', '#c7fae9',
  '#083335', '#11676a', '#1cabb0', '#3ddbe1', '#5ce1e6', '#a7eff1', '#caf5f7',
  '#00343d', '#00687a', '#0097b2', '#0cc0df', '#5ce7ff', '#99f0ff', '#c2f6ff',
  '#00273d', '#004e7a', '#0081cc', '#38b6ff', '#70cbff', '#99daff', '#c2e9ff',
  '#001b3d', '#00357a', '#004aad', '#1f80ff', '#5ca3ff', '#99c5ff', '#c2dcff',
];

const GRADIENT_COLORS: string[] = [
  'linear-gradient(45deg, #7f30cb, #01dcba)',
  'linear-gradient(45deg, #1a1054, #255ff1)',
  'linear-gradient(45deg, #091e27, #48f0e7)',
  'linear-gradient(45deg, #1b9986, #c4fff0)',
  'linear-gradient(45deg, #7794b6, #dffaff)',
  'linear-gradient(45deg, #6a8aff, #b2fbff)',
  'linear-gradient(45deg, #9358f7, #6197ee, #10d7e2)',
  'linear-gradient(45deg, #ff4353, #ffd294)',
  'linear-gradient(45deg, #431043, #d34681)',
  'linear-gradient(45deg, #381313, #ee8e71)',
  'linear-gradient(45deg, #ff7a3c, #ffce81)',
  'linear-gradient(65deg, #6a1523, #ffc987)',
  'linear-gradient(45deg, #ff1d9d, #ffefd2)',
  'linear-gradient(45deg, #7a2c9e, #dd5789, #fedc2a)',
  'linear-gradient(180deg, #878274, #24221a)',
  'linear-gradient(180deg, #dfdcda, #858176)',
  'linear-gradient(180deg, #fffcf5, #d8d5ca)',
  'linear-gradient(180deg, #feffff, #c5c5c5)',
  'linear-gradient(180deg, #e9f0f3, #a2a5ac)',
  'linear-gradient(180deg, #a5acb9, #303643)',
  'linear-gradient(180deg, #6d7486, #0a0d13)',
  'linear-gradient(180deg, #731919, #e52b2b)',
  'linear-gradient(180deg, #963e15, #f4773e)',
  'linear-gradient(180deg, #997300, #ffc000)',
  'linear-gradient(180deg, #226214, #43cc25)',
  'linear-gradient(180deg, #004d48, #3ff3e7)',
  'linear-gradient(180deg, #001f65, #6895fd)',
  'linear-gradient(180deg, #450050, #e753fe)',
  'linear-gradient(180deg, #ff6767, #ffd1d1)',
  'linear-gradient(180deg, #ff9869, #ffd2bd)',
  'linear-gradient(180deg, #ffda6a, #fff7de)',
  'linear-gradient(180deg, #7cce6b, #d8ffd0)',
  'linear-gradient(180deg, #7af6ee, #eafffe)',
  'linear-gradient(180deg, #84a9ff, #f5f8ff)',
  'linear-gradient(180deg, #f093ff, #fdf1ff)',
  'linear-gradient(0deg, #888888, #ffffff)',
  'linear-gradient(0deg, #000000, #ffffff)',
  'linear-gradient(180deg, #888888, #000000)',
  'linear-gradient(0deg, #000000, #3432c7)',
  'linear-gradient(0deg, #000000, #bf8b16)',
  'linear-gradient(90deg, #224aa8, #b56fdc)',
  'linear-gradient(90deg, #8758f1, #eb9362)',
  'linear-gradient(90deg, #f3b0f2, #fdf5b9)',
  'linear-gradient(90deg, #ff7c90, #ffe1a4)',
  'linear-gradient(90deg, #f19a5c, #f9db6f)',
  'linear-gradient(90deg, #62bfd4, #f1dd76)',
  'linear-gradient(90deg, #cdffd8, #94b9ff)',
  'linear-gradient(90deg, #94b9ff, #e894ff)',
  'linear-gradient(90deg, #e894ff, #ff6a92)',
  'linear-gradient(90deg, #e76366, #8355eb)',
  'linear-gradient(90deg, #ed76bc, #f9da73)',
  'linear-gradient(90deg, #eb4b3f, #f0945b)',
  'linear-gradient(90deg, #4898ab, #90d46c)',
  'linear-gradient(90deg, #58b873, #8259f0)',
  'linear-gradient(90deg, #8461f4, #81d8e5)',
  'linear-gradient(90deg, #5c6ff4, #e870c2)',
  'linear-gradient(45deg, #8114b0, #ff4291, #f7ff3c)',
  'linear-gradient(45deg, #f8ad00, #e13333, #3992ff)',
  'linear-gradient(45deg, #1ebda5, #e26a00, #ffe046)',
  'linear-gradient(45deg, #c90003, #185100, #64aa38)',
  'linear-gradient(45deg, #e48005, #8a3300, #14cc97)',
  'linear-gradient(45deg, #007daf, #c771d4, #ffb829)',
  'linear-gradient(45deg, #aaff4e, #9a6bff, #ff44da)',
  'linear-gradient(0deg, #490e24, #f35e61, #ffe385)',
  'linear-gradient(0deg, #582515, #dd7900, #faffeb)',
  'linear-gradient(0deg, #3c2626, #c29585, #f5e9ae)',
  'linear-gradient(0deg, #113320, #268d7c, #c2ffb4)',
  'linear-gradient(180deg, #58e1b5, #4490ad, #0b1f3e)',
  'linear-gradient(180deg, #b2f1ff, #5555b7, #03102f)',
  'linear-gradient(180deg, #ffd8c6, #bc5eff, #1e0638)',
  'linear-gradient(45deg, #745bff, #f95bf6, #ff7a41)',
  'linear-gradient(45deg, #f960eb, #ff854d, #fff41f)',
  'linear-gradient(45deg, #fe8356, #ffee22, #a4f402)',
  'linear-gradient(45deg, #faee21, #6fe600, #00ffff)',
  'linear-gradient(45deg, #6ae70e, #08fded, #0072ed)',
  'linear-gradient(45deg, #7425e3, #1fb1ff, #64fe3e)',
  'linear-gradient(45deg, #f95bf6, #532cf9, #03f7eb)',
  'linear-gradient(45deg, #121521, #38476b, #b6192e, #ffc1ac)',
  'linear-gradient(45deg, #461248, #a93747, #f2a15f, #ffd6b6)',
  'linear-gradient(45deg, #3b2222, #654328, #b59840, #ffeaaa)',
  'linear-gradient(45deg, #132c17, #4d6528, #a1ae1c, #eddb80)',
  'linear-gradient(45deg, #082122, #295b53, #19b35c, #fcff9a)',
  'linear-gradient(45deg, #000b21, #003f82, #4ca2b5, #ffd27f)',
  'linear-gradient(45deg, #0e1938, #6b41bf, #f359d2, #ffc2c3)',
  'linear-gradient(0deg, #b77480, #feaaa0, #b77480, #f7e8c9, #b77480)',
  'linear-gradient(180deg, #873f1e, #f9bba3, #873f1e, #dd7b65, #9e6449)',
  'linear-gradient(180deg, #e7aa51, #ffe499, #8d5a1b, #e7aa51, #ac7031)',
  'linear-gradient(180deg, #858489, #e7e4ef, #858489, #b9b9b9, #858489)',
  'linear-gradient(180deg, #013e6a, #43d1ff, #013e6a, #419ad6, #01186a)',
  'linear-gradient(180deg, #785c3a, #e2c29a, #785c3a, #ac8e68, #785c3a)',
  'linear-gradient(180deg, #8b806f, #e8decc, #8b806f, #b3ae9a, #8d8c88)',
];

function normalizeDisplayColor(raw: unknown): DisplayColorSelection {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DISPLAY_COLOR };
  }
  const obj = raw as Partial<DisplayColorSelection>;
  if (obj.mode === 'solid' && typeof obj.value === 'string' && SOLID_COLORS.includes(obj.value)) {
    return { mode: 'solid', value: obj.value };
  }
  if (obj.mode === 'gradient' && typeof obj.value === 'string' && GRADIENT_COLORS.includes(obj.value)) {
    return { mode: 'gradient', value: obj.value };
  }
  return { ...DEFAULT_DISPLAY_COLOR };
}

function applyDisplayColor(el: HTMLElement | null, selection: DisplayColorSelection): void {
  if (!el) return;
  if (selection.mode === 'gradient') {
    el.classList.add('component-display__value--gradient');
    el.style.backgroundImage = selection.value;
    el.style.removeProperty('color');
  } else if (selection.mode === 'solid') {
    el.classList.remove('component-display__value--gradient');
    el.style.removeProperty('background-image');
    el.style.color = selection.value;
  } else {
    el.classList.remove('component-display__value--gradient');
    el.style.removeProperty('background-image');
    el.style.removeProperty('color');
  }
}

function renderColorPickerDrawer(
  bodyEl: HTMLElement,
  footerEl: HTMLElement | null,
  current: DisplayColorSelection,
  onSelect: (selection: DisplayColorSelection) => void
): void {
  if (footerEl) {
    footerEl.innerHTML = '';
    footerEl.classList.add('is-hidden');
  }

  let selected: DisplayColorSelection = { ...current };
  let activeSubmenu: 'all-gradients' | 'all-solids' | 'main' = 'main';
  const PREVIEW_COUNT = 35;

  const buildSolidSwatch = (hex: string): string => {
    const isActive = selected.mode === 'solid' && selected.value === hex ? ' is-active' : '';
    return `
      <button type="button" class="component-swatch component-swatch--sm${isActive}" data-ref="swatch-solid" data-color-mode="solid" data-color-value="${escapeHtml(hex)}" style="background-color: ${escapeHtml(hex)};" aria-label="${escapeHtml(hex)}">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#check"></use></svg>
      </button>
    `;
  };

  const buildGradientSwatch = (grad: string, idx: number): string => {
    const isActive = selected.mode === 'gradient' && selected.value === grad ? ' is-active' : '';
    return `
      <button type="button" class="component-swatch component-swatch--sm${isActive}" data-ref="swatch-gradient-${idx}" data-color-mode="gradient" data-color-value="${escapeHtml(grad)}" style="background-image: ${escapeHtml(grad)};" aria-label="${escapeHtml(i18n.t('colors.gradient_item', { index: idx + 1 }))}">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#check"></use></svg>
      </button>
    `;
  };

  const searchMarkup = `
    <div class="component-menu__search" data-ref="drawer-color-search-box">
      <svg class="component-icon component-menu__search-icon" aria-hidden="true"><use href="/icons.svg?v=3#search"></use></svg>
      <input class="component-menu__search-input" data-ref="input-color-search" type="text" placeholder="${escapeHtml(i18n.t('common.search'))}" maxlength="60" autocomplete="off" />
    </div>
  `;

  const render = () => {
    if (activeSubmenu === 'all-solids') {
      bodyEl.innerHTML = `
        <div class="component-drawer__section" data-ref="drawer-color-solids-all">
          <div class="component-drawer__back-row" data-ref="drawer-color-back-row">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-color-back" aria-label="${escapeHtml(i18n.t('common.back'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#arrow_back"></use></svg>
            </button>
            <div class="component-drawer__title" data-ref="drawer-color-solids-heading">${i18n.t('colors.all_solids')}</div>
          </div>
          <div class="component-swatch-grid component-swatch-grid--7" data-ref="drawer-swatch-solids-all">
            ${SOLID_COLORS.map((hex) => buildSolidSwatch(hex)).join('')}
          </div>
        </div>
      `;
    } else if (activeSubmenu === 'all-gradients') {
      bodyEl.innerHTML = `
        <div class="component-drawer__section" data-ref="drawer-color-gradients-all">
          <div class="component-drawer__back-row" data-ref="drawer-color-back-row">
            <button type="button" class="component-button component-button--h24 component-button--icon-only" data-ref="btn-color-back" aria-label="${escapeHtml(i18n.t('common.back'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#arrow_back"></use></svg>
            </button>
            <div class="component-drawer__title" data-ref="drawer-color-gradients-heading">${i18n.t('colors.all_gradients')}</div>
          </div>
          <div class="component-swatch-grid component-swatch-grid--7" data-ref="drawer-swatch-gradients-all">
            ${GRADIENT_COLORS.map((grad, idx) => buildGradientSwatch(grad, idx)).join('')}
          </div>
        </div>
      `;
    } else {
      bodyEl.innerHTML = `
        <div class="component-drawer__section" data-ref="drawer-color-section">
          <div class="component-drawer__title" data-ref="drawer-color-title">${i18n.t('colors.title')}</div>
          ${searchMarkup}
          <div class="component-drawer__header-row" data-ref="drawer-solids-header">
            <div class="component-drawer__title" data-ref="drawer-solids-title">${i18n.t('colors.solids_title')}</div>
            <button type="button" class="component-link component-link--bold" data-ref="btn-color-more-solids">${i18n.t('colors.show_more')}</button>
          </div>
          <div class="component-swatch-grid component-swatch-grid--7" data-ref="drawer-swatch-solids-preview">
            ${SOLID_COLORS.slice(0, PREVIEW_COUNT).map((hex) => buildSolidSwatch(hex)).join('')}
          </div>
          <hr class="component-divider" />
          <div class="component-drawer__header-row" data-ref="drawer-gradients-header">
            <div class="component-drawer__title" data-ref="drawer-gradients-title">${i18n.t('colors.gradients_title')}</div>
            <button type="button" class="component-link component-link--bold" data-ref="btn-color-more-gradients">${i18n.t('colors.show_more')}</button>
          </div>
          <div class="component-swatch-grid component-swatch-grid--7" data-ref="drawer-swatch-gradients-preview">
            ${GRADIENT_COLORS.slice(0, PREVIEW_COUNT).map((grad, idx) => buildGradientSwatch(grad, idx)).join('')}
          </div>
        </div>
      `;
    }

    bodyEl.querySelector<HTMLButtonElement>('[data-ref="btn-color-more-solids"]')?.addEventListener('click', () => {
      activeSubmenu = 'all-solids';
      render();
    });

    bodyEl.querySelector<HTMLButtonElement>('[data-ref="btn-color-more-gradients"]')?.addEventListener('click', () => {
      activeSubmenu = 'all-gradients';
      render();
    });

    bodyEl.querySelector<HTMLButtonElement>('[data-ref="btn-color-back"]')?.addEventListener('click', () => {
      activeSubmenu = 'main';
      render();
    });

    bodyEl.querySelectorAll<HTMLButtonElement>('[data-color-mode]').forEach((swatchBtn) => {
      swatchBtn.addEventListener('click', () => {
        const mode = swatchBtn.getAttribute('data-color-mode') as DisplayColorMode | null;
        const value = swatchBtn.getAttribute('data-color-value') || 'default';
        if (!mode) return;
        selected = { mode, value };
        onSelect(selected);
        render();
      });
    });
  };

  render();
}

export {
  applyDisplayColor,
  DEFAULT_DISPLAY_COLOR,
  GRADIENT_COLORS,
  normalizeDisplayColor,
  renderColorPickerDrawer,
  SOLID_COLORS
};

export type {
  DisplayColorMode,
  DisplayColorSelection
};
