import { openDeleteConfirmModal } from '../components/modal-dialogs.js';
import { openModal } from '../components/modal.component.js';
import { i18n } from '../i18n/i18n.service.js';
import { deleteApi, getApi, postApi, postFormApi, putApi } from '../services/api.service.js';
import { renderIcons } from '../services/icon.service.js';
import { showToast } from '../services/toast.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState } from '../utils/dom.util.js';

type CanvasLifecycleState = 'SCHEDULED' | 'ACTIVE' | 'ARCHIVED';

type CanvasVisibilityMode = 'HIDDEN' | 'VISIBLE_ON_START' | 'ALWAYS_VISIBLE';

interface AdminCanvasRecord {
  createdAt: string;
  description: string | null;
  endDate: string | null;
  height: number;
  id: number;
  isActive: boolean;
  isVisible: boolean;
  lifecycleState: CanvasLifecycleState;
  name: string;
  palette: string[];
  pixelBatchLimit: number;
  startDate: string | null;
  status: string;
  thumbnailUrl: string | null;
  updatedAt: string;
  uuid: string;
  visibilityMode: CanvasVisibilityMode;
  width: number;
}

const DEFAULT_PALETTE = [
  '#000000',
  '#1D2B53',
  '#7E2553',
  '#008751',
  '#AB5236',
  '#5F574F',
  '#C2C3C7',
  '#FFF1E8',
  '#FF004D',
  '#FFA300',
  '#FFEC27',
  '#00E436',
  '#29ADFF',
  '#83769C',
  '#FF77A8',
  '#FFCCAA',
];

const HEX_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;

function padTwo(val: number): string {
  return String(val).padStart(2, '0');
}

function isoToLocalInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${padTwo(d.getMonth() + 1)}-${padTwo(d.getDate())}T${padTwo(d.getHours())}:${padTwo(d.getMinutes())}`;
}

function localInputValueToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function formatDateDisplay(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(i18n.getLanguage() || 'en', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getLifecycleLabel(state: CanvasLifecycleState): string {
  if (state === 'SCHEDULED') return i18n.t('admin.canvases.lifecycle_scheduled');
  if (state === 'ARCHIVED') return i18n.t('admin.canvases.lifecycle_archived');
  return i18n.t('admin.canvases.lifecycle_active');
}

function getLifecycleBadgeClass(state: CanvasLifecycleState): string {
  if (state === 'SCHEDULED') return 'component-badge--scheduled';
  if (state === 'ARCHIVED') return 'component-badge--archived';
  return 'component-badge--success';
}

function getVisibilityLabel(mode: CanvasVisibilityMode): string {
  if (mode === 'HIDDEN') return i18n.t('admin.canvases.visibility_hidden');
  if (mode === 'VISIBLE_ON_START') return i18n.t('admin.canvases.visibility_visible_on_start');
  return i18n.t('admin.canvases.visibility_always_visible');
}

function getVisibilityBadgeClass(mode: CanvasVisibilityMode): string {
  if (mode === 'HIDDEN') return 'component-badge--hidden';
  if (mode === 'VISIBLE_ON_START') return 'component-badge--neutral';
  return 'component-badge--success';
}

function renderThumbnailMarkup(url: string | null, small = true): string {
  const sizeClass = small ? 'component-thumb--sm' : 'component-thumb--preview';
  if (url) {
    return `
      <div class="component-thumb ${sizeClass}" data-ref="thumb-box">
        <img class="component-thumb__img" src="${escapeHtml(url)}" alt="${escapeHtml(i18n.t('admin.canvases.thumbnail_alt'))}" loading="lazy" />
      </div>
    `;
  }
  return `
    <div class="component-thumb ${sizeClass}" data-ref="thumb-box">
      <div class="component-thumb__empty">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#photo_library"></use></svg>
      </div>
    </div>
  `;
}

async function createAdminCanvasesView(): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'canvases-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="canvases-card">
      <div class="component-block__header" data-ref="canvases-header">
        <div class="component-title-badge" data-ref="canvases-title-badge">
          <h1 class="component-title-badge__text" data-ref="canvases-title">${i18n.t('admin.canvases.title')}</h1>
          <span class="component-badge component-badge--neutral component-badge--sm is-hidden" data-ref="canvases-selected-badge"></span>
        </div>
        <div class="component-block__actions" data-ref="canvases-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="canvases-selection-actions">
            <button type="button" class="component-button component-button--h36 component-button--secondary" data-ref="btn-edit-selected">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#edit"></use></svg>
              <span>${i18n.t('admin.canvases.edit_btn')}</span>
            </button>
            <button type="button" class="component-button component-button--h36 component-button--danger" data-ref="btn-delete-selected">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#delete"></use></svg>
              <span>${i18n.t('admin.canvases.delete_btn')}</span>
            </button>
            <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-clear-selection" data-tooltip="${escapeHtml(i18n.t('admin.canvases.clear_selection'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.clear_selection'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-refresh-canvases" data-tooltip="${escapeHtml(i18n.t('common.refresh'))}" aria-label="${escapeHtml(i18n.t('common.refresh'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#refresh"></use></svg>
          </button>
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
          <button type="button" class="component-button component-button--h40 component-button--black" data-ref="btn-create-canvas">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
            <span>${i18n.t('admin.canvases.create_btn')}</span>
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
              <input class="component-search__input" data-ref="canvases-search-input" type="text" placeholder="${escapeHtml(i18n.t('admin.canvases.search_placeholder'))}" maxlength="120" autocomplete="off" />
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
            <thead class="component-table__head" data-ref="canvases-thead">
              <tr>
                <th class="component-table__cell--pl20" data-ref="th-canvas">${i18n.t('admin.canvases.col_canvas')}</th>
                <th data-ref="th-dimensions">${i18n.t('admin.canvases.col_dimensions')}</th>
                <th data-ref="th-lifecycle">${i18n.t('admin.canvases.col_lifecycle')}</th>
                <th data-ref="th-visibility">${i18n.t('admin.canvases.col_visibility')}</th>
                <th data-ref="th-schedule">${i18n.t('admin.canvases.col_schedule')}</th>
                <th class="component-table__cell--pr20" data-ref="th-actions">${i18n.t('admin.canvases.col_actions')}</th>
              </tr>
            </thead>
            <tbody class="component-table__body" data-ref="canvases-tbody"></tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  const tbody = container.querySelector<HTMLElement>('[data-ref="canvases-tbody"]');
  const tableEl = container.querySelector<HTMLElement>('[data-ref="canvases-table"]');
  const tableWrapper = container.querySelector<HTMLElement>('[data-ref="canvases-table-wrapper"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="canvases-search-input"]');
  const btnClearSearch = container.querySelector<HTMLElement>('[data-ref="btn-clear-search"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const btnRefresh = container.querySelector<HTMLButtonElement>('[data-ref="btn-refresh-canvases"]');
  const btnCreateCanvas = container.querySelector<HTMLButtonElement>('[data-ref="btn-create-canvas"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="canvases-search-toolbar"]');
  const selectedBadge = container.querySelector<HTMLElement>('[data-ref="canvases-selected-badge"]');
  const selectionActions = container.querySelector<HTMLElement>('[data-ref="canvases-selection-actions"]');
  const btnEditSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-edit-selected"]');
  const btnDeleteSelected = container.querySelector<HTMLButtonElement>('[data-ref="btn-delete-selected"]');
  const btnClearSelection = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-selection"]');

  let allCanvases: AdminCanvasRecord[] = [];
  let displayedCanvases: AdminCanvasRecord[] = [];
  let selectedUuid: string | null = null;

  const updateSelectionUI = (): void => {
    if (selectedUuid) {
      if (selectedBadge) {
        selectedBadge.textContent = i18n.t('admin.canvases.selected_count', { count: 1 });
        selectedBadge.classList.remove('is-hidden');
      }
      selectionActions?.classList.remove('is-hidden');
      btnToggleSearch?.classList.add('is-hidden');
    } else {
      selectedBadge?.classList.add('is-hidden');
      selectionActions?.classList.add('is-hidden');
      btnToggleSearch?.classList.remove('is-hidden');
    }
    renderIcons(container);
  };

  const applyFilter = (): void => {
    const query = (searchInput?.value || '').trim().toLowerCase();
    if (btnClearSearch) {
      btnClearSearch.classList.toggle('is-hidden', query.length === 0);
    }

    if (!query) {
      renderRows(allCanvases, false);
      return;
    }

    const filtered = allCanvases.filter((item) => {
      const name = item.name.toLowerCase();
      const desc = (item.description || '').toLowerCase();
      const uuid = item.uuid.toLowerCase();
      const lifecycle = getLifecycleLabel(item.lifecycleState).toLowerCase();
      const visibility = getVisibilityLabel(item.visibilityMode).toLowerCase();
      return (
        name.includes(query) ||
        desc.includes(query) ||
        uuid.includes(query) ||
        item.lifecycleState.toLowerCase().includes(query) ||
        item.visibilityMode.toLowerCase().includes(query) ||
        lifecycle.includes(query) ||
        visibility.includes(query)
      );
    });

    renderRows(filtered, true);
  };

  const openCanvasFormModal = (existing: AdminCanvasRecord | null): void => {
    const isEdit = Boolean(existing);
    let paletteColors = existing && existing.palette.length > 0 ? [...existing.palette] : [...DEFAULT_PALETTE];
    let pendingFile: File | null = null;
    let removeExistingThumbnail = false;
    let previewObjectUrl: string | null = null;

    const currentPreviewUrl = existing?.thumbnailUrl || null;

    const modalBodyHtml = `
      <form class="component-modal-form" data-ref="canvas-form">
        <label class="field">
          <input type="text" class="field-input" data-ref="input-canvas-name" maxlength="120" value="${escapeHtml(existing?.name || '')}" placeholder=" " required />
          <span class="field-label">${i18n.t('admin.canvases.field_name')}</span>
        </label>

        <label class="field">
          <input type="text" class="field-input" data-ref="input-canvas-desc" maxlength="500" value="${escapeHtml(existing?.description || '')}" placeholder=" " />
          <span class="field-label">${i18n.t('admin.canvases.field_description')}</span>
        </label>

        <div class="component-form-grid component-form-grid--3">
          <label class="field">
            <input type="number" class="field-input" data-ref="input-canvas-width" min="16" max="4096" step="1" value="${existing ? existing.width : 512}" placeholder=" " required />
            <span class="field-label">${i18n.t('admin.canvases.field_width')}</span>
          </label>
          <label class="field">
            <input type="number" class="field-input" data-ref="input-canvas-height" min="16" max="4096" step="1" value="${existing ? existing.height : 512}" placeholder=" " required />
            <span class="field-label">${i18n.t('admin.canvases.field_height')}</span>
          </label>
          <label class="field">
            <input type="number" class="field-input" data-ref="input-canvas-batch" min="1" max="1000" step="1" value="${existing ? existing.pixelBatchLimit : 16}" placeholder=" " required />
            <span class="field-label">${i18n.t('admin.canvases.field_batch_limit')}</span>
          </label>
        </div>

        <div>
          <span class="component-field-label">${i18n.t('admin.canvases.field_visibility')}</span>
          <label class="field">
            <select class="field-input" data-ref="select-canvas-visibility">
              <option value="ALWAYS_VISIBLE" ${(existing?.visibilityMode || 'ALWAYS_VISIBLE') === 'ALWAYS_VISIBLE' ? 'selected' : ''}>${i18n.t('admin.canvases.visibility_always_visible')}</option>
              <option value="VISIBLE_ON_START" ${existing?.visibilityMode === 'VISIBLE_ON_START' ? 'selected' : ''}>${i18n.t('admin.canvases.visibility_visible_on_start')}</option>
              <option value="HIDDEN" ${existing?.visibilityMode === 'HIDDEN' ? 'selected' : ''}>${i18n.t('admin.canvases.visibility_hidden')}</option>
            </select>
          </label>
        </div>

        <div class="component-form-grid component-form-grid--2">
          <div>
            <span class="component-field-label">${i18n.t('admin.canvases.field_start_date')}</span>
            <label class="field">
              <input type="datetime-local" class="field-input" data-ref="input-canvas-start" value="${escapeHtml(isoToLocalInputValue(existing?.startDate || null))}" />
            </label>
          </div>
          <div>
            <span class="component-field-label">${i18n.t('admin.canvases.field_end_date')}</span>
            <label class="field">
              <input type="datetime-local" class="field-input" data-ref="input-canvas-end" value="${escapeHtml(isoToLocalInputValue(existing?.endDate || null))}" />
            </label>
          </div>
        </div>

        <div class="component-palette-editor" data-ref="palette-editor">
          <div class="component-palette-editor__header">
            <span class="component-field-label" style="margin-bottom:0;">${i18n.t('admin.canvases.field_palette')}</span>
            <div class="component-palette-editor__meta">
              <span class="component-palette-editor__count" data-ref="palette-count"></span>
            </div>
          </div>
          <div class="component-palette-editor__list" data-ref="palette-list"></div>
          <div class="component-palette-editor__controls">
            <input type="color" class="component-palette-editor__picker" data-ref="palette-color-picker" value="#FF004D" />
            <input type="text" class="field-input component-palette-editor__hex-input" data-ref="palette-hex-input" maxlength="7" value="#FF004D" placeholder="${escapeHtml(i18n.t('admin.canvases.placeholder_hex'))}" />
            <button type="button" class="component-button component-button--h36 component-button--secondary" data-ref="btn-add-palette-color">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
              <span>${i18n.t('admin.canvases.add_color')}</span>
            </button>
          </div>
        </div>

        <div>
          <span class="component-field-label">${i18n.t('admin.canvases.field_thumbnail')}</span>
          <div class="component-file-row" data-ref="thumbnail-editor-row">
            <div data-ref="thumbnail-preview-slot">${renderThumbnailMarkup(currentPreviewUrl, false)}</div>
            <div class="component-file-row__actions">
              <input type="file" accept="image/png,image/jpeg,image/webp" class="is-hidden" data-ref="input-thumbnail-file" />
              <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-pick-thumbnail">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#upload"></use></svg>
                <span>${i18n.t('admin.canvases.thumbnail_upload')}</span>
              </button>
              <button type="button" class="component-button component-button--h34 component-button--secondary ${currentPreviewUrl ? '' : 'is-hidden'}" data-ref="btn-remove-thumbnail">
                <span>${i18n.t('admin.canvases.remove_thumbnail')}</span>
              </button>
              <span class="component-cell-sub" data-ref="thumbnail-status-text">${currentPreviewUrl ? '' : i18n.t('admin.canvases.thumbnail_none')}</span>
            </div>
          </div>
        </div>
      </form>
    `;

    const modal = openModal({
      bodyHtml: modalBodyHtml,
      cancelText: i18n.t('common.cancel'),
      confirmClass: 'component-button--black',
      confirmText: i18n.t('common.save'),
      description: isEdit ? i18n.t('admin.canvases.modal_edit_desc') : i18n.t('admin.canvases.modal_create_desc'),
      onClose: () => {
        if (previewObjectUrl) {
          URL.revokeObjectURL(previewObjectUrl);
          previewObjectUrl = null;
        }
      },
      onConfirm: async (inst) => {
        inst.clearError();
        const nameInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-name"]');
        const descInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-desc"]');
        const widthInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-width"]');
        const heightInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-height"]');
        const batchInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-batch"]');
        const visSelect = inst.body.querySelector<HTMLSelectElement>('[data-ref="select-canvas-visibility"]');
        const startInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-start"]');
        const endInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-end"]');

        const name = (nameInput?.value || '').trim();
        const description = (descInput?.value || '').trim();
        const width = Number(widthInput?.value);
        const height = Number(heightInput?.value);
        const pixelBatchLimit = Number(batchInput?.value);
        const visibilityMode = (visSelect?.value || 'ALWAYS_VISIBLE') as CanvasVisibilityMode;
        const startDate = localInputValueToIso(startInput?.value || '');
        const endDate = localInputValueToIso(endInput?.value || '');

        if (!name) {
          inst.showError(i18n.t('admin.canvases.error_name_required'));
          return false;
        }
        if (
          !Number.isInteger(width) ||
          width < 16 ||
          width > 4096 ||
          !Number.isInteger(height) ||
          height < 16 ||
          height > 4096
        ) {
          inst.showError(i18n.t('admin.canvases.error_dimensions_range'));
          return false;
        }
        if (!Number.isInteger(pixelBatchLimit) || pixelBatchLimit < 1 || pixelBatchLimit > 1000) {
          inst.showError(i18n.t('admin.canvases.error_dimensions_range'));
          return false;
        }
        if (paletteColors.length === 0) {
          inst.showError(i18n.t('admin.canvases.error_palette_required'));
          return false;
        }
        if (startDate && endDate && new Date(endDate).getTime() <= new Date(startDate).getTime()) {
          inst.showError(i18n.t('admin.canvases.error_date_order'));
          return false;
        }

        const payload = {
          description: description || null,
          endDate,
          height,
          name,
          palette: paletteColors,
          pixelBatchLimit,
          startDate,
          visibilityMode,
          width,
        };

        inst.setConfirmLoading(true, i18n.t('common.saving'));

        let savedUuid = existing?.uuid || '';
        const res = existing
          ? await putApi<{ canvas?: AdminCanvasRecord; error?: string; ok?: boolean }>(
              `/api/admin/spriteboard/canvases/${encodeURIComponent(existing.uuid)}`,
              payload
            )
          : await postApi<{ canvas?: AdminCanvasRecord; error?: string; ok?: boolean }>(
              '/api/admin/spriteboard/canvases',
              payload
            );

        if (!res.ok || !res.canvas) {
          inst.setConfirmLoading(false);
          inst.showError(
            res.error ||
              i18n.t(existing ? 'admin.canvases.update_error' : 'admin.canvases.create_error')
          );
          return false;
        }

        savedUuid = res.canvas.uuid;

        if (pendingFile) {
          const formData = new FormData();
          formData.append('thumbnail', pendingFile);
          const thumbRes = await postFormApi<{ canvas?: AdminCanvasRecord; error?: string; ok?: boolean }>(
            `/api/admin/spriteboard/canvases/${encodeURIComponent(savedUuid)}/thumbnail`,
            formData
          );
          if (!thumbRes.ok) {
            showToast(thumbRes.error || i18n.t('admin.canvases.thumbnail_error'), 'warning');
          }
        } else if (existing && removeExistingThumbnail && existing.thumbnailUrl) {
          const delThumbRes = await deleteApi<{ ok?: boolean }>(
            `/api/admin/spriteboard/canvases/${encodeURIComponent(savedUuid)}/thumbnail`
          );
          if (!delThumbRes.ok) {
            showToast(i18n.t('admin.canvases.thumbnail_error'), 'warning');
          }
        }

        showToast(
          i18n.t(existing ? 'admin.canvases.update_success' : 'admin.canvases.create_success'),
          'success'
        );
        await loadCanvases();
        return true;
      },
      size: 'lg',
      title: isEdit ? i18n.t('admin.canvases.modal_edit_title') : i18n.t('admin.canvases.modal_create_title'),
    });

    const paletteListEl = modal.body.querySelector<HTMLElement>('[data-ref="palette-list"]');
    const paletteCountEl = modal.body.querySelector<HTMLElement>('[data-ref="palette-count"]');
    const colorPickerEl = modal.body.querySelector<HTMLInputElement>('[data-ref="palette-color-picker"]');
    const hexInputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="palette-hex-input"]');
    const btnAddColorEl = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-add-palette-color"]');

    const renderPaletteChips = (): void => {
      if (paletteCountEl) {
        paletteCountEl.textContent = i18n.t('admin.canvases.palette_count', { count: paletteColors.length });
      }
      if (!paletteListEl) return;
      paletteListEl.innerHTML = paletteColors
        .map(
          (hex, idx) => `
          <span class="component-palette-editor__chip" data-ref="palette-chip-${idx}">
            <span class="component-palette-editor__swatch" style="background-color:${escapeHtml(hex)};"></span>
            <span class="component-palette-editor__hex">${escapeHtml(hex)}</span>
            <button
              type="button"
              class="component-palette-editor__remove"
              data-action="remove-color"
              data-color-index="${idx}"
              aria-label="${escapeHtml(i18n.t('admin.canvases.remove_color', { color: hex }))}"
              ${paletteColors.length <= 1 ? 'disabled' : ''}
            >
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </span>
        `
        )
        .join('');
      renderIcons(paletteListEl);

      paletteListEl.querySelectorAll<HTMLButtonElement>('[data-action="remove-color"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (paletteColors.length <= 1) return;
          const idx = Number(btn.getAttribute('data-color-index'));
          if (!Number.isInteger(idx) || idx < 0 || idx >= paletteColors.length) return;
          paletteColors.splice(idx, 1);
          renderPaletteChips();
        });
      });
    };

    colorPickerEl?.addEventListener('input', () => {
      if (hexInputEl && colorPickerEl) {
        hexInputEl.value = colorPickerEl.value.toUpperCase();
      }
    });

    hexInputEl?.addEventListener('input', () => {
      const normalized = (hexInputEl.value || '').trim().toUpperCase();
      if (HEX_PATTERN.test(normalized) && colorPickerEl) {
        colorPickerEl.value = normalized;
      }
    });

    btnAddColorEl?.addEventListener('click', () => {
      modal.clearError();
      let candidate = (hexInputEl?.value || '').trim().toUpperCase();
      if (!candidate.startsWith('#')) {
        candidate = `#${candidate}`;
      }
      if (!HEX_PATTERN.test(candidate)) {
        modal.showError(i18n.t('admin.canvases.error_hex_invalid'));
        return;
      }
      if (!paletteColors.includes(candidate) && paletteColors.length < 64) {
        paletteColors.push(candidate);
        renderPaletteChips();
      }
    });

    renderPaletteChips();

    const thumbInputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="input-thumbnail-file"]');
    const btnPickThumb = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-pick-thumbnail"]');
    const btnRemoveThumb = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-remove-thumbnail"]');
    const thumbPreviewSlot = modal.body.querySelector<HTMLElement>('[data-ref="thumbnail-preview-slot"]');
    const thumbStatusEl = modal.body.querySelector<HTMLElement>('[data-ref="thumbnail-status-text"]');

    const refreshThumbnailSlot = (previewUrl: string | null, statusLabel: string): void => {
      if (thumbPreviewSlot) {
        thumbPreviewSlot.innerHTML = renderThumbnailMarkup(previewUrl, false);
      }
      if (thumbStatusEl) {
        thumbStatusEl.textContent = statusLabel;
      }
      btnRemoveThumb?.classList.toggle('is-hidden', !previewUrl);
      renderIcons(modal.body);
    };

    btnPickThumb?.addEventListener('click', () => {
      thumbInputEl?.click();
    });

    thumbInputEl?.addEventListener('change', () => {
      modal.clearError();
      const file = thumbInputEl.files?.[0];
      if (!file) return;

      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        modal.showError(i18n.t('admin.canvases.error_thumbnail_format'));
        thumbInputEl.value = '';
        return;
      }
      if (file.size > MAX_THUMBNAIL_BYTES) {
        modal.showError(i18n.t('admin.canvases.error_thumbnail_size'));
        thumbInputEl.value = '';
        return;
      }

      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
      previewObjectUrl = URL.createObjectURL(file);
      pendingFile = file;
      removeExistingThumbnail = false;
      refreshThumbnailSlot(previewObjectUrl, i18n.t('admin.canvases.thumbnail_pending', { name: file.name }));
    });

    btnRemoveThumb?.addEventListener('click', () => {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
        previewObjectUrl = null;
      }
      if (thumbInputEl) {
        thumbInputEl.value = '';
      }
      pendingFile = null;
      removeExistingThumbnail = true;
      refreshThumbnailSlot(null, i18n.t('admin.canvases.thumbnail_none'));
    });

    const formEl = modal.body.querySelector<HTMLFormElement>('[data-ref="canvas-form"]');
    formEl?.addEventListener('submit', (e) => {
      e.preventDefault();
      modal.confirmBtn?.click();
    });
  };

  const confirmDeleteCanvas = (canvas: AdminCanvasRecord): void => {
    openDeleteConfirmModal({
      cancelText: i18n.t('common.cancel'),
      confirmText: i18n.t('admin.canvases.delete_btn'),
      description: i18n.t('admin.canvases.delete_desc', { name: canvas.name }),
      onConfirm: async (inst) => {
        inst.setConfirmLoading(true, i18n.t('common.loading'));
        const res = await deleteApi<{ error?: string; ok?: boolean }>(
          `/api/admin/spriteboard/canvases/${encodeURIComponent(canvas.uuid)}`
        );
        if (!res.ok) {
          inst.setConfirmLoading(false);
          inst.showError(res.error || i18n.t('admin.canvases.delete_error'));
          return false;
        }
        if (selectedUuid === canvas.uuid) {
          selectedUuid = null;
          updateSelectionUI();
        }
        showToast(i18n.t('admin.canvases.delete_success'), 'success');
        await loadCanvases();
        return true;
      },
      title: i18n.t('admin.canvases.delete_title'),
    });
  };

  const renderRows = (canvases: AdminCanvasRecord[], isSearchResult = false): void => {
    displayedCanvases = canvases;
    if (!tbody) return;

    if (canvases.length === 0) {
      tableEl?.classList.add('is-hidden');
      if (tableWrapper) {
        renderEmptyState({
          actionText: isSearchResult ? undefined : i18n.t('admin.canvases.create_btn'),
          container: tableWrapper,
          dataRef: 'canvases-empty-state',
          desc: isSearchResult
            ? i18n.t('admin.canvases.filter_empty_desc')
            : i18n.t('admin.canvases.empty_desc'),
          graphicType: isSearchResult ? 'search' : 'default',
          isTable: true,
          onAction: isSearchResult ? undefined : () => openCanvasFormModal(null),
          title: isSearchResult
            ? i18n.t('admin.canvases.filter_empty_title')
            : i18n.t('admin.canvases.empty_title'),
        });
      }
      tbody.innerHTML = '';
      return;
    }

    if (tableWrapper) {
      removeEmptyState(tableWrapper);
    }
    tableEl?.classList.remove('is-hidden');
    tbody.innerHTML = '';

    canvases.forEach((canvas) => {
      const row = document.createElement('tr');
      row.className = 'component-table__row';
      row.setAttribute('data-ref', `canvas-row-${canvas.uuid}`);

      if (selectedUuid === canvas.uuid) {
        row.classList.add('is-selected');
      }

      const startLabel = formatDateDisplay(canvas.startDate);
      const endLabel = formatDateDisplay(canvas.endDate);
      const scheduleHtml =
        startLabel || endLabel
          ? `
            <div class="component-cell-text">
              ${startLabel ? `<span class="component-cell-sub">${escapeHtml(i18n.t('admin.canvases.schedule_starts', { date: startLabel }))}</span>` : ''}
              ${endLabel ? `<span class="component-cell-sub">${escapeHtml(i18n.t('admin.canvases.schedule_ends', { date: endLabel }))}</span>` : ''}
            </div>
          `
          : `<span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.canvases.no_schedule'))}</span>`;

      const swatchesHtml = canvas.palette
        .slice(0, 6)
        .map((c) => `<span class="component-swatch-dot" style="background-color:${escapeHtml(c)};"></span>`)
        .join('');

      row.innerHTML = `
        <td class="component-table__cell component-table__cell--pl20" data-ref="cell-canvas-${canvas.uuid}">
          <div class="component-cell-meta">
            ${renderThumbnailMarkup(canvas.thumbnailUrl, true)}
            <div class="component-cell-text">
              <span class="component-cell-title" title="${escapeHtml(canvas.name)}">${escapeHtml(canvas.name)}</span>
              <span class="component-cell-sub" title="${escapeHtml(canvas.description || canvas.uuid)}">${escapeHtml(canvas.description || canvas.uuid)}</span>
            </div>
          </div>
        </td>
        <td class="component-table__cell" data-ref="cell-dims-${canvas.uuid}">
          <div class="component-cell-text">
            <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.canvases.dimensions_format', { height: canvas.height, width: canvas.width }))}</span>
            <div class="component-swatch-row">
              ${swatchesHtml}
              <span class="component-cell-sub">${escapeHtml(i18n.t('admin.canvases.batch_format', { count: canvas.pixelBatchLimit }))}</span>
            </div>
          </div>
        </td>
        <td class="component-table__cell" data-ref="cell-lifecycle-${canvas.uuid}">
          <span class="component-badge component-badge--sm ${getLifecycleBadgeClass(canvas.lifecycleState)}">${escapeHtml(getLifecycleLabel(canvas.lifecycleState))}</span>
        </td>
        <td class="component-table__cell" data-ref="cell-visibility-${canvas.uuid}">
          <span class="component-badge component-badge--sm ${getVisibilityBadgeClass(canvas.visibilityMode)}">${escapeHtml(getVisibilityLabel(canvas.visibilityMode))}</span>
        </td>
        <td class="component-table__cell" data-ref="cell-schedule-${canvas.uuid}">
          ${scheduleHtml}
        </td>
        <td class="component-table__cell component-table__cell--pr20" data-ref="cell-actions-${canvas.uuid}">
          <div class="component-table-row-actions" aria-label="${escapeHtml(i18n.t('admin.canvases.actions_aria'))}">
            <button type="button" class="component-button component-button--h34 component-button--icon-only component-button--secondary" data-action="edit-canvas" data-tooltip="${escapeHtml(i18n.t('admin.canvases.edit_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.edit_btn'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#edit"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h34 component-button--icon-only component-button--danger" data-action="delete-canvas" data-tooltip="${escapeHtml(i18n.t('admin.canvases.delete_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.delete_btn'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#delete"></use></svg>
            </button>
          </div>
        </td>
      `;

      row.querySelector('[data-action="edit-canvas"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openCanvasFormModal(canvas);
      });

      row.querySelector('[data-action="delete-canvas"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        confirmDeleteCanvas(canvas);
      });

      row.addEventListener('click', () => {
        selectedUuid = selectedUuid === canvas.uuid ? null : canvas.uuid;
        updateSelectionUI();
        renderRows(displayedCanvases, isSearchResult);
      });

      tbody.appendChild(row);
    });

    renderIcons(tbody);
  };

  const loadCanvases = async (): Promise<void> => {
    try {
      const res = await getApi<{ canvases?: AdminCanvasRecord[]; error?: string; ok?: boolean }>(
        '/api/admin/spriteboard/canvases'
      );
      if (!res.ok) {
        showToast(res.error || i18n.t('admin.canvases.load_error'), 'error');
        allCanvases = [];
        renderRows([]);
        return;
      }
      allCanvases = res.canvases || [];
      if (selectedUuid && !allCanvases.some((c) => c.uuid === selectedUuid)) {
        selectedUuid = null;
        updateSelectionUI();
      }
      applyFilter();
    } catch {
      showToast(i18n.t('admin.canvases.load_error'), 'error');
      allCanvases = [];
      renderRows([]);
    }
  };

  btnToggleSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (!searchToolbar) return;
    const isClosed = searchToolbar.classList.contains('is-hidden');
    searchToolbar.classList.toggle('is-hidden', !isClosed);
    btnToggleSearch.classList.toggle('is-active', isClosed);
    if (isClosed) {
      requestAnimationFrame(() => searchInput?.focus());
    } else if (searchInput && searchInput.value) {
      searchInput.value = '';
      applyFilter();
    }
  });

  btnClearSearch?.addEventListener('click', () => {
    if (searchInput) {
      searchInput.value = '';
      applyFilter();
      searchInput.focus();
    }
  });

  searchInput?.addEventListener('input', () => {
    applyFilter();
  });

  btnRefresh?.addEventListener('click', () => {
    void loadCanvases();
  });

  btnCreateCanvas?.addEventListener('click', () => {
    openCanvasFormModal(null);
  });

  btnEditSelected?.addEventListener('click', () => {
    const selected = allCanvases.find((c) => c.uuid === selectedUuid);
    if (selected) {
      openCanvasFormModal(selected);
    }
  });

  btnDeleteSelected?.addEventListener('click', () => {
    const selected = allCanvases.find((c) => c.uuid === selectedUuid);
    if (selected) {
      confirmDeleteCanvas(selected);
    }
  });

  btnClearSelection?.addEventListener('click', () => {
    selectedUuid = null;
    updateSelectionUI();
    applyFilter();
  });

  const handleEscapeKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    if (selectedUuid) {
      selectedUuid = null;
      updateSelectionUI();
      applyFilter();
    } else if (searchToolbar && !searchToolbar.classList.contains('is-hidden')) {
      searchToolbar.classList.add('is-hidden');
      btnToggleSearch?.classList.remove('is-active');
      if (searchInput && searchInput.value) {
        searchInput.value = '';
        applyFilter();
      }
    }
  };

  document.addEventListener('keydown', handleEscapeKey);
  registerViewCleanup(container, () => {
    document.removeEventListener('keydown', handleEscapeKey);
  });

  renderIcons(container);
  await loadCanvases();

  return container;
}

export {
  createAdminCanvasesView,
};

export type {
  AdminCanvasRecord,
};
