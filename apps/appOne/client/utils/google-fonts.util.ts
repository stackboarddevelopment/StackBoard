import { escapeHtml } from './dom.util.js';
import { i18n } from '../i18n/i18n.service.js';

interface GoogleFontItem {
  category: string;
  family: string;
  variants: string[];
}

interface DisplayFontSelection {
  family: string;
  style: 'italic' | 'normal';
  weight: number;
}

const DEFAULT_DISPLAY_FONT: DisplayFontSelection = {
  family: 'Poppins',
  style: 'normal',
  weight: 700,
};

const FALLBACK_GOOGLE_FONTS: GoogleFontItem[] = [
  { category: 'Sans Serif', family: 'Poppins', variants: ['100', '200', '300', '400', '500', '600', '700', '800', '900', '400i', '700i'] },
  { category: 'Sans Serif', family: 'Inter', variants: ['100', '200', '300', '400', '500', '600', '700', '800', '900'] },
  { category: 'Monospace', family: 'Roboto Mono', variants: ['100', '200', '300', '400', '500', '600', '700', '400i', '700i'] },
  { category: 'Monospace', family: 'JetBrains Mono', variants: ['100', '200', '300', '400', '500', '600', '700', '800', '400i', '700i'] },
  { category: 'Monospace', family: 'Space Mono', variants: ['400', '400i', '700', '700i'] },
  { category: 'Monospace', family: 'Fira Code', variants: ['300', '400', '500', '600', '700'] },
  { category: 'Monospace', family: 'Source Code Pro', variants: ['200', '300', '400', '500', '600', '700', '800', '900', '400i', '700i'] },
  { category: 'Monospace', family: 'IBM Plex Mono', variants: ['100', '200', '300', '400', '500', '600', '700', '400i', '700i'] },
  { category: 'Display', family: 'Orbitron', variants: ['400', '500', '600', '700', '800', '900'] },
  { category: 'Display', family: 'Bebas Neue', variants: ['400'] },
  { category: 'Display', family: 'Anton', variants: ['400'] },
  { category: 'Display', family: 'Oswald', variants: ['200', '300', '400', '500', '600', '700'] },
  { category: 'Sans Serif', family: 'Montserrat', variants: ['100', '200', '300', '400', '500', '600', '700', '800', '900', '400i', '700i'] },
  { category: 'Sans Serif', family: 'Roboto', variants: ['100', '300', '400', '500', '700', '900', '400i', '700i'] },
  { category: 'Sans Serif', family: 'Lato', variants: ['100', '300', '400', '700', '900', '400i', '700i'] },
  { category: 'Sans Serif', family: 'Space Grotesk', variants: ['300', '400', '500', '600', '700'] },
  { category: 'Serif', family: 'Playfair Display', variants: ['400', '500', '600', '700', '800', '900', '400i', '700i'] },
  { category: 'Serif', family: 'Merriweather', variants: ['300', '400', '700', '900', '400i', '700i'] },
];

const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin',
  200: 'ExtraLight',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};

let cachedCatalog: GoogleFontItem[] | null = null;
const loadedFontKeys = new Set<string>();

function parseVariant(raw: string): { style: 'italic' | 'normal'; weight: number } {
  const isItalic = raw.endsWith('i') || raw === 'italic';
  const numPart = raw.replace(/[^0-9]/g, '');
  const weight = numPart ? Number(numPart) : 400;
  return {
    style: isItalic ? 'italic' : 'normal',
    weight: Number.isFinite(weight) && weight >= 100 && weight <= 900 ? weight : 400,
  };
}

function formatVariantLabel(raw: string): string {
  const parsed = parseVariant(raw);
  const name = WEIGHT_NAMES[parsed.weight] || String(parsed.weight);
  const base = `${name} (${parsed.weight})`;
  return parsed.style === 'italic' ? `${base} ${i18n.t('fonts.italic')}` : base;
}

function loadGoogleFontVariant(family: string, weight: number, style: 'italic' | 'normal'): void {
  if (!family || typeof document === 'undefined') return;
  const key = `${family}:${style}:${weight}`;
  if (loadedFontKeys.has(key)) return;
  loadedFontKeys.add(key);

  const encodedFamily = encodeURIComponent(family).replace(/%20/g, '+');
  const italBit = style === 'italic' ? 1 : 0;
  const href = `https://fonts.googleapis.com/css2?family=${encodedFamily}:ital,wght@${italBit},${weight}&display=swap`;

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-google-font', key);
  document.head.appendChild(link);
}

function normalizeDisplayFont(raw: unknown): DisplayFontSelection {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DISPLAY_FONT };
  }
  const obj = raw as Partial<DisplayFontSelection>;
  const family = typeof obj.family === 'string' && obj.family.trim() ? obj.family.trim() : DEFAULT_DISPLAY_FONT.family;
  const style = obj.style === 'italic' ? 'italic' : 'normal';
  const weight = typeof obj.weight === 'number' && obj.weight >= 100 && obj.weight <= 900 ? obj.weight : 700;
  return { family, style, weight };
}

function applyDisplayFont(el: HTMLElement | null, selection: DisplayFontSelection): void {
  if (!el) return;
  const family = selection.family || DEFAULT_DISPLAY_FONT.family;
  loadGoogleFontVariant(family, selection.weight, selection.style);
  el.style.fontFamily = `'${family}', var(--sl-font-sans)`;
  el.style.fontWeight = String(selection.weight);
  el.style.fontStyle = selection.style;
}

function renderFontToolbarButtonMarkup(prefix: string, selection: DisplayFontSelection): string {
  const displayName = selection.family || DEFAULT_DISPLAY_FONT.family;
  const tooltip = escapeHtml(i18n.t('fonts.button_label'));
  return `
    <button type="button" class="component-toolbar-select" data-ref="btn-${prefix}-font" data-tooltip="${tooltip}" aria-label="${tooltip}">
      <span class="component-toolbar-select__text" data-ref="${prefix}-font-label">${escapeHtml(displayName)}</span>
      <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=3#expand_more"></use></svg>
    </button>
  `;
}

function syncFontToolbarLabel(root: HTMLElement, prefix: string, selection: DisplayFontSelection): void {
  const labelEl = root.querySelector<HTMLElement>(`[data-ref="${prefix}-font-label"]`);
  if (labelEl) {
    labelEl.textContent = selection.family || DEFAULT_DISPLAY_FONT.family;
  }
}

async function fetchGoogleFontsCatalog(): Promise<GoogleFontItem[]> {
  if (cachedCatalog) return cachedCatalog;
  try {
    const res = await fetch('/api/fonts/catalog');
    if (res.ok) {
      const data = (await res.json()) as { fonts?: GoogleFontItem[]; ok?: boolean };
      if (data.ok && Array.isArray(data.fonts) && data.fonts.length > 0) {
        cachedCatalog = data.fonts;
        return cachedCatalog;
      }
    }
  } catch {}
  cachedCatalog = FALLBACK_GOOGLE_FONTS;
  return cachedCatalog;
}

function renderFontPickerDrawer(
  bodyEl: HTMLElement,
  footerEl: HTMLElement | null,
  current: DisplayFontSelection,
  onSelect: (selection: DisplayFontSelection) => void
): void {
  if (footerEl) {
    footerEl.innerHTML = '';
    footerEl.classList.add('is-hidden');
  }

  let selected: DisplayFontSelection = normalizeDisplayFont(current);
  let catalog: GoogleFontItem[] = cachedCatalog || [];
  let searchQuery = '';
  let visibleLimit = 40;
  let expandedFamily: string | null = selected.family;

  const render = () => {
    const clean = searchQuery.trim().toLowerCase();
    const filtered = clean
      ? catalog.filter((f) => f.family.toLowerCase().includes(clean) || f.category.toLowerCase().includes(clean))
      : catalog;
    const slice = filtered.slice(0, visibleLimit);
    const hasMore = filtered.length > slice.length;

    const listContent = catalog.length === 0
      ? `<p class="component-subtitle" data-ref="drawer-font-loading">${i18n.t('fonts.loading')}</p>`
      : slice.length === 0
        ? `<p class="component-subtitle" data-ref="drawer-font-empty">${i18n.t('fonts.empty')}</p>`
        : slice.map((item) => {
            const isSelectedFamily = selected.family === item.family;
            const isExpanded = expandedFamily === item.family;
            const variantsMarkup = isExpanded
              ? `
                <div class="component-menu__expandable-body" data-ref="font-variants-body">
                  ${item.variants.map((rawVar) => {
                    const parsed = parseVariant(rawVar);
                    const isVarActive =
                      isSelectedFamily &&
                      selected.weight === parsed.weight &&
                      selected.style === parsed.style;
                    return `
                      <button type="button" class="component-menu__item${isVarActive ? ' is-active' : ''}" data-font-variant-family="${escapeHtml(item.family)}" data-font-variant="${escapeHtml(rawVar)}">
                        <span class="component-menu__item-text">${escapeHtml(formatVariantLabel(rawVar))}</span>
                      </button>
                    `;
                  }).join('')}
                </div>
              `
              : '';

            return `
              <div class="component-menu__expandable${isSelectedFamily ? ' is-active' : ''}${isExpanded ? ' is-expanded' : ''}" data-ref="font-expandable-item">
                <button type="button" class="component-menu__item component-menu__item--bordered${isSelectedFamily ? ' is-active' : ''}" data-font-family="${escapeHtml(item.family)}">
                  <span class="component-menu__item-text">${escapeHtml(item.family)}</span>
                  <svg class="component-icon component-menu__expandable-chevron" aria-hidden="true"><use href="/icons.svg?v=4#expand_more"></use></svg>
                </button>
                ${variantsMarkup}
              </div>
            `;
          }).join('');

    bodyEl.innerHTML = `
      <div class="component-drawer__section" data-ref="drawer-font-section">
        <div class="component-drawer__title" data-ref="drawer-font-title">${i18n.t('fonts.title')}</div>
        <div class="component-menu__search" data-ref="drawer-font-search-box">
          <svg class="component-icon component-menu__search-icon" aria-hidden="true"><use href="/icons.svg?v=3#search"></use></svg>
          <input class="component-menu__search-input" data-ref="input-font-search" type="text" placeholder="${escapeHtml(i18n.t('fonts.search_placeholder'))}" value="${escapeHtml(searchQuery)}" maxlength="60" autocomplete="off" />
        </div>
        <div class="component-drawer__list" data-ref="drawer-font-list">
          ${listContent}
        </div>
        ${hasMore ? `<button type="button" class="component-button component-button--h34" data-ref="btn-font-load-more">${i18n.t('fonts.load_more')}</button>` : ''}
      </div>
    `;

    const searchInput = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-font-search"]');
    searchInput?.addEventListener('input', () => {
      searchQuery = searchInput.value;
      visibleLimit = 40;
      const pos = searchInput.selectionStart ?? searchQuery.length;
      render();
      const refreshed = bodyEl.querySelector<HTMLInputElement>('[data-ref="input-font-search"]');
      if (refreshed) {
        refreshed.focus();
        refreshed.setSelectionRange(pos, pos);
      }
    });

    bodyEl.querySelector<HTMLButtonElement>('[data-ref="btn-font-load-more"]')?.addEventListener('click', () => {
      visibleLimit += 50;
      render();
    });

    bodyEl.querySelectorAll<HTMLButtonElement>('[data-font-family]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const famName = btn.getAttribute('data-font-family') || '';
        const item = catalog.find((f) => f.family === famName);
        if (!item) return;

        if (expandedFamily === famName) {
          expandedFamily = null;
          render();
          return;
        }

        expandedFamily = famName;
        if (selected.family !== famName) {
          const preferredRaw = item.variants.includes('700')
            ? '700'
            : (item.variants.includes('400') ? '400' : item.variants[0] || '400');
          const parsed = parseVariant(preferredRaw);
          selected = {
            family: item.family,
            style: parsed.style,
            weight: parsed.weight,
          };
          loadGoogleFontVariant(selected.family, selected.weight, selected.style);
          onSelect(selected);
        }
        render();
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>('[data-font-variant]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const famName = btn.getAttribute('data-font-variant-family') || '';
        const rawVar = btn.getAttribute('data-font-variant') || '400';
        if (!famName) return;
        const parsed = parseVariant(rawVar);
        selected = {
          family: famName,
          style: parsed.style,
          weight: parsed.weight,
        };
        loadGoogleFontVariant(selected.family, selected.weight, selected.style);
        onSelect(selected);
        render();
      });
    });
  };

  render();

  if (!cachedCatalog) {
    void fetchGoogleFontsCatalog().then((loaded) => {
      catalog = loaded;
      render();
    });
  }
}

export {
  applyDisplayFont,
  DEFAULT_DISPLAY_FONT,
  normalizeDisplayFont,
  renderFontPickerDrawer,
  renderFontToolbarButtonMarkup,
  syncFontToolbarLabel
};

export type {
  DisplayFontSelection,
  GoogleFontItem
};
