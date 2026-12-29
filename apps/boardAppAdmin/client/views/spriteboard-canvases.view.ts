import { deleteApi, getApi, patchApi, postApi } from '../services/api.service.js';
import { escapeHtml, removeEmptyState, renderEmptyState } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openDeleteConfirmModal } from '../components/modal-dialogs.js';
import { openModal } from '../components/modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface CanvasRecord {
  colors: string[];
  cooldown_seconds: number;
  created_at: string;
  height: number;
  id: number;
  is_active: boolean;
  name: string;
  pixel_batch_limit: number;
  updated_at: string;
  uuid: string;
  width: number;
}

const DEFAULT_PALETTE = [
  '#FFFFFF', '#E4E4E4', '#888888', '#222222',
  '#FFA7D1', '#E50000', '#E59500', '#A06A42',
  '#E5D900', '#94E044', '#02BE01', '#00D3DD',
  '#0083C7', '#0000EA', '#CF6EE4', '#820080',
];

const HEX_COLOR_PATTERN = /^#[0-9A-F]{6}$/;

function parseHexColors(raw: string): string[] | null {
  const parts = raw
    .split(/[\s,;]+/)
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const normalized = part.startsWith('#') ? part : `#${part}`;
    if (!HEX_COLOR_PATTERN.test(normalized)) {
      return null;
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      unique.push(normalized);
    }
  }

  if (unique.length < 2 || unique.length > 64) {
    return null;
  }

  return unique;
}

function formatDate(isoDate?: string): string {
  if (!isoDate) return '—';
  try {
    return new Date(isoDate).toLocaleDateString(i18n.getLanguage(), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return isoDate;
  }
}

function renderSwatchesHtml(colors: string[], maxVisible = 8): string {
  const visible = colors.slice(0, maxVisible);
  const overflow = colors.length - visible.length;
  const items = visible
    .map((color) => `<span class="component-swatch" style="background-color: ${escapeHtml(color)};" title="${escapeHtml(color)}"></span>`)
    .join('');
  const extra = overflow > 0 ? `<span class="component-swatch__more">+${overflow}</span>` : '';
  return `<div class="component-swatch-row" data-ref="canvas-swatches">${items}${extra}</div>`;
}

async function createSpriteBoardCanvasesView(): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'spriteboard-canvases-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="canvases-card">
      <div class="component-block__header" data-ref="canvases-header">
        <div class="component-title-badge" data-ref="canvases-title-badge">
          <h1 class="component-title-badge__text" data-ref="canvases-title">${escapeHtml(i18n.t('spriteboard.canvases.title'))}</h1>
          <span class="component-badge component-badge--sm" data-ref="canvases-count-badge">0 / 10</span>
          <span class="component-badge component-badge--sm is-hidden" data-ref="canvases-selected-badge"></span>
        </div>
        <div class="component-block__actions" data-ref="canvases-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="canvases-selection-actions">
            <button type="button" class="component-button component-button--h36 component-button--black" data-ref="btn-activate-canvas">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#check_circle"></use></svg>
              <span>${escapeHtml(i18n.t('spriteboard.canvases.action_activate'))}</span>
            </button>
            <button type="button" class="component-button component-button--h36 component-button--secondary" data-ref="btn-edit-canvas">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#edit"></use></svg>
              <span>${escapeHtml(i18n.t('spriteboard.canvases.action_edit'))}</span>
            </button>
            <button type="button" class="component-button component-button--h36 component-button--danger" data-ref="btn-delete-canvas">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#delete"></use></svg>
              <span>${escapeHtml(i18n.t('spriteboard.canvases.action_delete'))}</span>
            </button>
            <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-clear-selection" data-tooltip="${escapeHtml(i18n.t('spriteboard.canvases.action_deselect'))}" aria-label="${escapeHtml(i18n.t('spriteboard.canvases.action_deselect'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
          <div class="component-group component-group--actions" data-ref="canvases-default-actions">
            <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${escapeHtml(i18n.t('spriteboard.canvases.action_search'))}" aria-label="${escapeHtml(i18n.t('spriteboard.canvases.action_search'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-refresh-canvases" data-tooltip="${escapeHtml(i18n.t('spriteboard.canvases.action_refresh'))}" aria-label="${escapeHtml(i18n.t('spriteboard.canvases.action_refresh'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#refresh"></use></svg>
            </button>
            <button type="button" class="component-button component-button--h40 component-button--icon-only component-button--black" data-ref="btn-create-canvas" data-tooltip="${escapeHtml(i18n.t('spriteboard.canvases.action_create'))}" aria-label="${escapeHtml(i18n.t('spriteboard.canvases.action_create'))}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="canvases-search-toolbar">
        <div class="component-floating-search__inner" data-ref="canvases-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input class="component-search__input" data-ref="canvases-search-input" type="text" placeholder="${escapeHtml(i18n.t('spriteboard.canvases.search_placeholder'))}" maxlength="100" autocomplete="off" />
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
                <th class="component-table__cell--pl20" data-ref="th-name">${escapeHtml(i18n.t('spriteboard.canvases.col_name'))}</th>
                <th data-ref="th-dimensions">${escapeHtml(i18n.t('spriteboard.canvases.col_dimensions'))}</th>
                <th data-ref="th-palette">${escapeHtml(i18n.t('spriteboard.canvases.col_palette'))}</th>
                <th data-ref="th-config">${escapeHtml(i18n.t('spriteboard.canvases.col_config'))}</th>
                <th data-ref="th-status">${escapeHtml(i18n.t('spriteboard.canvases.col_status'))}</th>
                <th class="component-table__cell--pr20" data-ref="th-created">${escapeHtml(i18n.t('spriteboard.canvases.col_created'))}</th>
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
  const countBadge = container.querySelector<HTMLElement>('[data-ref="canvases-count-badge"]');
  const selectedBadge = container.querySelector<HTMLElement>('[data-ref="canvases-selected-badge"]');
  const selectionActions = container.querySelector<HTMLElement>('[data-ref="canvases-selection-actions"]');
  const defaultActions = container.querySelector<HTMLElement>('[data-ref="canvases-default-actions"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="canvases-search-toolbar"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="canvases-search-input"]');
  const btnClearSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-search"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const btnRefresh = container.querySelector<HTMLButtonElement>('[data-ref="btn-refresh-canvases"]');
  const btnCreate = container.querySelector<HTMLButtonElement>('[data-ref="btn-create-canvas"]');
  const btnActivate = container.querySelector<HTMLButtonElement>('[data-ref="btn-activate-canvas"]');
  const btnEdit = container.querySelector<HTMLButtonElement>('[data-ref="btn-edit-canvas"]');
  const btnDelete = container.querySelector<HTMLButtonElement>('[data-ref="btn-delete-canvas"]');
  const btnClearSelection = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-selection"]');

  let allCanvases: CanvasRecord[] = [];
  let maxCanvases = 10;
  let selectedUuid: string | null = null;

  const getSelectedCanvas = (): CanvasRecord | null => {
    if (!selectedUuid) return null;
    return allCanvases.find((c) => c.uuid === selectedUuid) || null;
  };

  const updateHeaderState = () => {
    if (countBadge) {
      countBadge.textContent = i18n.t('spriteboard.canvases.count_badge', {
        count: allCanvases.length,
        max: maxCanvases,
      });
    }

    if (btnCreate) {
      btnCreate.disabled = allCanvases.length >= maxCanvases;
    }

    const selected = getSelectedCanvas();
    if (selected) {
      if (selectedBadge) {
        selectedBadge.textContent = i18n.t('spriteboard.canvases.selected_count', { count: 1 });
        selectedBadge.classList.remove('is-hidden');
      }
      selectionActions?.classList.remove('is-hidden');
      defaultActions?.classList.add('is-hidden');
      if (btnActivate) {
        btnActivate.classList.toggle('is-hidden', selected.is_active);
      }
    } else {
      selectedBadge?.classList.add('is-hidden');
      selectionActions?.classList.add('is-hidden');
      defaultActions?.classList.remove('is-hidden');
    }

    renderIcons(container);
  };

  const renderRows = () => {
    if (!tbody || !tableEl || !tableWrapper) return;
    const query = (searchInput?.value || '').trim().toLowerCase();
    const filtered = allCanvases.filter((item) => {
      if (!query) return true;
      return item.name.toLowerCase().includes(query) || item.uuid.toLowerCase().includes(query);
    });

    if (selectedUuid && !filtered.some((c) => c.uuid === selectedUuid)) {
      selectedUuid = null;
    }

    removeEmptyState(tableWrapper);

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      tableEl.classList.add('is-hidden');
      renderEmptyState({
        container: tableWrapper,
        dataRef: 'canvases-empty-state',
        desc: query
          ? i18n.t('spriteboard.canvases.empty_search_desc')
          : i18n.t('spriteboard.canvases.empty_desc'),
        graphicType: query ? 'search' : 'canvases',
        isTable: true,
        title: query
          ? i18n.t('spriteboard.canvases.empty_search_title')
          : i18n.t('spriteboard.canvases.empty_title'),
      });
      updateHeaderState();
      return;
    }

    tableEl.classList.remove('is-hidden');
    tbody.innerHTML = filtered
      .map((item) => {
        const isSelected = selectedUuid === item.uuid;
        const statusText = item.is_active
          ? i18n.t('spriteboard.canvases.status_active')
          : i18n.t('spriteboard.canvases.status_inactive');
        const configText = i18n.t('spriteboard.canvases.config_format', {
          batch: item.pixel_batch_limit,
          cooldown: item.cooldown_seconds,
        });

        return `
          <tr class="component-table__row${isSelected ? ' is-selected' : ''}" data-ref="canvas-row" data-uuid="${escapeHtml(item.uuid)}">
            <td class="component-table__cell--pl20" data-ref="cell-name">
              <div class="component-table__primary-text">${escapeHtml(item.name)}</div>
              <div class="component-table__secondary-text">${escapeHtml(item.uuid)}</div>
            </td>
            <td data-ref="cell-dimensions">${item.width} × ${item.height}</td>
            <td data-ref="cell-palette">${renderSwatchesHtml(item.colors)}</td>
            <td data-ref="cell-config">${escapeHtml(configText)}</td>
            <td data-ref="cell-status">
              <span class="component-badge component-badge--sm" data-ref="status-badge" data-state="${item.is_active ? 'active' : 'inactive'}">${escapeHtml(statusText)}</span>
            </td>
            <td class="component-table__cell--pr20" data-ref="cell-created">${escapeHtml(formatDate(item.created_at))}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll<HTMLTableRowElement>('[data-ref="canvas-row"]').forEach((row) => {
      row.addEventListener('click', () => {
        const uuid = row.getAttribute('data-uuid');
        if (!uuid) return;
        selectedUuid = selectedUuid === uuid ? null : uuid;
        renderRows();
      });
    });

    updateHeaderState();
  };

  const loadCanvases = async () => {
    try {
      const res = await getApi<{ canvases?: CanvasRecord[]; error?: string; maxCanvases?: number; ok?: boolean }>(
        '/api/spriteboard/canvases'
      );
      if (!res.ok) {
        toast.error(res.error || i18n.t('spriteboard.canvases.error_load'));
        return;
      }
      allCanvases = Array.isArray(res.canvases) ? res.canvases : [];
      maxCanvases = Number(res.maxCanvases) || 10;
      renderRows();
    } catch {
      toast.error(i18n.t('spriteboard.canvases.error_load'));
    }
  };

  const openCanvasFormModal = (existing?: CanvasRecord | null) => {
    const isEdit = Boolean(existing);
    if (!isEdit && allCanvases.length >= maxCanvases) {
      toast.error(i18n.t('spriteboard.canvases.error_limit_reached', { max: maxCanvases }));
      return;
    }

    const initialColors = existing ? existing.colors : DEFAULT_PALETTE;
    const bodyHtml = `
      <div class="component-form-grid" data-ref="canvas-form">
        <div class="component-field" data-ref="field-canvas-name">
          <label class="component-field__label" for="canvas-input-name">${escapeHtml(i18n.t('spriteboard.canvases.field_name'))}</label>
          <input id="canvas-input-name" class="component-input" data-ref="input-canvas-name" type="text" maxlength="100" placeholder="${escapeHtml(i18n.t('spriteboard.canvases.field_name_placeholder'))}" value="${escapeHtml(existing?.name || '')}" />
        </div>

        <div class="component-form-grid component-form-grid--2" data-ref="field-canvas-dimensions">
          <div class="component-field">
            <label class="component-field__label" for="canvas-input-width">${escapeHtml(i18n.t('spriteboard.canvases.field_width'))}</label>
            <input id="canvas-input-width" class="component-input" data-ref="input-canvas-width" type="number" min="16" max="2000" value="${existing?.width ?? 100}" />
          </div>
          <div class="component-field">
            <label class="component-field__label" for="canvas-input-height">${escapeHtml(i18n.t('spriteboard.canvases.field_height'))}</label>
            <input id="canvas-input-height" class="component-input" data-ref="input-canvas-height" type="number" min="16" max="2000" value="${existing?.height ?? 100}" />
          </div>
        </div>

        <div class="component-form-grid component-form-grid--2" data-ref="field-canvas-limits">
          <div class="component-field">
            <label class="component-field__label" for="canvas-input-batch">${escapeHtml(i18n.t('spriteboard.canvases.field_batch'))}</label>
            <input id="canvas-input-batch" class="component-input" data-ref="input-canvas-batch" type="number" min="1" max="500" value="${existing?.pixel_batch_limit ?? 10}" />
          </div>
          <div class="component-field">
            <label class="component-field__label" for="canvas-input-cooldown">${escapeHtml(i18n.t('spriteboard.canvases.field_cooldown'))}</label>
            <input id="canvas-input-cooldown" class="component-input" data-ref="input-canvas-cooldown" type="number" min="0" max="3600" value="${existing?.cooldown_seconds ?? 15}" />
          </div>
        </div>

        <div class="component-field" data-ref="field-canvas-colors">
          <div class="component-group component-group--between" style="margin-bottom: 6px;">
            <label class="component-field__label" for="canvas-input-colors" style="margin: 0;">${escapeHtml(i18n.t('spriteboard.canvases.field_colors'))}</label>
            <button type="button" class="component-button component-button--h30 component-button--secondary" data-ref="btn-default-palette">${escapeHtml(i18n.t('spriteboard.canvases.action_use_default_palette'))}</button>
          </div>
          <textarea id="canvas-input-colors" class="component-textarea" data-ref="input-canvas-colors" placeholder="${escapeHtml(i18n.t('spriteboard.canvases.field_colors_placeholder'))}">${escapeHtml(initialColors.join(', '))}</textarea>
          <div style="margin-top: 8px;" data-ref="canvas-colors-preview">${renderSwatchesHtml(initialColors, 32)}</div>
        </div>

        <label class="component-checkbox-row" for="canvas-input-active" data-ref="field-canvas-active">
          <input id="canvas-input-active" data-ref="input-canvas-active" type="checkbox"${existing?.is_active ? ' checked' : ''} />
          <span>${escapeHtml(i18n.t('spriteboard.canvases.field_active'))}</span>
        </label>
      </div>
    `;

    const modal = openModal({
      bodyHtml,
      cancelText: i18n.t('common.cancel'),
      confirmClass: 'component-button--black',
      confirmText: isEdit ? i18n.t('common.save') : i18n.t('spriteboard.canvases.action_create'),
      description: isEdit
        ? i18n.t('spriteboard.canvases.modal_edit_desc')
        : i18n.t('spriteboard.canvases.modal_create_desc'),
      onConfirm: async (inst) => {
        const nameInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-name"]');
        const widthInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-width"]');
        const heightInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-height"]');
        const batchInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-batch"]');
        const cooldownInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-cooldown"]');
        const colorsInput = inst.body.querySelector<HTMLTextAreaElement>('[data-ref="input-canvas-colors"]');
        const activeInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-active"]');

        const name = (nameInput?.value || '').trim();
        const width = Number(widthInput?.value);
        const height = Number(heightInput?.value);
        const pixelBatchLimit = Number(batchInput?.value);
        const cooldownSeconds = Number(cooldownInput?.value);
        const colors = parseHexColors(colorsInput?.value || '');
        const isActive = Boolean(activeInput?.checked);

        if (name.length < 2 || name.length > 100) {
          toast.error(i18n.t('spriteboard.canvases.error_invalid_name'));
          return false;
        }
        if (!Number.isInteger(width) || !Number.isInteger(height) || width < 16 || width > 2000 || height < 16 || height > 2000) {
          toast.error(i18n.t('spriteboard.canvases.error_invalid_dimensions'));
          return false;
        }
        if (!colors) {
          toast.error(i18n.t('spriteboard.canvases.error_invalid_colors'));
          return false;
        }

        const payload = {
          colors,
          cooldown_seconds: cooldownSeconds,
          height,
          is_active: isActive,
          name,
          pixel_batch_limit: pixelBatchLimit,
          width,
        };

        const res = isEdit && existing
          ? await patchApi(`/api/spriteboard/canvases/${encodeURIComponent(existing.uuid)}`, payload)
          : await postApi('/api/spriteboard/canvases', payload);

        if (!res.ok) {
          toast.error(res.error || i18n.t('spriteboard.canvases.error_save'));
          return false;
        }

        toast.success(
          isEdit
            ? i18n.t('spriteboard.canvases.updated_success')
            : i18n.t('spriteboard.canvases.created_success')
        );
        await loadCanvases();
        return true;
      },
      showCancel: true,
      showConfirm: true,
      size: 'md',
      title: isEdit
        ? i18n.t('spriteboard.canvases.modal_edit_title')
        : i18n.t('spriteboard.canvases.modal_create_title'),
    });

    const colorsTextarea = modal.body.querySelector<HTMLTextAreaElement>('[data-ref="input-canvas-colors"]');
    const colorsPreview = modal.body.querySelector<HTMLElement>('[data-ref="canvas-colors-preview"]');
    const btnDefaultPalette = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-default-palette"]');

    const refreshPreview = () => {
      if (!colorsPreview || !colorsTextarea) return;
      const parsed = parseHexColors(colorsTextarea.value);
      colorsPreview.innerHTML = parsed ? renderSwatchesHtml(parsed, 32) : '';
    };

    colorsTextarea?.addEventListener('input', refreshPreview);
    btnDefaultPalette?.addEventListener('click', (e) => {
      e.preventDefault();
      if (colorsTextarea) {
        colorsTextarea.value = DEFAULT_PALETTE.join(', ');
        refreshPreview();
      }
    });
  };

  btnToggleSearch?.addEventListener('click', () => {
    const isHidden = searchToolbar?.classList.toggle('is-hidden');
    if (!isHidden) {
      searchInput?.focus();
    } else if (searchInput) {
      searchInput.value = '';
      btnClearSearch?.classList.add('is-hidden');
      renderRows();
    }
  });

  searchInput?.addEventListener('input', () => {
    btnClearSearch?.classList.toggle('is-hidden', !searchInput.value);
    renderRows();
  });

  btnClearSearch?.addEventListener('click', () => {
    if (!searchInput) return;
    searchInput.value = '';
    btnClearSearch.classList.add('is-hidden');
    renderRows();
    searchInput.focus();
  });

  btnRefresh?.addEventListener('click', () => {
    void loadCanvases();
  });

  btnCreate?.addEventListener('click', () => {
    openCanvasFormModal(null);
  });

  btnClearSelection?.addEventListener('click', () => {
    selectedUuid = null;
    renderRows();
  });

  btnEdit?.addEventListener('click', () => {
    const selected = getSelectedCanvas();
    if (selected) {
      openCanvasFormModal(selected);
    }
  });

  btnActivate?.addEventListener('click', async () => {
    const selected = getSelectedCanvas();
    if (!selected || selected.is_active) return;
    const res = await postApi(`/api/spriteboard/canvases/${encodeURIComponent(selected.uuid)}/activate`);
    if (!res.ok) {
      toast.error(res.error || i18n.t('spriteboard.canvases.error_save'));
      return;
    }
    toast.success(i18n.t('spriteboard.canvases.activated_success'));
    await loadCanvases();
  });

  btnDelete?.addEventListener('click', () => {
    const selected = getSelectedCanvas();
    if (!selected) return;
    openDeleteConfirmModal({
      description: i18n.t('spriteboard.canvases.delete_confirm_desc', { name: selected.name }),
      onConfirm: async () => {
        const res = await deleteApi(`/api/spriteboard/canvases/${encodeURIComponent(selected.uuid)}`);
        if (!res.ok) {
          toast.error(res.error || i18n.t('spriteboard.canvases.error_save'));
          return false;
        }
        selectedUuid = null;
        toast.success(i18n.t('spriteboard.canvases.deleted_success'));
        await loadCanvases();
        return true;
      },
      title: i18n.t('spriteboard.canvases.delete_confirm_title'),
    });
  });

  renderIcons(container);
  await loadCanvases();
  return container;
}

export {
  createSpriteBoardCanvasesView
};
