import { escapeHtml, setupDropdown } from './dom.util.js';
import { i18n } from '../i18n/i18n.service.js';

interface SelectDropdownOption {
  label: string;
  value: string;
}

interface SelectDropdownConfig {
  ariaLabel: string;
  icon?: string;
  onChange?: (value: string) => void;
  options: SelectDropdownOption[];
  ref: string;
  searchable?: boolean;
  value: string;
}

interface SelectDropdownInstance {
  destroy: () => void;
  getValue: () => string;
  setOptions: (options: SelectDropdownOption[], nextValue?: string) => void;
  setValue: (value: string) => void;
}

function renderSelectDropdownMarkup(config: SelectDropdownConfig): string {
  const activeOption = config.options.find((opt) => opt.value === config.value) || config.options[0];
  const activeText = activeOption ? activeOption.label : '';
  const iconMarkup = config.icon
    ? `<svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg?v=3#${config.icon}"></use></svg>`
    : '';
  const searchMarkup = config.searchable
    ? `
      <div class="component-menu__search" data-ref="${config.ref}-search-box">
        <svg class="component-icon component-menu__search-icon" aria-hidden="true"><use href="/icons.svg?v=3#search"></use></svg>
        <input class="component-menu__search-input" data-ref="${config.ref}-search-input" type="text" placeholder="${escapeHtml(i18n.t('common.search'))}" maxlength="60" autocomplete="off" />
      </div>
    `
    : '';

  return `
    <div class="component-dropdown" data-ref="${config.ref}">
      <button type="button" class="component-dropdown__trigger" data-ref="${config.ref}-trigger" aria-label="${escapeHtml(config.ariaLabel)}">
        <div class="component-dropdown__trigger-left">
          ${iconMarkup}
          <span class="component-dropdown__trigger-text" data-ref="${config.ref}-selected-text">${escapeHtml(activeText)}</span>
        </div>
        <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg?v=3#expand_more"></use></svg>
      </button>
      <div class="component-menu-backdrop" data-ref="${config.ref}-backdrop">
        <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="${config.ref}-dropdown-menu">
          ${searchMarkup}
          <div class="component-menu__list component-menu__list--scrollable" data-ref="${config.ref}-list"></div>
        </div>
      </div>
    </div>
  `;
}

function bindSelectDropdown(
  root: HTMLElement,
  config: SelectDropdownConfig
): SelectDropdownInstance {
  const wrapper = root.querySelector<HTMLElement>(`[data-ref="${config.ref}"]`);
  const listEl = wrapper?.querySelector<HTMLElement>(`[data-ref="${config.ref}-list"]`);
  const textEl = wrapper?.querySelector<HTMLElement>(`[data-ref="${config.ref}-selected-text"]`);
  const searchInput = wrapper?.querySelector<HTMLInputElement>(`[data-ref="${config.ref}-search-input"]`);

  let options = [...config.options];
  let currentValue = config.value;
  if (!options.some((o) => o.value === currentValue) && options.length > 0) {
    currentValue = options[0].value;
  }

  const syncText = () => {
    const match = options.find((o) => o.value === currentValue);
    if (textEl) {
      textEl.textContent = match ? match.label : '';
    }
  };

  const renderList = (query = '') => {
    if (!listEl) return;
    const clean = query.trim().toLowerCase();
    const filtered = clean
      ? options.filter((o) => o.label.toLowerCase().includes(clean) || o.value.toLowerCase().includes(clean))
      : options;

    listEl.innerHTML = filtered.slice(0, 120).map((opt) => {
      const activeClass = opt.value === currentValue ? ' is-active' : '';
      return `
        <button type="button" class="component-menu__item${activeClass}" data-value="${escapeHtml(opt.value)}">
          <span class="component-menu__item-text">${escapeHtml(opt.label)}</span>
        </button>
      `;
    }).join('');
  };

  const controller = setupDropdown(wrapper, {
    onOpen: () => {
      if (searchInput) {
        searchInput.value = '';
        renderList('');
        setTimeout(() => searchInput.focus(), 40);
      } else {
        renderList('');
      }
    },
    onSelect: (val) => {
      currentValue = val;
      syncText();
      renderList(searchInput?.value || '');
      config.onChange?.(currentValue);
    },
  });

  searchInput?.addEventListener('input', () => {
    renderList(searchInput.value);
  });

  syncText();
  renderList('');

  return {
    destroy: () => controller.destroy(),
    getValue: () => currentValue,
    setOptions: (nextOptions: SelectDropdownOption[], nextValue?: string) => {
      options = [...nextOptions];
      if (typeof nextValue === 'string' && options.some((o) => o.value === nextValue)) {
        currentValue = nextValue;
      } else if (!options.some((o) => o.value === currentValue)) {
        currentValue = options[0]?.value || '';
      }
      syncText();
      renderList(searchInput?.value || '');
    },
    setValue: (nextValue: string) => {
      if (options.some((o) => o.value === nextValue)) {
        currentValue = nextValue;
        syncText();
        renderList(searchInput?.value || '');
      }
    },
  };
}

export {
  bindSelectDropdown,
  renderSelectDropdownMarkup
};

export type {
  SelectDropdownConfig,
  SelectDropdownInstance,
  SelectDropdownOption
};
