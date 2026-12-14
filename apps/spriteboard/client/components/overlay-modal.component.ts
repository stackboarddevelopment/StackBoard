import { CanvasWsClient, type WsOverlayRoom } from '../services/canvas-ws.service.js';
import { currentUser } from '../services/api.service.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openModal } from './modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';
import { uploadOverlayImage } from '../services/alliance.service.js';

interface CreateOverlayModalOptions {
  defaultCenterX: number;
  defaultCenterY: number;
  onCreated?: () => void;
  wsClient: CanvasWsClient;
}

interface OverlaysModalOptions {
  activeRoom: WsOverlayRoom | null;
  defaultCenterX: number;
  defaultCenterY: number;
  navigate?: (path: string) => void;
  wsClient: CanvasWsClient;
}

function clampSize(val: number): number {
  return Math.max(8, Math.min(2000, Math.round(val)));
}

function openCreateOverlayModal(options: CreateOverlayModalOptions): void {
  let selectedFile: File | null = null;
  let naturalWidth = 0;
  let naturalHeight = 0;
  let objectPreviewUrl: string | null = null;

  const revokePreview = (): void => {
    if (objectPreviewUrl) {
      URL.revokeObjectURL(objectPreviewUrl);
      objectPreviewUrl = null;
    }
  };

  const modal = openModal({
    bodyHtml: `
      <div class="component-stack" data-ref="create-overlay-form">
        <div class="component-field-group">
          <label class="component-field-label" for="field-overlay-title">${escapeHtml(i18n.t('overlays.room_title_label'))}</label>
          <input
            id="field-overlay-title"
            type="text"
            class="component-input"
            data-ref="overlay-title-input"
            maxlength="60"
            placeholder="${escapeHtml(i18n.t('overlays.room_title_placeholder'))}"
            autocomplete="off"
          />
          <div class="component-field-hint">${escapeHtml(i18n.t('overlays.room_title_hint'))}</div>
        </div>
        <div class="component-field-group">
          <label class="component-field-label" for="field-overlay-max-members">${escapeHtml(i18n.t('overlays.max_members_label'))}</label>
          <input
            id="field-overlay-max-members"
            type="number"
            class="component-input"
            data-ref="overlay-max-members-input"
            min="2"
            max="500"
            value="50"
          />
          <div class="component-field-hint">${escapeHtml(i18n.t('overlays.max_members_hint'))}</div>
        </div>
        <div class="component-field-group">
          <label class="component-field-label" for="field-overlay-image">${escapeHtml(i18n.t('overlays.image_label'))}</label>
          <div class="component-file-drop" data-ref="overlay-file-drop">
            <div class="component-thumb" data-ref="overlay-upload-thumb">
              <span class="component-icon">photo_library</span>
            </div>
            <div class="component-file-drop__meta">
              <div class="component-field-hint" data-ref="overlay-file-name">${escapeHtml(i18n.t('overlays.image_hint'))}</div>
              <div>
                <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-pick-overlay-file">
                  <span class="component-icon">upload</span>
                  <span>${escapeHtml(i18n.t('overlays.image_pick_btn'))}</span>
                </button>
              </div>
            </div>
            <input
              id="field-overlay-image"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              style="display: none;"
              data-ref="overlay-file-input"
            />
          </div>
        </div>
      </div>
    `,
    cancelText: i18n.t('common.cancel'),
    confirmClass: 'component-button--black',
    confirmText: i18n.t('overlays.create_submit'),
    description: i18n.t('overlays.create_desc'),
    onClose: () => {
      revokePreview();
    },
    showCancel: true,
    showConfirm: true,
    size: 'md',
    title: i18n.t('overlays.create_title'),
    async onConfirm(inst) {
      inst.clearError();
      const titleEl = inst.body.querySelector<HTMLInputElement>('[data-ref="overlay-title-input"]');
      const maxEl = inst.body.querySelector<HTMLInputElement>('[data-ref="overlay-max-members-input"]');
      const rawTitle = (titleEl?.value || '').trim().replace(/\s+/g, ' ');
      if (rawTitle.length < 2 || rawTitle.length > 60) {
        inst.showError(i18n.t('overlays.room_title_hint'));
        return false;
      }

      const maxMembers = Math.max(2, Math.min(500, Math.round(Number(maxEl?.value) || 50)));
      let width = 128;
      let height = 128;
      if (naturalWidth > 0 && naturalHeight > 0) {
        const maxDim = Math.max(naturalWidth, naturalHeight);
        if (maxDim > 400) {
          const ratio = 400 / maxDim;
          width = clampSize(naturalWidth * ratio);
          height = clampSize(naturalHeight * ratio);
        } else {
          width = clampSize(naturalWidth);
          height = clampSize(naturalHeight);
        }
      }

      let imageUrl: string | undefined;
      let imageS3Key: string | undefined;

      if (selectedFile) {
        inst.setConfirmLoading(true, i18n.t('overlays.uploading'));
        try {
          const uploadRes = await uploadOverlayImage(selectedFile);
          if (!uploadRes.ok || !uploadRes.imageUrl || !uploadRes.imageKey) {
            inst.showError(uploadRes.error || i18n.t('common.error'));
            inst.setConfirmLoading(false);
            return false;
          }
          imageUrl = uploadRes.imageUrl;
          imageS3Key = uploadRes.imageKey;
        } catch (err) {
          inst.showError(err instanceof Error ? err.message : i18n.t('common.error'));
          inst.setConfirmLoading(false);
          return false;
        }
      }

      const x = Math.round(options.defaultCenterX - width / 2);
      const y = Math.round(options.defaultCenterY - height / 2);
      const sent = options.wsClient.createOverlayRoom({
        height,
        imageS3Key,
        imageUrl,
        maxMembers,
        naturalHeight,
        naturalWidth,
        opacity: 0.75,
        pixelated: true,
        title: rawTitle,
        width,
        x,
        y,
      });
      if (!sent) {
        inst.showError(i18n.t('canvas.ws_disconnected'));
        inst.setConfirmLoading(false);
        return false;
      }

      options.onCreated?.();
      return true;
    },
  });

  renderIcons(modal.body);

  const fileInput = modal.body.querySelector<HTMLInputElement>('[data-ref="overlay-file-input"]');
  const pickBtn = modal.body.querySelector<HTMLButtonElement>('[data-ref="btn-pick-overlay-file"]');
  const thumbEl = modal.body.querySelector<HTMLElement>('[data-ref="overlay-upload-thumb"]');
  const fileNameEl = modal.body.querySelector<HTMLElement>('[data-ref="overlay-file-name"]');

  pickBtn?.addEventListener('click', () => {
    fileInput?.click();
  });

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0] || null;
    revokePreview();
    selectedFile = file;
    naturalWidth = 0;
    naturalHeight = 0;

    if (!file) {
      if (thumbEl) {
        thumbEl.innerHTML = '<span class="component-icon">photo_library</span>';
        renderIcons(thumbEl);
      }
      if (fileNameEl) {
        fileNameEl.textContent = i18n.t('overlays.image_hint');
      }
      return;
    }

    objectPreviewUrl = URL.createObjectURL(file);
    const previewUrl = objectPreviewUrl;
    const probe = new Image();
    probe.onload = () => {
      naturalWidth = probe.naturalWidth || 0;
      naturalHeight = probe.naturalHeight || 0;
    };
    probe.src = previewUrl;

    if (thumbEl) {
      thumbEl.innerHTML = `<img class="component-thumb__img" src="${escapeHtml(previewUrl)}" alt="" />`;
    }
    if (fileNameEl) {
      fileNameEl.textContent = file.name;
    }
  });
}

function openOverlaysModal(options: OverlaysModalOptions): void {
  let currentActiveRoom = options.activeRoom;
  let rooms: WsOverlayRoom[] = [];
  let isLoading = true;
  let unsubscribeWs: (() => void) | null = null;

  const modal = openModal({
    bodyHtml: '<div class="component-stack" data-ref="overlays-modal-root"></div>',
    description: i18n.t('overlays.subtitle'),
    onClose: () => {
      if (unsubscribeWs) {
        unsubscribeWs();
        unsubscribeWs = null;
      }
    },
    showCancel: false,
    showConfirm: false,
    size: 'lg',
    title: i18n.t('overlays.title'),
  });

  const root = modal.body.querySelector<HTMLElement>('[data-ref="overlays-modal-root"]');
  if (!root) return;

  const renderRooms = (): void => {
    const listHtml = isLoading
      ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('common.loading'))}</div></div>`
      : rooms.length === 0
        ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('overlays.empty_rooms'))}</div></div>`
        : rooms
            .map((r) => {
              const isJoined = currentActiveRoom?.roomId === r.roomId;
              const isFull = !isJoined && r.memberCount >= r.maxMembers;
              const posText = i18n.t('overlays.position_size', {
                h: r.height,
                w: r.width,
                x: r.x,
                y: r.y,
              });
              return `
                <div class="component-list-row" data-room-id="${escapeHtml(r.roomId)}">
                  <div class="component-thumb">
                    ${
                      r.imageUrl
                        ? `<img class="component-thumb__img" src="${escapeHtml(r.imageUrl)}" alt="${escapeHtml(r.title)}" />`
                        : '<span class="component-icon">layers</span>'
                    }
                  </div>
                  <div class="component-list-row__main">
                    <div class="component-list-row__title">
                      <span class="component-live-dot ${r.hostConnected ? '' : 'is-warning'}"></span>
                      <span>${escapeHtml(r.title)}</span>
                      <span class="component-badge component-badge--sm ${r.hostConnected ? 'component-badge--success' : 'component-badge--warning'}">
                        ${escapeHtml(r.hostConnected ? i18n.t('overlays.live_badge') : i18n.t('overlays.host_disconnected_badge'))}
                      </span>
                      ${
                        r.locked
                          ? `<span class="component-badge component-badge--sm component-badge--neutral">${escapeHtml(i18n.t('overlays.locked_badge'))}</span>`
                          : ''
                      }
                      ${
                        isJoined
                          ? `<span class="component-badge component-badge--sm component-badge--info">${escapeHtml(i18n.t('overlays.active_badge'))}</span>`
                          : ''
                      }
                    </div>
                    <div class="component-list-row__meta">
                      <span>${escapeHtml(i18n.t('overlays.host_label', { username: r.hostUsername }))}</span>
                      <span>${escapeHtml(i18n.t('overlays.members_ratio', { count: r.memberCount, max: r.maxMembers }))}</span>
                      <span>${escapeHtml(posText)}</span>
                    </div>
                  </div>
                  <div class="component-list-row__actions">
                    ${
                      isJoined
                        ? `<button type="button" class="component-button component-button--h34 component-button--secondary" disabled>
                             ${escapeHtml(i18n.t('overlays.active_badge'))}
                           </button>`
                        : isFull
                          ? `<button type="button" class="component-button component-button--h34 component-button--secondary" disabled>
                               ${escapeHtml(i18n.t('overlays.full_badge'))}
                             </button>`
                          : `<button type="button" class="component-button component-button--h34 component-button--black" data-action="join-overlay" data-room-id="${escapeHtml(r.roomId)}">
                               ${escapeHtml(i18n.t('alliances.join_btn'))}
                             </button>`
                    }
                  </div>
                </div>
              `;
            })
            .join('');

    const isPro = currentUser?.subscription_tier === 'pro';

    root.innerHTML = `
      ${
        !isPro
          ? `<div class="component-list-row" data-ref="overlays-pro-notice">
               <div class="component-list-row__main">
                 <div class="component-list-row__title">
                   <span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('overlays.pro_required_badge'))}</span>
                   <span>${escapeHtml(i18n.t('overlays.pro_required_notice'))}</span>
                 </div>
               </div>
               <div class="component-list-row__actions">
                 <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-overlays-upgrade-pro">
                   ${escapeHtml(i18n.t('overlays.upgrade_pro_btn'))}
                 </button>
               </div>
             </div>`
          : ''
      }
      <div class="component-toolbar-row">
        <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-refresh-overlays">
          <span class="component-icon">refresh</span>
        </button>
        <div class="component-list-row__main"></div>
        <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-create-overlay">
          <span class="component-icon">add</span>
          <span>${escapeHtml(i18n.t('overlays.create_button'))}</span>
          ${
            !isPro
              ? `<span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('overlays.pro_required_badge'))}</span>`
              : ''
          }
        </button>
      </div>
      <div class="component-list" data-ref="overlays-list">${listHtml}</div>
    `;

    renderIcons(root);

    root.querySelector<HTMLElement>('[data-ref="btn-overlays-upgrade-pro"]')?.addEventListener('click', () => {
      modal.close();
      options.navigate?.('/pricing');
    });

    root.querySelector<HTMLElement>('[data-ref="btn-refresh-overlays"]')?.addEventListener('click', () => {
      isLoading = true;
      renderRooms();
      options.wsClient.listOverlayRooms();
    });

    root.querySelector<HTMLElement>('[data-ref="btn-create-overlay"]')?.addEventListener('click', () => {
      if (!isPro) {
        toast.info(i18n.t('overlays.pro_required_notice'));
        modal.close();
        options.navigate?.('/pricing');
        return;
      }
      openCreateOverlayModal({
        defaultCenterX: options.defaultCenterX,
        defaultCenterY: options.defaultCenterY,
        onCreated: () => {
          modal.close();
        },
        wsClient: options.wsClient,
      });
    });

    root.querySelectorAll<HTMLElement>('[data-action="join-overlay"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const roomId = btn.getAttribute('data-room-id') || '';
        if (!roomId) return;
        const sent = options.wsClient.joinOverlayRoom(roomId);
        if (!sent) {
          toast.error(i18n.t('canvas.ws_disconnected'));
          return;
        }
        modal.close();
      });
    });
  };

  unsubscribeWs = options.wsClient.onMessage((msg) => {
    if (msg.type === 'overlay_rooms_list') {
      isLoading = false;
      rooms = msg.rooms || [];
      renderRooms();
    } else if (msg.type === 'overlay_rooms_changed') {
      options.wsClient.listOverlayRooms();
    } else if (msg.type === 'overlay_room_joined') {
      currentActiveRoom = msg.room;
      renderRooms();
    } else if (msg.type === 'overlay_room_closed') {
      if (currentActiveRoom?.roomId === msg.roomId) {
        currentActiveRoom = null;
      }
      options.wsClient.listOverlayRooms();
    }
  });

  renderRooms();
  if (!options.wsClient.listOverlayRooms()) {
    isLoading = false;
    renderRooms();
    toast.error(i18n.t('canvas.ws_disconnected'));
  }
}

export {
  openCreateOverlayModal,
  openOverlaysModal,
};

export type {
  CreateOverlayModalOptions,
  OverlaysModalOptions,
};
