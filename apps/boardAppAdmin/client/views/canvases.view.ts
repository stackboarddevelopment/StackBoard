import { adminContextService } from '../services/admin-context.service.js';
import { AVAILABLE_LANGUAGES, DEFAULT_LANGUAGE } from '../utils/languages.util.js';
import { deleteApi, getApi, patchApi, postApi } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupDropdown, setupInfiniteScroll, type DropdownController } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openConfirmModal, openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

const DEFAULT_PLACE_PALETTE: readonly string[] = [
  '#6D001A',
  '#BE0039',
  '#FF4500',
  '#FFA800',
  '#FFD635',
  '#FFF8B8',
  '#00A368',
  '#00CC78',
  '#7EED56',
  '#00756F',
  '#009EAA',
  '#00CCC0',
  '#2450A4',
  '#3690EA',
  '#51E9F4',
  '#493AC1',
  '#6A5CFF',
  '#94B3FF',
  '#811E9F',
  '#B44AC0',
  '#E4ABFF',
  '#DE107F',
  '#FF3881',
  '#FF99AA',
  '#6D482F',
  '#9C6926',
  '#FFB470',
  '#000000',
  '#515252',
  '#898D90',
  '#D4D7D9',
  '#FFFFFF',
];
const HEX_COLOR_REGEX = /^#[0-9A-F]{6}$/i;
const LOGO_GRID_SIZE = 10;
const MAX_PLACE_PALETTE_COLORS = 32;
const MIN_PLACE_PALETTE_COLORS = 2;

type SecretImageDecodeResult =
  | { actualHeight: number; actualWidth: number; error: 'dimensions_mismatch'; ok: false }
  | { error: 'invalid_file'; ok: false }
  | { blob: Blob; height: number; ok: true; width: number };

interface CanvasTranslationDraft {
  description: string;
  name: string;
}

interface AdminCanvasItem {
  background_color: string;
  canvas_type?: 'logo' | 'place' | 'secret';
  closed_at: string | null;
  created_at: string;
  description: string | null;
  has_secret_image?: boolean;
  height: number;
  id: number;
  is_active: boolean;
  is_closed: boolean;
  is_public: boolean;
  name: string;
  place_palette?: string[] | null;
  placed_pixels: number;
  placement_count: number;
  price_per_pixel_cents: number;
  revenue_cents: number;
  translations?: Record<string, { description: string | null; name: string }>;
  updated_at: string;
  uuid: string;
  width: number;
}

function formatUsdCents(cents: number): string {
  return `$${(Number(cents || 0) / 100).toFixed(2)}`;
}

async function decodeExactSecretImageToPng(
  file: File,
  expectedWidth: number,
  expectedHeight: number
): Promise<SecretImageDecodeResult> {
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
    return { error: 'invalid_file', ok: false };
  }

  const objectUrl = URL.createObjectURL(file);
  let img: HTMLImageElement;
  try {
    img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(el);
      };
      el.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Image load error'));
      };
      el.src = objectUrl;
    });
  } catch {
    return { error: 'invalid_file', ok: false };
  }

  if (img.naturalWidth !== expectedWidth || img.naturalHeight !== expectedHeight) {
    return {
      actualHeight: img.naturalHeight,
      actualWidth: img.naturalWidth,
      error: 'dimensions_mismatch',
      ok: false,
    };
  }

  if (/^image\/png$/i.test(file.type)) {
    return {
      blob: file,
      height: img.naturalHeight,
      ok: true,
      width: img.naturalWidth,
    };
  }

  const offscreen = document.createElement('canvas');
  offscreen.width = expectedWidth;
  offscreen.height = expectedHeight;
  const offCtx = offscreen.getContext('2d');
  if (!offCtx) {
    return { error: 'invalid_file', ok: false };
  }
  offCtx.fillStyle = '#FFFFFF';
  offCtx.fillRect(0, 0, expectedWidth, expectedHeight);
  offCtx.drawImage(img, 0, 0, expectedWidth, expectedHeight);

  try {
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      offscreen.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode PNG'));
      }, 'image/png');
    });
    return {
      blob: pngBlob,
      height: expectedHeight,
      ok: true,
      width: expectedWidth,
    };
  } catch {
    return { error: 'invalid_file', ok: false };
  }
}

async function createCanvasesView(): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'admin-canvases-layout');

  const scope = adminContextService.getActiveScope();
  const scopeCode = scope?.code || 'spriteboard';
  const canManageCanvases = Boolean(scope?.permissions.includes('operations:manage'));

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="canvases-card">
      <div class="component-block__header" data-ref="canvases-header">
        <div class="component-title-badge" data-ref="canvases-title-badge">
          <h1 class="component-title-badge__text" data-ref="canvases-title">${escapeHtml(i18n.t('seo.canvases_title'))}</h1>
        </div>
        <div class="component-block__actions" data-ref="canvases-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="canvases-selection-actions">
            <a
              href="#"
              target="_blank"
              rel="noopener noreferrer"
              class="component-button component-button--h34 component-button--icon-only is-hidden"
              data-ref="btn-selected-open-canvas"
              data-tooltip="${escapeHtml(i18n.t('admin.canvases.action_open'))}"
              aria-label="${escapeHtml(i18n.t('admin.canvases.action_open'))}"
            >
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#open_in_new"></use></svg>
            </a>
            ${canManageCanvases ? `
              <input type="file" accept="image/png,image/jpeg,image/webp" class="is-hidden" data-ref="input-secret-image-file" />
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only is-hidden"
                data-ref="btn-selected-secret-image"
                data-tooltip="${escapeHtml(i18n.t('admin.canvases.action_upload_secret'))}"
                aria-label="${escapeHtml(i18n.t('admin.canvases.action_upload_secret'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#photo_library"></use></svg>
              </button>
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-edit-canvas"
                data-tooltip="${escapeHtml(i18n.t('admin.canvases.action_edit'))}"
                aria-label="${escapeHtml(i18n.t('admin.canvases.action_edit'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#edit"></use></svg>
              </button>
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-close-canvas"
                data-tooltip="${escapeHtml(i18n.t('admin.canvases.action_close'))}"
                aria-label="${escapeHtml(i18n.t('admin.canvases.action_close'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#lock"></use></svg>
              </button>
              <button
                type="button"
                class="component-button component-button--h34 component-button--icon-only"
                data-ref="btn-selected-toggle-canvas"
                data-tooltip="${escapeHtml(i18n.t('admin.canvases.action_disable'))}"
                aria-label="${escapeHtml(i18n.t('admin.canvases.action_disable'))}"
              >
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#block"></use></svg>
              </button>
            ` : ''}
          </div>
          ${canManageCanvases ? `
            <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-create-canvas">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
              <span>${escapeHtml(i18n.t('admin.canvases.action_create'))}</span>
            </button>
          ` : ''}
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="canvases-search-toolbar">
        <div class="component-floating-search__inner" data-ref="canvases-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input class="component-search__input" data-ref="canvases-search-input" type="text" placeholder="${escapeHtml(i18n.t('admin.canvases.search_placeholder'))}" maxlength="100" autocomplete="off" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="canvases-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush" data-ref="canvases-table-wrapper">
          <table class="component-table component-table--flush" data-ref="canvases-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.canvases.col_canvas'))}</th>
                <th>${escapeHtml(i18n.t('admin.canvases.col_type'))}</th>
                <th>${escapeHtml(i18n.t('admin.canvases.col_dimensions'))}</th>
                <th>${escapeHtml(i18n.t('admin.canvases.col_price'))}</th>
                <th>${escapeHtml(i18n.t('admin.canvases.col_visibility'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.canvases.col_status'))}</th>
              </tr>
            </thead>
            <tbody data-ref="canvases-tbody"></tbody>
          </table>
        </div>
        <div class="component-infinite-sentinel is-hidden" data-ref="canvases-sentinel"></div>
      </div>
    </div>
  `;

  renderIcons(container);

  const CANVASES_PAGE_SIZE = 25;
  const scrollableEl = container.querySelector<HTMLElement>('[data-ref="canvases-scrollable"]');
  const tableWrapper = container.querySelector<HTMLElement>('[data-ref="canvases-table-wrapper"]');
  const tableEl = container.querySelector<HTMLElement>('[data-ref="canvases-table"]');
  const tbodyEl = container.querySelector<HTMLElement>('[data-ref="canvases-tbody"]');
  const sentinelEl = container.querySelector<HTMLElement>('[data-ref="canvases-sentinel"]');
  const selectionActionsEl = container.querySelector<HTMLElement>('[data-ref="canvases-selection-actions"]');
  const btnOpenSelected = container.querySelector<HTMLAnchorElement>('[data-ref="btn-selected-open-canvas"]');
  const secretFileInput = container.querySelector<HTMLInputElement>('[data-ref="input-secret-image-file"]');
  const btnSecretImageSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-secret-image"]');
  const btnEditSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-edit-canvas"]');
  const btnCloseSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-close-canvas"]');
  const btnToggleSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-selected-toggle-canvas"]');
  const btnCreate = container.querySelector<HTMLButtonElement>('[data-ref="btn-create-canvas"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="canvases-search-toolbar"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="canvases-search-input"]');
  const btnClearSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-search"]');

  let canvasesCache: AdminCanvasItem[] = [];
  let appBaseUrl = '';
  let selectedUuid: string | null = null;
  let hasMore = false;
  let requestSeq = 0;
  let activeSearchQuery = '';
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  const getSelectedCanvas = (): AdminCanvasItem | null => {
    if (!selectedUuid) return null;
    return canvasesCache.find((c) => c.uuid === selectedUuid) || null;
  };

  const syncSelectionHeader = () => {
    const selected = getSelectedCanvas();
    if (!selected) {
      selectionActionsEl?.classList.add('is-hidden');
      btnCreate?.classList.remove('is-hidden');
      btnToggleSearch?.classList.remove('is-hidden');
      return;
    }

    selectionActionsEl?.classList.remove('is-hidden');
    btnCreate?.classList.add('is-hidden');
    btnToggleSearch?.classList.add('is-hidden');

    const baseClean = appBaseUrl.replace(/\/+$/, '');
    if (btnOpenSelected) {
      if (baseClean) {
        btnOpenSelected.href = `${baseClean}/c/${encodeURIComponent(selected.uuid)}`;
        btnOpenSelected.classList.remove('is-hidden');
      } else {
        btnOpenSelected.classList.add('is-hidden');
      }
    }

    if (btnCloseSelected) {
      const label = selected.is_closed
        ? i18n.t('admin.canvases.action_reopen')
        : i18n.t('admin.canvases.action_close');
      btnCloseSelected.setAttribute('data-tooltip', label);
      btnCloseSelected.setAttribute('aria-label', label);
      const iconUse = btnCloseSelected.querySelector<SVGUseElement>('use');
      if (iconUse) {
        iconUse.setAttribute('href', selected.is_closed ? '/icons.svg#lock_open' : '/icons.svg#lock');
      }
    }

    if (btnSecretImageSelected) {
      btnSecretImageSelected.classList.toggle('is-hidden', selected.canvas_type !== 'secret');
    }

    if (btnToggleSelected) {
      const label = selected.is_active
        ? i18n.t('admin.canvases.action_disable')
        : i18n.t('admin.canvases.action_enable');
      btnToggleSelected.setAttribute('data-tooltip', label);
      btnToggleSelected.setAttribute('aria-label', label);
      const iconUse = btnToggleSelected.querySelector<SVGUseElement>('use');
      if (iconUse) {
        iconUse.setAttribute('href', selected.is_active ? '/icons.svg#block' : '/icons.svg#check_circle');
      }
    }
  };

  const openCanvasFormModal = (existingCanvas: AdminCanvasItem | null) => {
    const isEdit = existingCanvas !== null;
    const initialType: 'logo' | 'place' | 'secret' = existingCanvas?.canvas_type === 'secret'
      ? 'secret'
      : (existingCanvas?.canvas_type === 'place' ? 'place' : 'logo');
    const typeLocked = Boolean(isEdit && (existingCanvas?.placed_pixels || 0) > 0);
    let selectedCanvasType: 'logo' | 'place' | 'secret' = initialType;
    const canvasTypeOptions: Array<{ icon: string; label: string; value: 'logo' | 'place' | 'secret' }> = [
      { icon: 'grid_view', label: i18n.t('admin.canvases.type_logo'), value: 'logo' },
      { icon: 'palette', label: i18n.t('admin.canvases.type_place'), value: 'place' },
      { icon: 'auto_awesome', label: i18n.t('admin.canvases.type_secret'), value: 'secret' },
    ];
    const getCanvasTypeMeta = (typeVal: 'logo' | 'place' | 'secret') =>
      canvasTypeOptions.find((opt) => opt.value === typeVal) || canvasTypeOptions[0];
    const initialTypeMeta = getCanvasTypeMeta(selectedCanvasType);
    const initialName = existingCanvas?.name || '';
    const initialDesc = existingCanvas?.description || '';
    const initialWidth = existingCanvas?.width ?? 100;
    const initialHeight = existingCanvas?.height ?? 100;
    const defaultPriceCents = initialType === 'place' ? 0 : (initialType === 'secret' ? 100 : 50);
    const initialPriceUsd = ((existingCanvas?.price_per_pixel_cents ?? defaultPriceCents) / 100).toFixed(2);
    const initialPublic = existingCanvas ? existingCanvas.is_public : true;
    const initialActive = existingCanvas ? existingCanvas.is_active : true;
    const initialClosed = existingCanvas ? existingCanvas.is_closed : false;
    const hasExistingSecretImage = Boolean(isEdit && existingCanvas?.has_secret_image);
    let pendingSecretFile: File | null = null;
    let pendingSecretFileName = '';
    let pendingSecretDims: { height: number; width: number } | null = null;
    let pendingSecretPngBlob: Blob | null = null;
    const initialPaletteRaw = Array.isArray(existingCanvas?.place_palette)
      ? existingCanvas.place_palette
        .filter((c) => typeof c === 'string' && HEX_COLOR_REGEX.test(c.trim()))
        .map((c) => c.trim().toUpperCase())
      : [];
    const initialPaletteUnique = Array.from(new Set(initialPaletteRaw));
    let placePaletteDraft: string[] = initialPaletteUnique.length >= MIN_PLACE_PALETTE_COLORS
      ? initialPaletteUnique.slice(0, MAX_PLACE_PALETTE_COLORS)
      : [...DEFAULT_PLACE_PALETTE];

    const translationsDraft: Record<string, CanvasTranslationDraft> = {};
    if (existingCanvas?.translations) {
      for (const [langCode, entry] of Object.entries(existingCanvas.translations)) {
        const cleanLang = langCode.trim().toLowerCase();
        if (cleanLang) {
          translationsDraft[cleanLang] = {
            description: entry.description || '',
            name: entry.name || '',
          };
        }
      }
    }
    if (!translationsDraft[DEFAULT_LANGUAGE]) {
      translationsDraft[DEFAULT_LANGUAGE] = {
        description: initialDesc,
        name: initialName,
      };
    }

    let activeLang = DEFAULT_LANGUAGE;

    const getLangDisplayLabel = (langCode: string) => {
      const lang = AVAILABLE_LANGUAGES.find((item) => item.code === langCode) || AVAILABLE_LANGUAGES[0];
      const hasValue = Boolean(translationsDraft[lang.code]?.name.trim());
      const suffix = lang.code === DEFAULT_LANGUAGE
        ? ` (${i18n.t('admin.canvases.lang_default_tag')})`
        : (hasValue ? ' ✓' : '');
      return `${lang.name}${suffix}`;
    };

    const getFilteredLangs = (filter = '') => {
      const clean = filter.trim().toLowerCase();
      return AVAILABLE_LANGUAGES.filter((l) => !clean || l.name.toLowerCase().includes(clean) || l.code.toLowerCase().includes(clean));
    };

    const renderLangMenuItemsHtml = (filter = '') => getFilteredLangs(filter)
      .map((lang) => {
        const isActive = lang.code === activeLang;
        return `
          <button type="button" class="component-menu__item${isActive ? ' is-active' : ''}" data-ref="option-canvas-lang-${escapeHtml(lang.code)}" data-value="${escapeHtml(lang.code)}">
            <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#language"></use></svg>
            <span class="component-menu__item-text">${escapeHtml(getLangDisplayLabel(lang.code))}</span>
          </button>
        `;
      })
      .join('');

    const bodyHtml = `
      <div class="component-form-stack" data-ref="canvas-form-stack">
        <div class="component-form-group">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.field_language'))}</span>
          <div class="component-lang-toolbar" data-ref="canvas-lang-toolbar">
            <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-canvas-lang">
              <button type="button" class="component-dropdown__trigger component-dropdown__trigger--w-full" data-ref="btn-trigger-canvas-lang" aria-label="${escapeHtml(i18n.t('admin.canvases.field_language'))}">
                <div class="component-dropdown__trigger-left">
                  <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#language"></use></svg>
                  <span class="component-dropdown__trigger-text" data-ref="canvas-lang-selected-text">${escapeHtml(getLangDisplayLabel(activeLang))}</span>
                </div>
                <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
              </button>
              <div class="component-menu-backdrop" data-ref="dropdown-backdrop-canvas-lang">
                <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-canvas-lang">
                  <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                    <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                  </div>
                  <div class="component-menu__search" data-ref="search-wrapper-canvas-lang">
                    <svg class="component-icon component-menu__search-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
                    <input class="component-menu__search-input" data-ref="input-search-canvas-lang" placeholder="${escapeHtml(i18n.t('admin.canvases.search_language'))}" type="text" maxlength="50" autocomplete="off" />
                  </div>
                  <div class="component-menu__list component-menu__list--scrollable" data-ref="list-canvas-langs">
                    ${renderLangMenuItemsHtml()}
                  </div>
                  <div class="component-menu__empty is-hidden" data-ref="empty-canvas-langs">${escapeHtml(i18n.t('admin.canvases.empty_language'))}</div>
                </div>
              </div>
            </div>
            <button type="button" class="component-button component-button--h42" data-ref="btn-auto-translate">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#auto_awesome"></use></svg>
              <span data-ref="btn-auto-translate-label">${escapeHtml(i18n.t('admin.canvases.action_auto_translate'))}</span>
            </button>
          </div>
          <div class="component-lang-pills" data-ref="canvas-lang-pills"></div>
          <p class="component-form-hint">${escapeHtml(i18n.t('admin.canvases.field_translations_hint'))}</p>
        </div>

        <label class="component-form-group">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.field_name'))}</span>
          <input
            type="text"
            class="component-input"
            data-ref="input-canvas-name"
            maxlength="120"
            value="${escapeHtml(translationsDraft[activeLang]?.name || '')}"
            placeholder="${escapeHtml(i18n.t('admin.canvases.field_name_placeholder'))}"
          />
        </label>

        <label class="component-form-group">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.field_description'))}</span>
          <textarea
            class="component-textarea"
            data-ref="input-canvas-description"
            maxlength="1000"
            placeholder="${escapeHtml(i18n.t('admin.canvases.field_description_placeholder'))}"
          >${escapeHtml(translationsDraft[activeLang]?.description || '')}</textarea>
        </label>

        <div class="component-form-group" data-ref="canvas-type-group">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.field_type'))}</span>
          <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-canvas-type">
            <button
              type="button"
              class="component-dropdown__trigger component-dropdown__trigger--w-full"
              data-ref="btn-trigger-canvas-type"
              aria-label="${escapeHtml(i18n.t('admin.canvases.field_type'))}"
              ${typeLocked ? 'disabled' : ''}
            >
              <div class="component-dropdown__trigger-left">
                <svg class="component-icon component-dropdown__trigger-icon" data-ref="canvas-type-selected-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(initialTypeMeta.icon)}"></use></svg>
                <span class="component-dropdown__trigger-text" data-ref="canvas-type-selected-text">${escapeHtml(initialTypeMeta.label)}</span>
              </div>
              <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
            </button>
            <div class="component-menu-backdrop" data-ref="dropdown-backdrop-canvas-type">
              <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-canvas-type">
                <div class="component-menu__drag-zone component-modal-card__drag-zone" data-ref="dropdown-drag-zone" aria-hidden="true">
                  <div class="component-menu__drag-handle component-modal-card__drag-handle"></div>
                </div>
                <div class="component-menu__list" data-ref="list-canvas-types">
                  ${canvasTypeOptions.map((opt) => `
                    <button type="button" class="component-menu__item${opt.value === selectedCanvasType ? ' is-active' : ''}" data-ref="option-canvas-type-${escapeHtml(opt.value)}" data-value="${escapeHtml(opt.value)}">
                      <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(opt.icon)}"></use></svg>
                      <span class="component-menu__item-text">${escapeHtml(opt.label)}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="component-form-row">
          <label class="component-form-group">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.field_width'))}</span>
            <input type="number" class="component-input" data-ref="input-canvas-width" min="10" max="2000" step="${initialType === 'logo' ? '10' : '1'}" value="${escapeHtml(String(initialWidth))}" />
          </label>
          <label class="component-form-group">
            <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.field_height'))}</span>
            <input type="number" class="component-input" data-ref="input-canvas-height" min="10" max="2000" step="${initialType === 'logo' ? '10' : '1'}" value="${escapeHtml(String(initialHeight))}" />
          </label>
        </div>
        <p class="component-form-hint" data-ref="canvas-dimensions-hint">${escapeHtml(i18n.t(initialType === 'logo' ? 'admin.canvases.field_dimensions_hint_logo' : 'admin.canvases.field_dimensions_hint'))}</p>

        <label class="component-form-group">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.field_price_usd'))}</span>
          <input type="number" class="component-input" data-ref="input-canvas-price" min="0" max="1000" step="0.01" value="${escapeHtml(initialPriceUsd)}" ${initialType === 'place' ? 'disabled' : ''} />
        </label>

        <div class="component-palette-editor${initialType !== 'place' ? ' is-hidden' : ''}" data-ref="canvas-place-palette-section">
          <div class="component-palette-editor__header">
            <div class="component-palette-editor__meta">
              <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.field_palette'))}</span>
              <span class="component-palette-editor__count" data-ref="palette-count"></span>
            </div>
            <button type="button" class="component-button component-button--h34" data-ref="btn-palette-reset">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#refresh"></use></svg>
              <span>${escapeHtml(i18n.t('admin.canvases.action_reset_palette'))}</span>
            </button>
          </div>
          <div class="component-palette-editor__list" data-ref="palette-chip-list"></div>
          <div class="component-palette-editor__controls">
            <input
              type="color"
              class="component-palette-editor__picker"
              data-ref="input-palette-color"
              value="#3B82F6"
              aria-label="${escapeHtml(i18n.t('admin.canvases.field_palette_picker_aria'))}"
            />
            <input
              type="text"
              class="component-input component-palette-editor__hex-input"
              data-ref="input-palette-hex"
              maxlength="7"
              value="#3B82F6"
              placeholder="${escapeHtml(i18n.t('admin.canvases.field_palette_hex_placeholder'))}"
              autocomplete="off"
            />
            <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-palette-add">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
              <span>${escapeHtml(i18n.t('admin.canvases.action_add_color'))}</span>
            </button>
          </div>
          <p class="component-form-hint">${escapeHtml(i18n.t('admin.canvases.field_palette_hint'))}</p>
        </div>

        <div class="component-form-group${initialType !== 'secret' ? ' is-hidden' : ''}" data-ref="canvas-secret-bg-section">
          <label class="component-checkbox-row">
            <input type="checkbox" class="component-checkbox" data-ref="input-canvas-has-secret-bg" ${hasExistingSecretImage ? 'checked' : ''} />
            <div class="component-checkbox-row__content">
              <span class="component-checkbox-row__title">${escapeHtml(i18n.t('admin.canvases.field_secret_bg_enable'))}</span>
              <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('admin.canvases.field_secret_bg_desc'))}</span>
            </div>
          </label>
          <div class="component-form-subpanel${hasExistingSecretImage ? '' : ' is-hidden'}" data-ref="canvas-secret-bg-picker">
            <p class="component-form-hint" data-ref="canvas-secret-bg-hint">${escapeHtml(i18n.t('admin.canvases.field_secret_bg_hint', { height: initialHeight, width: initialWidth }))}</p>
            <div class="component-upload-row">
              <input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" class="is-hidden" data-ref="input-canvas-secret-bg-file" />
              <button type="button" class="component-button component-button--h34" data-ref="btn-canvas-pick-secret-bg">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#upload_file"></use></svg>
                <span data-ref="btn-canvas-pick-secret-bg-label">${escapeHtml(i18n.t(hasExistingSecretImage ? 'admin.canvases.action_change_secret_bg' : 'admin.canvases.action_pick_secret_bg'))}</span>
              </button>
              <span class="component-form-status" data-ref="canvas-secret-bg-status">${escapeHtml(hasExistingSecretImage ? i18n.t('admin.canvases.secret_bg_current', { height: initialHeight, width: initialWidth }) : '')}</span>
            </div>
          </div>
        </div>

        <label class="component-checkbox-row">
          <input type="checkbox" class="component-checkbox" data-ref="input-canvas-public" ${initialPublic ? 'checked' : ''} />
          <div class="component-checkbox-row__content">
            <span class="component-checkbox-row__title">${escapeHtml(i18n.t('admin.canvases.field_public'))}</span>
            <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('admin.canvases.field_public_desc'))}</span>
          </div>
        </label>

        <label class="component-checkbox-row">
          <input type="checkbox" class="component-checkbox" data-ref="input-canvas-active" ${initialActive ? 'checked' : ''} />
          <div class="component-checkbox-row__content">
            <span class="component-checkbox-row__title">${escapeHtml(i18n.t('admin.canvases.field_active'))}</span>
            <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('admin.canvases.field_active_desc'))}</span>
          </div>
        </label>

        <label class="component-checkbox-row">
          <input type="checkbox" class="component-checkbox" data-ref="input-canvas-closed" ${initialClosed ? 'checked' : ''} />
          <div class="component-checkbox-row__content">
            <span class="component-checkbox-row__title">${escapeHtml(i18n.t('admin.canvases.field_closed'))}</span>
            <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('admin.canvases.field_closed_desc'))}</span>
          </div>
        </label>
      </div>
    `;

    let langDropdown: DropdownController | null = null;
    let typeDropdown: DropdownController | null = null;

    const modal = openModal({
      bodyHtml,
      cancelText: i18n.t('common.cancel'),
      confirmText: isEdit ? i18n.t('admin.canvases.modal_edit_btn') : i18n.t('admin.canvases.modal_create_btn'),
      onClose: () => {
        langDropdown?.destroy();
        langDropdown = null;
        typeDropdown?.destroy();
        typeDropdown = null;
      },
      onConfirm: async (inst) => {
        inst.clearError();
        const activeNameInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-name"]');
        const activeDescInput = inst.body.querySelector<HTMLTextAreaElement>('[data-ref="input-canvas-description"]');
        translationsDraft[activeLang] = {
          description: activeDescInput?.value.trim() || '',
          name: activeNameInput?.value.trim() || '',
        };

        const baseEntry = translationsDraft[DEFAULT_LANGUAGE];
        const nameVal = (baseEntry?.name || '').trim();
        const descVal = (baseEntry?.description || '').trim();
        const widthVal = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-width"]')?.value);
        const heightVal = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-height"]')?.value);
        const priceUsdVal = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-price"]')?.value);
        const canvasTypeVal = selectedCanvasType;
        const isPublicVal = Boolean(inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-public"]')?.checked);
        const isActiveVal = Boolean(inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-active"]')?.checked);
        const isClosedVal = Boolean(inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-closed"]')?.checked);
        const hasSecretBgChecked = Boolean(inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-has-secret-bg"]')?.checked);

        if (nameVal.length < 2 || nameVal.length > 120) {
          switchLanguage(DEFAULT_LANGUAGE);
          inst.showError(i18n.t('admin.canvases.error_invalid_name'));
          return false;
        }
        if (!Number.isInteger(widthVal) || !Number.isInteger(heightVal) || widthVal < 10 || heightVal < 10 || widthVal > 2000 || heightVal > 2000) {
          inst.showError(i18n.t('admin.canvases.error_invalid_dimensions'));
          return false;
        }
        if (canvasTypeVal === 'logo' && (widthVal % LOGO_GRID_SIZE !== 0 || heightVal % LOGO_GRID_SIZE !== 0)) {
          inst.showError(i18n.t('admin.canvases.error_logo_dimensions_multiple'));
          return false;
        }
        const priceCents = canvasTypeVal === 'place' ? 0 : Math.round(priceUsdVal * 100);
        if (canvasTypeVal !== 'place' && (!Number.isFinite(priceUsdVal) || priceCents < 1 || priceCents > 100000)) {
          inst.showError(i18n.t('admin.canvases.error_invalid_price'));
          return false;
        }

        if (canvasTypeVal === 'secret' && hasSecretBgChecked) {
          if (pendingSecretDims && (pendingSecretDims.width !== widthVal || pendingSecretDims.height !== heightVal)) {
            inst.showError(
              i18n.t('admin.canvases.error_secret_dimensions_mismatch', {
                actualHeight: pendingSecretDims.height,
                actualWidth: pendingSecretDims.width,
                height: heightVal,
                width: widthVal,
              })
            );
            return false;
          }
          const needsNewSecretImage = !hasExistingSecretImage || (
            isEdit && existingCanvas !== null && (widthVal !== existingCanvas.width || heightVal !== existingCanvas.height)
          );
          if (needsNewSecretImage && !pendingSecretPngBlob) {
            inst.showError(i18n.t('admin.canvases.error_secret_bg_required', { height: heightVal, width: widthVal }));
            return false;
          }
        }

        if (canvasTypeVal === 'place' && (placePaletteDraft.length < MIN_PLACE_PALETTE_COLORS || placePaletteDraft.length > MAX_PLACE_PALETTE_COLORS)) {
          inst.showError(i18n.t('admin.canvases.error_palette_bounds', { max: MAX_PLACE_PALETTE_COLORS, min: MIN_PLACE_PALETTE_COLORS }));
          return false;
        }

        const cleanedTranslations: Record<string, { description: string | null; name: string }> = {};
        for (const [langCode, entry] of Object.entries(translationsDraft)) {
          const cleanName = entry.name.trim();
          const cleanDesc = entry.description.trim();
          if (cleanName.length >= 2 && cleanName.length <= 120) {
            cleanedTranslations[langCode] = {
              description: cleanDesc || null,
              name: cleanName,
            };
          }
        }

        const payload = {
          canvasType: canvasTypeVal,
          description: descVal,
          height: heightVal,
          isActive: isActiveVal,
          isClosed: isClosedVal,
          isPublic: isPublicVal,
          name: nameVal,
          placePalette: canvasTypeVal === 'place' ? [...placePaletteDraft] : undefined,
          pricePerPixelCents: priceCents,
          translations: cleanedTranslations,
          width: widthVal,
        };

        inst.setConfirmLoading(true);
        try {
          const endpoint = isEdit && existingCanvas
            ? `/api/admin/canvases/${encodeURIComponent(existingCanvas.uuid)}?app=${encodeURIComponent(scopeCode)}`
            : `/api/admin/canvases?app=${encodeURIComponent(scopeCode)}`;

          const res = isEdit
            ? await patchApi<{ canvas?: { uuid?: string }; message?: string; ok?: boolean }>(endpoint, payload)
            : await postApi<{ canvas?: { uuid?: string }; message?: string; ok?: boolean }>(endpoint, payload);

          if (!res.ok) {
            inst.showError(res.message || i18n.t('common.error'));
            inst.setConfirmLoading(false);
            return false;
          }

          const targetUuid = isEdit ? existingCanvas?.uuid : res.canvas?.uuid;

          if (canvasTypeVal === 'secret' && hasSecretBgChecked && pendingSecretPngBlob && targetUuid) {
            const uploadRes = await fetch(
              `/api/admin/canvases/${encodeURIComponent(targetUuid)}/secret-image?app=${encodeURIComponent(scopeCode)}`,
              {
                body: pendingSecretPngBlob,
                headers: { 'Content-Type': 'image/png' },
                method: 'POST',
              }
            );
            const uploadData = await uploadRes.json().catch(() => ({ ok: false }));
            if (!uploadRes.ok || !uploadData?.ok) {
              const uploadErr = uploadData?.error || uploadData?.message || i18n.t('admin.canvases.error_secret_upload');
              await loadCanvases();
              if (isEdit) {
                inst.showError(uploadErr);
                inst.setConfirmLoading(false);
                return false;
              }
              toast.success(i18n.t('admin.canvases.created_success'));
              toast.error(uploadErr);
              return true;
            }
          } else if (canvasTypeVal === 'secret' && !hasSecretBgChecked && hasExistingSecretImage && targetUuid) {
            const delRes = await deleteApi<{ message?: string; ok?: boolean }>(
              `/api/admin/canvases/${encodeURIComponent(targetUuid)}/secret-image?app=${encodeURIComponent(scopeCode)}`
            );
            if (!delRes.ok) {
              const delErr = delRes.message || i18n.t('admin.canvases.secret_remove_error');
              await loadCanvases();
              inst.showError(delErr);
              inst.setConfirmLoading(false);
              return false;
            }
          }

          toast.success(isEdit ? i18n.t('admin.canvases.updated_success') : i18n.t('admin.canvases.created_success'));
          await loadCanvases();
          return true;
        } catch {
          inst.showError(i18n.t('common.error'));
          inst.setConfirmLoading(false);
          return false;
        }
      },
      size: 'sm',
      title: isEdit ? i18n.t('admin.canvases.modal_edit_title') : i18n.t('admin.canvases.modal_create_title'),
    });

    const langDropdownWrapperEl = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-canvas-lang"]');
    const langSelectedTextEl = modal.body.querySelector<HTMLElement>('[data-ref="canvas-lang-selected-text"]');
    const langSearchEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-search-canvas-lang"]');
    const langListEl = modal.body.querySelector<HTMLElement>('[data-ref="list-canvas-langs"]');
    const langEmptyEl = modal.body.querySelector<HTMLElement>('[data-ref="empty-canvas-langs"]');
    const langPillsEl = modal.body.querySelector<HTMLElement>('[data-ref="canvas-lang-pills"]');
    const autoTranslateBtn = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-auto-translate"]');
    const autoTranslateLabelEl = modal.body.querySelector<HTMLElement>('[data-ref="btn-auto-translate-label"]');
    const nameInputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-name"]');
    const descInputEl = modal.body.querySelector<HTMLTextAreaElement>('[data-ref="input-canvas-description"]');
    const typeDropdownWrapperEl = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-canvas-type"]');
    const typeSelectedIconEl = modal.body.querySelector<SVGSVGElement>('[data-ref="canvas-type-selected-icon"]');
    const typeSelectedTextEl = modal.body.querySelector<HTMLElement>('[data-ref="canvas-type-selected-text"]');
    const widthInputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-width"]');
    const heightInputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-height"]');
    const dimensionsHintEl = modal.body.querySelector<HTMLElement>('[data-ref="canvas-dimensions-hint"]');
    const priceInputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-price"]');
    const placePaletteSectionEl = modal.body.querySelector<HTMLElement>('[data-ref="canvas-place-palette-section"]');
    const paletteCountEl = modal.body.querySelector<HTMLElement>('[data-ref="palette-count"]');
    const paletteChipListEl = modal.body.querySelector<HTMLElement>('[data-ref="palette-chip-list"]');
    const paletteColorInputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-palette-color"]');
    const paletteHexInputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-palette-hex"]');
    const paletteAddBtnEl = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-palette-add"]');
    const paletteResetBtnEl = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-palette-reset"]');
    const secretBgSectionEl = modal.body.querySelector<HTMLElement>('[data-ref="canvas-secret-bg-section"]');
    const secretBgCheckboxEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-has-secret-bg"]');
    const secretBgPickerEl = modal.body.querySelector<HTMLElement>('[data-ref="canvas-secret-bg-picker"]');
    const secretBgHintEl = modal.body.querySelector<HTMLElement>('[data-ref="canvas-secret-bg-hint"]');
    const secretBgFileInputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-secret-bg-file"]');
    const secretBgPickBtnEl = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-canvas-pick-secret-bg"]');
    const secretBgPickLabelEl = modal.body.querySelector<HTMLElement>('[data-ref="btn-canvas-pick-secret-bg-label"]');
    const secretBgStatusEl = modal.body.querySelector<HTMLElement>('[data-ref="canvas-secret-bg-status"]');

    renderIcons(modal.body);

    const syncDimensionsUi = () => {
      const isLogo = selectedCanvasType === 'logo';
      const stepVal = isLogo ? String(LOGO_GRID_SIZE) : '1';
      if (widthInputEl) widthInputEl.step = stepVal;
      if (heightInputEl) heightInputEl.step = stepVal;
      if (dimensionsHintEl) {
        dimensionsHintEl.textContent = i18n.t(
          isLogo ? 'admin.canvases.field_dimensions_hint_logo' : 'admin.canvases.field_dimensions_hint'
        );
      }
    };

    const syncPlacePaletteUi = () => {
      const isPlace = selectedCanvasType === 'place';
      placePaletteSectionEl?.classList.toggle('is-hidden', !isPlace);

      if (paletteCountEl) {
        paletteCountEl.textContent = i18n.t('admin.canvases.field_palette_count', {
          count: placePaletteDraft.length,
          max: MAX_PLACE_PALETTE_COLORS,
        });
      }

      if (paletteAddBtnEl) {
        paletteAddBtnEl.disabled = placePaletteDraft.length >= MAX_PLACE_PALETTE_COLORS;
      }

      if (!paletteChipListEl) return;

      const disableRemove = placePaletteDraft.length <= MIN_PLACE_PALETTE_COLORS;
      paletteChipListEl.innerHTML = placePaletteDraft
        .map((hex, idx) => `
          <span class="component-palette-editor__chip" data-ref="palette-chip-${idx}">
            <span class="component-palette-editor__swatch" data-color-hex="${escapeHtml(hex)}"></span>
            <span class="component-palette-editor__hex">${escapeHtml(hex)}</span>
            <button
              type="button"
              class="component-palette-editor__remove"
              data-ref="btn-palette-remove-${idx}"
              data-color-hex="${escapeHtml(hex)}"
              aria-label="${escapeHtml(i18n.t('admin.canvases.action_remove_color', { color: hex }))}"
              ${disableRemove ? 'disabled' : ''}
            >
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </span>
        `)
        .join('');

      paletteChipListEl.querySelectorAll<HTMLElement>('.component-palette-editor__swatch').forEach((swatch) => {
        const hex = swatch.getAttribute('data-color-hex') || '#000000';
        swatch.style.backgroundColor = hex;
      });

      renderIcons(paletteChipListEl);

      paletteChipListEl.querySelectorAll<HTMLButtonElement>('.component-palette-editor__remove').forEach((btn) => {
        btn.addEventListener('click', () => {
          modal.clearError();
          if (placePaletteDraft.length <= MIN_PLACE_PALETTE_COLORS) {
            modal.showError(i18n.t('admin.canvases.error_palette_min', { min: MIN_PLACE_PALETTE_COLORS }));
            return;
          }
          const hex = btn.getAttribute('data-color-hex') || '';
          placePaletteDraft = placePaletteDraft.filter((item) => item !== hex);
          syncPlacePaletteUi();
        });
      });
    };

    const addPaletteColorFromInput = () => {
      modal.clearError();
      if (placePaletteDraft.length >= MAX_PLACE_PALETTE_COLORS) {
        modal.showError(i18n.t('admin.canvases.error_palette_max', { max: MAX_PLACE_PALETTE_COLORS }));
        return;
      }
      const rawVal = (paletteHexInputEl?.value || paletteColorInputEl?.value || '').trim();
      const withHash = rawVal.startsWith('#') ? rawVal : `#${rawVal}`;
      if (!HEX_COLOR_REGEX.test(withHash)) {
        modal.showError(i18n.t('admin.canvases.error_invalid_color'));
        return;
      }
      const normalized = withHash.toUpperCase();
      if (placePaletteDraft.includes(normalized)) {
        modal.showError(i18n.t('admin.canvases.error_duplicate_color'));
        return;
      }
      placePaletteDraft.push(normalized);
      if (paletteColorInputEl) paletteColorInputEl.value = normalized;
      if (paletteHexInputEl) paletteHexInputEl.value = normalized;
      syncPlacePaletteUi();
    };

    paletteColorInputEl?.addEventListener('input', () => {
      const nextHex = paletteColorInputEl.value.trim().toUpperCase();
      if (HEX_COLOR_REGEX.test(nextHex) && paletteHexInputEl) {
        paletteHexInputEl.value = nextHex;
      }
    });

    paletteHexInputEl?.addEventListener('input', () => {
      const raw = paletteHexInputEl.value.trim();
      const withHash = raw.startsWith('#') ? raw : `#${raw}`;
      if (HEX_COLOR_REGEX.test(withHash) && paletteColorInputEl) {
        paletteColorInputEl.value = withHash.toUpperCase();
      }
    });

    paletteHexInputEl?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addPaletteColorFromInput();
      }
    });

    paletteAddBtnEl?.addEventListener('click', addPaletteColorFromInput);

    paletteResetBtnEl?.addEventListener('click', () => {
      modal.clearError();
      placePaletteDraft = [...DEFAULT_PLACE_PALETTE];
      syncPlacePaletteUi();
    });

    const getCurrentDims = () => {
      const w = Number(widthInputEl?.value);
      const h = Number(heightInputEl?.value);
      return {
        height: Number.isInteger(h) && h >= 10 ? h : initialHeight,
        width: Number.isInteger(w) && w >= 10 ? w : initialWidth,
      };
    };

    const syncSecretBgUi = () => {
      const isSecret = selectedCanvasType === 'secret';
      const isEnabled = Boolean(secretBgCheckboxEl?.checked);
      const dims = getCurrentDims();

      secretBgSectionEl?.classList.toggle('is-hidden', !isSecret);
      secretBgPickerEl?.classList.toggle('is-hidden', !isSecret || !isEnabled);

      if (secretBgHintEl) {
        secretBgHintEl.textContent = i18n.t('admin.canvases.field_secret_bg_hint', {
          height: dims.height,
          width: dims.width,
        });
      }

      if (secretBgPickLabelEl) {
        secretBgPickLabelEl.textContent = i18n.t(
          pendingSecretPngBlob || hasExistingSecretImage
            ? 'admin.canvases.action_change_secret_bg'
            : 'admin.canvases.action_pick_secret_bg'
        );
      }

      if (!secretBgStatusEl) return;

      secretBgStatusEl.classList.remove('component-form-status--error');
      if (pendingSecretDims && (pendingSecretDims.width !== dims.width || pendingSecretDims.height !== dims.height)) {
        secretBgStatusEl.classList.add('component-form-status--error');
        secretBgStatusEl.textContent = i18n.t('admin.canvases.error_secret_dimensions_mismatch', {
          actualHeight: pendingSecretDims.height,
          actualWidth: pendingSecretDims.width,
          height: dims.height,
          width: dims.width,
        });
      } else if (pendingSecretPngBlob && pendingSecretDims) {
        secretBgStatusEl.textContent = i18n.t('admin.canvases.secret_bg_selected', {
          height: pendingSecretDims.height,
          name: pendingSecretFileName,
          width: pendingSecretDims.width,
        });
      } else if (hasExistingSecretImage && existingCanvas) {
        if (dims.width !== existingCanvas.width || dims.height !== existingCanvas.height) {
          secretBgStatusEl.classList.add('component-form-status--error');
          secretBgStatusEl.textContent = i18n.t('admin.canvases.error_secret_bg_required', {
            height: dims.height,
            width: dims.width,
          });
        } else {
          secretBgStatusEl.textContent = i18n.t('admin.canvases.secret_bg_current', {
            height: existingCanvas.height,
            width: existingCanvas.width,
          });
        }
      } else {
        secretBgStatusEl.textContent = '';
      }
    };

    const validatePendingSecretFile = async (file: File) => {
      const dims = getCurrentDims();
      const decoded = await decodeExactSecretImageToPng(file, dims.width, dims.height);
      if (decoded.ok) {
        pendingSecretFile = file;
        pendingSecretFileName = file.name;
        pendingSecretDims = { height: decoded.height, width: decoded.width };
        pendingSecretPngBlob = decoded.blob;
      } else if (decoded.error === 'dimensions_mismatch') {
        pendingSecretFile = file;
        pendingSecretFileName = file.name;
        pendingSecretDims = { height: decoded.actualHeight, width: decoded.actualWidth };
        pendingSecretPngBlob = null;
      } else {
        pendingSecretFile = null;
        pendingSecretFileName = '';
        pendingSecretDims = null;
        pendingSecretPngBlob = null;
        modal.showError(i18n.t('admin.canvases.error_invalid_secret_file'));
      }
      syncSecretBgUi();
    };

    secretBgPickBtnEl?.addEventListener('click', () => {
      secretBgFileInputEl?.click();
    });

    secretBgFileInputEl?.addEventListener('change', async () => {
      const chosen = secretBgFileInputEl.files?.[0];
      secretBgFileInputEl.value = '';
      if (!chosen) return;
      modal.clearError();
      await validatePendingSecretFile(chosen);
    });

    secretBgCheckboxEl?.addEventListener('change', () => {
      modal.clearError();
      syncSecretBgUi();
    });

    const handleDimsChange = () => {
      if (pendingSecretFile) {
        void validatePendingSecretFile(pendingSecretFile);
      } else {
        syncSecretBgUi();
      }
    };

    widthInputEl?.addEventListener('input', handleDimsChange);
    heightInputEl?.addEventListener('input', handleDimsChange);

    if (!typeLocked && typeDropdownWrapperEl) {
      typeDropdown = setupDropdown(typeDropdownWrapperEl, {
        onSelect: (val) => {
          const nextType = val === 'secret' ? 'secret' : (val === 'place' ? 'place' : 'logo');
          selectedCanvasType = nextType;
          const meta = getCanvasTypeMeta(nextType);
          if (typeSelectedTextEl) {
            typeSelectedTextEl.textContent = meta.label;
          }
          const iconUse = typeSelectedIconEl?.querySelector('use');
          if (iconUse) {
            iconUse.setAttribute('href', `/icons.svg#${meta.icon}`);
          }
          typeDropdownWrapperEl.querySelectorAll('.component-menu__item').forEach((item) => {
            item.classList.toggle('is-active', item.getAttribute('data-value') === nextType);
          });
          if (priceInputEl) {
            if (nextType === 'place') {
              priceInputEl.value = '0.00';
              priceInputEl.disabled = true;
            } else {
              priceInputEl.disabled = false;
              if (nextType === 'secret') {
                priceInputEl.value = '1.00';
              } else if (priceInputEl.value === '1.00' || priceInputEl.value === '0.00') {
                priceInputEl.value = '0.50';
              }
            }
          }
          syncDimensionsUi();
          syncPlacePaletteUi();
          syncSecretBgUi();
        },
      });
    }

    syncDimensionsUi();
    syncPlacePaletteUi();
    syncSecretBgUi();

    const renderLangMenu = (filter = '') => {
      const filtered = getFilteredLangs(filter);
      if (langEmptyEl) {
        langEmptyEl.classList.toggle('is-hidden', filtered.length > 0);
      }
      if (langListEl) {
        langListEl.innerHTML = renderLangMenuItemsHtml(filter);
        renderIcons(langListEl);
      }
    };

    const renderLangPills = () => {
      if (!langPillsEl) return;
      const codes = new Set<string>([DEFAULT_LANGUAGE, activeLang]);
      for (const [code, entry] of Object.entries(translationsDraft)) {
        if (entry.name.trim() || entry.description.trim()) {
          codes.add(code);
        }
      }
      langPillsEl.innerHTML = Array.from(codes)
        .map((code) => {
          const isActive = code === activeLang;
          return `<button type="button" class="component-lang-pill${isActive ? ' is-active' : ''}" data-ref="btn-lang-pill-${escapeHtml(code)}" data-lang-code="${escapeHtml(code)}">${escapeHtml(code)}</button>`;
        })
        .join('');

      langPillsEl.querySelectorAll<HTMLButtonElement>('[data-lang-code]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextLang = btn.getAttribute('data-lang-code');
          if (nextLang) {
            switchLanguage(nextLang);
          }
        });
      });

      if (langSelectedTextEl) {
        langSelectedTextEl.textContent = getLangDisplayLabel(activeLang);
      }
      renderLangMenu(langSearchEl?.value || '');
    };

    const syncCurrentLangDraft = () => {
      translationsDraft[activeLang] = {
        description: descInputEl?.value || '',
        name: nameInputEl?.value || '',
      };
      renderLangPills();
    };

    const switchLanguage = (nextLang: string) => {
      const cleanNext = nextLang.trim().toLowerCase();
      if (!cleanNext) return;
      translationsDraft[activeLang] = {
        description: descInputEl?.value || '',
        name: nameInputEl?.value || '',
      };
      activeLang = cleanNext;
      const targetDraft = translationsDraft[activeLang] || { description: '', name: '' };
      if (nameInputEl) {
        nameInputEl.value = targetDraft.name;
        nameInputEl.placeholder = activeLang === DEFAULT_LANGUAGE
          ? i18n.t('admin.canvases.field_name_placeholder')
          : i18n.t('admin.canvases.field_name_optional_placeholder');
      }
      if (descInputEl) {
        descInputEl.value = targetDraft.description;
      }
      renderLangPills();
    };

    nameInputEl?.addEventListener('input', syncCurrentLangDraft);
    descInputEl?.addEventListener('input', syncCurrentLangDraft);
    langSearchEl?.addEventListener('input', () => {
      renderLangMenu(langSearchEl.value);
    });
    langDropdown = setupDropdown(langDropdownWrapperEl, {
      onClose: () => {
        if (langSearchEl) {
          langSearchEl.value = '';
        }
        renderLangMenu('');
      },
      onSelect: (langCode) => {
        if (langCode) {
          switchLanguage(langCode);
        }
      },
    });

    autoTranslateBtn?.addEventListener('click', async () => {
      modal.clearError();
      translationsDraft[activeLang] = {
        description: descInputEl?.value || '',
        name: nameInputEl?.value || '',
      };

      const baseEntry = translationsDraft[DEFAULT_LANGUAGE];
      const baseName = (baseEntry?.name || '').trim();
      const baseDesc = (baseEntry?.description || '').trim();
      if (baseName.length < 2 || baseName.length > 120) {
        switchLanguage(DEFAULT_LANGUAGE);
        modal.showError(i18n.t('admin.canvases.error_invalid_name'));
        return;
      }

      const allTargetLangs = AVAILABLE_LANGUAGES.map((l) => l.code);

      autoTranslateBtn.disabled = true;
      if (autoTranslateLabelEl) {
        autoTranslateLabelEl.textContent = i18n.t('admin.canvases.action_translating');
      }

      try {
        const res = await postApi<{
          message?: string;
          ok?: boolean;
          translations?: Record<string, { description: string | null; name: string }>;
        }>(`/api/admin/canvases/translate?app=${encodeURIComponent(scopeCode)}`, {
          description: baseDesc,
          name: baseName,
          sourceLang: DEFAULT_LANGUAGE,
          targetLangs: allTargetLangs,
        });

        if (!res.ok || !res.translations) {
          modal.showError(res.message || i18n.t('admin.canvases.translate_error'));
          return;
        }

        let appliedCount = 0;
        for (const [langCode, entry] of Object.entries(res.translations)) {
          const cleanCode = langCode.trim().toLowerCase();
          const cleanName = typeof entry?.name === 'string' ? entry.name.trim() : '';
          if (!cleanName) {
            continue;
          }
          translationsDraft[cleanCode] = {
            description: typeof entry?.description === 'string' ? entry.description.trim() : '',
            name: cleanName,
          };
          appliedCount += 1;
        }

        if (translationsDraft[activeLang]) {
          if (nameInputEl) nameInputEl.value = translationsDraft[activeLang].name;
          if (descInputEl) descInputEl.value = translationsDraft[activeLang].description;
        }

        renderLangPills();
        if (appliedCount > 0) {
          toast.success(i18n.t('admin.canvases.translate_success', { count: appliedCount }));
        } else {
          modal.showError(i18n.t('admin.canvases.translate_error'));
        }
      } catch {
        modal.showError(i18n.t('admin.canvases.translate_error'));
      } finally {
        autoTranslateBtn.disabled = false;
        if (autoTranslateLabelEl) {
          autoTranslateLabelEl.textContent = i18n.t('admin.canvases.action_auto_translate');
        }
      }
    });

    renderLangPills();
  };

  const syncSelectedRowClasses = () => {
    if (!tbodyEl) return;
    tbodyEl.querySelectorAll<HTMLTableRowElement>('tr[data-canvas-uuid]').forEach((row) => {
      const uuid = row.getAttribute('data-canvas-uuid');
      row.classList.toggle('is-selected', selectedUuid !== null && selectedUuid === uuid);
    });
    syncSelectionHeader();
  };

  const buildCanvasRowsHtml = (batch: AdminCanvasItem[]) => batch.map((canvas) => {
    let statusLabel = i18n.t('admin.canvases.status_active');
    if (!canvas.is_active) {
      statusLabel = i18n.t('admin.canvases.status_inactive');
    } else if (canvas.is_closed) {
      statusLabel = i18n.t('admin.canvases.status_closed');
    }
    const visibilityLabel = canvas.is_public ? i18n.t('admin.canvases.visibility_public') : i18n.t('admin.canvases.visibility_hidden');
    const isSecret = canvas.canvas_type === 'secret';
    const isPlace = canvas.canvas_type === 'place';
    const typeLabel = isSecret
      ? i18n.t('admin.canvases.type_secret')
      : (isPlace ? i18n.t('admin.canvases.type_place') : i18n.t('admin.canvases.type_logo'));
    const priceBadgeText = isPlace
      ? i18n.t('admin.canvases.price_free')
      : `${formatUsdCents(canvas.price_per_pixel_cents)} USD`;
    const secretImgStatusHtml = isSecret
      ? `<span class="component-badge component-badge--sm">${escapeHtml(canvas.has_secret_image ? i18n.t('admin.canvases.secret_image_ready') : i18n.t('admin.canvases.secret_image_missing'))}</span>`
      : '';
    const subText = canvas.description || canvas.uuid;
    const isSelected = selectedUuid === canvas.uuid;

    return `
      <tr data-ref="canvas-row-${escapeHtml(canvas.uuid)}" data-canvas-uuid="${escapeHtml(canvas.uuid)}" data-selectable="true" class="${isSelected ? 'is-selected' : ''}">
        <td class="component-table__cell--pl20 component-table__cell--truncate">
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(canvas.name)}">${escapeHtml(canvas.name)}</span>
            <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(subText)}">${escapeHtml(subText)}</span>
          </div>
        </td>
        <td>
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm">${escapeHtml(typeLabel)}</span>
            ${secretImgStatusHtml}
          </div>
        </td>
        <td>
          <div class="component-table__badge-stack">
            <span class="component-badge component-badge--sm">${escapeHtml(`${canvas.width} × ${canvas.height} px`)}</span>
            <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.canvases.occupancy_meta', { logos: canvas.placement_count, placed: canvas.placed_pixels }))}</span>
          </div>
        </td>
        <td>
          <span class="component-badge component-badge--sm">${escapeHtml(priceBadgeText)}</span>
        </td>
        <td>
          <span class="component-badge component-badge--sm">${escapeHtml(visibilityLabel)}</span>
        </td>
        <td class="component-table__cell--pr20">
          <span class="component-badge component-badge--sm">${escapeHtml(statusLabel)}</span>
        </td>
      </tr>
    `;
  }).join('');

  const renderRows = () => {
    if (!tbodyEl) return;

    if (canvasesCache.length === 0) {
      tbodyEl.innerHTML = '';
      tableEl?.classList.add('is-hidden');
      if (tableWrapper) {
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'canvases-empty-state',
          desc: i18n.t('admin.canvases.empty_desc'),
          graphicType: 'canvases',
          isTable: true,
          title: i18n.t('admin.canvases.empty_title'),
        });
      }
      selectedUuid = null;
      syncSelectionHeader();
      return;
    }

    tableEl?.classList.remove('is-hidden');
    if (tableWrapper) {
      removeEmptyState(tableWrapper, 'canvases-empty-state');
    }

    tbodyEl.innerHTML = buildCanvasRowsHtml(canvasesCache);
    syncSelectionHeader();
  };

  const scrollController = setupInfiniteScroll({
    hasMore: () => hasMore,
    loadingText: i18n.t('common.loading'),
    onLoadMore: async () => {
      await loadCanvases(false);
    },
    root: scrollableEl,
    sentinel: sentinelEl,
  });

  const loadCanvases = async (reset = true) => {
    const currentSeq = reset ? ++requestSeq : requestSeq;
    const reqOffset = reset ? 0 : canvasesCache.length;
    if (reset) {
      hasMore = false;
    }
    try {
      const searchParam = activeSearchQuery ? `&search=${encodeURIComponent(activeSearchQuery)}` : '';
      const res = await getApi<{
        appBaseUrl?: string;
        canvases?: AdminCanvasItem[];
        hasMore?: boolean;
        ok?: boolean;
      }>(`/api/admin/canvases?app=${encodeURIComponent(scopeCode)}&limit=${CANVASES_PAGE_SIZE}&offset=${reqOffset}${searchParam}`);

      if (currentSeq !== requestSeq) return;

      if (res.ok && Array.isArray(res.canvases)) {
        appBaseUrl = res.appBaseUrl || '';
        if (reset) {
          canvasesCache = res.canvases;
          if (selectedUuid && !canvasesCache.some((c) => c.uuid === selectedUuid)) {
            selectedUuid = null;
          }
          renderRows();
          hasMore = Boolean(res.hasMore);
        } else {
          const seen = new Set(canvasesCache.map((c) => c.uuid));
          const incoming = res.canvases.filter((c) => !seen.has(c.uuid));
          if (incoming.length > 0) {
            canvasesCache.push(...incoming);
            tbodyEl?.insertAdjacentHTML('beforeend', buildCanvasRowsHtml(incoming));
          }
          hasMore = Boolean(res.hasMore) && incoming.length > 0;
        }
      }
    } catch {
      if (currentSeq !== requestSeq) return;
      hasMore = false;
      toast.error(i18n.t('common.error'));
    }
    scrollController.refresh();
  };

  btnToggleSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (!searchToolbar) return;
    const isClosed = searchToolbar.classList.contains('is-hidden');
    searchToolbar.classList.toggle('is-hidden', !isClosed);
    if (isClosed && searchInput) {
      setTimeout(() => searchInput.focus(), 50);
    }
  });

  const hideSearchToolbar = () => {
    if (!searchToolbar) return;
    searchToolbar.classList.add('is-hidden');
    if (searchInput && searchInput.value) {
      searchInput.value = '';
      btnClearSearch?.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadCanvases(true);
    }
  };

  btnClearSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (searchInput) {
      searchInput.value = '';
      btnClearSearch.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadCanvases(true);
      searchInput.focus();
    }
  });

  searchInput?.addEventListener('input', () => {
    const query = searchInput.value.trim();
    if (btnClearSearch) {
      btnClearSearch.classList.toggle('is-hidden', query.length === 0);
    }
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
    }
    searchDebounceTimer = setTimeout(() => {
      activeSearchQuery = query;
      void loadCanvases(true);
    }, 250);
  });

  tbodyEl?.addEventListener('click', (e: MouseEvent) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLTableRowElement>('tr[data-canvas-uuid]');
    if (!row) return;
    const uuid = row.getAttribute('data-canvas-uuid');
    if (!uuid) return;
    selectedUuid = selectedUuid === uuid ? null : uuid;
    syncSelectedRowClasses();
  });

  const handleDocumentKeyDown = (e: KeyboardEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      return;
    }
    if (e.key === 'Escape') {
      if (selectedUuid !== null) {
        selectedUuid = null;
        syncSelectedRowClasses();
      } else if (searchToolbar && !searchToolbar.classList.contains('is-hidden')) {
        hideSearchToolbar();
      }
    }
  };
  document.addEventListener('keydown', handleDocumentKeyDown);

  const handleDocumentClick = (e: MouseEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('click', handleDocumentClick);
      return;
    }
    if (!searchToolbar || searchToolbar.classList.contains('is-hidden')) return;
    const target = e.target as Node | null;
    if (!target) return;
    if (!searchToolbar.contains(target) && !btnToggleSearch?.contains(target)) {
      searchToolbar.classList.add('is-hidden');
    }
  };
  document.addEventListener('click', handleDocumentClick);

  registerViewCleanup(container, () => {
    scrollController.destroy();
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    document.removeEventListener('keydown', handleDocumentKeyDown);
    document.removeEventListener('click', handleDocumentClick);
  });

  btnCreate?.addEventListener('click', () => {
    openCanvasFormModal(null);
  });

  btnSecretImageSelected?.addEventListener('click', () => {
    const selected = getSelectedCanvas();
    if (!selected || selected.canvas_type !== 'secret') return;
    secretFileInput?.click();
  });

  secretFileInput?.addEventListener('change', async () => {
    const selected = getSelectedCanvas();
    const file = secretFileInput.files?.[0];
    secretFileInput.value = '';
    if (!selected || !file) return;

    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      toast.error(i18n.t('admin.canvases.error_invalid_secret_file'));
      return;
    }

    if (btnSecretImageSelected) {
      const processingLabel = i18n.t('admin.canvases.secret_upload_processing');
      btnSecretImageSelected.disabled = true;
      btnSecretImageSelected.classList.add('is-loading');
      btnSecretImageSelected.setAttribute('data-tooltip', processingLabel);
      btnSecretImageSelected.setAttribute('aria-label', processingLabel);
    }

    try {
      const targetW = Math.max(10, Number(selected.width) || 100);
      const targetH = Math.max(10, Number(selected.height) || 100);
      const decoded = await decodeExactSecretImageToPng(file, targetW, targetH);
      if (!decoded.ok) {
        if (decoded.error === 'dimensions_mismatch') {
          toast.error(
            i18n.t('admin.canvases.error_secret_dimensions_mismatch', {
              actualHeight: decoded.actualHeight,
              actualWidth: decoded.actualWidth,
              height: targetH,
              width: targetW,
            })
          );
        } else {
          toast.error(i18n.t('admin.canvases.error_invalid_secret_file'));
        }
        return;
      }

      const uploadRes = await fetch(
        `/api/admin/canvases/${encodeURIComponent(selected.uuid)}/secret-image?app=${encodeURIComponent(scopeCode)}`,
        {
          body: decoded.blob,
          headers: { 'Content-Type': 'image/png' },
          method: 'POST',
        }
      );
      const data = await uploadRes.json().catch(() => ({ ok: false }));
      if (!uploadRes.ok || !data?.ok) {
        toast.error(data?.error || data?.message || i18n.t('admin.canvases.error_secret_upload'));
        return;
      }

      toast.success(i18n.t('admin.canvases.secret_upload_success', { height: targetH, width: targetW }));
      await loadCanvases();
    } catch {
      toast.error(i18n.t('admin.canvases.error_secret_upload'));
    } finally {
      if (btnSecretImageSelected) {
        const defaultLabel = i18n.t('admin.canvases.action_upload_secret');
        btnSecretImageSelected.disabled = false;
        btnSecretImageSelected.classList.remove('is-loading');
        btnSecretImageSelected.setAttribute('data-tooltip', defaultLabel);
        btnSecretImageSelected.setAttribute('aria-label', defaultLabel);
      }
    }
  });

  btnEditSelected?.addEventListener('click', () => {
    const selected = getSelectedCanvas();
    if (!selected) return;
    openCanvasFormModal(selected);
  });

  btnCloseSelected?.addEventListener('click', () => {
    const selected = getSelectedCanvas();
    if (!selected) return;
    const nextClosed = !selected.is_closed;

    openConfirmModal({
      confirmText: nextClosed ? i18n.t('admin.canvases.action_close') : i18n.t('admin.canvases.action_reopen'),
      description: nextClosed
        ? i18n.t('admin.canvases.confirm_close_desc', { name: selected.name })
        : i18n.t('admin.canvases.confirm_reopen_desc', { name: selected.name }),
      isDanger: false,
      onConfirm: async () => {
        const res = await patchApi<{ message?: string; ok?: boolean }>(
          `/api/admin/canvases/${encodeURIComponent(selected.uuid)}/closed?app=${encodeURIComponent(scopeCode)}`,
          { isClosed: nextClosed }
        );
        if (!res.ok) {
          toast.error(res.message || i18n.t('common.error'));
          return false;
        }
        toast.success(nextClosed ? i18n.t('admin.canvases.closed_success') : i18n.t('admin.canvases.reopened_success'));
        await loadCanvases();
        return true;
      },
      title: nextClosed ? i18n.t('admin.canvases.confirm_close_title') : i18n.t('admin.canvases.confirm_reopen_title'),
    });
  });

  btnToggleSelected?.addEventListener('click', () => {
    const selected = getSelectedCanvas();
    if (!selected) return;
    const nextActive = !selected.is_active;

    openConfirmModal({
      confirmText: nextActive ? i18n.t('admin.canvases.action_enable') : i18n.t('admin.canvases.action_disable'),
      description: nextActive
        ? i18n.t('admin.canvases.confirm_enable_desc', { name: selected.name })
        : i18n.t('admin.canvases.confirm_disable_desc', { name: selected.name }),
      isDanger: !nextActive,
      onConfirm: async () => {
        const res = await patchApi<{ message?: string; ok?: boolean }>(
          `/api/admin/canvases/${encodeURIComponent(selected.uuid)}/status?app=${encodeURIComponent(scopeCode)}`,
          { isActive: nextActive }
        );
        if (!res.ok) {
          toast.error(res.message || i18n.t('common.error'));
          return false;
        }
        toast.success(nextActive ? i18n.t('admin.canvases.enabled_success') : i18n.t('admin.canvases.disabled_success'));
        await loadCanvases();
        return true;
      },
      title: nextActive ? i18n.t('admin.canvases.confirm_enable_title') : i18n.t('admin.canvases.confirm_disable_title'),
    });
  });

  await loadCanvases();

  return container;
}

export {
  createCanvasesView
};
