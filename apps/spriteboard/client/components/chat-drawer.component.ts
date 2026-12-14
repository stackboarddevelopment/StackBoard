import {
  CanvasWsClient,
  type WsChatChannel,
  type WsChatMessage,
} from '../services/canvas-ws.service.js';
import { currentUser } from '../services/api.service.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface ChatDrawerOptions {
  onOpenAlliances?: () => void;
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
  toggle: () => void;
}

const MAX_CHAT_LENGTH = 300;
const ROLE_RANK: Record<string, number> = {
  admin: 3,
  leader: 4,
  member: 1,
  moderator: 2,
};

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
        <p class="component-chat__content">${escapeHtml(msg.content)}</p>
      </div>
    `;
  };

  const renderMessages = (forceScroll = false): void => {
    if (!drawerEl || destroyed) return;
    const listEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-messages-list"]');
    const composerEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-composer"]');
    const inputEl = drawerEl.querySelector<HTMLInputElement>('[data-ref="chat-input"]');
    const sendBtn = drawerEl.querySelector<HTMLButtonElement>('[data-ref="btn-chat-send"]');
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
    if (inputEl) inputEl.disabled = noAlliance || !currentUser;
    if (sendBtn) sendBtn.disabled = noAlliance || !currentUser;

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
          <div class="component-chat__composer-row">
            <input
              type="text"
              class="component-input"
              data-ref="chat-input"
              maxlength="${MAX_CHAT_LENGTH}"
              autocomplete="off"
              placeholder="${escapeHtml(i18n.t('chat.input_placeholder'))}"
            />
            <button
              type="button"
              class="component-button component-button--h34 component-button--icon-only component-button--black"
              data-ref="btn-chat-send"
              data-tooltip="${escapeHtml(i18n.t('chat.send_btn'))}"
              data-tooltip-placement="top"
              aria-label="${escapeHtml(i18n.t('chat.send_btn'))}"
            >
              <span class="component-icon">send</span>
            </button>
          </div>
          <div class="component-chat__composer-meta">
            <span data-ref="chat-char-count">0/${MAX_CHAT_LENGTH}</span>
          </div>
        </form>
      </div>
    `;

    renderIcons(drawerEl);

    const inputEl = drawerEl.querySelector<HTMLInputElement>('[data-ref="chat-input"]');
    const charCountEl = drawerEl.querySelector<HTMLElement>('[data-ref="chat-char-count"]');
    const composerForm = drawerEl.querySelector<HTMLFormElement>('[data-ref="chat-composer"]');
    const sendBtn = drawerEl.querySelector<HTMLButtonElement>('[data-ref="btn-chat-send"]');

    const updateCharCount = (): void => {
      if (!charCountEl || !inputEl) return;
      charCountEl.textContent = `${inputEl.value.length}/${MAX_CHAT_LENGTH}`;
    };

    const submitMessage = (): void => {
      if (!inputEl || !currentUser) return;
      const clean = inputEl.value.trim();
      if (!clean) return;
      if (clean.length > MAX_CHAT_LENGTH) return;
      if (!options.wsClient.sendChatMessage(activeChannel, clean)) {
        toast.error(i18n.t('chat.disconnected'));
        return;
      }
      inputEl.value = '';
      updateCharCount();
    };

    inputEl?.addEventListener('input', updateCharCount);

    composerForm?.addEventListener('submit', (e: SubmitEvent) => {
      e.preventDefault();
      submitMessage();
    });

    sendBtn?.addEventListener('click', () => {
      submitMessage();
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
        if (nextChannel === 'global') {
          unreadGlobal = false;
        } else {
          unreadAlliance = false;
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
    if (channel) {
      activeChannel = channel;
    }
    openState = true;
    if (activeChannel === 'global') {
      unreadGlobal = false;
    } else {
      unreadAlliance = false;
    }
    notifyUnread();

    drawerEl?.classList.add('is-open');
    drawerEl?.setAttribute('aria-hidden', 'false');
    backdropEl?.classList.add('is-open');
    options.onToggle?.(true);

    requestActiveHistory();
  };

  const close = (): void => {
    if (!openState) return;
    openState = false;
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

  const refreshAlliance = (): void => {
    if (destroyed || !currentUser) {
      allianceUuid = null;
      allianceName = null;
      myAllianceRole = null;
      allianceMessages = [];
      unreadAlliance = false;
      notifyUnread();
      return;
    }
    if (openState) {
      options.wsClient.requestChatHistory('alliance');
    }
  };

  const handleBackdropClick = (e: MouseEvent): void => {
    if (window.innerWidth <= 768 && e.target === backdropEl && openState) {
      close();
    }
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && openState && !document.querySelector('.modal-backdrop')) {
      close();
    }
  };

  backdropEl?.addEventListener('click', handleBackdropClick);
  window.addEventListener('keydown', handleKeyDown);

  const unsubscribeWs = options.wsClient.onMessage((msg) => {
    if (destroyed) return;
    if (msg.type === 'welcome') {
      if (currentUser && openState) {
        requestActiveHistory();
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
        renderMessages(false);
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
