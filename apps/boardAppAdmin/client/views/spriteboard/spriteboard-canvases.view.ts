import { adminContextService } from '../../services/admin-context.service.js';
import { deleteApi, getApi, postApi } from '../../services/api.service.js';
import { escapeHtml, registerViewCleanup, setupDropdown, setupSliderPill } from '../../utils/dom.util.js';
import { i18n } from '../../i18n/i18n.service.js';
import { openDeleteConfirmModal } from '../../components/modal-dialogs.js';
import { openModal } from '../../components/modal.component.js';
import { renderIcons } from '../../services/icon.service.js';
import { toast } from '../../services/toast.service.js';

interface CanvasSizePreset {
  height: number;
  key: string;
  label: string;
  width: number;
}

interface CanvasTemplateItem {
  filename: string;
  height: number;
  id: string;
  label: string;
  sizeKey: string;
  width: number;
}

interface SpriteboardCanvasItem {
  completed_at: string | null;
  created_at: string;
  created_by: number | null;
  height: number;
  id: number;
  is_active: boolean;
  is_completed: boolean;
  latest_snapshot_uuid: string | null;
  name: string;
  painted_pixels: number;
  pixel_price_cents: number;
  template_image: string | null;
  updated_at: string;
  uuid: string;
  width: number;
}

interface SpriteboardSnapshotItem {
  created_at: string;
  created_by: number | null;
  data_key: string;
  data_size_bytes: number;
  height: number;
  id: number;
  image_key: string;
  name: string;
  painted_pixels: number;
  source_canvas_id: number | null;
  source_canvas_uuid: string | null;
  template_image: string | null;
  total_pixels: number;
  trigger_type: 'auto_completed' | 'manual';
  uuid: string;
  width: number;
}

interface SnapshotsApiResponse {
  error?: string;
  ok?: boolean;
  snapshots?: SpriteboardSnapshotItem[];
}

interface CanvasLimits {
  defaultPixelPriceCents: number;
  maxActive: number;
  maxCanvases: number;
  maxDimension: number;
  maxPixelPriceCents: number;
  minDimension: number;
  minPixelPriceCents: number;
}

interface CanvasesApiResponse {
  activeCanvas?: SpriteboardCanvasItem | null;
  canvases?: SpriteboardCanvasItem[];
  error?: string;
  limits?: CanvasLimits;
  ok?: boolean;
  sizePresets?: CanvasSizePreset[];
  templates?: CanvasTemplateItem[];
}

async function createSpriteboardCanvasesView(_navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-block component-block--w-full';
  container.setAttribute('data-ref', 'spriteboard-canvases-layout');

  let canvases: SpriteboardCanvasItem[] = [];
  let snapshots: SpriteboardSnapshotItem[] = [];
  let activeTab: 'canvases' | 'snapshots' = 'canvases';
  let activeCanvas: SpriteboardCanvasItem | null = null;
  let sizePresets: CanvasSizePreset[] = [];
  let templates: CanvasTemplateItem[] = [];
  let limits: CanvasLimits = {
    defaultPixelPriceCents: 100,
    maxActive: 1,
    maxCanvases: 10,
    maxDimension: 2000,
    maxPixelPriceCents: 100000,
    minDimension: 512,
    minPixelPriceCents: 50,
  };
  let isLoading = true;
  let isLoadingCanvases = false;
  let isLoadingSnapshots = false;
  let isFormModalOpen = false;
  let isPickerModalOpen = false;
  let isDeleteModalOpen = false;
  let isSnapshotModalOpen = false;
  let isDeleteSnapshotModalOpen = false;
  const busyCanvasIds = new Set<number>();
  const busySnapshotUuids = new Set<string>();
  let loadError = '';
  let snapshotsLoadError = '';
  let cleanupTabSlider: (() => void) | null = null;

  const PIXEL_PRICE_PRESETS = [50, 100, 200, 500];

  const formatUsdFromCents = (cents: number): string => `$${(Number(cents || 0) / 100).toFixed(2)}`;

  const canManage = (): boolean => {
    const scope = adminContextService.getAccessibleScopes().find((s) => s.code === 'spriteboard');
    return Boolean(scope?.permissions.includes('spriteboard:canvases:manage'));
  };

  const findTemplateById = (templateId: string | null | undefined): CanvasTemplateItem | null => {
    if (!templateId) return null;
    return templates.find((item) => item.id === templateId) || null;
  };

  const findPresetByDimensions = (width: number | undefined, height: number | undefined): CanvasSizePreset | null => {
    if (!width || !height) return null;
    return sizePresets.find((preset) => preset.width === width && preset.height === height) || null;
  };

  const getTemplateImageUrl = (template: CanvasTemplateItem, variant: 'full' | 'thumb' = 'thumb'): string => {
    const query = variant === 'thumb' ? '?variant=thumb' : '';
    return `/api/admin/spriteboard/template-images/${encodeURIComponent(template.sizeKey)}/${encodeURIComponent(template.filename)}${query}`;
  };

  const openCanvasFormModal = (mode: 'create' | 'edit', targetCanvas?: SpriteboardCanvasItem): void => {
    if (isFormModalOpen) return;
    isFormModalOpen = true;

    const initialPreset = mode === 'edit' && targetCanvas
      ? findPresetByDimensions(targetCanvas.width, targetCanvas.height)
      : null;
    const initialTemplate = mode === 'edit' && targetCanvas
      ? findTemplateById(targetCanvas.template_image)
      : null;

    let selectedPreset: CanvasSizePreset | null = initialPreset;
    let selectedTemplate: CanvasTemplateItem | null =
      initialTemplate && initialPreset && initialTemplate.sizeKey === initialPreset.key ? initialTemplate : null;

    const nameVal = escapeHtml(mode === 'edit' && targetCanvas ? targetCanvas.name : '');
    const priceCents = mode === 'edit' && targetCanvas ? targetCanvas.pixel_price_cents : limits.defaultPixelPriceCents;
    let initialPriceIndex = PIXEL_PRICE_PRESETS.indexOf(priceCents);
    if (initialPriceIndex === -1) {
      initialPriceIndex = 1;
    }
    let selectedPixelPriceCents = PIXEL_PRICE_PRESETS[initialPriceIndex];
    const activeChecked = mode === 'create' && !activeCanvas ? ' checked' : '';
    const activeCheckboxHtml = mode === 'create'
      ? `
        <label class="component-checkbox-row" for="field-canvas-active" data-ref="row-canvas-active">
          <input id="field-canvas-active" class="component-checkbox" data-ref="input-canvas-active" type="checkbox"${activeChecked} />
          <div class="component-checkbox-row__content">
            <span class="component-checkbox-row__title">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_activate_title'))}</span>
            <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_activate_desc'))}</span>
          </div>
        </label>
      `
      : '';

    const priceTabsHtml = PIXEL_PRICE_PRESETS
      .map((cents, idx) => {
        const activeClass = idx === initialPriceIndex ? ' is-active' : '';
        return `
          <button type="button" class="component-tab${activeClass}" data-ref="btn-price-${cents}" data-price-cents="${cents}">
            ${escapeHtml(formatUsdFromCents(cents))}
          </button>
        `;
      })
      .join('');

    const presetOptionsHtml = sizePresets
      .map((preset) => {
        const selectedClass = selectedPreset?.key === preset.key ? ' is-active' : '';
        return `
          <button type="button" class="component-menu__item component-menu__item--bordered${selectedClass}" data-value="${escapeHtml(preset.key)}">
            <span class="component-menu__item-text">${escapeHtml(preset.label)}</span>
          </button>
        `;
      })
      .join('');

    const bodyHtml = `
      <div class="component-modal-form" data-ref="canvas-modal-form">
        <div class="component-form-field">
          <label class="component-field-label" for="field-canvas-name">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_name'))}</label>
          <input id="field-canvas-name" class="component-form-input" data-ref="input-canvas-name" type="text" maxlength="120" value="${nameVal}" placeholder="${escapeHtml(i18n.t('admin.spriteboard_canvases.field_name_placeholder'))}" />
        </div>
        <div class="component-form-field">
          <span class="component-field-label">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_size'))}</span>
          <div class="component-dropdown" data-ref="dropdown-wrapper-canvas-size">
            <button type="button" class="component-dropdown__trigger" data-ref="btn-trigger-canvas-size">
              <div class="component-dropdown__trigger-left">
                <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#straighten"></use></svg>
                <span class="component-dropdown__trigger-text" data-ref="selected-size-text">${escapeHtml(selectedPreset ? selectedPreset.label : i18n.t('admin.spriteboard_canvases.field_size_placeholder'))}</span>
              </div>
              <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
            </button>
            <div class="component-menu-backdrop" data-ref="dropdown-backdrop-canvas-size">
              <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-canvas-size">
                <div class="component-menu__list component-menu__list--scrollable" data-ref="list-size-presets">
                  ${presetOptionsHtml}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="component-form-field">
          <span class="component-field-label">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_template'))}</span>
          <button type="button" class="component-picker-trigger" data-ref="btn-trigger-template-picker"${selectedPreset ? '' : ' disabled'}>
            <div class="component-picker-trigger__left" data-ref="template-picker-preview"></div>
            <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#photo_library"></use></svg>
          </button>
          <div class="component-form-hint" data-ref="template-picker-hint"></div>
        </div>
        <div class="component-form-field">
          <span class="component-field-label">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_price_usd'))}</span>
          <div class="component-toggle-pill component-toggle-pill--slider" data-ref="pixel-price-slider" data-tabs="${PIXEL_PRICE_PRESETS.length}" data-active-index="${initialPriceIndex}" style="--slider-tab-count: ${PIXEL_PRICE_PRESETS.length}; --slider-active-index: ${initialPriceIndex};">
            <div class="component-toggle-indicator" data-ref="pixel-price-indicator"></div>
            ${priceTabsHtml}
          </div>
        </div>
        ${activeCheckboxHtml}
      </div>
    `;

    let sizeDropdownCtrl: { close: (immediate?: boolean) => void; destroy: () => void } | null = null;
    let cleanupPriceSlider: (() => void) | null = null;

    const modal = openModal({
      bodyHtml,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('common.save'),
      description: mode === 'create'
        ? i18n.t('admin.spriteboard_canvases.create_desc', { max: limits.maxCanvases })
        : i18n.t('admin.spriteboard_canvases.edit_desc'),
      onClose: () => {
        isFormModalOpen = false;
        sizeDropdownCtrl?.destroy();
        sizeDropdownCtrl = null;
        cleanupPriceSlider?.();
        cleanupPriceSlider = null;
      },
      onConfirm: async (inst) => {
        inst.clearError();
        const nameInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-name"]');
        const activeInput = inst.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-active"]');

        const name = (nameInput?.value || '').trim();
        const pixelPriceCents = selectedPixelPriceCents;
        const isActive = Boolean(activeInput?.checked);

        if (name.length < 1 || name.length > 120) {
          inst.showError(i18n.t('admin.spriteboard_canvases.error_name_required'));
          return false;
        }
        if (!selectedPreset) {
          inst.showError(i18n.t('admin.spriteboard_canvases.error_size_required'));
          return false;
        }
        if (!selectedTemplate || selectedTemplate.sizeKey !== selectedPreset.key) {
          inst.showError(i18n.t('admin.spriteboard_canvases.error_template_required'));
          return false;
        }
        if (!Number.isInteger(pixelPriceCents) || pixelPriceCents < limits.minPixelPriceCents || pixelPriceCents > limits.maxPixelPriceCents) {
          inst.showError(i18n.t('admin.spriteboard_canvases.error_price_range', {
            max: formatUsdFromCents(limits.maxPixelPriceCents),
            min: formatUsdFromCents(limits.minPixelPriceCents),
          }));
          return false;
        }

        inst.setConfirmLoading(true);
        try {
          if (mode === 'create') {
            const res = await postApi('/api/admin/spriteboard/canvases', {
              height: selectedPreset.height,
              isActive,
              name,
              pixelPriceCents,
              templateImage: selectedTemplate.id,
              width: selectedPreset.width,
            });
            if (!res.ok) {
              inst.showError(res.error || i18n.t('common.error'));
              return false;
            }
            toast.success(i18n.t('admin.spriteboard_canvases.created_success'));
          } else if (targetCanvas) {
            const res = await fetch(`/api/admin/spriteboard/canvases/${targetCanvas.id}`, {
              body: JSON.stringify({
                height: selectedPreset.height,
                name,
                pixelPriceCents,
                templateImage: selectedTemplate.id,
                width: selectedPreset.width,
              }),
              headers: { 'Content-Type': 'application/json' },
              method: 'PATCH',
            }).then((r) => r.json().catch(() => ({ ok: r.ok })));

            if (!res.ok) {
              inst.showError(res.error || i18n.t('common.error'));
              return false;
            }
            toast.success(i18n.t('admin.spriteboard_canvases.updated_success'));
          }

          await loadCanvases();
          return true;
        } finally {
          inst.setConfirmLoading(false);
        }
      },
      size: 'sm',
      title: mode === 'create'
        ? i18n.t('admin.spriteboard_canvases.create_title')
        : i18n.t('admin.spriteboard_canvases.edit_title'),
    });

    const sizeDropdownWrapper = modal.body.querySelector<HTMLElement>('[data-ref="dropdown-wrapper-canvas-size"]');
    const selectedSizeTextEl = modal.body.querySelector<HTMLElement>('[data-ref="selected-size-text"]');
    const templateTriggerBtn = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-trigger-template-picker"]');
    const templatePreviewBox = modal.body.querySelector<HTMLElement>('[data-ref="template-picker-preview"]');
    const templateHintEl = modal.body.querySelector<HTMLElement>('[data-ref="template-picker-hint"]');

    const syncTemplateTriggerUi = (): void => {
      if (!templateTriggerBtn || !templatePreviewBox || !templateHintEl) return;

      if (!selectedPreset) {
        templateTriggerBtn.disabled = true;
        templatePreviewBox.innerHTML = `
          <div class="component-picker-trigger__meta">
            <span class="component-picker-trigger__title">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_template_disabled'))}</span>
          </div>
        `;
        templateHintEl.textContent = i18n.t('admin.spriteboard_canvases.field_template_disabled_hint');
        return;
      }

      templateTriggerBtn.disabled = false;
      if (selectedTemplate && selectedTemplate.sizeKey === selectedPreset.key) {
        templatePreviewBox.innerHTML = `
          <img class="component-picker-trigger__thumb" src="${escapeHtml(getTemplateImageUrl(selectedTemplate, 'thumb'))}" alt="${escapeHtml(selectedTemplate.label)}" />
          <div class="component-picker-trigger__meta">
            <span class="component-picker-trigger__title">${escapeHtml(selectedTemplate.label)}</span>
            <span class="component-picker-trigger__sub">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_template_change'))}</span>
          </div>
        `;
      } else {
        templatePreviewBox.innerHTML = `
          <div class="component-picker-trigger__meta">
            <span class="component-picker-trigger__title">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_template_placeholder'))}</span>
            <span class="component-picker-trigger__sub">${escapeHtml(i18n.t('admin.spriteboard_canvases.field_template_sub', { size: selectedPreset.label }))}</span>
          </div>
        `;
      }
      templateHintEl.textContent = '';
    };

    const openTemplatePickerModal = (): void => {
      if (!selectedPreset || isPickerModalOpen) return;
      isPickerModalOpen = true;
      const preset = selectedPreset;
      const matchingTemplates = templates.filter((item) => item.sizeKey === preset.key);

      const cardsHtml = matchingTemplates
        .map((item) => {
          const isSelected = selectedTemplate?.id === item.id;
          return `
            <button type="button" class="component-media-card${isSelected ? ' is-selected' : ''}" data-action="choose-template-card" data-template-id="${escapeHtml(item.id)}">
              <img class="component-media-card__thumb" src="${escapeHtml(getTemplateImageUrl(item, 'thumb'))}" alt="${escapeHtml(item.label)}" />
              <span class="component-badge component-badge--sm component-badge--dark-glass component-media-card__badge">${escapeHtml(item.label)}</span>
              <span class="component-media-card__check" aria-hidden="true">
                <svg class="component-icon component-icon--xs" aria-hidden="true"><use href="/icons.svg#check"></use></svg>
              </span>
            </button>
          `;
        })
        .join('');

      const pickerModal = openModal({
        bodyHtml: `<div class="component-media-grid" data-ref="template-picker-grid">${cardsHtml}</div>`,
        cancelText: i18n.t('common.close'),
        description: i18n.t('admin.spriteboard_canvases.picker_modal_desc', { size: preset.label }),
        onClose: () => {
          isPickerModalOpen = false;
        },
        showCancel: true,
        showConfirm: false,
        size: 'lg',
        title: i18n.t('admin.spriteboard_canvases.picker_modal_title', { size: preset.label }),
      });

      const gridEl = pickerModal.body.querySelector<HTMLElement>('[data-ref="template-picker-grid"]');
      gridEl?.addEventListener('click', (e) => {
        const cardBtn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-action="choose-template-card"]');
        if (!cardBtn) return;
        const chosenId = cardBtn.getAttribute('data-template-id') || '';
        const found = findTemplateById(chosenId);
        if (!found) return;
        selectedTemplate = found;
        syncTemplateTriggerUi();
        pickerModal.close();
      });
    };

    const priceSliderEl = modal.body.querySelector<HTMLElement>('[data-ref="pixel-price-slider"]');
    cleanupPriceSlider = setupSliderPill(priceSliderEl, (_index, tab) => {
      const nextCents = Number(tab.getAttribute('data-price-cents'));
      if (Number.isInteger(nextCents) && nextCents >= limits.minPixelPriceCents) {
        selectedPixelPriceCents = nextCents;
      }
    });

    sizeDropdownCtrl = setupDropdown(sizeDropdownWrapper, {
      onSelect: (sizeKey) => {
        const preset = sizePresets.find((item) => item.key === sizeKey) || null;
        if (!preset) return;
        selectedPreset = preset;
        if (selectedTemplate && selectedTemplate.sizeKey !== preset.key) {
          selectedTemplate = null;
        }
        if (selectedSizeTextEl) {
          selectedSizeTextEl.textContent = preset.label;
        }
        syncTemplateTriggerUi();
      },
    });

    templateTriggerBtn?.addEventListener('click', () => {
      openTemplatePickerModal();
    });

    syncTemplateTriggerUi();
    modal.body.querySelector<HTMLInputElement>('[data-ref="input-canvas-name"]')?.focus();
  };

  const openCreateCanvasModal = (): void => {
    if (canvases.length >= limits.maxCanvases) {
      toast.warning(i18n.t('admin.spriteboard_canvases.limit_reached_hint', { max: limits.maxCanvases }));
      return;
    }
    openCanvasFormModal('create');
  };

  const openEditCanvasModal = (canvas: SpriteboardCanvasItem): void => {
    openCanvasFormModal('edit', canvas);
  };

  const handleToggleActive = async (canvas: SpriteboardCanvasItem, nextActive: boolean): Promise<void> => {
    if (busyCanvasIds.has(canvas.id)) return;
    busyCanvasIds.add(canvas.id);
    render();
    try {
      const res = await postApi(`/api/admin/spriteboard/canvases/${canvas.id}/active`, { active: nextActive });
      if (!res.ok) {
        toast.error(res.error || i18n.t('common.error'));
        return;
      }
      toast.success(
        nextActive
          ? i18n.t('admin.spriteboard_canvases.status_activated')
          : i18n.t('admin.spriteboard_canvases.status_deactivated')
      );
      await loadCanvases();
    } finally {
      busyCanvasIds.delete(canvas.id);
      render();
    }
  };

  const handleDeleteCanvas = (canvas: SpriteboardCanvasItem): void => {
    if (isDeleteModalOpen) return;
    isDeleteModalOpen = true;

    const modal = openDeleteConfirmModal({
      description: i18n.t('admin.spriteboard_canvases.delete_confirm_desc', {
        height: canvas.height,
        name: canvas.name,
        width: canvas.width,
      }),
      onConfirm: async (inst) => {
        inst.setConfirmLoading(true);
        try {
          const res = await deleteApi(`/api/admin/spriteboard/canvases/${canvas.id}`);
          if (!res.ok) {
            inst.showError(res.error || i18n.t('common.error'));
            return false;
          }
          toast.success(i18n.t('admin.spriteboard_canvases.deleted_success'));
          await loadCanvases();
          return true;
        } finally {
          inst.setConfirmLoading(false);
        }
      },
      title: i18n.t('admin.spriteboard_canvases.delete_confirm_title'),
    });

    const observer = new MutationObserver(() => {
      if (!document.body.contains(modal.backdrop)) {
        isDeleteModalOpen = false;
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true });
  };

  const openCreateSnapshotModal = (canvas: SpriteboardCanvasItem): void => {
    if (isSnapshotModalOpen) return;
    isSnapshotModalOpen = true;

    const checkedAttr = ' checked';
    const bodyHtml = `
      <div class="component-modal-form" data-ref="snapshot-create-form">
        <label class="component-checkbox-row" for="field-snapshot-mark-completed" data-ref="row-snapshot-mark-completed">
          <input id="field-snapshot-mark-completed" class="component-checkbox" data-ref="input-snapshot-mark-completed" type="checkbox"${checkedAttr} />
          <div class="component-checkbox-row__content">
            <span class="component-checkbox-row__title">${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshot_mark_completed_title'))}</span>
            <span class="component-checkbox-row__desc">${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshot_mark_completed_desc'))}</span>
          </div>
        </label>
      </div>
    `;

    openModal({
      bodyHtml,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('admin.spriteboard_canvases.snapshot_confirm_btn'),
      description: i18n.t('admin.spriteboard_canvases.snapshot_modal_desc', { name: canvas.name }),
      onClose: () => {
        isSnapshotModalOpen = false;
      },
      onConfirm: async (inst) => {
        inst.clearError();
        const completedCheckbox = inst.body.querySelector<HTMLInputElement>('[data-ref="input-snapshot-mark-completed"]');
        const markCompleted = Boolean(completedCheckbox?.checked);

        inst.setConfirmLoading(true);
        try {
          const res = await postApi(`/api/admin/spriteboard/canvases/${canvas.id}/snapshot`, { markCompleted });
          if (!res.ok) {
            inst.showError(res.error || i18n.t('common.error'));
            return false;
          }
          toast.success(i18n.t('admin.spriteboard_canvases.snapshot_created_success'));
          await Promise.all([loadCanvases(), loadSnapshots()]);
          return true;
        } finally {
          inst.setConfirmLoading(false);
        }
      },
      size: 'sm',
      title: i18n.t('admin.spriteboard_canvases.snapshot_modal_title'),
    });
  };

  const handleReopenCanvas = async (canvas: SpriteboardCanvasItem): Promise<void> => {
    if (busyCanvasIds.has(canvas.id)) return;
    busyCanvasIds.add(canvas.id);
    render();
    try {
      const res = await postApi(`/api/admin/spriteboard/canvases/${canvas.id}/completed`, { completed: false });
      if (!res.ok) {
        toast.error(res.error || i18n.t('common.error'));
        return;
      }
      toast.success(i18n.t('admin.spriteboard_canvases.reopen_success'));
      await loadCanvases();
    } finally {
      busyCanvasIds.delete(canvas.id);
      render();
    }
  };

  const handleDeleteSnapshot = (snapshot: SpriteboardSnapshotItem): void => {
    if (isDeleteSnapshotModalOpen || busySnapshotUuids.has(snapshot.uuid)) return;
    isDeleteSnapshotModalOpen = true;

    const modal = openDeleteConfirmModal({
      description: i18n.t('admin.spriteboard_canvases.snapshot_delete_desc', {
        name: snapshot.name,
        uuid: snapshot.uuid,
      }),
      onConfirm: async (inst) => {
        busySnapshotUuids.add(snapshot.uuid);
        inst.setConfirmLoading(true);
        try {
          const res = await deleteApi(`/api/admin/spriteboard/snapshots/${encodeURIComponent(snapshot.uuid)}`);
          if (!res.ok) {
            inst.showError(res.error || i18n.t('common.error'));
            return false;
          }
          toast.success(i18n.t('admin.spriteboard_canvases.snapshot_deleted_success'));
          await Promise.all([loadSnapshots(), loadCanvases()]);
          return true;
        } finally {
          busySnapshotUuids.delete(snapshot.uuid);
          inst.setConfirmLoading(false);
        }
      },
      title: i18n.t('admin.spriteboard_canvases.snapshot_delete_title'),
    });

    const observer = new MutationObserver(() => {
      if (!document.body.contains(modal.backdrop)) {
        isDeleteSnapshotModalOpen = false;
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true });
  };

  const renderCanvasesBody = (manageable: boolean): string => {
    if (isLoading) {
      return `
        <div class="component-empty-state component-empty-state--table" data-ref="canvases-loading-state">
          <div class="component-empty-state-title">${escapeHtml(i18n.t('common.loading'))}</div>
        </div>
      `;
    }
    if (loadError) {
      return `
        <div class="component-empty-state component-empty-state--table" data-ref="canvases-error-state">
          <div class="component-empty-state-title">${escapeHtml(loadError)}</div>
          <button type="button" class="component-button component-button--h34" data-ref="btn-retry-canvases">${escapeHtml(i18n.t('common.refresh'))}</button>
        </div>
      `;
    }
    if (canvases.length === 0) {
      return `
        <div class="component-empty-state component-empty-state--table" data-ref="canvases-empty-state">
          <div class="component-empty-state-title">${escapeHtml(i18n.t('admin.spriteboard_canvases.empty_title'))}</div>
          <div class="component-empty-state-desc">${escapeHtml(i18n.t('admin.spriteboard_canvases.empty_desc'))}</div>
        </div>
      `;
    }

    const rowsHtml = canvases
      .map((canvas) => {
        const isBusy = busyCanvasIds.has(canvas.id);
        const templateItem = findTemplateById(canvas.template_image);
        const templateLabel = templateItem ? templateItem.label : i18n.t('admin.spriteboard_canvases.template_none');
        const totalCapacity = canvas.width * canvas.height;
        const paintedText = i18n.t('admin.spriteboard_canvases.painted_badge', {
          painted: canvas.painted_pixels,
          total: totalCapacity,
        });

        let statusText = i18n.t('admin.spriteboard_canvases.inactive_badge');
        let statusClass = 'component-badge component-badge--sm';
        if (canvas.is_active && canvas.is_completed) {
          statusText = i18n.t('admin.spriteboard_canvases.active_completed_badge');
          statusClass = 'component-badge component-badge--sm component-badge--dark-glass';
        } else if (canvas.is_active) {
          statusText = i18n.t('admin.spriteboard_canvases.active_badge');
          statusClass = 'component-badge component-badge--sm component-badge--dark-glass';
        } else if (canvas.is_completed) {
          statusText = i18n.t('admin.spriteboard_canvases.completed_badge');
        }
        const statusBadge = `<span class="${statusClass}">${escapeHtml(statusText)}</span>`;

        const toggleBtn = manageable
          ? canvas.is_active
            ? `<button type="button" class="component-button component-button--h34${isBusy ? ' is-disabled' : ''}" data-action="deactivate" data-canvas-id="${canvas.id}"${isBusy ? ' disabled' : ''}>${escapeHtml(i18n.t('admin.spriteboard_canvases.deactivate'))}</button>`
            : `<button type="button" class="component-button component-button--h34 component-button--black${isBusy ? ' is-disabled' : ''}" data-action="activate" data-canvas-id="${canvas.id}"${isBusy ? ' disabled' : ''}>${escapeHtml(i18n.t('admin.spriteboard_canvases.activate'))}</button>`
          : '';

        const snapshotBtn = manageable
          ? `<button type="button" class="component-button component-button--h34${isBusy ? ' is-disabled' : ''}" data-action="snapshot" data-canvas-id="${canvas.id}"${isBusy ? ' disabled' : ''}>${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshot_btn'))}</button>`
          : '';

        const reopenBtn = manageable && canvas.is_completed && canvas.painted_pixels < totalCapacity
          ? `<button type="button" class="component-button component-button--h34${isBusy ? ' is-disabled' : ''}" data-action="reopen" data-canvas-id="${canvas.id}"${isBusy ? ' disabled' : ''}>${escapeHtml(i18n.t('admin.spriteboard_canvases.reopen_btn'))}</button>`
          : '';

        const editBtn = manageable
          ? `<button type="button" class="component-button component-button--h34" data-action="edit" data-canvas-id="${canvas.id}">${escapeHtml(i18n.t('admin.spriteboard_canvases.edit_btn'))}</button>`
          : '';

        const deleteBtn = manageable
          ? `<button type="button" class="component-button component-button--h34 component-button--danger" data-action="delete" data-canvas-id="${canvas.id}">${escapeHtml(i18n.t('admin.spriteboard_canvases.delete_btn'))}</button>`
          : '';

        return `
          <tr data-ref="canvas-row-${canvas.id}">
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(canvas.name)}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm component-badge--truncate">${escapeHtml(canvas.uuid)}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.spriteboard_canvases.dimensions_badge', { height: canvas.height, width: canvas.width }))}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(paintedText)}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(templateLabel)}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('admin.spriteboard_canvases.price_badge', { price: formatUsdFromCents(canvas.pixel_price_cents) }))}</span>
            </td>
            <td>${statusBadge}</td>
            <td class="component-table__cell--right">
              <div class="component-table-row-actions">
                ${toggleBtn}
                ${reopenBtn}
                ${snapshotBtn}
                ${editBtn}
                ${deleteBtn}
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div class="component-table-wrapper component-table-wrapper--flush">
        <table class="component-table component-table--flush" data-ref="table-canvases">
          <thead>
            <tr>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.col_name'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.col_uuid'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.col_size'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.col_painted'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.col_template'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.col_price'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.col_status'))}</th>
              <th class="component-table__cell--right">${escapeHtml(i18n.t('admin.spriteboard_canvases.col_actions'))}</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  };

  const renderSnapshotsBody = (manageable: boolean): string => {
    if (isLoadingSnapshots && snapshots.length === 0) {
      return `
        <div class="component-empty-state component-empty-state--table" data-ref="snapshots-loading-state">
          <div class="component-empty-state-title">${escapeHtml(i18n.t('common.loading'))}</div>
        </div>
      `;
    }
    if (snapshotsLoadError) {
      return `
        <div class="component-empty-state component-empty-state--table" data-ref="snapshots-error-state">
          <div class="component-empty-state-title">${escapeHtml(snapshotsLoadError)}</div>
          <button type="button" class="component-button component-button--h34" data-ref="btn-retry-snapshots">${escapeHtml(i18n.t('common.refresh'))}</button>
        </div>
      `;
    }
    if (snapshots.length === 0) {
      return `
        <div class="component-empty-state component-empty-state--table" data-ref="snapshots-empty-state">
          <div class="component-empty-state-title">${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshots_empty_title'))}</div>
          <div class="component-empty-state-desc">${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshots_empty_desc'))}</div>
        </div>
      `;
    }

    const rowsHtml = snapshots
      .map((snapshot) => {
        const isBusy = busySnapshotUuids.has(snapshot.uuid);
        const sizeText = i18n.t('admin.spriteboard_canvases.dimensions_badge', {
          height: snapshot.height,
          width: snapshot.width,
        });
        const secretsText = i18n.t('admin.spriteboard_canvases.painted_badge', {
          painted: snapshot.painted_pixels,
          total: snapshot.total_pixels,
        });
        const triggerText = snapshot.trigger_type === 'auto_completed'
          ? i18n.t('admin.spriteboard_canvases.snapshots_trigger_auto')
          : i18n.t('admin.spriteboard_canvases.snapshots_trigger_manual');
        const createdDate = new Date(snapshot.created_at);
        const dateText = Number.isNaN(createdDate.getTime())
          ? snapshot.created_at
          : createdDate.toLocaleString(i18n.getLanguage());
        const deleteBtn = manageable
          ? `<button type="button" class="component-button component-button--h34 component-button--danger${isBusy ? ' is-disabled' : ''}" data-action="delete-snapshot" data-snapshot-uuid="${escapeHtml(snapshot.uuid)}"${isBusy ? ' disabled' : ''}>${escapeHtml(i18n.t('admin.spriteboard_canvases.delete_btn'))}</button>`
          : '';

        return `
          <tr data-ref="snapshot-row-${escapeHtml(snapshot.uuid)}">
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(snapshot.name)}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm component-badge--truncate">${escapeHtml(snapshot.uuid)}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(sizeText)}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(secretsText)}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(triggerText)}</span>
            </td>
            <td>
              <span class="component-badge component-badge--sm">${escapeHtml(dateText)}</span>
            </td>
            <td class="component-table__cell--right">
              <div class="component-table-row-actions">
                ${deleteBtn}
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div class="component-table-wrapper component-table-wrapper--flush">
        <table class="component-table component-table--flush" data-ref="table-snapshots">
          <thead>
            <tr>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshots_col_name'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshots_col_uuid'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshots_col_size'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshots_col_secrets'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshots_col_trigger'))}</th>
              <th>${escapeHtml(i18n.t('admin.spriteboard_canvases.snapshots_col_created'))}</th>
              <th class="component-table__cell--right">${escapeHtml(i18n.t('admin.spriteboard_canvases.col_actions'))}</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  };

  const render = (): void => {
    cleanupTabSlider?.();
    cleanupTabSlider = null;

    const manageable = canManage();
    const limitReached = canvases.length >= limits.maxCanvases;
    const countBadgeText = activeTab === 'canvases'
      ? i18n.t('admin.spriteboard_canvases.capacity_badge', {
        count: canvases.length,
        max: limits.maxCanvases,
      })
      : i18n.t('admin.spriteboard_canvases.snapshots_count_badge', {
        count: snapshots.length,
      });

    const activeTabIndex = activeTab === 'canvases' ? 0 : 1;
    const bodyContentHtml = activeTab === 'canvases'
      ? renderCanvasesBody(manageable)
      : renderSnapshotsBody(manageable);

    container.innerHTML = `
      <div class="component-block__header" data-ref="canvases-header">
        <div class="component-block__title-group">
          <div class="component-title-badge">
            <svg class="component-icon component-icon--sm" aria-hidden="true"><use href="/icons.svg#grid_view"></use></svg>
            <h1 class="component-title-badge__text" data-ref="canvases-title">${escapeHtml(i18n.t('admin.spriteboard_canvases.title'))}</h1>
          </div>
          <div class="component-toggle-pill component-toggle-pill--slider" data-ref="spriteboard-tabs-slider" data-tabs="2" data-active-index="${activeTabIndex}" style="--slider-tab-count: 2; --slider-active-index: ${activeTabIndex};">
            <div class="component-toggle-indicator" data-ref="spriteboard-tabs-indicator"></div>
            <button type="button" class="component-tab${activeTab === 'canvases' ? ' is-active' : ''}" data-ref="tab-canvases" data-tab="canvases">
              ${escapeHtml(i18n.t('admin.spriteboard_canvases.tab_canvases'))}
            </button>
            <button type="button" class="component-tab${activeTab === 'snapshots' ? ' is-active' : ''}" data-ref="tab-snapshots" data-tab="snapshots">
              ${escapeHtml(i18n.t('admin.spriteboard_canvases.tab_snapshots'))}
            </button>
          </div>
          <span class="component-badge component-badge--sm" data-ref="canvases-capacity-badge">${escapeHtml(countBadgeText)}</span>
        </div>
        <div class="component-block__actions">
          <button type="button" class="component-button component-button--h36 component-button--icon-only" data-ref="btn-refresh-canvases" data-tooltip="${escapeHtml(i18n.t('admin.spriteboard_canvases.refresh_tooltip'))}" aria-label="${escapeHtml(i18n.t('admin.spriteboard_canvases.refresh_tooltip'))}">
            <svg class="component-icon component-icon--sm" aria-hidden="true"><use href="/icons.svg#refresh"></use></svg>
          </button>
          ${manageable && activeTab === 'canvases' ? `<button type="button" class="component-button component-button--h36 component-button--black${limitReached ? ' is-disabled' : ''}" data-ref="btn-create-canvas"${limitReached ? ' disabled' : ''}>${escapeHtml(i18n.t('admin.spriteboard_canvases.create_btn'))}</button>` : ''}
        </div>
      </div>
      <div class="component-block__scrollable" data-ref="canvases-body">
        ${bodyContentHtml}
      </div>
    `;

    renderIcons(container);
    const tabSliderEl = container.querySelector<HTMLElement>('[data-ref="spriteboard-tabs-slider"]');
    cleanupTabSlider = setupSliderPill(tabSliderEl, (_index, tab) => {
      const nextTab = tab.getAttribute('data-tab') === 'snapshots' ? 'snapshots' : 'canvases';
      if (nextTab === activeTab) return;
      activeTab = nextTab;
      render();
      if (activeTab === 'snapshots') {
        void loadSnapshots();
      }
    });
  };

  container.addEventListener('click', (e: MouseEvent) => {
    const targetEl = e.target as HTMLElement | null;
    if (!targetEl) return;

    if (targetEl.closest('[data-ref="btn-refresh-canvases"], [data-ref="btn-retry-canvases"]')) {
      if (activeTab === 'snapshots') {
        void loadSnapshots();
      } else {
        void loadCanvases();
      }
      return;
    }

    if (targetEl.closest('[data-ref="btn-retry-snapshots"]')) {
      void loadSnapshots();
      return;
    }

    if (targetEl.closest('[data-ref="btn-create-canvas"]')) {
      openCreateCanvasModal();
      return;
    }

    const actionBtn = targetEl.closest<HTMLButtonElement>('[data-action]');
    if (!actionBtn) return;

    const action = actionBtn.getAttribute('data-action');
    if (action === 'delete-snapshot') {
      const snapUuid = actionBtn.getAttribute('data-snapshot-uuid') || '';
      const targetSnap = snapshots.find((s) => s.uuid === snapUuid);
      if (targetSnap) {
        handleDeleteSnapshot(targetSnap);
      }
      return;
    }

    const canvasId = Number(actionBtn.getAttribute('data-canvas-id'));
    const target = canvases.find((c) => c.id === canvasId);
    if (!target) return;

    if (action === 'activate') {
      void handleToggleActive(target, true);
    } else if (action === 'deactivate') {
      void handleToggleActive(target, false);
    } else if (action === 'snapshot') {
      openCreateSnapshotModal(target);
    } else if (action === 'reopen') {
      void handleReopenCanvas(target);
    } else if (action === 'edit') {
      openEditCanvasModal(target);
    } else if (action === 'delete') {
      handleDeleteCanvas(target);
    }
  });

  const loadSnapshots = async (): Promise<void> => {
    if (isLoadingSnapshots) return;
    isLoadingSnapshots = true;
    snapshotsLoadError = '';
    if (activeTab === 'snapshots' && snapshots.length === 0) {
      render();
    }

    try {
      const res = await getApi<SnapshotsApiResponse>('/api/admin/spriteboard/snapshots');
      if (!res.ok) {
        snapshotsLoadError = res.error || i18n.t('admin.spriteboard_canvases.snapshots_error_load');
        snapshots = [];
      } else {
        snapshots = Array.isArray(res.snapshots) ? res.snapshots : [];
      }
    } catch {
      snapshotsLoadError = i18n.t('common.connection_error');
      snapshots = [];
    } finally {
      isLoadingSnapshots = false;
      render();
    }
  };

  const loadCanvases = async (): Promise<void> => {
    if (isLoadingCanvases) return;
    isLoadingCanvases = true;
    isLoading = canvases.length === 0;
    loadError = '';
    if (isLoading) {
      render();
    }

    try {
      const res = await getApi<CanvasesApiResponse>('/api/admin/spriteboard/canvases');
      if (!res.ok) {
        loadError = res.error || i18n.t('admin.spriteboard_canvases.error_load');
        canvases = [];
        activeCanvas = null;
      } else {
        canvases = Array.isArray(res.canvases) ? res.canvases : [];
        activeCanvas = res.activeCanvas || null;
        if (res.limits) {
          limits = res.limits;
        }
        if (Array.isArray(res.sizePresets)) {
          sizePresets = res.sizePresets;
        }
        if (Array.isArray(res.templates)) {
          templates = res.templates;
        }
      }
    } catch {
      loadError = i18n.t('common.connection_error');
      canvases = [];
      activeCanvas = null;
    } finally {
      isLoading = false;
      isLoadingCanvases = false;
      render();
    }
  };

  registerViewCleanup(container, () => {
    cleanupTabSlider?.();
    cleanupTabSlider = null;
  });

  await Promise.all([loadCanvases(), loadSnapshots()]);
  return container;
}

export {
  createSpriteboardCanvasesView
};
