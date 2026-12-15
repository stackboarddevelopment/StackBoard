import { type AllianceSummary } from '../services/alliance.service.js';
import {
  CanvasWsClient,
  type WsChatAttachment,
  type WsChatAttachmentRequest,
  type WsChatChannel,
  type WsChatMessage,
  type WsOverlayRoom,
} from '../services/canvas-ws.service.js';
import { currentUser } from '../services/api.service.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface ChatDrawerOptions {
  getCurrentAlliance?: () => AllianceSummary | null;
  getViewportCenter?: () => { x: number; y: number };
  onJoinOverlay?: (roomId: string) => void;
  onOpenAlliances?: (allianceUuid?: string) => void;
  onTeleportCoords?: (x: number, y: number, label?: string | null) => void;
  onToggle?: (isOpen: boolean) => void;
  onUnreadChange?: (hasUnread: boolean) => void;
  wsClient: CanvasWsClient;
}

interface ChatDrawerController {
  close: () => void;
  destroy: () => void;
  isOpen: () => boolean;
  open: (channel?: WsChatChannel) => void;
  refreshAlliance: () => void;
  shareAllianceInGlobal: (alliance: { name: string; uuid: string }) => void;
  shareOverlayInAlliance: (room: WsOverlayRoom) => void;
  toggle: () => void;
}

interface PendingShareState {
  icon: string;
  label: string;
  request: WsChatAttachmentRequest;
}

const MAX_CHAT_LENGTH = 300;
const ROLE_RANK: Record<string, number> = {
  admin: 3,
  leader: 4,
  member: 1,
  moderator: 2,
};

function isSafeAssetUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return url.startsWith('/') || url.startsWith('https://') || url.startsWith('http://');
}

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return '??';
  return clean.slice(0, 2).toUpperCase();
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString(i18n.getLanguage(), {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getRoleBadgeClass(role: string): string {
  if (role === 'leader') return 'component-badge--warning';
  if (role === 'admin') return 'component-badge--info';
  if (role === 'moderator') return 'component-badge--success';
  return 'component-badge--neutral';
}

function createChatDrawerController(options: ChatDrawerOptions): ChatDrawerController {
  const drawerEl = document.querySelector<HTMLElement>('[data-ref="chat-drawer"]');
  const backdropEl = document.querySelector<HTMLElement>('[data-ref="chat-drawer-backdrop"]');

  let openState = false;
  let activeChannel: WsChatChannel = 'global';
  let globalMessages: WsChatMessage[] = [];
  let allianceMessages: WsChatMessage[] = [];
  let allianceUuid: string | null = null;
  let allianceName: string | null = null;
  let myAllianceRole: string | null = null;
  let overlayRooms: WsOverlayRoom[] = [];
  let pendingShare: PendingShareState | null = null;
  let shareMenuOpen = false;
  let shareMenuView: 'root' | 'coords' = 'root';
  let isLoadingHistory = false;
  let unreadGlobal = false;
  let unreadAlliance = false;
  let destroyed = false;

  const notifyUnread = (): void => {
    options.onUnreadChange?.(unreadGlobal || unreadAlliance);
  };

  const canDeleteMessage = (msg: WsChatMessage): boolean => {
    if (!currentUser) return false;
    if (msg.userId === currentUser.id) return true;
    if (msg.channel === 'alliance' && myAllianceRole) {
      const myRank = ROLE_RANK[myAllianceRole] ?? 0;
      const targetRank = ROLE_RANK[msg.allianceRole || 'member'] ?? 1;
      return myRank >= 2 && myRank > targetRank;
    }
    return false;
  };

  const scrollToBottom = (force = false): void => {
    const listEl = drawerEl?.querySelector<HTMLElement>('[data-ref="chat-messages-list"]');
    if (!listEl) return;
    if (force || listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 96) {
      listEl.scrollTop = listEl.scrollHeight;
    }
  };

  const syncComposerControls = (): void => {
    if (!drawerEl || destroyed) return;
    const composerBox = drawerEl.querySelector<HTMLElement>('[data-ref="chat-composer-box"]');
    const inputEl = drawerEl.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]');
    const sendBtn = drawerEl.querySelector<HTMLButtonElement>('[data-ref="btn-chat-send"]');
    const charCountEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-char-count"]');
    const pendingEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-pending-share"]');
    const pendingIconEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-pending-icon"]');
    const pendingLabelEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-pending-label"]');
    const shareTriggerBtn = drawerEl.querySelector<HTMLButtonElement>('[data-ref="btn-chat-share-menu"]');

    const noAlliance = activeChannel === 'alliance' && !allianceUuid;
    const isBlockedInput = noAlliance || !currentUser;

    if (inputEl && composerBox) {
      inputEl.disabled = isBlockedInput;
      const val = inputEl.value;
      if (!val) {
        composerBox.classList.remove('is-multiline');
        inputEl.style.height = '22px';
      } else if (val.includes('\n')) {
        composerBox.classList.add('is-multiline');
        inputEl.style.height = '22px';
        inputEl.style.height = `${Math.min(120, Math.max(22, inputEl.scrollHeight))}px`;
      } else {
        composerBox.classList.remove('is-multiline');
        inputEl.style.height = '22px';
        if (inputEl.scrollHeight > 28) {
          composerBox.classList.add('is-multiline');
          inputEl.style.height = `${Math.min(120, Math.max(22, inputEl.scrollHeight))}px`;
        }
      }
      if (charCountEl) {
        charCountEl.textContent = `${val.length}/${MAX_CHAT_LENGTH}`;
      }
    }

    if (pendingEl && pendingLabelEl && pendingIconEl) {
      if (pendingShare && !isBlockedInput) {
        pendingIconEl.textContent = pendingShare.icon;
        pendingLabelEl.textContent = pendingShare.label;
        pendingEl.classList.remove('is-hidden');
      } else {
        pendingEl.classList.add('is-hidden');
      }
    }

    if (sendBtn) {
      const hasContent = Boolean(inputEl && inputEl.value.trim().length > 0);
      sendBtn.disabled = isBlockedInput || (!hasContent && !pendingShare);
    }

    if (shareTriggerBtn) {
      shareTriggerBtn.disabled = isBlockedInput;
      shareTriggerBtn.classList.toggle('is-active', shareMenuOpen);
    }
  };

  const renderSharePopover = (): void => {
    const popoverEl = drawerEl?.querySelector<HTMLElement>('[data-ref="chat-share-menu"]');
    if (!popoverEl) return;

    if (!shareMenuOpen) {
      popoverEl.classList.add('is-hidden');
      popoverEl.innerHTML = '';
      syncComposerControls();
      return;
    }

    popoverEl.classList.remove('is-hidden');

    if (shareMenuView === 'coords') {
      const center = options.getViewportCenter ? options.getViewportCenter() : { x: 0, y: 0 };
      popoverEl.innerHTML = `
        <div class="component-chat__share-coords-form" data-ref="chat-coords-form">
          <div class="component-chat__share-subhead">${escapeHtml(i18n.t('chat.share_coords_item'))}</div>
          <div class="component-chat__share-coords-grid">
            <input
              type="number"
              class="component-input"
              data-ref="chat-coords-x"
              value="${center.x}"
              step="1"
              aria-label="X"
            />
            <input
              type="number"
              class="component-input"
              data-ref="chat-coords-y"
              value="${center.y}"
              step="1"
              aria-label="Y"
            />
          </div>
          <input
            type="text"
            class="component-input"
            data-ref="chat-coords-label"
            maxlength="60"
            placeholder="${escapeHtml(i18n.t('chat.coords_label_placeholder'))}"
          />
          <div class="component-chat__share-coords-actions">
            <button type="button" class="component-button component-button--h34 component-button--secondary" data-action="chat-coords-cancel">
              ${escapeHtml(i18n.t('common.cancel'))}
            </button>
            <button type="button" class="component-button component-button--h34 component-button--black" data-action="chat-coords-apply">
              ${escapeHtml(i18n.t('chat.coords_apply_btn'))}
            </button>
          </div>
        </div>
      `;

      popoverEl.querySelector('[data-action="chat-coords-cancel"]')?.addEventListener('click', () => {
        shareMenuView = 'root';
        renderSharePopover();
      });

      popoverEl.querySelector('[data-action="chat-coords-apply"]')?.addEventListener('click', () => {
        const xVal = Number(popoverEl.querySelector<HTMLInputElement>('[data-ref="chat-coords-x"]')?.value ?? '0');
        const yVal = Number(popoverEl.querySelector<HTMLInputElement>('[data-ref="chat-coords-y"]')?.value ?? '0');
        const rawLabel = popoverEl.querySelector<HTMLInputElement>('[data-ref="chat-coords-label"]')?.value.trim() || '';
        if (!Number.isFinite(xVal) || !Number.isFinite(yVal)) {
          toast.error(i18n.t('chat.err_invalid_coords'));
          return;
        }
        const x = Math.round(xVal);
        const y = Math.round(yVal);
        pendingShare = {
          icon: 'center_focus_strong',
          label: rawLabel ? `${rawLabel} (${x}, ${y})` : i18n.t('chat.card_coords_title', { x, y }),
          request: {
            kind: 'coords',
            ...(rawLabel ? { label: rawLabel } : {}),
            x,
            y,
          },
        };
        shareMenuOpen = false;
        shareMenuView = 'root';
        renderSharePopover();
        drawerEl?.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')?.focus();
      });
      return;
    }

    const currentAlliance = options.getCurrentAlliance?.() || null;

    if (activeChannel === 'global') {
      const allianceRowHtml = currentAlliance
        ? `<button type="button" class="component-chat__share-item" data-action="chat-attach-my-alliance">
             <span class="component-icon">groups</span>
             <span class="component-chat__share-item-text">${escapeHtml(i18n.t('chat.share_my_alliance_item', { name: currentAlliance.name }))}</span>
           </button>`
        : `<button type="button" class="component-chat__share-item" disabled>
             <span class="component-icon">groups</span>
             <span class="component-chat__share-item-text">${escapeHtml(i18n.t('chat.share_my_alliance_none'))}</span>
           </button>`;

      popoverEl.innerHTML = `
        ${allianceRowHtml}
        <button type="button" class="component-chat__share-item" data-action="chat-open-coords-form">
          <span class="component-icon">center_focus_strong</span>
          <span class="component-chat__share-item-text">${escapeHtml(i18n.t('chat.share_coords_item'))}</span>
        </button>
      `;
    } else {
      const hqHtml = currentAlliance && currentAlliance.hqPlaced && currentAlliance.hqX !== null && currentAlliance.hqY !== null
        ? `<button type="button" class="component-chat__share-item" data-action="chat-attach-hq">
             <span class="component-icon">groups</span>
             <span class="component-chat__share-item-text">${escapeHtml(i18n.t('chat.share_hq_item', { name: currentAlliance.name }))}</span>
           </button>`
        : '';

      const activeRoomsHtml = overlayRooms.length > 0
        ? overlayRooms
            .map(
              (room) => `
                <button type="button" class="component-chat__share-item" data-action="chat-attach-overlay" data-room-id="${escapeHtml(room.roomId)}">
                  <span class="component-icon">slideshow</span>
                  <span class="component-chat__share-item-text">${escapeHtml(room.title)} (${room.x}, ${room.y})</span>
                </button>
              `
            )
            .join('')
        : `<div class="component-chat__share-empty">${escapeHtml(i18n.t('chat.no_active_overlays'))}</div>`;

      popoverEl.innerHTML = `
        <button type="button" class="component-chat__share-item" data-action="chat-open-coords-form">
          <span class="component-icon">center_focus_strong</span>
          <span class="component-chat__share-item-text">${escapeHtml(i18n.t('chat.share_coords_item'))}</span>
        </button>
        ${hqHtml}
        <div class="component-chat__share-subhead">${escapeHtml(i18n.t('chat.share_overlay_item'))}</div>
        ${activeRoomsHtml}
      `;
    }

    renderIcons(popoverEl);
    syncComposerControls();

    popoverEl.querySelector('[data-action="chat-attach-my-alliance"]')?.addEventListener('click', () => {
      if (!currentAlliance) return;
      pendingShare = {
        icon: 'groups',
        label: currentAlliance.name,
        request: { allianceUuid: currentAlliance.uuid, kind: 'alliance' },
      };
      shareMenuOpen = false;
      renderSharePopover();
      drawerEl?.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')?.focus();
    });

    popoverEl.querySelector('[data-action="chat-attach-hq"]')?.addEventListener('click', () => {
      if (!currentAlliance || !currentAlliance.hqPlaced || currentAlliance.hqX === null || currentAlliance.hqY === null) {
        return;
      }
      const cx = Math.round(currentAlliance.hqX + currentAlliance.hqWidth / 2);
      const cy = Math.round(currentAlliance.hqY + currentAlliance.hqHeight / 2);
      pendingShare = {
        icon: 'groups',
        label: `${currentAlliance.name} (${cx}, ${cy})`,
        request: { kind: 'coords', label: currentAlliance.name, x: cx, y: cy },
      };
      shareMenuOpen = false;
      renderSharePopover();
      drawerEl?.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')?.focus();
    });

    popoverEl.querySelectorAll<HTMLElement>('[data-action="chat-attach-overlay"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const roomId = btn.getAttribute('data-room-id') || '';
        const room = overlayRooms.find((r) => r.roomId === roomId);
        if (!room) return;
        pendingShare = {
          icon: 'slideshow',
          label: room.title,
          request: { kind: 'overlay', roomId: room.roomId },
        };
        shareMenuOpen = false;
        renderSharePopover();
        drawerEl?.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')?.focus();
      });
    });

    popoverEl.querySelector('[data-action="chat-open-coords-form"]')?.addEventListener('click', () => {
      shareMenuView = 'coords';
      renderSharePopover();
    });
  };

  const renderAttachmentCard = (att: WsChatAttachment): string => {
    if (att.kind === 'alliance') {
      const thumbHtml = isSafeAssetUrl(att.avatarUrl)
        ? `<img src="${escapeHtml(att.avatarUrl)}" alt="${escapeHtml(att.name)}" />`
        : `<span>${escapeHtml(getInitials(att.name))}</span>`;
      const metaText = i18n.t('chat.card_alliance_meta', {
        members: att.memberCount,
        pixels: att.totalPixelsPlaced,
      });

      return `
        <div class="component-chat__card component-chat__card--alliance" data-ref="chat-card-alliance">
          <div class="component-chat__card-thumb">${thumbHtml}</div>
          <div class="component-chat__card-body">
            <div class="component-chat__card-title">${escapeHtml(att.name)}</div>
            <div class="component-chat__card-meta">${escapeHtml(metaText)}</div>
          </div>
          <button
            type="button"
            class="component-button component-button--h34 component-button--secondary component-chat__card-action"
            data-action="chat-open-alliance"
            data-alliance-uuid="${escapeHtml(att.allianceUuid)}"
          >
            ${escapeHtml(i18n.t('chat.card_view_alliance'))}
          </button>
        </div>
      `;
    }

    if (att.kind === 'overlay') {
      const thumbHtml = isSafeAssetUrl(att.imageUrl)
        ? `<img src="${escapeHtml(att.imageUrl)}" alt="${escapeHtml(att.title)}" />`
        : `<span class="component-icon">slideshow</span>`;
      const metaText = i18n.t('chat.card_overlay_meta', {
        height: att.height,
        username: att.hostUsername,
        width: att.width,
        x: att.x,
        y: att.y,
      });

      return `
        <div class="component-chat__card component-chat__card--overlay" data-ref="chat-card-overlay">
          <div class="component-chat__card-thumb">${thumbHtml}</div>
          <div class="component-chat__card-body">
            <div class="component-chat__card-title">${escapeHtml(att.title)}</div>
            <div class="component-chat__card-meta">${escapeHtml(metaText)}</div>
          </div>
          <button
            type="button"
            class="component-button component-button--h34 component-button--black component-chat__card-action"
            data-action="chat-join-overlay"
            data-room-id="${escapeHtml(att.roomId)}"
          >
            ${escapeHtml(i18n.t('chat.card_join_overlay'))}
          </button>
        </div>
      `;
    }

    const titleText = att.label
      ? att.label
      : i18n.t('chat.card_coords_title', { x: att.x, y: att.y });
    const coordsText = `${att.x}, ${att.y}`;

    return `
      <div class="component-chat__card component-chat__card--coords" data-ref="chat-card-coords">
        <div class="component-chat__card-thumb">
          <span class="component-icon">center_focus_strong</span>
        </div>
        <div class="component-chat__card-body">
          <div class="component-chat__card-title">${escapeHtml(titleText)}</div>
          <div class="component-chat__card-meta">${escapeHtml(coordsText)}</div>
        </div>
        <button
          type="button"
          class="component-button component-button--h34 component-button--secondary component-chat__card-action"
          data-action="chat-teleport-coords"
          data-coord-x="${att.x}"
          data-coord-y="${att.y}"
          data-coord-label="${escapeHtml(att.label || '')}"
        >
          ${escapeHtml(i18n.t('chat.card_go_coords'))}
        </button>
      </div>
    `;
  };

  const renderMessageRow = (msg: WsChatMessage): string => {
    const isMine = Boolean(currentUser && msg.userId === currentUser.id);
    const showRole = msg.channel === 'alliance' && msg.allianceRole && msg.allianceRole !== 'member';
    const roleBadgeHtml = showRole && msg.allianceRole
      ? `<span class="component-badge component-badge--sm ${getRoleBadgeClass(msg.allianceRole)}">${escapeHtml(i18n.t(`alliances.role_${msg.allianceRole}`))}</span>`
      : '';
    const deleteHtml = canDeleteMessage(msg)
      ? `<button
           type="button"
           class="component-chat__delete-btn"
           data-action="chat-delete"
           data-message-id="${escapeHtml(msg.id)}"
           data-tooltip="${escapeHtml(i18n.t('chat.delete_btn'))}"
           data-tooltip-placement="left"
           aria-label="${escapeHtml(i18n.t('chat.delete_btn'))}"
         >
           <span class="component-icon">delete</span>
         </button>`
      : '';
    const contentHtml = msg.content
      ? `<p class="component-chat__content">${escapeHtml(msg.content)}</p>`
      : '';
    const attachmentHtml = msg.attachment ? renderAttachmentCard(msg.attachment) : '';

    return `
      <div class="component-chat__message ${isMine ? 'component-chat__message--mine' : ''}" data-ref="chat-message-${escapeHtml(msg.id)}" data-message-id="${escapeHtml(msg.id)}">
        <div class="component-chat__message-head">
          <div class="component-chat__message-author">
            <span class="component-chat__username">${escapeHtml(msg.username)}</span>
            ${roleBadgeHtml}
          </div>
          <div class="component-chat__message-actions">
            <span class="component-chat__time">${escapeHtml(formatMessageTime(msg.createdAt))}</span>
            ${deleteHtml}
          </div>
        </div>
        ${contentHtml}
        ${attachmentHtml}
      </div>
    `;
  };

  const renderMessages = (forceScroll = false): void => {
    if (!drawerEl || destroyed) return;
    const listEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-messages-list"]');
    const composerEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-composer"]');
    const globalDot = drawerEl.querySelector<HTMLElement>('[data-ref="chat-tab-unread-global"]');
    const allianceDot = drawerEl.querySelector<HTMLElement>('[data-ref="chat-tab-unread-alliance"]');
    const globalTab = drawerEl.querySelector<HTMLElement>('[data-action="chat-tab"][data-channel="global"]');
    const allianceTab = drawerEl.querySelector<HTMLElement>('[data-action="chat-tab"][data-channel="alliance"]');
    const allianceSubtitleEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-alliance-name"]');

    globalTab?.classList.toggle('is-active', activeChannel === 'global');
    allianceTab?.classList.toggle('is-active', activeChannel === 'alliance');
    globalDot?.classList.toggle('is-hidden', !unreadGlobal);
    allianceDot?.classList.toggle('is-hidden', !unreadAlliance);

    if (allianceSubtitleEl) {
      if (activeChannel === 'alliance' && allianceName) {
        allianceSubtitleEl.textContent = allianceName;
        allianceSubtitleEl.classList.remove('is-hidden');
      } else {
        allianceSubtitleEl.textContent = '';
        allianceSubtitleEl.classList.add('is-hidden');
      }
    }

    if (!listEl) return;

    const noAlliance = activeChannel === 'alliance' && !allianceUuid;
    composerEl?.classList.toggle('is-hidden', noAlliance || !currentUser);
    syncComposerControls();

    if (isLoadingHistory) {
      listEl.innerHTML = `<div class="component-chat__empty">${escapeHtml(i18n.t('common.loading'))}</div>`;
      return;
    }

    if (noAlliance) {
      listEl.innerHTML = `
        <div class="component-chat__empty" data-ref="chat-no-alliance-state">
          <span>${escapeHtml(i18n.t('chat.no_alliance_notice'))}</span>
          <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-chat-open-alliances">
            <span class="component-icon">groups</span>
            <span>${escapeHtml(i18n.t('chat.open_alliances_btn'))}</span>
          </button>
        </div>
      `;
      renderIcons(listEl);
      listEl.querySelector<HTMLElement>('[data-ref="btn-chat-open-alliances"]')?.addEventListener('click', () => {
        options.onOpenAlliances?.();
      });
      return;
    }

    const activeList = activeChannel === 'alliance' ? allianceMessages : globalMessages;
    if (activeList.length === 0) {
      const emptyKey = activeChannel === 'alliance' ? 'chat.empty_alliance' : 'chat.empty_global';
      listEl.innerHTML = `<div class="component-chat__empty" data-ref="chat-empty-state">${escapeHtml(i18n.t(emptyKey))}</div>`;
      return;
    }

    listEl.innerHTML = activeList.map(renderMessageRow).join('');
    renderIcons(listEl);

    listEl.querySelectorAll<HTMLButtonElement>('[data-action="chat-delete"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const messageId = btn.getAttribute('data-message-id') || '';
        if (!messageId) return;
        if (!options.wsClient.deleteChatMessage(messageId)) {
          toast.error(i18n.t('chat.disconnected'));
        }
      });
    });

    listEl.querySelectorAll<HTMLButtonElement>('[data-action="chat-open-alliance"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uuid = btn.getAttribute('data-alliance-uuid') || '';
        if (!uuid) return;
        options.onOpenAlliances?.(uuid);
      });
    });

    listEl.querySelectorAll<HTMLButtonElement>('[data-action="chat-join-overlay"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const roomId = btn.getAttribute('data-room-id') || '';
        if (!roomId) return;
        options.onJoinOverlay?.(roomId);
      });
    });

    listEl.querySelectorAll<HTMLButtonElement>('[data-action="chat-teleport-coords"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const x = Number(btn.getAttribute('data-coord-x') || '0');
        const y = Number(btn.getAttribute('data-coord-y') || '0');
        const label = btn.getAttribute('data-coord-label') || null;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        options.onTeleportCoords?.(x, y, label);
      });
    });

    scrollToBottom(forceScroll);
  };

  const ensureScaffold = (): void => {
    if (!drawerEl || drawerEl.querySelector('[data-ref="chat-root"]')) return;

    drawerEl.innerHTML = `
      <div class="component-menu__drag-zone modal-card__drag-zone" data-ref="chat-drag-zone" aria-hidden="true">
        <div class="component-menu__drag-handle modal-card__drag-handle"></div>
      </div>
      <div class="component-drawer__collapse-box component-drawer__collapse-box--right" data-ref="chat-collapse-wrapper">
        <button
          type="button"
          class="component-drawer__collapse-btn"
          data-ref="btn-chat-collapse"
          data-tooltip="${escapeHtml(i18n.t('chat.close_drawer'))}"
          data-tooltip-placement="left"
          aria-label="${escapeHtml(i18n.t('chat.close_drawer'))}"
        >
          <span class="component-icon">chevron_right</span>
        </button>
      </div>
      <div class="component-chat" data-ref="chat-root">
        <div class="component-chat__header" data-ref="chat-header">
          <div class="component-chat__header-row">
            <div class="component-chat__title-group">
              <h2 class="component-chat__title" data-ref="chat-title">${escapeHtml(i18n.t('chat.title'))}</h2>
              <span class="component-badge component-badge--sm component-badge--neutral is-hidden" data-ref="chat-alliance-name"></span>
            </div>
            <button
              type="button"
              class="component-button component-button--h34 component-button--icon-only component-button--secondary"
              data-ref="btn-chat-close"
              data-tooltip="${escapeHtml(i18n.t('chat.close_drawer'))}"
              data-tooltip-placement="left"
              aria-label="${escapeHtml(i18n.t('chat.close_drawer'))}"
            >
              <span class="component-icon">close</span>
            </button>
          </div>
          <div class="component-tabs component-chat__tabs" data-ref="chat-tabs">
            <button
              type="button"
              class="component-tab is-active"
              data-action="chat-tab"
              data-channel="global"
            >
              <span>${escapeHtml(i18n.t('chat.tab_global'))}</span>
              <span class="component-chat__tab-dot is-hidden" data-ref="chat-tab-unread-global"></span>
            </button>
            <button
              type="button"
              class="component-tab"
              data-action="chat-tab"
              data-channel="alliance"
            >
              <span>${escapeHtml(i18n.t('chat.tab_alliance'))}</span>
              <span class="component-chat__tab-dot is-hidden" data-ref="chat-tab-unread-alliance"></span>
            </button>
          </div>
        </div>
        <div class="component-chat__messages" data-ref="chat-messages-list"></div>
        <form class="component-chat__composer" data-ref="chat-composer">
          <div class="component-chat__share-popover is-hidden" data-ref="chat-share-menu"></div>
          <div class="component-chat__pending-chip is-hidden" data-ref="chat-pending-share">
            <div class="component-chat__pending-chip-main">
              <span class="component-icon" data-ref="chat-pending-icon">share</span>
              <span class="component-chat__pending-chip-label" data-ref="chat-pending-label"></span>
            </div>
            <button
              type="button"
              class="component-chat__pending-chip-remove"
              data-ref="btn-chat-pending-remove"
              data-tooltip="${escapeHtml(i18n.t('chat.pending_remove'))}"
              data-tooltip-placement="top"
              aria-label="${escapeHtml(i18n.t('chat.pending_remove'))}"
            >
              <span class="component-icon">close</span>
            </button>
          </div>
          <div class="component-chat__composer-box" data-ref="chat-composer-box">
            <button
              type="button"
              class="component-chat__composer-btn component-chat__composer-btn--lead"
              data-ref="btn-chat-share-menu"
              data-tooltip="${escapeHtml(i18n.t('chat.attach_btn'))}"
              data-tooltip-placement="top"
              aria-label="${escapeHtml(i18n.t('chat.attach_btn'))}"
            >
              <span class="component-icon">add</span>
            </button>
            <textarea
              rows="1"
              class="component-chat__textarea"
              data-ref="chat-input"
              maxlength="${MAX_CHAT_LENGTH}"
              autocomplete="off"
              placeholder="${escapeHtml(i18n.t('chat.input_placeholder'))}"
            ></textarea>
            <span class="component-chat__composer-count" data-ref="chat-char-count">0/${MAX_CHAT_LENGTH}</span>
            <button
              type="button"
              class="component-chat__composer-btn component-chat__composer-btn--send"
              data-ref="btn-chat-send"
              data-tooltip="${escapeHtml(i18n.t('chat.send_btn'))}"
              data-tooltip-placement="top"
              aria-label="${escapeHtml(i18n.t('chat.send_btn'))}"
            >
              <span class="component-icon">send</span>
            </button>
          </div>
        </form>
      </div>
    `;

    renderIcons(drawerEl);

    const inputEl = drawerEl.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]');
    const composerForm = drawerEl.querySelector<HTMLFormElement>('[data-ref="chat-composer"]');
    const sendBtn = drawerEl.querySelector<HTMLButtonElement>('[data-ref="btn-chat-send"]');
    const shareTriggerBtn = drawerEl.querySelector<HTMLButtonElement>('[data-ref="btn-chat-share-menu"]');
    const pendingRemoveBtn = drawerEl.querySelector<HTMLButtonElement>('[data-ref="btn-chat-pending-remove"]');

    const submitMessage = (): void => {
      if (!inputEl || !currentUser) return;
      const clean = inputEl.value.trim();
      if (!clean && !pendingShare) return;
      if (clean.length > MAX_CHAT_LENGTH) return;
      if (!options.wsClient.sendChatMessage(activeChannel, clean, pendingShare?.request || null)) {
        toast.error(i18n.t('chat.disconnected'));
        return;
      }
      inputEl.value = '';
      pendingShare = null;
      shareMenuOpen = false;
      shareMenuView = 'root';
      renderSharePopover();
      syncComposerControls();
    };

    inputEl?.addEventListener('input', () => {
      syncComposerControls();
    });

    inputEl?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submitMessage();
      }
    });

    composerForm?.addEventListener('submit', (e: SubmitEvent) => {
      e.preventDefault();
      submitMessage();
    });

    sendBtn?.addEventListener('click', () => {
      submitMessage();
    });

    pendingRemoveBtn?.addEventListener('click', () => {
      pendingShare = null;
      syncComposerControls();
    });

    shareTriggerBtn?.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      shareMenuOpen = !shareMenuOpen;
      shareMenuView = 'root';
      if (shareMenuOpen && activeChannel === 'alliance') {
        options.wsClient.listOverlayRooms();
      }
      renderSharePopover();
    });

    drawerEl.querySelector('[data-ref="btn-chat-collapse"]')?.addEventListener('click', () => {
      close();
    });

    drawerEl.querySelector('[data-ref="btn-chat-close"]')?.addEventListener('click', () => {
      close();
    });

    drawerEl.querySelectorAll<HTMLButtonElement>('[data-action="chat-tab"]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const nextChannel = tab.getAttribute('data-channel') as WsChatChannel | null;
        if (!nextChannel || nextChannel === activeChannel) return;
        activeChannel = nextChannel;
        pendingShare = null;
        shareMenuOpen = false;
        shareMenuView = 'root';
        renderSharePopover();
        if (nextChannel === 'global') {
          unreadGlobal = false;
        } else {
          unreadAlliance = false;
          options.wsClient.listOverlayRooms();
        }
        notifyUnread();
        requestActiveHistory();
      });
    });
  };

  const requestActiveHistory = (): void => {
    if (!currentUser) {
      return;
    }
    isLoadingHistory = true;
    renderMessages();
    if (!options.wsClient.requestChatHistory(activeChannel)) {
      isLoadingHistory = false;
      renderMessages();
    }
  };

  const open = (channel?: WsChatChannel): void => {
    if (destroyed || !currentUser) return;
    ensureScaffold();
    if (channel && channel !== activeChannel) {
      pendingShare = null;
      activeChannel = channel;
    }
    openState = true;
    shareMenuOpen = false;
    shareMenuView = 'root';
    renderSharePopover();

    if (activeChannel === 'global') {
      unreadGlobal = false;
    } else {
      unreadAlliance = false;
      options.wsClient.listOverlayRooms();
    }
    notifyUnread();

    drawerEl?.classList.add('is-open');
    drawerEl?.setAttribute('aria-hidden', 'false');
    backdropEl?.classList.add('is-open');
    options.onToggle?.(true);

    requestActiveHistory();
    window.requestAnimationFrame(() => {
      syncComposerControls();
    });
  };

  const close = (): void => {
    if (!openState) return;
    openState = false;
    shareMenuOpen = false;
    shareMenuView = 'root';
    renderSharePopover();
    drawerEl?.classList.remove('is-open');
    drawerEl?.setAttribute('aria-hidden', 'true');
    backdropEl?.classList.remove('is-open');
    options.onToggle?.(false);
  };

  const toggle = (): void => {
    if (openState) {
      close();
    } else {
      open();
    }
  };

  const shareAllianceInGlobal = (alliance: { name: string; uuid: string }): void => {
    if (destroyed || !currentUser) return;
    pendingShare = {
      icon: 'groups',
      label: alliance.name,
      request: { allianceUuid: alliance.uuid, kind: 'alliance' },
    };
    activeChannel = 'global';
    open('global');
    window.requestAnimationFrame(() => {
      syncComposerControls();
      drawerEl?.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')?.focus();
    });
  };

  const shareOverlayInAlliance = (room: WsOverlayRoom): void => {
    if (destroyed || !currentUser) return;
    pendingShare = {
      icon: 'slideshow',
      label: room.title,
      request: { kind: 'overlay', roomId: room.roomId },
    };
    activeChannel = 'alliance';
    open('alliance');
    window.requestAnimationFrame(() => {
      syncComposerControls();
      drawerEl?.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')?.focus();
    });
  };

  const refreshAlliance = (): void => {
    if (destroyed || !currentUser) {
      allianceUuid = null;
      allianceName = null;
      myAllianceRole = null;
      allianceMessages = [];
      overlayRooms = [];
      pendingShare = null;
      unreadAlliance = false;
      notifyUnread();
      return;
    }
    if (openState) {
      options.wsClient.requestChatHistory('alliance');
      options.wsClient.listOverlayRooms();
    }
  };

  const handleBackdropClick = (e: MouseEvent): void => {
    if (window.innerWidth <= 768 && e.target === backdropEl && openState) {
      close();
    }
  };

  const handleDocumentClick = (e: MouseEvent): void => {
    if (!shareMenuOpen || !drawerEl) return;
    const composerEl = drawerEl.querySelector('[data-ref="chat-composer"]');
    if (e.target instanceof Node && composerEl && !composerEl.contains(e.target)) {
      shareMenuOpen = false;
      shareMenuView = 'root';
      renderSharePopover();
    }
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && openState && !document.querySelector('.modal-backdrop')) {
      if (shareMenuOpen) {
        shareMenuOpen = false;
        shareMenuView = 'root';
        renderSharePopover();
        return;
      }
      close();
    }
  };

  backdropEl?.addEventListener('click', handleBackdropClick);
  document.addEventListener('click', handleDocumentClick);
  window.addEventListener('keydown', handleKeyDown);

  const unsubscribeWs = options.wsClient.onMessage((msg) => {
    if (destroyed) return;
    if (msg.type === 'welcome') {
      if (currentUser && openState) {
        requestActiveHistory();
      }
      return;
    }

    if (msg.type === 'overlay_rooms_list') {
      overlayRooms = msg.rooms || [];
      if (shareMenuOpen && shareMenuView === 'root' && activeChannel === 'alliance') {
        renderSharePopover();
      }
      return;
    }

    if (msg.type === 'overlay_rooms_changed') {
      if (openState && activeChannel === 'alliance') {
        options.wsClient.listOverlayRooms();
      }
      return;
    }

    if (msg.type === 'chat_history') {
      if (msg.channel === 'alliance') {
        allianceUuid = msg.allianceUuid;
        allianceName = msg.allianceName;
        myAllianceRole = msg.myRole;
        allianceMessages = msg.messages || [];
      } else {
        globalMessages = msg.messages || [];
      }
      if (msg.channel === activeChannel) {
        isLoadingHistory = false;
        renderMessages(true);
      }
      return;
    }

    if (msg.type === 'chat_message') {
      const m = msg.message;
      const targetList = m.channel === 'alliance' ? allianceMessages : globalMessages;
      if (!targetList.some((item) => item.id === m.id)) {
        targetList.push(m);
        if (targetList.length > 100) {
          targetList.shift();
        }
      }
      const isSelf = Boolean(currentUser && m.userId === currentUser.id);
      if (openState && activeChannel === m.channel) {
        renderMessages(isSelf);
      } else if (!isSelf) {
        if (m.channel === 'alliance') {
          unreadAlliance = true;
        } else {
          unreadGlobal = true;
        }
        notifyUnread();
        if (openState) {
          renderMessages(false);
        }
      }
      return;
    }

    if (msg.type === 'chat_message_deleted') {
      if (msg.channel === 'alliance') {
        allianceMessages = allianceMessages.filter((item) => item.id !== msg.messageId);
      } else {
        globalMessages = globalMessages.filter((item) => item.id !== msg.messageId);
      }
      if (openState && activeChannel === msg.channel) {
        renderMessages(false);
      }
      return;
    }

    if (msg.type === 'chat_error') {
      isLoadingHistory = false;
      if (msg.code === 'RATE_LIMITED') {
        toast.warning(i18n.t('chat.rate_limited'));
      } else if (msg.code === 'USER_BLOCKED') {
        toast.error(i18n.t('chat.blocked_error'));
      } else if (msg.code === 'NO_ALLIANCE') {
        allianceUuid = null;
        allianceName = null;
        myAllianceRole = null;
        allianceMessages = [];
        pendingShare = null;
        renderMessages(false);
      } else if (msg.code === 'ALLIANCE_NOT_FOUND') {
        toast.error(i18n.t('chat.err_alliance_not_found'));
      } else if (msg.code === 'OVERLAY_NOT_FOUND') {
        toast.error(i18n.t('chat.err_overlay_not_found'));
      } else if (msg.code === 'INVALID_COORDS') {
        toast.error(i18n.t('chat.err_invalid_coords'));
      } else if (msg.code === 'INVALID_SHARE' || msg.code === 'FORBIDDEN') {
        toast.error(i18n.t('chat.err_invalid_share'));
      } else if (msg.code !== 'UNAUTHORIZED') {
        toast.error(msg.message || i18n.t('common.error'));
      }
    }
  });

  const destroy = (): void => {
    destroyed = true;
    close();
    unsubscribeWs();
    backdropEl?.removeEventListener('click', handleBackdropClick);
    document.removeEventListener('click', handleDocumentClick);
    window.removeEventListener('keydown', handleKeyDown);
    if (drawerEl) {
      drawerEl.innerHTML = '';
    }
    unreadGlobal = false;
    unreadAlliance = false;
    notifyUnread();
  };

  return {
    close,
    destroy,
    isOpen: () => openState,
    open,
    refreshAlliance,
    shareAllianceInGlobal,
    shareOverlayInAlliance,
    toggle,
  };
}

export {
  createChatDrawerController,
};

export type {
  ChatDrawerController,
  ChatDrawerOptions,
};
