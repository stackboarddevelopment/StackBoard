import { deleteApi, getApi, postApi, putApi } from '../services/api.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupDropdown, type DropdownController } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openConfirmModal, openModal } from '../components/modal.component.js';
import { openDeleteConfirmModal } from '../components/modal-dialogs.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface CanvasPaletteColor {
  colorIndex: number;
  hexColor: string;
  id?: number;
  isEnabled: boolean;
  name: string | null;
  sortOrder?: number;
}

interface CanvasItem {
  activatedAt: string | null;
  backgroundColor: string;
  createdAt: string;
  description: string | null;
  endedAt: string | null;
  endsAt: string | null;
  generation: number;
  height: number;
  id: number;
  initialHeight: number;
  initialWidth: number;
  isReadOnly: boolean;
  lastExpandedAt: string | null;
  lastResetAt: string | null;
  name: string;
  paintedPixelsCount: number;
  palette: CanvasPaletteColor[];
  participantsCount: number;
  pixelBatchLimit: number;
  pixelRechargeSeconds: number;
  slug: string;
  snapshotsCount: number;
  startsAt: string | null;
  status: 'active' | 'archived' | 'draft' | 'ended' | 'scheduled';
  updatedAt: string;
  uuid: string;
  width: number;
}

interface CanvasParticipantItem {
  availablePixels: number;
  blockedReason: string | null;
  blockedUntil: string | null;
  email: string;
  isBlocked: boolean;
  lastPlacedAt: string | null;
  pixelsPlacedCount: number;
  userId: number;
  username: string;
}

interface CanvasSnapshotItem {
  binaryS3Key: string | null;
  createdAt: string;
  createdBy: number | null;
  eventsCount?: number;
  generation: number;
  height: number;
  id: number;
  imageS3Key: string | null;
  jsonlS3Key?: string | null;
  paintedPixelsCount: number;
  snapshotType: string;
  uuid?: string;
  width: number;
}

interface CanvasEventItem {
  actorUserId: number | null;
  actorUsername: string | null;
  createdAt: string;
  eventType: string;
  id: number;
  reason: string | null;
}

interface CanvasScheduledActionItem {
  actionType: 'expand' | 'reset';
  createdAt: string;
  errorMessage: string | null;
  executedAt: string | null;
  id: number;
  reason: string | null;
  scheduledAt: string;
  status: 'cancelled' | 'executed' | 'failed' | 'pending';
  targetHeight: number | null;
  targetWidth: number | null;
}

interface CanvasDetailResponse {
  canvas: CanvasItem;
  error?: string;
  events: CanvasEventItem[];
  ok: boolean;
  participants: CanvasParticipantItem[];
  scheduledActions: CanvasScheduledActionItem[];
  snapshots: CanvasSnapshotItem[];
}

type CanvasesPageMode = 'events' | 'participants' | 'schedules' | 'snapshots';

let lastSelectedCanvasId: number | null = null;

function toDatetimeLocalValue(mysqlDt: string | null): string {
  if (!mysqlDt) {
    return '';
  }
  const isoUtc = mysqlDt.includes('T')
    ? (mysqlDt.endsWith('Z') ? mysqlDt : `${mysqlDt}Z`)
    : `${mysqlDt.replace(' ', 'T').slice(0, 19)}Z`;
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) {
    return '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(val: string): string | null {
  const clean = val.trim();
  if (!clean) {
    return null;
  }
  const d = new Date(clean);
  if (Number.isNaN(d.getTime())) {
    return null;
  }
  return d.toISOString();
}

function formatDateDisplay(rawDate: string | null): string {
  if (!rawDate) {
    return '—';
  }
  const normalized = rawDate.includes('T') ? rawDate : `${rawDate.replace(' ', 'T').slice(0, 19)}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) {
    return rawDate;
  }
  return d.toLocaleDateString(i18n.getLanguage(), {
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getQueryCanvasId(): number | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const raw = new URLSearchParams(window.location.search).get('canvasId');
  const parsed = raw ? Number(raw) : 0;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function syncUrlCanvasId(canvasId: number | null): void {
  if (typeof window === 'undefined') {
    return;
  }
  const url = new URL(window.location.href);
  if (canvasId) {
    url.searchParams.set('canvasId', String(canvasId));
  } else {
    url.searchParams.delete('canvasId');
  }
  const next = `${url.pathname}${url.search}`;
  if (next !== `${window.location.pathname}${window.location.search}`) {
    window.history.replaceState({}, '', next);
  }
}

function getStatusBadgeHtml(status: string, isReadOnly: boolean): string {
  const badges: string[] = [];
  if (status === 'active') {
    badges.push(`<span class="component-badge component-badge--sm component-badge--success">${escapeHtml(i18n.t('admin.canvases.status_active'))}</span>`);
  } else if (status === 'scheduled') {
    badges.push(`<span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('admin.canvases.status_scheduled'))}</span>`);
  } else if (status === 'ended') {
    badges.push(`<span class="component-badge component-badge--sm component-badge--neutral">${escapeHtml(i18n.t('admin.canvases.status_ended'))}</span>`);
  } else if (status === 'archived') {
    badges.push(`<span class="component-badge component-badge--sm component-badge--neutral">${escapeHtml(i18n.t('admin.canvases.status_archived'))}</span>`);
  } else {
    badges.push(`<span class="component-badge component-badge--sm component-badge--neutral">${escapeHtml(i18n.t('admin.canvases.status_draft'))}</span>`);
  }
  if (isReadOnly) {
    badges.push(`<span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('admin.canvases.status_read_only'))}</span>`);
  }
  return badges.join('');
}

function getScheduleStatusBadgeHtml(status: CanvasScheduledActionItem['status'], errorMessage: string | null): string {
  if (status === 'executed') {
    return `<span class="component-badge component-badge--sm component-badge--success">${escapeHtml(i18n.t('admin.canvases.status_executed'))}</span>`;
  }
  if (status === 'failed') {
    const tooltipAttr = errorMessage ? ` data-tooltip="${escapeHtml(errorMessage)}"` : '';
    return `<span class="component-badge component-badge--sm component-badge--danger"${tooltipAttr}>${escapeHtml(i18n.t('admin.canvases.status_failed'))}</span>`;
  }
  if (status === 'cancelled') {
    return `<span class="component-badge component-badge--sm component-badge--neutral">${escapeHtml(i18n.t('admin.canvases.status_cancelled'))}</span>`;
  }
  return `<span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('admin.canvases.status_pending'))}</span>`;
}

function getPageTitleKey(mode: CanvasesPageMode): string {
  if (mode === 'events') {
    return 'admin.canvases.events_section';
  }
  if (mode === 'schedules') {
    return 'admin.canvases.schedules_section';
  }
  if (mode === 'snapshots') {
    return 'admin.canvases.snapshots_section';
  }
  return 'admin.canvases.title';
}

function getEmptyMeta(mode: CanvasesPageMode): { descKey: string; graphicType: 'publications' | 'reports' | 'users'; titleKey: string } {
  if (mode === 'events') {
    return { descKey: 'admin.canvases.empty_events', graphicType: 'reports', titleKey: 'admin.canvases.events_section' };
  }
  if (mode === 'schedules') {
    return { descKey: 'admin.canvases.empty_schedules', graphicType: 'reports', titleKey: 'admin.canvases.schedules_section' };
  }
  if (mode === 'snapshots') {
    return { descKey: 'admin.canvases.empty_snapshots', graphicType: 'publications', titleKey: 'admin.canvases.snapshots_section' };
  }
  return { descKey: 'admin.canvases.empty_participants', graphicType: 'users', titleKey: 'admin.canvases.participants_section' };
}

async function createCanvasesPageView(navigate: (path: string) => void, mode: CanvasesPageMode): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'canvases-layout');
  container.style.height = '100%';
  container.style.width = '100%';
  container.style.padding = '0';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';

  let canvases: CanvasItem[] = [];
  let selectedCanvasId: number | null = getQueryCanvasId() ?? lastSelectedCanvasId;
  let detailData: CanvasDetailResponse | null = null;
  let canvasDropdown: DropdownController | null = null;

  const renderTableContent = (tableEl: HTMLTableElement, tableWrapper: HTMLElement): void => {
    const theadEl = tableEl.querySelector<HTMLElement>('[data-ref="canvases-thead"]');
    const tbodyEl = tableEl.querySelector<HTMLElement>('[data-ref="canvases-tbody"]');
    if (!theadEl || !tbodyEl) {
      return;
    }

    if (canvases.length === 0 || !detailData?.canvas) {
      tableEl.classList.add('is-hidden');
      const emptyEl = renderEmptyState({
        container: tableWrapper,
        dataRef: 'canvases-empty-state',
        desc: i18n.t('admin.canvases.empty_desc'),
        graphicType: 'default',
        isTable: true,
        title: i18n.t('admin.canvases.empty_title'),
      });
      if (mode === 'participants') {
        const actionWrap = document.createElement('div');
        actionWrap.style.marginTop = '16px';
        const btnCreate = document.createElement('button');
        btnCreate.type = 'button';
        btnCreate.className = 'component-button component-button--black component-button--h36';
        btnCreate.textContent = i18n.t('admin.canvases.create_btn');
        btnCreate.addEventListener('click', () => openCreateCanvasModal());
        actionWrap.appendChild(btnCreate);
        emptyEl.appendChild(actionWrap);
      }
      return;
    }

    if (mode === 'participants') {
      const rows = detailData.participants || [];
      if (rows.length === 0) {
        tableEl.classList.add('is-hidden');
        const emptyMeta = getEmptyMeta(mode);
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'canvases-empty-state',
          desc: i18n.t(emptyMeta.descKey),
          graphicType: emptyMeta.graphicType,
          isTable: true,
          title: i18n.t(emptyMeta.titleKey),
        });
        return;
      }

      tableEl.classList.remove('is-hidden');
      removeEmptyState(tableWrapper, 'canvases-empty-state');
      theadEl.innerHTML = `
        <tr>
          <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.canvases.col_user'))}</th>
          <th>${escapeHtml(i18n.t('admin.canvases.col_pixels'))}</th>
          <th>${escapeHtml(i18n.t('admin.canvases.col_available'))}</th>
          <th>${escapeHtml(i18n.t('admin.canvases.col_last_active'))}</th>
          <th>${escapeHtml(i18n.t('admin.canvases.col_status'))}</th>
          <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.canvases.col_actions'))}</th>
        </tr>
      `;
      tbodyEl.innerHTML = rows
        .map((p) => `
          <tr class="component-table__row" data-ref="participant-row-${p.userId}">
            <td class="component-table__cell component-table__cell--pl20">
              <div class="component-table__primary">${escapeHtml(p.username)}</div>
              <div class="component-table__subtext">${escapeHtml(p.email)}</div>
            </td>
            <td class="component-table__cell">
              <span class="component-badge component-badge--sm component-badge--neutral">${p.pixelsPlacedCount}</span>
            </td>
            <td class="component-table__cell">${p.availablePixels}</td>
            <td class="component-table__cell">${escapeHtml(formatDateDisplay(p.lastPlacedAt))}</td>
            <td class="component-table__cell">
              ${p.isBlocked
                ? `<span class="component-badge component-badge--sm component-badge--danger">${escapeHtml(i18n.t('admin.canvases.status_blocked'))}</span>`
                : `<span class="component-badge component-badge--sm component-badge--success">${escapeHtml(i18n.t('admin.canvases.status_active'))}</span>`}
            </td>
            <td class="component-table__cell component-table__cell--pr20">
              <button type="button" class="component-button component-button--h30 component-button--secondary" data-action="toggle-block" data-user-id="${p.userId}" data-blocked="${p.isBlocked ? '1' : '0'}">
                ${escapeHtml(p.isBlocked ? i18n.t('admin.canvases.unblock_user') : i18n.t('admin.canvases.block_user'))}
              </button>
            </td>
          </tr>
        `)
        .join('');
      return;
    }

    if (mode === 'events') {
      const rows = detailData.events || [];
      if (rows.length === 0) {
        tableEl.classList.add('is-hidden');
        const emptyMeta = getEmptyMeta(mode);
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'canvases-empty-state',
          desc: i18n.t(emptyMeta.descKey),
          graphicType: emptyMeta.graphicType,
          isTable: true,
          title: i18n.t(emptyMeta.titleKey),
        });
        return;
      }

      tableEl.classList.remove('is-hidden');
      removeEmptyState(tableWrapper, 'canvases-empty-state');
      theadEl.innerHTML = `
        <tr>
          <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.canvases.col_event'))}</th>
          <th>${escapeHtml(i18n.t('admin.canvases.col_actor'))}</th>
          <th>${escapeHtml(i18n.t('admin.canvases.col_reason'))}</th>
          <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.canvases.col_date'))}</th>
        </tr>
      `;
      tbodyEl.innerHTML = rows
        .map((ev) => `
          <tr class="component-table__row" data-ref="event-row-${ev.id}">
            <td class="component-table__cell component-table__cell--pl20">
              <span class="component-badge component-badge--sm component-badge--neutral">${escapeHtml(ev.eventType)}</span>
            </td>
            <td class="component-table__cell">${escapeHtml(ev.actorUsername || '—')}</td>
            <td class="component-table__cell component-table__cell--truncate">${escapeHtml(ev.reason || '—')}</td>
            <td class="component-table__cell component-table__cell--pr20">${escapeHtml(formatDateDisplay(ev.createdAt))}</td>
          </tr>
        `)
        .join('');
      return;
    }

    if (mode === 'schedules') {
      const rows = detailData.scheduledActions || [];
      if (rows.length === 0) {
        tableEl.classList.add('is-hidden');
        const emptyMeta = getEmptyMeta(mode);
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'canvases-empty-state',
          desc: i18n.t(emptyMeta.descKey),
          graphicType: emptyMeta.graphicType,
          isTable: true,
          title: i18n.t(emptyMeta.titleKey),
        });
        return;
      }

      tableEl.classList.remove('is-hidden');
      removeEmptyState(tableWrapper, 'canvases-empty-state');
      theadEl.innerHTML = `
        <tr>
          <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.canvases.col_action'))}</th>
          <th>${escapeHtml(i18n.t('admin.canvases.col_target'))}</th>
          <th>${escapeHtml(i18n.t('admin.canvases.col_scheduled_for'))}</th>
          <th>${escapeHtml(i18n.t('admin.canvases.col_status'))}</th>
          <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.canvases.col_actions'))}</th>
        </tr>
      `;
      tbodyEl.innerHTML = rows
        .map((sa) => {
          const actionLabel = sa.actionType === 'expand'
            ? i18n.t('admin.canvases.action_expand')
            : i18n.t('admin.canvases.action_reset');
          const targetLabel = sa.actionType === 'expand' && sa.targetWidth && sa.targetHeight
            ? `${sa.targetWidth}×${sa.targetHeight}`
            : '—';
          return `
            <tr class="component-table__row" data-ref="schedule-row-${sa.id}">
              <td class="component-table__cell component-table__cell--pl20">
                <span class="component-badge component-badge--sm component-badge--neutral">${escapeHtml(actionLabel)}</span>
              </td>
              <td class="component-table__cell">${escapeHtml(targetLabel)}</td>
              <td class="component-table__cell">${escapeHtml(formatDateDisplay(sa.scheduledAt))}</td>
              <td class="component-table__cell">${getScheduleStatusBadgeHtml(sa.status, sa.errorMessage)}</td>
              <td class="component-table__cell component-table__cell--pr20">
                ${sa.status === 'pending'
                  ? `<button type="button" class="component-button component-button--h30 component-button--danger" data-action="cancel-schedule" data-schedule-id="${sa.id}">${escapeHtml(i18n.t('admin.canvases.cancel_schedule'))}</button>`
                  : '—'}
              </td>
            </tr>
          `;
        })
        .join('');
      return;
    }

    const snapshotRows = detailData.snapshots || [];
    if (snapshotRows.length === 0) {
      tableEl.classList.add('is-hidden');
      const emptyMeta = getEmptyMeta(mode);
      renderEmptyState({
        container: tableWrapper,
        dataRef: 'canvases-empty-state',
        desc: i18n.t(emptyMeta.descKey),
        graphicType: emptyMeta.graphicType,
        isTable: true,
        title: i18n.t(emptyMeta.titleKey),
      });
      return;
    }

    tableEl.classList.remove('is-hidden');
    removeEmptyState(tableWrapper, 'canvases-empty-state');
    theadEl.innerHTML = `
      <tr>
        <th class="component-table__cell--pl20">${escapeHtml(i18n.t('admin.canvases.col_type'))}</th>
        <th>${escapeHtml(i18n.t('admin.canvases.col_dimensions'))}</th>
        <th>${escapeHtml(i18n.t('admin.canvases.col_pixels'))}</th>
        <th>${escapeHtml(i18n.t('admin.canvases.col_s3_key'))}</th>
        <th class="component-table__cell--pr20">${escapeHtml(i18n.t('admin.canvases.col_date'))}</th>
      </tr>
    `;
    tbodyEl.innerHTML = snapshotRows
      .map((s) => {
        const s3Key = s.jsonlS3Key || s.binaryS3Key || s.imageS3Key || '';
        return `
          <tr class="component-table__row" data-ref="snapshot-row-${s.id}">
            <td class="component-table__cell component-table__cell--pl20">
              <span class="component-badge component-badge--sm component-badge--neutral">${escapeHtml(s.snapshotType)}</span>
            </td>
            <td class="component-table__cell">${s.width}×${s.height} · ${escapeHtml(i18n.t('admin.canvases.generation', { gen: s.generation }))}</td>
            <td class="component-table__cell">${s.paintedPixelsCount}</td>
            <td class="component-table__cell">
              ${s3Key
                ? `
                  <div class="component-table__key-cell">
                    <span class="component-table__mono component-table__key-text" data-tooltip="${escapeHtml(s3Key)}">${escapeHtml(s3Key)}</span>
                    <button type="button" class="component-button component-button--h30 component-button--secondary component-button--icon-only" data-action="copy-s3-key" data-s3-key="${escapeHtml(s3Key)}" data-tooltip="${escapeHtml(i18n.t('admin.canvases.copy_s3_key'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.copy_s3_key'))}">
                      <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#content_copy"></use></svg>
                    </button>
                  </div>
                `
                : '—'}
            </td>
            <td class="component-table__cell component-table__cell--pr20">${escapeHtml(formatDateDisplay(s.createdAt))}</td>
          </tr>
        `;
      })
      .join('');
  };

  const renderLayout = (): void => {
    canvasDropdown?.destroy();
    canvasDropdown = null;

    const currentCanvas = detailData?.canvas || null;
    const isSubPage = mode !== 'participants';
    const selectedLabel = currentCanvas
      ? `${currentCanvas.name} (${currentCanvas.width}×${currentCanvas.height})`
      : i18n.t('admin.canvases.select_canvas');

    const dropdownItemsHtml = canvases
      .map((item) => {
        const isActiveItem = item.id === selectedCanvasId;
        return `
          <button type="button" class="component-menu__item${isActiveItem ? ' is-active' : ''}" data-value="${item.id}" data-ref="option-canvas-${item.id}">
            <svg class="component-icon component-menu__item-icon" aria-hidden="true"><use href="/icons.svg#grid_view"></use></svg>
            <span class="component-menu__item-text">${escapeHtml(item.name)} (${item.width}×${item.height})</span>
          </button>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="component-block component-block--flush" data-ref="canvases-card">
        <div class="component-block__header" data-ref="canvases-header">
          <div class="component-block__title-group" data-ref="canvases-title-group">
            ${isSubPage ? `
              <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-back-canvases" data-tooltip="${escapeHtml(i18n.t('admin.canvases.back_to_canvases'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.back_to_canvases'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#arrow_back"></use></svg>
              </button>
            ` : ''}
            <div class="component-title-badge" data-ref="canvases-title-badge">
              <h1 class="component-title-badge__text" data-ref="canvases-title">${escapeHtml(i18n.t(getPageTitleKey(mode)))}</h1>
            </div>
            ${canvases.length > 0 ? `
              <div class="component-dropdown component-dropdown--compact" data-ref="dropdown-wrapper-canvas">
                <button type="button" class="component-dropdown__trigger" data-ref="btn-trigger-canvas" aria-label="${escapeHtml(i18n.t('admin.canvases.select_canvas'))}">
                  <div class="component-dropdown__trigger-left">
                    <svg class="component-icon component-dropdown__trigger-icon" aria-hidden="true"><use href="/icons.svg#grid_view"></use></svg>
                    <span class="component-dropdown__trigger-text" data-ref="canvas-selected-text">${escapeHtml(selectedLabel)}</span>
                  </div>
                  <svg class="component-icon component-dropdown__trigger-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
                </button>
                <div class="component-menu-backdrop" data-ref="dropdown-backdrop-canvas">
                  <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="dropdown-menu-canvas">
                    <div class="component-menu__list component-menu__list--scrollable" data-ref="list-canvases">
                      ${dropdownItemsHtml}
                    </div>
                  </div>
                </div>
              </div>
            ` : ''}
            ${currentCanvas ? getStatusBadgeHtml(currentCanvas.status, currentCanvas.isReadOnly) : ''}
          </div>
          <div class="component-block__actions" data-ref="canvases-header-actions">
            ${currentCanvas ? `
              <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-edit-config" data-tooltip="${escapeHtml(i18n.t('admin.canvases.edit_config_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.edit_config_btn'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#tune"></use></svg>
              </button>
              <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-edit-palette" data-tooltip="${escapeHtml(i18n.t('admin.canvases.edit_palette_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.edit_palette_btn'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#palette"></use></svg>
              </button>
            ` : ''}
            ${currentCanvas && mode !== 'schedules' ? `
              <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-go-schedules" data-tooltip="${escapeHtml(i18n.t('admin.canvases.view_schedules_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.view_schedules_btn'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#autorenew"></use></svg>
              </button>
            ` : ''}
            ${currentCanvas && mode !== 'events' ? `
              <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-go-events" data-tooltip="${escapeHtml(i18n.t('admin.canvases.view_events_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.view_events_btn'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#receipt_long"></use></svg>
              </button>
            ` : ''}
            ${currentCanvas && mode !== 'snapshots' ? `
              <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-go-snapshots" data-tooltip="${escapeHtml(i18n.t('admin.canvases.view_snapshots_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.view_snapshots_btn'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#photo_library"></use></svg>
              </button>
            ` : ''}
            ${mode === 'participants' ? `
              <button type="button" class="component-button component-button--h36 component-button--black component-button--icon-only" data-ref="btn-create-canvas" data-tooltip="${escapeHtml(i18n.t('admin.canvases.create_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.create_btn'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
              </button>
            ` : ''}
            ${mode === 'snapshots' && currentCanvas ? `
              <button type="button" class="component-button component-button--h36 component-button--black component-button--icon-only" data-ref="btn-snapshot-canvas" data-tooltip="${escapeHtml(i18n.t('admin.canvases.snapshot_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.snapshot_btn'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#photo_camera"></use></svg>
              </button>
            ` : ''}
            ${mode === 'schedules' && currentCanvas ? `
              <button type="button" class="component-button component-button--h36 component-button--black component-button--icon-only" data-ref="btn-schedule-action" data-tooltip="${escapeHtml(i18n.t('admin.canvases.schedule_action_btn'))}" aria-label="${escapeHtml(i18n.t('admin.canvases.schedule_action_btn'))}">
                <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
              </button>
            ` : ''}
          </div>
        </div>

        <div class="component-block__scrollable" data-ref="canvases-scrollable">
          <div class="component-table-wrapper component-table-wrapper--flush" data-ref="canvases-table-wrapper">
            <table class="component-table component-table--flush" data-ref="canvases-table">
              <thead class="component-table__head" data-ref="canvases-thead"></thead>
              <tbody class="component-table__body" data-ref="canvases-tbody"></tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const tableEl = container.querySelector<HTMLTableElement>('[data-ref="canvases-table"]');
    const tableWrapper = container.querySelector<HTMLElement>('[data-ref="canvases-table-wrapper"]');
    if (tableEl && tableWrapper) {
      renderTableContent(tableEl, tableWrapper);
    }

    bindViewEvents();
    renderIcons(container);
  };

  const loadDetail = async (canvasId: number): Promise<void> => {
    const res = await getApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvasId}`);
    if (!res.ok) {
      toast.error(res.error || i18n.t('admin.canvases.load_error'));
      return;
    }
    selectedCanvasId = canvasId;
    lastSelectedCanvasId = canvasId;
    syncUrlCanvasId(canvasId);
    detailData = res;
    renderLayout();
  };

  const loadAll = async (preferredId?: number): Promise<void> => {
    const res = await getApi<{ canvases: CanvasItem[]; error?: string; ok: boolean }>('/api/admin/spriteboard/canvases');
    if (!res.ok) {
      toast.error(res.error || i18n.t('admin.canvases.load_error'));
      return;
    }
    canvases = res.canvases || [];
    const activeCanvas = canvases.find((c) => c.status === 'active');
    const targetId = preferredId ?? selectedCanvasId ?? activeCanvas?.id ?? canvases[0]?.id ?? null;
    if (targetId && canvases.some((c) => c.id === targetId)) {
      await loadDetail(targetId);
    } else if (canvases.length > 0) {
      await loadDetail(canvases[0].id);
    } else {
      selectedCanvasId = null;
      lastSelectedCanvasId = null;
      syncUrlCanvasId(null);
      detailData = null;
      renderLayout();
    }
  };

  const openCreateCanvasModal = (): void => {
    const bodyHtml = `
      <div class="component-form-grid" data-ref="create-canvas-form">
        <label class="component-form-field component-form-field--full">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.name'))}</span>
          <input class="component-form-input" data-ref="input-create-name" type="text" maxlength="120" value="" />
        </label>
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.width'))}</span>
          <input class="component-form-input" data-ref="input-create-width" type="number" min="16" max="4096" value="256" />
        </label>
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.height'))}</span>
          <input class="component-form-input" data-ref="input-create-height" type="number" min="16" max="4096" value="256" />
        </label>
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.batch_limit'))}</span>
          <input class="component-form-input" data-ref="input-create-batch" type="number" min="1" max="200" value="10" />
        </label>
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.recharge_seconds'))}</span>
          <input class="component-form-input" data-ref="input-create-recharge" type="number" min="0" max="86400" value="10" />
        </label>
        <label class="component-form-field component-form-field--full">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.ends_at'))}</span>
          <input class="component-form-input" data-ref="input-create-ends" type="datetime-local" value="" />
        </label>
        <label class="component-form-field component-form-field--full">
          <span>
            <input data-ref="input-create-activate" type="checkbox" />
            <span>${escapeHtml(i18n.t('admin.canvases.activate_now'))}</span>
          </span>
        </label>
      </div>
    `;

    openModal({
      bodyHtml,
      confirmText: i18n.t('admin.canvases.create_submit'),
      onConfirm: async (inst) => {
        inst.clearError();
        const name = inst.body.querySelector<HTMLInputElement>('[data-ref="input-create-name"]')?.value.trim() || '';
        const width = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-create-width"]')?.value || 0);
        const height = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-create-height"]')?.value || 0);
        const pixelBatchLimit = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-create-batch"]')?.value || 10);
        const pixelRechargeSeconds = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-create-recharge"]')?.value || 10);
        const endsVal = inst.body.querySelector<HTMLInputElement>('[data-ref="input-create-ends"]')?.value || '';
        const activateNow = Boolean(inst.body.querySelector<HTMLInputElement>('[data-ref="input-create-activate"]')?.checked);

        inst.setConfirmLoading(true);
        const res = await postApi<CanvasDetailResponse>('/api/admin/spriteboard/canvases', {
          activateNow,
          endsAt: fromDatetimeLocalValue(endsVal),
          height,
          name,
          pixelBatchLimit,
          pixelRechargeSeconds,
          width,
        });
        inst.setConfirmLoading(false);
        if (!res.ok) {
          inst.showError(res.error || i18n.t('common.error'));
          return false;
        }
        toast.success(i18n.t('admin.canvases.created_success'));
        await loadAll(res.canvas.id);
        return true;
      },
      size: 'md',
      title: i18n.t('admin.canvases.create_title'),
    });
  };

  const getSoonestPendingAction = (actionType: 'expand' | 'reset'): CanvasScheduledActionItem | undefined => {
    const matching = (detailData?.scheduledActions || []).filter(
      (item) => item.status === 'pending' && item.actionType === actionType
    );
    if (matching.length === 0) {
      return undefined;
    }
    matching.sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
    return matching[0];
  };

  const bindPendingScheduleCancel = (
    modalInst: ReturnType<typeof openModal>,
    canvasId: number,
    pendingAction: CanvasScheduledActionItem | undefined,
    btnRef: string
  ): void => {
    if (!pendingAction) {
      return;
    }
    const cancelBtn = modalInst.body.querySelector<HTMLButtonElement>(`[data-ref="${btnRef}"]`);
    if (!cancelBtn) {
      return;
    }
    cancelBtn.addEventListener('click', async () => {
      modalInst.clearError();
      modalInst.setConfirmLoading(true);
      cancelBtn.disabled = true;
      const delRes = await deleteApi<CanvasDetailResponse>(
        `/api/admin/spriteboard/canvases/${canvasId}/scheduled-actions/${pendingAction.id}`
      );
      modalInst.setConfirmLoading(false);
      cancelBtn.disabled = false;
      if (!delRes.ok) {
        modalInst.showError(delRes.error || i18n.t('common.error'));
        return;
      }
      toast.success(i18n.t('admin.canvases.schedule_cancelled'));
      modalInst.close();
      await loadAll(canvasId);
    });
  };

  const openExpandCanvasModal = (canvas: CanvasItem): void => {
    const pendingExpand = getSoonestPendingAction('expand');
    const initialWidth = pendingExpand?.targetWidth ?? canvas.width;
    const initialHeight = pendingExpand?.targetHeight ?? canvas.height;
    const initialSchedule = toDatetimeLocalValue(pendingExpand?.scheduledAt ?? null);

    const bodyHtml = `
      <div class="component-form-grid" data-ref="expand-canvas-form">
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.expand_width'))}</span>
          <input class="component-form-input" data-ref="input-expand-width" type="number" min="${canvas.width}" max="4096" value="${initialWidth}" />
        </label>
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.expand_height'))}</span>
          <input class="component-form-input" data-ref="input-expand-height" type="number" min="${canvas.height}" max="4096" value="${initialHeight}" />
        </label>
        <label class="component-form-field component-form-field--full">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.schedule_for_optional'))}</span>
          <input class="component-form-input" data-ref="input-expand-schedule" type="datetime-local" value="${escapeHtml(initialSchedule)}" />
          <span class="component-form-hint">${escapeHtml(i18n.t('admin.canvases.schedule_hint'))}</span>
        </label>
        ${pendingExpand ? `
          <div class="component-form-field component-form-field--full">
            <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-cancel-pending-expand">
              ${escapeHtml(i18n.t('admin.canvases.cancel_pending_schedule'))}
            </button>
          </div>
        ` : ''}
      </div>
    `;

    const modalInst = openModal({
      bodyHtml,
      confirmText: i18n.t(pendingExpand ? 'admin.canvases.update_schedule_submit' : 'admin.canvases.expand_submit'),
      onConfirm: async (inst) => {
        inst.clearError();
        const width = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-expand-width"]')?.value || 0);
        const height = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-expand-height"]')?.value || 0);
        const scheduleVal = inst.body.querySelector<HTMLInputElement>('[data-ref="input-expand-schedule"]')?.value || '';
        const scheduledAt = fromDatetimeLocalValue(scheduleVal);

        inst.setConfirmLoading(true);
        const res = scheduledAt
          ? await postApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}/scheduled-actions`, {
              actionType: 'expand',
              replaceActionId: pendingExpand?.id,
              scheduledAt,
              targetHeight: height,
              targetWidth: width,
            })
          : await postApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}/expand`, {
              height,
              width,
            });
        inst.setConfirmLoading(false);
        if (!res.ok) {
          inst.showError(res.error || i18n.t('common.error'));
          return false;
        }
        toast.success(i18n.t(scheduledAt ? 'admin.canvases.schedule_created' : 'admin.canvases.expanded_success'));
        await loadAll(canvas.id);
        return true;
      },
      size: 'sm',
      title: i18n.t('admin.canvases.expand_title'),
    });

    bindPendingScheduleCancel(modalInst, canvas.id, pendingExpand, 'btn-cancel-pending-expand');
  };

  const openResetCanvasModal = (canvas: CanvasItem): void => {
    const pendingReset = getSoonestPendingAction('reset');
    const initialSchedule = toDatetimeLocalValue(pendingReset?.scheduledAt ?? null);

    const bodyHtml = `
      <div class="component-form-grid" data-ref="reset-canvas-form">
        <p class="component-form-hint component-form-field--full">${escapeHtml(i18n.t('admin.canvases.reset_confirm'))}</p>
        <label class="component-form-field component-form-field--full">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.schedule_for_optional'))}</span>
          <input class="component-form-input" data-ref="input-reset-schedule" type="datetime-local" value="${escapeHtml(initialSchedule)}" />
          <span class="component-form-hint">${escapeHtml(i18n.t('admin.canvases.schedule_hint'))}</span>
        </label>
        ${pendingReset ? `
          <div class="component-form-field component-form-field--full">
            <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-cancel-pending-reset">
              ${escapeHtml(i18n.t('admin.canvases.cancel_pending_schedule'))}
            </button>
          </div>
        ` : ''}
      </div>
    `;

    const modalInst = openModal({
      bodyHtml,
      confirmClass: 'component-button--danger',
      confirmText: i18n.t(pendingReset ? 'admin.canvases.update_schedule_submit' : 'admin.canvases.reset_btn'),
      onConfirm: async (inst) => {
        inst.clearError();
        const scheduleVal = inst.body.querySelector<HTMLInputElement>('[data-ref="input-reset-schedule"]')?.value || '';
        const scheduledAt = fromDatetimeLocalValue(scheduleVal);

        inst.setConfirmLoading(true);
        const res = scheduledAt
          ? await postApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}/scheduled-actions`, {
              actionType: 'reset',
              replaceActionId: pendingReset?.id,
              scheduledAt,
            })
          : await postApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}/reset`);
        inst.setConfirmLoading(false);
        if (!res.ok) {
          inst.showError(res.error || i18n.t('common.error'));
          return false;
        }
        toast.success(i18n.t(scheduledAt ? 'admin.canvases.schedule_created' : 'admin.canvases.reset_success'));
        await loadAll(canvas.id);
        return true;
      },
      size: 'sm',
      title: i18n.t('admin.canvases.reset_btn'),
    });

    bindPendingScheduleCancel(modalInst, canvas.id, pendingReset, 'btn-cancel-pending-reset');
  };

  const openScheduleActionModal = (canvas: CanvasItem): void => {
    const bodyHtml = `
      <div class="component-form-grid" data-ref="schedule-action-form">
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.col_action'))}</span>
          <select class="component-form-input" data-ref="input-schedule-type">
            <option value="expand">${escapeHtml(i18n.t('admin.canvases.action_expand'))}</option>
            <option value="reset">${escapeHtml(i18n.t('admin.canvases.action_reset'))}</option>
          </select>
        </label>
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.col_scheduled_for'))}</span>
          <input class="component-form-input" data-ref="input-schedule-at" type="datetime-local" value="" />
        </label>
        <label class="component-form-field" data-ref="field-schedule-width">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.expand_width'))}</span>
          <input class="component-form-input" data-ref="input-schedule-width" type="number" min="${canvas.width}" max="4096" value="${canvas.width}" />
        </label>
        <label class="component-form-field" data-ref="field-schedule-height">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.expand_height'))}</span>
          <input class="component-form-input" data-ref="input-schedule-height" type="number" min="${canvas.height}" max="4096" value="${canvas.height}" />
        </label>
        <span class="component-form-hint component-form-field--full">${escapeHtml(i18n.t('admin.canvases.schedule_hint'))}</span>
      </div>
    `;

    const modalInst = openModal({
      bodyHtml,
      confirmText: i18n.t('admin.canvases.schedule_submit'),
      onConfirm: async (inst) => {
        inst.clearError();
        const actionType = (inst.body.querySelector<HTMLSelectElement>('[data-ref="input-schedule-type"]')?.value || 'expand') as 'expand' | 'reset';
        const atVal = inst.body.querySelector<HTMLInputElement>('[data-ref="input-schedule-at"]')?.value || '';
        const scheduledAt = fromDatetimeLocalValue(atVal) || '';
        const targetWidth = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-schedule-width"]')?.value || 0);
        const targetHeight = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-schedule-height"]')?.value || 0);

        inst.setConfirmLoading(true);
        const res = await postApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}/scheduled-actions`, {
          actionType,
          scheduledAt,
          targetHeight: actionType === 'expand' ? targetHeight : undefined,
          targetWidth: actionType === 'expand' ? targetWidth : undefined,
        });
        inst.setConfirmLoading(false);
        if (!res.ok) {
          inst.showError(res.error || i18n.t('common.error'));
          return false;
        }
        toast.success(i18n.t('admin.canvases.schedule_created'));
        await loadAll(canvas.id);
        return true;
      },
      size: 'md',
      title: i18n.t('admin.canvases.schedule_action_title'),
    });

    const typeSelect = modalInst.body.querySelector<HTMLSelectElement>('[data-ref="input-schedule-type"]');
    const widthField = modalInst.body.querySelector<HTMLElement>('[data-ref="field-schedule-width"]');
    const heightField = modalInst.body.querySelector<HTMLElement>('[data-ref="field-schedule-height"]');

    const syncDimensionFields = (): void => {
      const isExpand = typeSelect?.value === 'expand';
      if (widthField) {
        widthField.classList.toggle('is-hidden', !isExpand);
      }
      if (heightField) {
        heightField.classList.toggle('is-hidden', !isExpand);
      }
    };

    typeSelect?.addEventListener('change', syncDimensionFields);
    syncDimensionFields();
  };

  const openEditConfigModal = (canvas: CanvasItem): void => {
    const isActive = canvas.status === 'active';
    const bodyHtml = `
      <div class="component-form-grid" data-ref="canvas-config-form">
        <label class="component-form-field component-form-field--full">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.name'))}</span>
          <input class="component-form-input" data-ref="input-config-name" type="text" maxlength="120" value="${escapeHtml(canvas.name)}" />
        </label>
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.batch_limit'))}</span>
          <input class="component-form-input" data-ref="input-config-batch" type="number" min="1" max="200" value="${canvas.pixelBatchLimit}" />
        </label>
        <label class="component-form-field">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.recharge_seconds'))}</span>
          <input class="component-form-input" data-ref="input-config-recharge" type="number" min="0" max="86400" value="${canvas.pixelRechargeSeconds}" />
        </label>
        <label class="component-form-field component-form-field--full">
          <span class="component-form-label">${escapeHtml(i18n.t('admin.canvases.ends_at'))}</span>
          <input class="component-form-input" data-ref="input-config-ends" type="datetime-local" value="${escapeHtml(toDatetimeLocalValue(canvas.endsAt))}" />
        </label>
      </div>
      <div class="component-modal-section" data-ref="modal-lifecycle-section">
        <h4 class="component-modal-section__title">${escapeHtml(i18n.t('admin.canvases.lifecycle_section'))}</h4>
        <div class="component-modal-section__actions" data-ref="modal-lifecycle-actions">
          ${!isActive ? `
            <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-modal-activate">
              ${escapeHtml(i18n.t('admin.canvases.activate'))}
            </button>
          ` : `
            <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-modal-end">
              ${escapeHtml(i18n.t('admin.canvases.end_canvas'))}
            </button>
          `}
          <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-modal-readonly">
            ${escapeHtml(canvas.isReadOnly ? i18n.t('admin.canvases.disable_read_only') : i18n.t('admin.canvases.enable_read_only'))}
          </button>
          <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-modal-expand">
            ${escapeHtml(i18n.t('admin.canvases.expand_btn'))}
          </button>
          <button type="button" class="component-button component-button--h34 component-button--danger" data-ref="btn-modal-reset">
            ${escapeHtml(i18n.t('admin.canvases.reset_btn'))}
          </button>
          ${!isActive ? `
            <button type="button" class="component-button component-button--h34 component-button--danger" data-ref="btn-modal-delete">
              ${escapeHtml(i18n.t('admin.canvases.delete_btn'))}
            </button>
          ` : ''}
        </div>
      </div>
    `;

    const modalInst = openModal({
      bodyHtml,
      confirmText: i18n.t('admin.canvases.save_config'),
      onConfirm: async (inst) => {
        inst.clearError();
        const name = inst.body.querySelector<HTMLInputElement>('[data-ref="input-config-name"]')?.value.trim() || '';
        const pixelBatchLimit = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-config-batch"]')?.value || 10);
        const pixelRechargeSeconds = Number(inst.body.querySelector<HTMLInputElement>('[data-ref="input-config-recharge"]')?.value || 10);
        const endsVal = inst.body.querySelector<HTMLInputElement>('[data-ref="input-config-ends"]')?.value || '';

        inst.setConfirmLoading(true);
        const res = await putApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}`, {
          endsAt: fromDatetimeLocalValue(endsVal),
          name,
          pixelBatchLimit,
          pixelRechargeSeconds,
        });
        inst.setConfirmLoading(false);
        if (!res.ok) {
          inst.showError(res.error || i18n.t('common.error'));
          return false;
        }
        toast.success(i18n.t('admin.canvases.saved_success'));
        await loadAll(canvas.id);
        return true;
      },
      size: 'lg',
      title: i18n.t('admin.canvases.config_section'),
    });

    modalInst.body.querySelector('[data-ref="btn-modal-activate"]')?.addEventListener('click', () => {
      modalInst.close();
      openConfirmModal({
        description: i18n.t('admin.canvases.activate_confirm'),
        onConfirm: async () => {
          const res = await postApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}/activate`);
          if (!res.ok) {
            toast.error(res.error || i18n.t('common.error'));
            return false;
          }
          toast.success(i18n.t('admin.canvases.activated_success'));
          await loadAll(canvas.id);
          return true;
        },
        title: i18n.t('admin.canvases.activate'),
      });
    });

    modalInst.body.querySelector('[data-ref="btn-modal-end"]')?.addEventListener('click', () => {
      modalInst.close();
      openConfirmModal({
        description: i18n.t('admin.canvases.deactivate_confirm'),
        isDanger: true,
        onConfirm: async () => {
          const res = await postApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}/deactivate`, {
            status: 'ended',
          });
          if (!res.ok) {
            toast.error(res.error || i18n.t('common.error'));
            return false;
          }
          toast.success(i18n.t('admin.canvases.saved_success'));
          await loadAll(canvas.id);
          return true;
        },
        title: i18n.t('admin.canvases.end_canvas'),
      });
    });

    modalInst.body.querySelector('[data-ref="btn-modal-readonly"]')?.addEventListener('click', async () => {
      const res = await postApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}/read-only`, {
        isReadOnly: !canvas.isReadOnly,
      });
      if (!res.ok) {
        modalInst.showError(res.error || i18n.t('common.error'));
        return;
      }
      toast.success(i18n.t('admin.canvases.read_only_updated'));
      modalInst.close();
      await loadAll(canvas.id);
    });

    modalInst.body.querySelector('[data-ref="btn-modal-expand"]')?.addEventListener('click', () => {
      modalInst.close();
      openExpandCanvasModal(canvas);
    });

    modalInst.body.querySelector('[data-ref="btn-modal-reset"]')?.addEventListener('click', () => {
      modalInst.close();
      openResetCanvasModal(canvas);
    });

    modalInst.body.querySelector('[data-ref="btn-modal-delete"]')?.addEventListener('click', () => {
      modalInst.close();
      openDeleteConfirmModal({
        description: i18n.t('admin.canvases.delete_confirm'),
        onConfirm: async () => {
          const res = await deleteApi(`/api/admin/spriteboard/canvases/${canvas.id}`);
          if (!res.ok) {
            toast.error(res.error || i18n.t('common.error'));
            return false;
          }
          toast.success(i18n.t('admin.canvases.deleted_success'));
          await loadAll();
          return true;
        },
        title: i18n.t('admin.canvases.delete_btn'),
      });
    });
  };

  const openPaletteModal = (canvas: CanvasItem): void => {
    const modalDraftPalette: CanvasPaletteColor[] = canvas.palette.map((c) => ({ ...c }));

    const bodyHtml = `
      <div class="component-palette-toolbar" data-ref="modal-palette-toolbar">
        <span class="component-badge component-badge--sm component-badge--neutral" data-ref="modal-palette-count">${modalDraftPalette.length}</span>
        <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-modal-add-color">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
          <span>${escapeHtml(i18n.t('admin.canvases.add_color'))}</span>
        </button>
      </div>
      <div class="component-palette-editor" data-ref="modal-palette-grid"></div>
    `;

    const modalInst = openModal({
      bodyHtml,
      confirmText: i18n.t('admin.canvases.save_palette'),
      onConfirm: async (inst) => {
        inst.clearError();
        inst.setConfirmLoading(true);
        const res = await putApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${canvas.id}/palette`, {
          colors: modalDraftPalette.map((c) => ({
            colorIndex: c.colorIndex,
            hexColor: c.hexColor,
            isEnabled: c.isEnabled,
            name: c.name,
          })),
        });
        inst.setConfirmLoading(false);
        if (!res.ok) {
          inst.showError(res.error || i18n.t('common.error'));
          return false;
        }
        toast.success(i18n.t('admin.canvases.palette_saved'));
        await loadAll(canvas.id);
        return true;
      },
      size: 'lg',
      title: i18n.t('admin.canvases.palette_section'),
    });

    const renderPaletteGrid = (): void => {
      const grid = modalInst.body.querySelector<HTMLElement>('[data-ref="modal-palette-grid"]');
      const countEl = modalInst.body.querySelector<HTMLElement>('[data-ref="modal-palette-count"]');
      if (countEl) {
        countEl.textContent = String(modalDraftPalette.length);
      }
      if (!grid) {
        return;
      }

      grid.innerHTML = modalDraftPalette
        .map((color, idx) => {
          const validHex = /^#[0-9A-F]{6}$/i.test(color.hexColor) ? color.hexColor : '#000000';
          return `
            <div class="component-palette-row" data-palette-idx="${idx}">
              <input class="component-palette-picker" type="color" value="${escapeHtml(validHex)}" data-palette-field="picker" data-palette-idx="${idx}" aria-label="${escapeHtml(color.name || validHex)}" />
              <input class="component-form-input" type="text" maxlength="7" value="${escapeHtml(color.hexColor)}" data-palette-field="hex" data-palette-idx="${idx}" />
              <input class="component-form-input" type="text" maxlength="60" value="${escapeHtml(color.name || '')}" data-palette-field="name" data-palette-idx="${idx}" />
              <input type="checkbox" ${color.isEnabled ? 'checked' : ''} data-palette-field="enabled" data-palette-idx="${idx}" />
            </div>
          `;
        })
        .join('');

      grid.querySelectorAll<HTMLInputElement>('[data-palette-field]').forEach((input) => {
        const eventType = input.type === 'checkbox' || input.type === 'color' ? 'input' : 'change';
        input.addEventListener(eventType, () => {
          const idx = Number(input.getAttribute('data-palette-idx'));
          const field = input.getAttribute('data-palette-field');
          const target = modalDraftPalette[idx];
          if (!target) {
            return;
          }
          if (field === 'picker') {
            target.hexColor = input.value.trim().toUpperCase();
            const hexInput = grid.querySelector<HTMLInputElement>(`input[data-palette-field="hex"][data-palette-idx="${idx}"]`);
            if (hexInput) {
              hexInput.value = target.hexColor;
            }
          } else if (field === 'hex') {
            target.hexColor = input.value.trim().toUpperCase();
            const pickerInput = grid.querySelector<HTMLInputElement>(`input[data-palette-field="picker"][data-palette-idx="${idx}"]`);
            if (pickerInput && /^#[0-9A-F]{6}$/.test(target.hexColor)) {
              pickerInput.value = target.hexColor;
            }
          } else if (field === 'name') {
            target.name = input.value.trim() || null;
          } else if (field === 'enabled') {
            target.isEnabled = input.checked;
          }
        });
      });
    };

    modalInst.body.querySelector('[data-ref="btn-modal-add-color"]')?.addEventListener('click', () => {
      if (modalDraftPalette.length >= 64) {
        return;
      }
      modalDraftPalette.push({
        colorIndex: undefined as any,
        hexColor: '#000000',
        isEnabled: true,
        name: null,
      });
      renderPaletteGrid();
    });

    renderPaletteGrid();
  };

  const bindViewEvents = (): void => {
    container.querySelector('[data-ref="btn-back-canvases"]')?.addEventListener('click', () => {
      const q = selectedCanvasId ? `?canvasId=${selectedCanvasId}` : '';
      navigate(`/canvases${q}`);
    });

    container.querySelector('[data-ref="btn-create-canvas"]')?.addEventListener('click', () => {
      openCreateCanvasModal();
    });

    const dropdownWrapper = container.querySelector<HTMLElement>('[data-ref="dropdown-wrapper-canvas"]');
    if (dropdownWrapper) {
      canvasDropdown = setupDropdown(dropdownWrapper, {
        onSelect: (value) => {
          const nextId = Number(value);
          if (nextId && nextId !== selectedCanvasId) {
            void loadDetail(nextId);
          }
        },
      });
    }

    const currentCanvas = detailData?.canvas;
    if (!currentCanvas) {
      return;
    }

    container.querySelector('[data-ref="btn-edit-config"]')?.addEventListener('click', () => {
      openEditConfigModal(currentCanvas);
    });

    container.querySelector('[data-ref="btn-edit-palette"]')?.addEventListener('click', () => {
      openPaletteModal(currentCanvas);
    });

    container.querySelector('[data-ref="btn-go-schedules"]')?.addEventListener('click', () => {
      navigate(`/canvases/schedules?canvasId=${currentCanvas.id}`);
    });

    container.querySelector('[data-ref="btn-go-events"]')?.addEventListener('click', () => {
      navigate(`/canvases/events?canvasId=${currentCanvas.id}`);
    });

    container.querySelector('[data-ref="btn-go-snapshots"]')?.addEventListener('click', () => {
      navigate(`/canvases/snapshots?canvasId=${currentCanvas.id}`);
    });

    container.querySelector('[data-ref="btn-snapshot-canvas"]')?.addEventListener('click', async () => {
      const res = await postApi<CanvasDetailResponse>(`/api/admin/spriteboard/canvases/${currentCanvas.id}/snapshots`);
      if (!res.ok) {
        toast.error(res.error || i18n.t('common.error'));
        return;
      }
      toast.success(i18n.t('admin.canvases.snapshot_success'));
      await loadAll(currentCanvas.id);
    });

    container.querySelector('[data-ref="btn-schedule-action"]')?.addEventListener('click', () => {
      openScheduleActionModal(currentCanvas);
    });

    container.querySelectorAll<HTMLButtonElement>('[data-action="toggle-block"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const userId = Number(btn.getAttribute('data-user-id'));
        const currentlyBlocked = btn.getAttribute('data-blocked') === '1';
        const res = await postApi<CanvasDetailResponse>(
          `/api/admin/spriteboard/canvases/${currentCanvas.id}/participants/${userId}/block`,
          { isBlocked: !currentlyBlocked }
        );
        if (!res.ok) {
          toast.error(res.error || i18n.t('common.error'));
          return;
        }
        toast.success(i18n.t('admin.canvases.user_status_updated'));
        await loadDetail(currentCanvas.id);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-action="cancel-schedule"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const actionId = Number(btn.getAttribute('data-schedule-id'));
        if (!actionId) {
          return;
        }
        const res = await deleteApi<CanvasDetailResponse>(
          `/api/admin/spriteboard/canvases/${currentCanvas.id}/scheduled-actions/${actionId}`
        );
        if (!res.ok) {
          toast.error(res.error || i18n.t('common.error'));
          return;
        }
        toast.success(i18n.t('admin.canvases.schedule_cancelled'));
        await loadDetail(currentCanvas.id);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-action="copy-s3-key"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const s3Key = btn.getAttribute('data-s3-key') || '';
        if (!s3Key) {
          return;
        }
        try {
          await navigator.clipboard.writeText(s3Key);
          toast.success(i18n.t('common.copied'));
        } catch {
          toast.error(i18n.t('common.error'));
        }
      });
    });
  };

  registerViewCleanup(container, () => {
    canvasDropdown?.destroy();
    canvasDropdown = null;
  });

  await loadAll();
  return container;
}

async function createCanvasesView(navigate: (path: string) => void): Promise<HTMLElement> {
  return createCanvasesPageView(navigate, 'participants');
}

async function createCanvasesEventsView(navigate: (path: string) => void): Promise<HTMLElement> {
  return createCanvasesPageView(navigate, 'events');
}

async function createCanvasesSchedulesView(navigate: (path: string) => void): Promise<HTMLElement> {
  return createCanvasesPageView(navigate, 'schedules');
}

async function createCanvasesSnapshotsView(navigate: (path: string) => void): Promise<HTMLElement> {
  return createCanvasesPageView(navigate, 'snapshots');
}

export {
  createCanvasesEventsView,
  createCanvasesSchedulesView,
  createCanvasesSnapshotsView,
  createCanvasesView
};
