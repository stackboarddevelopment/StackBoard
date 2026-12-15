import {
  type AllianceBanItem,
  type AllianceMemberItem,
  type AllianceRole,
  type AllianceSort,
  type AllianceSummary,
  createAlliance,
  disbandAlliance,
  getAllianceDetail,
  getMyAlliance,
  joinAlliance,
  kickAllianceMember,
  leaveAlliance,
  listAllianceBans,
  listAllianceMembers,
  listAlliances,
  renameAlliance,
  transferAllianceLeadership,
  unbanAllianceMember,
  updateAllianceMemberRole,
  uploadAllianceAvatar,
  uploadAllianceBanner,
  uploadOverlayImage,
} from '../services/alliance.service.js';
import { CanvasWsClient, type WsOverlayRoom } from '../services/canvas-ws.service.js';
import { currentUser, linkedAccounts, setAuthState } from '../services/api.service.js';
import { escapeHtml, setupDropdown } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { openConfirmModal, openModal } from './modal.component.js';
import { renderIcons } from '../services/icon.service.js';
import { toast } from '../services/toast.service.js';

interface AlliancesModalCallbacks {
  activeOverlayRoom?: WsOverlayRoom | null;
  getViewportCenter?: () => { x: number; y: number };
  navigate?: (path: string) => void;
  onAllianceChanged?: () => void | Promise<void>;
  onShareAlliance?: (alliance: { name: string; uuid: string }) => void;
  onShareOverlay?: (room: WsOverlayRoom) => void;
  onStartSetHq?: (alliance: AllianceSummary) => void;
  onTeleportHq?: (alliance: AllianceSummary) => void;
  wsClient?: CanvasWsClient | null;
}

interface CreateOverlayModalOptions {
  defaultCenterX: number;
  defaultCenterY: number;
  onCreated?: () => void;
  wsClient: CanvasWsClient;
}

function clampOverlaySize(val: number): number {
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
          <button
            type="button"
            class="component-dropdown__trigger component-dropdown__trigger--full"
            data-ref="btn-pick-overlay-file"
          >
            <span class="component-dropdown__trigger-left">
              <span class="component-icon component-dropdown__trigger-icon">photo_library</span>
              <span class="component-dropdown__trigger-text" data-ref="overlay-file-name">${escapeHtml(i18n.t('overlays.image_pick_btn'))}</span>
            </span>
            <span class="component-icon component-dropdown__trigger-icon">upload</span>
          </button>
          <div class="component-field-hint">${escapeHtml(i18n.t('overlays.image_hint'))}</div>
          <input
            id="field-overlay-image"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            style="display: none;"
            data-ref="overlay-file-input"
          />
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
          width = clampOverlaySize(naturalWidth * ratio);
          height = clampOverlaySize(naturalHeight * ratio);
        } else {
          width = clampOverlaySize(naturalWidth);
          height = clampOverlaySize(naturalHeight);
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
      if (fileNameEl) {
        fileNameEl.textContent = i18n.t('overlays.image_pick_btn');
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

    if (fileNameEl) {
      fileNameEl.textContent = file.name;
    }
  });
}

const ROLE_RANK: Record<AllianceRole, number> = {
  admin: 3,
  leader: 4,
  member: 1,
  moderator: 2,
};

function getRoleLabel(role: AllianceRole): string {
  return i18n.t(`alliances.role_${role}`);
}

function getRoleBadgeClass(role: AllianceRole): string {
  if (role === 'leader') return 'component-badge--warning';
  if (role === 'admin') return 'component-badge--info';
  if (role === 'moderator') return 'component-badge--success';
  return 'component-badge--neutral';
}

function openCreateAllianceModal(options: {
  onCreated?: (alliance: AllianceSummary) => void | Promise<void>;
} = {}): void {
  const modal = openModal({
    bodyHtml: `
      <div class="component-stack" data-ref="create-alliance-form">
        <div class="component-field-group">
          <label class="component-field-label" for="field-alliance-name">${escapeHtml(i18n.t('alliances.name_label'))}</label>
          <input
            id="field-alliance-name"
            type="text"
            class="component-input"
            data-ref="alliance-name-input"
            maxlength="40"
            placeholder="${escapeHtml(i18n.t('alliances.name_placeholder'))}"
            autocomplete="off"
          />
          <div class="component-field-hint">${escapeHtml(i18n.t('alliances.name_hint'))}</div>
          <div class="component-field-hint" data-ref="create-alliance-cost-hint">${escapeHtml(i18n.t('alliances.create_cost_hint', { cost: 500 }))}</div>
        </div>
      </div>
    `,
    cancelText: i18n.t('common.cancel'),
    confirmClass: 'component-button--black',
    confirmText: i18n.t('alliances.create_submit'),
    description: i18n.t('alliances.create_desc'),
    showCancel: true,
    showConfirm: true,
    size: 'sm',
    title: i18n.t('alliances.create_title'),
    async onConfirm(inst) {
      inst.clearError();
      const inputEl = inst.body.querySelector<HTMLInputElement>('[data-ref="alliance-name-input"]');
      const rawName = (inputEl?.value || '').trim().replace(/\s+/g, ' ');
      if (rawName.length < 3 || rawName.length > 40) {
        inst.showError(i18n.t('alliances.name_hint'));
        return false;
      }

      inst.setConfirmLoading(true, i18n.t('common.saving'));
      try {
        const res = await createAlliance(rawName);
        if (!res.ok || !res.alliance) {
          inst.showError(res.error || i18n.t('common.error'));
          inst.setConfirmLoading(false);
          return false;
        }
        if (typeof res.coinsBalance === 'number' && currentUser) {
          setAuthState({ ...currentUser, coins_balance: res.coinsBalance }, linkedAccounts);
        }
        toast.success(i18n.t('alliances.created_success'));
        if (options.onCreated) {
          await options.onCreated(res.alliance);
        }
        return true;
      } catch (error) {
        inst.showError(error instanceof Error ? error.message : i18n.t('common.error'));
        inst.setConfirmLoading(false);
        return false;
      }
    },
  });

  const inputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="alliance-name-input"]');
  inputEl?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      modal.btnConfirm?.click();
    }
  });
}

function openRenameAllianceModal(
  alliance: AllianceSummary,
  options: {
    onRenamed?: (updated: AllianceSummary) => void | Promise<void>;
  } = {}
): void {
  const modal = openModal({
    bodyHtml: `
      <div class="component-stack" data-ref="rename-alliance-form">
        <div class="component-field-group">
          <label class="component-field-label" for="field-alliance-rename">${escapeHtml(i18n.t('alliances.name_label'))}</label>
          <input
            id="field-alliance-rename"
            type="text"
            class="component-input"
            data-ref="alliance-rename-input"
            maxlength="40"
            value="${escapeHtml(alliance.name)}"
            placeholder="${escapeHtml(i18n.t('alliances.name_placeholder'))}"
            autocomplete="off"
          />
          <div class="component-field-hint">${escapeHtml(i18n.t('alliances.name_hint'))}</div>
        </div>
      </div>
    `,
    cancelText: i18n.t('common.cancel'),
    confirmClass: 'component-button--black',
    confirmText: i18n.t('alliances.rename_submit', { cost: 150 }),
    description: i18n.t('alliances.rename_desc', { cost: 150 }),
    showCancel: true,
    showConfirm: true,
    size: 'sm',
    title: i18n.t('alliances.rename_title'),
    async onConfirm(inst) {
      inst.clearError();
      const inputEl = inst.body.querySelector<HTMLInputElement>('[data-ref="alliance-rename-input"]');
      const rawName = (inputEl?.value || '').trim().replace(/\s+/g, ' ');
      if (rawName.length < 3 || rawName.length > 40) {
        inst.showError(i18n.t('alliances.name_hint'));
        return false;
      }

      inst.setConfirmLoading(true, i18n.t('common.saving'));
      try {
        const res = await renameAlliance(alliance.uuid, rawName);
        if (!res.ok || !res.alliance) {
          inst.showError(res.error || i18n.t('common.error'));
          inst.setConfirmLoading(false);
          return false;
        }
        if (typeof res.coinsBalance === 'number' && currentUser) {
          setAuthState({ ...currentUser, coins_balance: res.coinsBalance }, linkedAccounts);
        }
        toast.success(i18n.t('alliances.renamed_success'));
        if (options.onRenamed) {
          await options.onRenamed(res.alliance);
        }
        return true;
      } catch (error) {
        inst.showError(error instanceof Error ? error.message : i18n.t('common.error'));
        inst.setConfirmLoading(false);
        return false;
      }
    },
  });

  const inputEl = modal.body.querySelector<HTMLInputElement>('[data-ref="alliance-rename-input"]');
  inputEl?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      modal.btnConfirm?.click();
    }
  });
}

function getSortLabel(sort: AllianceSort): string {
  if (sort === 'members') return i18n.t('alliances.sort_members');
  if (sort === 'newest') return i18n.t('alliances.sort_newest');
  return i18n.t('alliances.sort_pixels');
}

function getAllianceInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'A';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function renderAllianceAvatarHtml(
  alliance: AllianceSummary,
  imgClass: string
): string {
  if (alliance.avatarUrl) {
    return `<img class="${imgClass}" src="${escapeHtml(alliance.avatarUrl)}" alt="${escapeHtml(alliance.name)}" />`;
  }
  return `<span>${escapeHtml(getAllianceInitials(alliance.name))}</span>`;
}

function openAlliancesModal(
  callbacks: AlliancesModalCallbacks = {},
  initialAllianceUuid?: string
): void {
  let activeFilterDropdown: { destroy: () => void } | null = null;
  let unsubscribeOverlayWs: (() => void) | null = null;

  const detachOverlayWs = (): void => {
    if (unsubscribeOverlayWs) {
      unsubscribeOverlayWs();
      unsubscribeOverlayWs = null;
    }
  };

  const modal = openModal({
    bodyHtml: '<div class="component-explorer" data-ref="alliances-modal-root"></div>',
    onClose: () => {
      activeFilterDropdown?.destroy();
      activeFilterDropdown = null;
      detachOverlayWs();
    },
    showCancel: false,
    showConfirm: false,
    size: 'explorer',
    title: i18n.t('alliances.title'),
  });

  const root = modal.body.querySelector<HTMLElement>('[data-ref="alliances-modal-root"]');
  if (!root) return;

  let mode: 'list' | 'detail' = initialAllianceUuid ? 'detail' : 'list';
  let detailTab: 'overview' | 'members' | 'overlays' | 'bans' = 'overview';
  let myAlliance: AllianceSummary | null = null;
  let selectedAlliance: AllianceSummary | null = null;

  let listSearch = '';
  let listSort: AllianceSort = 'pixels';
  let listPage = 1;
  let listTotalPages = 1;
  let listItems: AllianceSummary[] = [];
  let listLoading = false;

  let membersSearch = '';
  let membersPage = 1;
  let membersTotalPages = 1;
  let membersTotal = 0;
  let membersItems: AllianceMemberItem[] = [];
  let membersLoading = false;

  let bansItems: AllianceBanItem[] = [];
  let bansLoading = false;

  let currentActiveOverlay: WsOverlayRoom | null = callbacks.activeOverlayRoom ?? null;
  let overlayRooms: WsOverlayRoom[] = [];
  let overlaysLoading = false;

  let listDebounceTimer: number | null = null;
  let membersDebounceTimer: number | null = null;

  const renderExplorerShell = (topHtml: string, bottomHtml: string): void => {
    activeFilterDropdown?.destroy();
    activeFilterDropdown = null;
    const canCreate = Boolean(currentUser && !myAlliance);

    root.innerHTML = `
      <aside class="component-explorer__sidebar" data-ref="alliances-sidebar">
        <div class="component-explorer__top" data-ref="alliances-sidebar-top">
          <div class="component-title-badge" data-ref="alliances-sidebar-title-badge">
            <span class="component-title-badge__text" data-ref="alliances-sidebar-title">${escapeHtml(i18n.t('alliances.title'))}</span>
          </div>
        </div>
        <div class="component-explorer__bottom component-explorer__bottom--sidebar" data-ref="alliances-sidebar-bottom">
          <nav class="component-explorer__nav" data-ref="alliances-sidebar-nav">
            <button
              type="button"
              class="component-menu__item ${mode === 'list' ? 'is-active' : ''}"
              data-action="nav-explore"
            >
              <span class="component-menu__item-icon">
                <span class="component-icon">groups</span>
              </span>
              <span class="component-menu__item-text">${escapeHtml(i18n.t('alliances.explore_nav'))}</span>
            </button>
          </nav>
          ${
            canCreate
              ? `<div class="component-explorer__sidebar-footer">
                   <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-create-alliance">
                     <span class="component-icon">add</span>
                     <span>${escapeHtml(i18n.t('alliances.create_button'))}</span>
                   </button>
                 </div>`
              : ''
          }
        </div>
      </aside>
      <section class="component-explorer__main" data-ref="alliances-main">
        <div class="component-explorer__top" data-ref="alliances-explorer-top">${topHtml}</div>
        <div class="component-explorer__bottom" data-ref="alliances-explorer-bottom">${bottomHtml}</div>
      </section>
    `;

    root.querySelector<HTMLElement>('[data-action="nav-explore"]')?.addEventListener('click', () => {
      if (mode !== 'list') {
        detachOverlayWs();
        mode = 'list';
        selectedAlliance = null;
        void loadList();
      }
    });

    root.querySelector<HTMLElement>('[data-ref="btn-create-alliance"]')?.addEventListener('click', () => {
      openCreateAllianceModal({
        async onCreated(created) {
          myAlliance = created;
          selectedAlliance = created;
          mode = 'detail';
          detailTab = 'overview';
          await notifyParent();
          await openDetail(created.uuid);
        },
      });
    });
  };

  const notifyParent = async (): Promise<void> => {
    if (callbacks.onAllianceChanged) {
      await callbacks.onAllianceChanged();
    }
  };

  const loadMyAllianceState = async (): Promise<void> => {
    if (!currentUser) {
      myAlliance = null;
      return;
    }
    try {
      const res = await getMyAlliance();
      myAlliance = res.ok ? res.alliance : null;
    } catch {
      myAlliance = null;
    }
  };

  const loadList = async (): Promise<void> => {
    listLoading = true;
    renderContent();
    try {
      const [res] = await Promise.all([
        listAlliances({
          limit: 12,
          page: listPage,
          search: listSearch,
          sort: listSort,
        }),
        loadMyAllianceState(),
      ]);
      if (res.ok) {
        listItems = res.alliances || [];
        listPage = res.page || 1;
        listTotalPages = res.totalPages || 1;
      }
    } catch {
      toast.error(i18n.t('common.error'));
    } finally {
      listLoading = false;
      renderContent();
    }
  };

  const loadMembers = async (uuid: string): Promise<void> => {
    membersLoading = true;
    renderContent();
    try {
      const res = await listAllianceMembers(uuid, {
        limit: 15,
        page: membersPage,
        search: membersSearch,
      });
      if (res.ok) {
        membersItems = res.members || [];
        membersPage = res.page || 1;
        membersTotalPages = res.totalPages || 1;
        membersTotal = res.total || 0;
      }
    } catch {
      toast.error(i18n.t('common.error'));
    } finally {
      membersLoading = false;
      renderContent();
    }
  };

  const loadBans = async (uuid: string): Promise<void> => {
    bansLoading = true;
    renderContent();
    try {
      const res = await listAllianceBans(uuid);
      if (res.ok) {
        bansItems = res.bans || [];
      }
    } catch {
      bansItems = [];
    } finally {
      bansLoading = false;
      renderContent();
    }
  };

  const loadOverlays = (): void => {
    if (!selectedAlliance || selectedAlliance.myRole === null || !callbacks.wsClient) {
      overlaysLoading = false;
      overlayRooms = [];
      renderContent();
      return;
    }

    const wsClient = callbacks.wsClient;
    detachOverlayWs();
    unsubscribeOverlayWs = wsClient.onMessage((msg) => {
      if (mode !== 'detail' || detailTab !== 'overlays') return;
      if (msg.type === 'overlay_rooms_list') {
        overlaysLoading = false;
        overlayRooms = msg.rooms || [];
        renderContent();
      } else if (msg.type === 'overlay_rooms_changed') {
        wsClient.listOverlayRooms();
      } else if (msg.type === 'overlay_room_joined') {
        currentActiveOverlay = msg.room;
        renderContent();
      } else if (msg.type === 'overlay_room_closed') {
        if (currentActiveOverlay?.roomId === msg.roomId) {
          currentActiveOverlay = null;
        }
        wsClient.listOverlayRooms();
      }
    });

    overlaysLoading = true;
    renderContent();
    if (!wsClient.listOverlayRooms()) {
      overlaysLoading = false;
      renderContent();
      toast.error(i18n.t('canvas.ws_disconnected'));
    }
  };

  const openDetail = async (uuid: string): Promise<void> => {
    mode = 'detail';
    detailTab = 'overview';
    membersSearch = '';
    membersPage = 1;
    selectedAlliance = null;
    renderContent();

    try {
      const [detailRes] = await Promise.all([
        getAllianceDetail(uuid),
        loadMyAllianceState(),
      ]);
      if (!detailRes.ok || !detailRes.alliance) {
        toast.error(detailRes.error || i18n.t('common.error'));
        mode = 'list';
        await loadList();
        return;
      }
      selectedAlliance = detailRes.alliance;
      renderContent();
    } catch {
      toast.error(i18n.t('common.error'));
      mode = 'list';
      await loadList();
    }
  };

  const renderListMode = (): void => {
    const cardsHtml = listLoading
      ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('common.loading'))}</div></div>`
      : listItems.length === 0
        ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('alliances.empty_list'))}</div></div>`
        : `<div class="component-media-grid" data-ref="alliances-list">
            ${listItems
              .map((a) => {
                const isMine = a.myRole !== null;
                const isFull = a.memberCount >= a.maxMembers;
                const canJoin = Boolean(currentUser && !myAlliance && !a.isBanned && !isFull);
                const hqText =
                  a.hqPlaced && a.hqX !== null && a.hqY !== null
                    ? i18n.t('alliances.hq_coords', { x: a.hqX, y: a.hqY })
                    : i18n.t('alliances.hq_not_set');

                return `
                  <article class="component-media-card" data-ref="alliance-card-${escapeHtml(a.uuid)}" data-action="view-alliance" data-uuid="${escapeHtml(a.uuid)}">
                    <div class="component-media-card__banner">
                      ${
                        a.bannerUrl
                          ? `<img class="component-media-card__banner-img" src="${escapeHtml(a.bannerUrl)}" alt="${escapeHtml(a.name)}" />`
                          : ''
                      }
                    </div>
                    <div class="component-media-card__body">
                      <div class="component-media-card__avatar-wrap">
                        <div class="component-media-card__avatar">
                          ${renderAllianceAvatarHtml(a, 'component-media-card__avatar-img')}
                        </div>
                        <div class="component-list-row__actions">
                          ${isMine ? `<span class="component-badge component-badge--sm component-badge--info">${escapeHtml(i18n.t('alliances.your_alliance_badge'))}</span>` : ''}
                          ${a.isBanned ? `<span class="component-badge component-badge--sm component-badge--danger">${escapeHtml(i18n.t('alliances.banned_badge'))}</span>` : ''}
                          ${isFull ? `<span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('alliances.full_badge'))}</span>` : ''}
                          ${
                            canJoin
                              ? `<button type="button" class="component-button component-button--h34 component-button--black" data-action="row-join" data-uuid="${escapeHtml(a.uuid)}">
                                   ${escapeHtml(i18n.t('alliances.join_btn'))}
                                 </button>`
                              : ''
                          }
                        </div>
                      </div>
                      <div class="component-media-card__title">
                        <span>${escapeHtml(a.name)}</span>
                      </div>
                      <div class="component-media-card__stats">
                        <span class="component-media-card__stat">
                          <span class="component-icon">groups</span>
                          <span>${escapeHtml(i18n.t('alliances.members_ratio', { count: a.memberCount.toLocaleString(), max: a.maxMembers.toLocaleString() }))}</span>
                        </span>
                        <span class="component-media-card__stat">
                          <span class="component-icon">brush</span>
                          <span>${escapeHtml(i18n.t('alliances.pixels_count', { count: a.totalPixelsPlaced.toLocaleString() }))}</span>
                        </span>
                      </div>
                      <div class="component-media-card__location">
                        <span class="component-icon">center_focus_strong</span>
                        <span>${escapeHtml(hqText)}</span>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>`;

    const topHtml = `
      <div class="component-search">
        <div class="component-search__icon"><span class="component-icon">search</span></div>
        <div class="component-search__input-box">
          <input
            type="text"
            class="component-search__input"
            data-ref="alliances-search-input"
            value="${escapeHtml(listSearch)}"
            placeholder="${escapeHtml(i18n.t('alliances.search_placeholder'))}"
          />
        </div>
      </div>
      <div class="component-dropdown component-explorer__filter" data-ref="alliances-filter-dropdown">
        <button
          type="button"
          class="component-dropdown__trigger"
          data-ref="alliances-filter-trigger"
          title="${escapeHtml(`${i18n.t('alliances.filter_btn')}: ${getSortLabel(listSort)}`)}"
          aria-label="${escapeHtml(`${i18n.t('alliances.filter_btn')}: ${getSortLabel(listSort)}`)}"
        >
          <span class="component-icon component-dropdown__trigger-icon">tune</span>
        </button>
        <div class="component-menu-backdrop" data-ref="alliances-filter-backdrop"></div>
        <div class="component-menu component-menu--dropdown" data-ref="alliances-filter-menu">
          <button type="button" class="component-menu__item ${listSort === 'pixels' ? 'is-active' : ''}" data-value="pixels">
            <span class="component-menu__item-text">${escapeHtml(i18n.t('alliances.sort_pixels'))}</span>
          </button>
          <button type="button" class="component-menu__item ${listSort === 'members' ? 'is-active' : ''}" data-value="members">
            <span class="component-menu__item-text">${escapeHtml(i18n.t('alliances.sort_members'))}</span>
          </button>
          <button type="button" class="component-menu__item ${listSort === 'newest' ? 'is-active' : ''}" data-value="newest">
            <span class="component-menu__item-text">${escapeHtml(i18n.t('alliances.sort_newest'))}</span>
          </button>
        </div>
      </div>
      ${
        myAlliance
          ? `<button
               type="button"
               class="component-button component-button--h34 component-button--icon-only component-button--secondary"
               data-ref="btn-my-alliance"
               data-tooltip="${escapeHtml(i18n.t('alliances.my_alliance_btn'))}"
               data-tooltip-placement="bottom"
               aria-label="${escapeHtml(i18n.t('alliances.my_alliance_btn'))}"
             >
               <span class="component-icon">groups</span>
             </button>`
          : ''
      }
    `;

    const bottomHtml = `
      ${
        !currentUser
          ? `<div class="component-banner component-banner--neutral" data-ref="alliances-auth-banner">${escapeHtml(i18n.t('alliances.login_required'))}</div>`
          : ''
      }
      ${cardsHtml}
      ${
        listTotalPages > 1
          ? `<div class="component-pagination">
               <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-list-prev" ${listPage <= 1 ? 'disabled' : ''}>${escapeHtml(i18n.t('alliances.prev_page'))}</button>
               <span class="component-pagination__info">${escapeHtml(i18n.t('alliances.page_info', { page: listPage, total: listTotalPages }))}</span>
               <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-list-next" ${listPage >= listTotalPages ? 'disabled' : ''}>${escapeHtml(i18n.t('alliances.next_page'))}</button>
             </div>`
          : ''
      }
    `;

    renderExplorerShell(topHtml, bottomHtml);
    renderIcons(root);

    const searchInput = root.querySelector<HTMLInputElement>('[data-ref="alliances-search-input"]');
    if (searchInput && document.activeElement !== searchInput && listSearch.length > 0) {
      searchInput.focus();
      searchInput.setSelectionRange(listSearch.length, listSearch.length);
    }
    searchInput?.addEventListener('input', () => {
      listSearch = searchInput.value;
      listPage = 1;
      if (listDebounceTimer) window.clearTimeout(listDebounceTimer);
      listDebounceTimer = window.setTimeout(() => {
        void loadList();
      }, 260);
    });

    const filterWrapper = root.querySelector<HTMLElement>('[data-ref="alliances-filter-dropdown"]');
    activeFilterDropdown = setupDropdown(filterWrapper, {
      onSelect(value) {
        listSort = (value as AllianceSort) || 'pixels';
        listPage = 1;
        void loadList();
      },
    });

    root.querySelector<HTMLElement>('[data-ref="btn-my-alliance"]')?.addEventListener('click', () => {
      if (myAlliance) {
        void openDetail(myAlliance.uuid);
      }
    });

    root.querySelector<HTMLElement>('[data-ref="btn-list-prev"]')?.addEventListener('click', () => {
      if (listPage > 1) {
        listPage -= 1;
        void loadList();
      }
    });

    root.querySelector<HTMLElement>('[data-ref="btn-list-next"]')?.addEventListener('click', () => {
      if (listPage < listTotalPages) {
        listPage += 1;
        void loadList();
      }
    });

    root.querySelectorAll<HTMLElement>('[data-action="row-join"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const uuid = btn.getAttribute('data-uuid') || '';
        btn.setAttribute('disabled', 'true');
        try {
          const res = await joinAlliance(uuid);
          if (!res.ok || !res.alliance) {
            toast.error(res.error || i18n.t('common.error'));
            btn.removeAttribute('disabled');
            return;
          }
          toast.success(i18n.t('alliances.joined_success'));
          await notifyParent();
          await openDetail(uuid);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
          btn.removeAttribute('disabled');
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-action="view-alliance"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const uuid = el.getAttribute('data-uuid') || '';
        if (uuid) {
          void openDetail(uuid);
        }
      });
    });
  };

  const renderDetailMode = (): void => {
    if (!selectedAlliance) {
      renderExplorerShell(
        `<button
           type="button"
           class="component-button component-button--h34 component-button--icon-only component-button--secondary"
           data-ref="btn-back-list"
           data-tooltip="${escapeHtml(i18n.t('alliances.back_to_list'))}"
           data-tooltip-placement="bottom"
           aria-label="${escapeHtml(i18n.t('alliances.back_to_list'))}"
         >
           <span class="component-icon">arrow_back</span>
         </button>`,
        `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('common.loading'))}</div></div>`
      );
      renderIcons(root);
      root.querySelector<HTMLElement>('[data-ref="btn-back-list"]')?.addEventListener('click', () => {
        mode = 'list';
        selectedAlliance = null;
        void loadList();
      });
      return;
    }

    const d = selectedAlliance;
    const isMember = d.myRole !== null;
    const isLeader = d.myRole === 'leader';
    const isStaff = d.myRole === 'leader' || d.myRole === 'admin' || d.myRole === 'moderator';
    const isAdminOrLeader = d.myRole === 'leader' || d.myRole === 'admin';
    const myRank = d.myRole ? ROLE_RANK[d.myRole] : 0;
    const isFull = d.memberCount >= d.maxMembers;
    const canJoin = Boolean(currentUser && !myAlliance && !d.isBanned && !isFull);

    const hqDisplay =
      d.hqPlaced && d.hqX !== null && d.hqY !== null
        ? i18n.t('alliances.hq_coords', { x: d.hqX, y: d.hqY })
        : i18n.t('alliances.hq_not_set');

    let tabBodyHtml = '';

    if (detailTab === 'overview') {
      tabBodyHtml = `
        <div class="component-stats-grid">
          <div class="component-stat-card">
            <span class="component-stat-card__label">${escapeHtml(i18n.t('alliances.stat_pixels'))}</span>
            <span class="component-stat-card__value" data-ref="stat-alliance-pixels">${escapeHtml(d.totalPixelsPlaced.toLocaleString())}</span>
          </div>
          <div class="component-stat-card">
            <span class="component-stat-card__label">${escapeHtml(i18n.t('alliances.stat_members'))}</span>
            <span class="component-stat-card__value" data-ref="stat-alliance-members">${escapeHtml(i18n.t('alliances.members_ratio', { count: d.memberCount.toLocaleString(), max: d.maxMembers.toLocaleString() }))}</span>
          </div>
          <div class="component-stat-card">
            <span class="component-stat-card__label">${escapeHtml(i18n.t('alliances.stat_hq'))}</span>
            <span class="component-stat-card__value" data-ref="stat-alliance-hq">${escapeHtml(hqDisplay)}</span>
          </div>
        </div>
        ${
          currentUser && myAlliance && myAlliance.uuid !== d.uuid
            ? `<div class="component-banner component-banner--neutral">${escapeHtml(i18n.t('alliances.already_member_notice'))}</div>`
            : ''
        }
      `;
    } else if (detailTab === 'members') {
      const membersHtml = membersLoading
        ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('common.loading'))}</div></div>`
        : membersItems.length === 0
          ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('alliances.empty_members'))}</div></div>`
          : membersItems
              .map((m) => {
                const targetRank = ROLE_RANK[m.role];
                const isSelf = currentUser?.id === m.userId;
                const canKick = !isSelf && myRank >= ROLE_RANK.moderator && m.role !== 'leader' && myRank > targetRank;
                const canChangeRole =
                  !isSelf &&
                  m.role !== 'leader' &&
                  ((isLeader && myRank > targetRank) || (d.myRole === 'admin' && targetRank < ROLE_RANK.admin));
                const canTransfer = isLeader && !isSelf;

                return `
                  <div class="component-list-row" data-member-id="${m.userId}">
                    <div class="component-list-row__main">
                      <div class="component-list-row__title">
                        <span>${escapeHtml(m.username)}</span>
                        <span class="component-badge component-badge--sm ${getRoleBadgeClass(m.role)}">${escapeHtml(getRoleLabel(m.role))}</span>
                      </div>
                      <div class="component-list-row__meta">
                        <span>${escapeHtml(i18n.t('alliances.pixels_count', { count: m.pixelsPlacedCount.toLocaleString() }))}</span>
                      </div>
                    </div>
                    <div class="component-list-row__actions">
                      ${
                        canChangeRole
                          ? `<select class="component-select component-select--sm" data-action="change-role" data-user-id="${m.userId}">
                               ${isLeader ? `<option value="admin" ${m.role === 'admin' ? 'selected' : ''}>${escapeHtml(i18n.t('alliances.role_admin'))}</option>` : ''}
                               <option value="moderator" ${m.role === 'moderator' ? 'selected' : ''}>${escapeHtml(i18n.t('alliances.role_moderator'))}</option>
                               <option value="member" ${m.role === 'member' ? 'selected' : ''}>${escapeHtml(i18n.t('alliances.role_member'))}</option>
                             </select>`
                          : ''
                      }
                      ${
                        canTransfer
                          ? `<button type="button" class="component-button component-button--h34 component-button--secondary" data-action="transfer-leader" data-user-id="${m.userId}" data-username="${escapeHtml(m.username)}" title="${escapeHtml(i18n.t('alliances.transfer_btn'))}">
                               <span class="component-icon">swap_horiz</span>
                             </button>`
                          : ''
                      }
                      ${
                        canKick
                          ? `<button type="button" class="component-button component-button--h34 component-button--danger" data-action="kick-member" data-user-id="${m.userId}" data-username="${escapeHtml(m.username)}">
                               ${escapeHtml(i18n.t('alliances.kick_btn'))}
                             </button>`
                          : ''
                      }
                    </div>
                  </div>
                `;
              })
              .join('');

      tabBodyHtml = `
        <div class="component-toolbar-row">
          <div class="component-search">
            <div class="component-search__icon"><span class="component-icon">search</span></div>
            <div class="component-search__input-box">
              <input
                type="text"
                class="component-search__input"
                data-ref="members-search-input"
                value="${escapeHtml(membersSearch)}"
                placeholder="${escapeHtml(i18n.t('alliances.search_members_placeholder'))}"
              />
            </div>
          </div>
        </div>
        <div class="component-list" data-ref="members-list">${membersHtml}</div>
        ${
          membersTotalPages > 1
            ? `<div class="component-pagination">
                 <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-members-prev" ${membersPage <= 1 ? 'disabled' : ''}>${escapeHtml(i18n.t('alliances.prev_page'))}</button>
                 <span class="component-pagination__info">${escapeHtml(i18n.t('alliances.page_info', { page: membersPage, total: membersTotalPages }))}</span>
                 <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-members-next" ${membersPage >= membersTotalPages ? 'disabled' : ''}>${escapeHtml(i18n.t('alliances.next_page'))}</button>
               </div>`
            : ''
        }
      `;
    } else if (detailTab === 'overlays') {
      if (!isMember) {
        tabBodyHtml = `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('overlays.members_only_notice'))}</div></div>`;
      } else {
        const isPro = currentUser?.subscription_tier === 'pro';
        const roomsHtml = overlaysLoading
          ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('common.loading'))}</div></div>`
          : overlayRooms.length === 0
            ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('overlays.empty_rooms'))}</div></div>`
            : overlayRooms
                .map((r) => {
                  const isJoined = currentActiveOverlay?.roomId === r.roomId;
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
                          callbacks.onShareOverlay
                            ? `<button
                                 type="button"
                                 class="component-button component-button--h34 component-button--icon-only component-button--secondary"
                                 data-action="share-overlay"
                                 data-room-id="${escapeHtml(r.roomId)}"
                                 data-tooltip="${escapeHtml(i18n.t('chat.share_overlay_btn'))}"
                                 data-tooltip-placement="bottom"
                                 aria-label="${escapeHtml(i18n.t('chat.share_overlay_btn'))}"
                               >
                                 <span class="component-icon">share</span>
                               </button>`
                            : ''
                        }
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

        tabBodyHtml = `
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
          <div class="component-list" data-ref="overlays-list">${roomsHtml}</div>
        `;
      }
    } else if (detailTab === 'bans') {
      const bansHtml = bansLoading
        ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('common.loading'))}</div></div>`
        : bansItems.length === 0
          ? `<div class="component-empty-state"><div class="component-empty-state-desc">${escapeHtml(i18n.t('alliances.empty_bans'))}</div></div>`
          : bansItems
              .map((b) => `
                <div class="component-list-row" data-ban-user-id="${b.userId}">
                  <div class="component-list-row__main">
                    <div class="component-list-row__title">${escapeHtml(b.username)}</div>
                    <div class="component-list-row__meta">
                      <span>${escapeHtml(i18n.t('alliances.banned_by', { username: b.bannedByUsername }))}</span>
                    </div>
                  </div>
                  <div class="component-list-row__actions">
                    ${
                      isAdminOrLeader
                        ? `<button type="button" class="component-button component-button--h34 component-button--secondary" data-action="unban-member" data-user-id="${b.userId}">
                             ${escapeHtml(i18n.t('alliances.unban_btn'))}
                           </button>`
                        : ''
                    }
                  </div>
                </div>
              `)
              .join('');

      tabBodyHtml = `<div class="component-list" data-ref="bans-list">${bansHtml}</div>`;
    }

    const topHtml = `
      <button
        type="button"
        class="component-button component-button--h34 component-button--icon-only component-button--secondary"
        data-ref="btn-back-list"
        data-tooltip="${escapeHtml(i18n.t('alliances.back_to_list'))}"
        data-tooltip-placement="bottom"
        aria-label="${escapeHtml(i18n.t('alliances.back_to_list'))}"
      >
        <span class="component-icon">arrow_back</span>
      </button>
      <div class="component-title-badge" data-ref="alliance-detail-title-badge">
        <span class="component-title-badge__text" data-ref="alliance-detail-title">${escapeHtml(d.name)}</span>
      </div>
      ${d.isBanned ? `<span class="component-badge component-badge--sm component-badge--danger">${escapeHtml(i18n.t('alliances.banned_badge'))}</span>` : ''}
      <div class="component-explorer__top-spacer"></div>
      <div class="component-list-row__actions">
        ${
          callbacks.onShareAlliance
            ? `<button
                 type="button"
                 class="component-button component-button--h34 component-button--icon-only component-button--secondary"
                 data-ref="btn-detail-share-alliance"
                 data-tooltip="${escapeHtml(i18n.t('chat.share_alliance_btn'))}"
                 data-tooltip-placement="bottom"
                 aria-label="${escapeHtml(i18n.t('chat.share_alliance_btn'))}"
               >
                 <span class="component-icon">share</span>
               </button>`
            : ''
        }
        ${
          canJoin
            ? `<button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-join-alliance">${escapeHtml(i18n.t('alliances.join_btn'))}</button>`
            : ''
        }
        ${
          isMember && !isLeader
            ? `<button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-leave-alliance">${escapeHtml(i18n.t('alliances.leave_btn'))}</button>`
            : ''
        }
        ${
          isLeader
            ? `<button
                 type="button"
                 class="component-button component-button--h34 component-button--icon-only component-button--secondary"
                 data-ref="btn-detail-rename-alliance"
                 data-tooltip="${escapeHtml(i18n.t('alliances.rename_btn', { cost: 150 }))}"
                 data-tooltip-placement="bottom"
                 aria-label="${escapeHtml(i18n.t('alliances.rename_btn', { cost: 150 }))}"
               >
                 <span class="component-icon">edit</span>
               </button>`
            : ''
        }
        ${
          isLeader && !d.hqPlaced
            ? `<button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-detail-define-hq">
                 <span class="component-icon">crop_square</span>
                 <span>${escapeHtml(i18n.t('alliances.define_hq_btn'))}</span>
               </button>`
            : ''
        }
        ${
          isLeader
            ? `<button type="button" class="component-button component-button--h34 component-button--danger" data-ref="btn-disband-alliance">${escapeHtml(i18n.t('alliances.disband_btn'))}</button>`
            : ''
        }
      </div>
    `;

    const bottomHtml = `
      <div class="component-profile-hero" data-ref="alliance-profile-hero">
        <div class="component-profile-hero__banner">
          ${
            d.bannerUrl
              ? `<img class="component-profile-hero__banner-img" data-ref="alliance-hero-banner-img" src="${escapeHtml(d.bannerUrl)}" alt="${escapeHtml(d.name)}" />`
              : ''
          }
          ${
            isAdminOrLeader
              ? `<button type="button" class="component-button component-button--h34 component-button--secondary component-profile-hero__banner-action" data-ref="btn-upload-alliance-banner">
                   <span class="component-icon">photo_camera</span>
                   <span>${escapeHtml(i18n.t('alliances.change_banner_btn'))}</span>
                 </button>
                 <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" style="display: none;" data-ref="alliance-banner-input" />`
              : ''
          }
        </div>
        <div class="component-profile-hero__bar">
          <div class="component-profile-hero__identity">
            <div class="component-profile-hero__avatar">
              ${renderAllianceAvatarHtml(d, 'component-profile-hero__avatar-img')}
              ${
                isAdminOrLeader
                  ? `<button type="button" class="component-profile-hero__avatar-btn" data-ref="btn-upload-alliance-avatar" title="${escapeHtml(i18n.t('alliances.change_avatar_btn'))}" aria-label="${escapeHtml(i18n.t('alliances.change_avatar_btn'))}">
                       <span class="component-icon">photo_camera</span>
                     </button>
                     <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" style="display: none;" data-ref="alliance-avatar-input" />`
                  : ''
              }
            </div>
            <div class="component-profile-hero__text">
              <div class="component-list-row__title">${escapeHtml(d.name)}</div>
              <div class="component-list-row__meta">
                <span>${escapeHtml(i18n.t('alliances.leader_label', { username: d.leaderUsername }))}</span>
                <span>${escapeHtml(i18n.t('alliances.members_ratio', { count: d.memberCount.toLocaleString(), max: d.maxMembers.toLocaleString() }))}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="component-tabs">
        <button type="button" class="component-tab ${detailTab === 'overview' ? 'is-active' : ''}" data-action="switch-tab" data-tab="overview">${escapeHtml(i18n.t('alliances.tab_overview'))}</button>
        <button type="button" class="component-tab ${detailTab === 'members' ? 'is-active' : ''}" data-action="switch-tab" data-tab="members">${escapeHtml(i18n.t('alliances.tab_members'))} (${d.memberCount.toLocaleString()})</button>
        <button type="button" class="component-tab ${detailTab === 'overlays' ? 'is-active' : ''}" data-action="switch-tab" data-tab="overlays">${escapeHtml(i18n.t('overlays.title'))}</button>
        ${
          isStaff
            ? `<button type="button" class="component-tab ${detailTab === 'bans' ? 'is-active' : ''}" data-action="switch-tab" data-tab="bans">${escapeHtml(i18n.t('alliances.tab_bans'))}</button>`
            : ''
        }
      </div>

      <div class="component-stack" data-ref="alliance-detail-body">${tabBodyHtml}</div>
    `;

    renderExplorerShell(topHtml, bottomHtml);
    renderIcons(root);

    const bindMediaUpload = (
      kind: 'avatar' | 'banner',
      btnSelector: string,
      inputSelector: string,
      successKey: string
    ): void => {
      const triggerBtn = root.querySelector<HTMLButtonElement>(btnSelector);
      const fileInput = root.querySelector<HTMLInputElement>(inputSelector);
      if (!triggerBtn || !fileInput) return;

      triggerBtn.addEventListener('click', () => {
        fileInput.click();
      });

      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file) return;
        triggerBtn.disabled = true;
        try {
          const res =
            kind === 'avatar'
              ? await uploadAllianceAvatar(d.uuid, file)
              : await uploadAllianceBanner(d.uuid, file);
          if (!res.ok || !res.alliance) {
            toast.error(res.error || i18n.t('common.error'));
            return;
          }
          selectedAlliance = res.alliance;
          if (myAlliance && myAlliance.uuid === res.alliance.uuid) {
            myAlliance = res.alliance;
          }
          toast.success(i18n.t(successKey));
          await notifyParent();
          renderContent();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
        } finally {
          triggerBtn.disabled = false;
        }
      });
    };

    if (isAdminOrLeader) {
      bindMediaUpload(
        'avatar',
        '[data-ref="btn-upload-alliance-avatar"]',
        '[data-ref="alliance-avatar-input"]',
        'alliances.avatar_updated_success'
      );
      bindMediaUpload(
        'banner',
        '[data-ref="btn-upload-alliance-banner"]',
        '[data-ref="alliance-banner-input"]',
        'alliances.banner_updated_success'
      );
    }

    root.querySelector<HTMLElement>('[data-ref="btn-back-list"]')?.addEventListener('click', () => {
      detachOverlayWs();
      mode = 'list';
      selectedAlliance = null;
      void loadList();
    });

    root.querySelectorAll<HTMLElement>('[data-action="switch-tab"]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const nextTab = tabBtn.getAttribute('data-tab') as 'overview' | 'members' | 'overlays' | 'bans';
        if (nextTab !== 'overlays') {
          detachOverlayWs();
        }
        detailTab = nextTab;
        if (nextTab === 'members') {
          membersPage = 1;
          void loadMembers(d.uuid);
        } else if (nextTab === 'overlays') {
          loadOverlays();
        } else if (nextTab === 'bans') {
          void loadBans(d.uuid);
        } else {
          renderContent();
        }
      });
    });

    root.querySelector<HTMLElement>('[data-ref="btn-overlays-upgrade-pro"]')?.addEventListener('click', () => {
      modal.close();
      callbacks.navigate?.('/pricing');
    });

    root.querySelector<HTMLElement>('[data-ref="btn-create-overlay"]')?.addEventListener('click', () => {
      const isPro = currentUser?.subscription_tier === 'pro';
      if (!isPro) {
        toast.info(i18n.t('overlays.pro_required_notice'));
        modal.close();
        callbacks.navigate?.('/pricing');
        return;
      }
      if (!callbacks.wsClient) {
        toast.error(i18n.t('canvas.ws_disconnected'));
        return;
      }
      const center = callbacks.getViewportCenter ? callbacks.getViewportCenter() : { x: 0, y: 0 };
      openCreateOverlayModal({
        defaultCenterX: center.x,
        defaultCenterY: center.y,
        onCreated: () => {
          modal.close();
        },
        wsClient: callbacks.wsClient,
      });
    });

    root.querySelectorAll<HTMLElement>('[data-action="share-overlay"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const roomId = btn.getAttribute('data-room-id') || '';
        const room = overlayRooms.find((item) => item.roomId === roomId);
        if (!room || !callbacks.onShareOverlay) return;
        modal.close();
        callbacks.onShareOverlay(room);
      });
    });

    root.querySelector<HTMLElement>('[data-ref="btn-detail-share-alliance"]')?.addEventListener('click', () => {
      if (!callbacks.onShareAlliance) return;
      modal.close();
      callbacks.onShareAlliance({ name: d.name, uuid: d.uuid });
    });

    root.querySelectorAll<HTMLElement>('[data-action="join-overlay"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const roomId = btn.getAttribute('data-room-id') || '';
        if (!roomId || !callbacks.wsClient) return;
        const sent = callbacks.wsClient.joinOverlayRoom(roomId);
        if (!sent) {
          toast.error(i18n.t('canvas.ws_disconnected'));
          return;
        }
        modal.close();
      });
    });

    root.querySelector<HTMLElement>('[data-ref="btn-detail-rename-alliance"]')?.addEventListener('click', () => {
      openRenameAllianceModal(d, {
        async onRenamed(updated) {
          selectedAlliance = updated;
          myAlliance = updated;
          await notifyParent();
          renderContent();
        },
      });
    });

    root.querySelector<HTMLElement>('[data-ref="btn-detail-define-hq"]')?.addEventListener('click', () => {
      modal.close();
      callbacks.onStartSetHq?.(d);
    });

    root.querySelector<HTMLElement>('[data-ref="btn-join-alliance"]')?.addEventListener('click', async () => {
      try {
        const res = await joinAlliance(d.uuid);
        if (!res.ok) {
          toast.error(res.error || i18n.t('common.error'));
          return;
        }
        toast.success(i18n.t('alliances.joined_success'));
        await notifyParent();
        await openDetail(d.uuid);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
      }
    });

    root.querySelector<HTMLElement>('[data-ref="btn-leave-alliance"]')?.addEventListener('click', () => {
      openConfirmModal({
        confirmText: i18n.t('alliances.leave_btn'),
        description: i18n.t('alliances.leave_confirm_desc', { name: d.name }),
        isDanger: true,
        title: i18n.t('alliances.leave_confirm_title'),
        async onConfirm() {
          try {
            const res = await leaveAlliance(d.uuid);
            if (!res.ok) {
              toast.error(res.error || i18n.t('common.error'));
              return;
            }
            toast.success(i18n.t('alliances.left_success'));
            await notifyParent();
            await openDetail(d.uuid);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
          }
        },
      });
    });

    root.querySelector<HTMLElement>('[data-ref="btn-disband-alliance"]')?.addEventListener('click', () => {
      openConfirmModal({
        confirmText: i18n.t('alliances.disband_btn'),
        description: i18n.t('alliances.disband_confirm_desc', { name: d.name }),
        isDanger: true,
        title: i18n.t('alliances.disband_confirm_title'),
        async onConfirm() {
          try {
            const res = await disbandAlliance(d.uuid);
            if (!res.ok) {
              toast.error(res.error || i18n.t('common.error'));
              return;
            }
            toast.success(i18n.t('alliances.disbanded_success'));
            await notifyParent();
            mode = 'list';
            selectedAlliance = null;
            await loadList();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
          }
        },
      });
    });

    const mSearchInput = root.querySelector<HTMLInputElement>('[data-ref="members-search-input"]');
    if (mSearchInput && document.activeElement !== mSearchInput && membersSearch.length > 0 && detailTab === 'members') {
      mSearchInput.focus();
      mSearchInput.setSelectionRange(membersSearch.length, membersSearch.length);
    }
    mSearchInput?.addEventListener('input', () => {
      membersSearch = mSearchInput.value;
      membersPage = 1;
      if (membersDebounceTimer) window.clearTimeout(membersDebounceTimer);
      membersDebounceTimer = window.setTimeout(() => {
        void loadMembers(d.uuid);
      }, 260);
    });

    root.querySelector<HTMLElement>('[data-ref="btn-members-prev"]')?.addEventListener('click', () => {
      if (membersPage > 1) {
        membersPage -= 1;
        void loadMembers(d.uuid);
      }
    });

    root.querySelector<HTMLElement>('[data-ref="btn-members-next"]')?.addEventListener('click', () => {
      if (membersPage < membersTotalPages) {
        membersPage += 1;
        void loadMembers(d.uuid);
      }
    });

    root.querySelectorAll<HTMLSelectElement>('[data-action="change-role"]').forEach((select) => {
      select.addEventListener('change', async () => {
        const userId = Number(select.getAttribute('data-user-id'));
        const nextRole = select.value as 'admin' | 'moderator' | 'member';
        try {
          const res = await updateAllianceMemberRole(d.uuid, userId, nextRole);
          if (!res.ok) {
            toast.error(res.error || i18n.t('common.error'));
            await loadMembers(d.uuid);
            return;
          }
          toast.success(i18n.t('alliances.role_updated_success'));
          await loadMembers(d.uuid);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
          await loadMembers(d.uuid);
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-action="transfer-leader"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const userId = Number(btn.getAttribute('data-user-id'));
        const username = btn.getAttribute('data-username') || '';
        openConfirmModal({
          confirmText: i18n.t('alliances.transfer_btn'),
          description: i18n.t('alliances.transfer_confirm_desc', { username }),
          title: i18n.t('alliances.transfer_confirm_title'),
          async onConfirm() {
            try {
              const res = await transferAllianceLeadership(d.uuid, userId);
              if (!res.ok) {
                toast.error(res.error || i18n.t('common.error'));
                return;
              }
              toast.success(i18n.t('alliances.transferred_success'));
              await notifyParent();
              await openDetail(d.uuid);
            } catch (err) {
              toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
            }
          },
        });
      });
    });

    root.querySelectorAll<HTMLElement>('[data-action="kick-member"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const userId = Number(btn.getAttribute('data-user-id'));
        const username = btn.getAttribute('data-username') || '';
        openConfirmModal({
          confirmText: i18n.t('alliances.kick_btn'),
          description: i18n.t('alliances.kick_confirm_desc', { username }),
          isDanger: true,
          title: i18n.t('alliances.kick_confirm_title'),
          async onConfirm() {
            try {
              const res = await kickAllianceMember(d.uuid, userId);
              if (!res.ok) {
                toast.error(res.error || i18n.t('common.error'));
                return;
              }
              toast.success(i18n.t('alliances.kicked_success'));
              const detailRes = await getAllianceDetail(d.uuid);
              if (detailRes.ok && detailRes.alliance) {
                selectedAlliance = detailRes.alliance;
              }
              await notifyParent();
              await loadMembers(d.uuid);
            } catch (err) {
              toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
            }
          },
        });
      });
    });

    root.querySelectorAll<HTMLElement>('[data-action="unban-member"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const userId = Number(btn.getAttribute('data-user-id'));
        try {
          const res = await unbanAllianceMember(d.uuid, userId);
          if (!res.ok) {
            toast.error(res.error || i18n.t('common.error'));
            return;
          }
          toast.success(i18n.t('alliances.unbanned_success'));
          await loadBans(d.uuid);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : i18n.t('common.error'));
        }
      });
    });
  };

  const renderContent = (): void => {
    if (mode === 'detail') {
      renderDetailMode();
    } else {
      renderListMode();
    }
  };

  if (initialAllianceUuid) {
    void openDetail(initialAllianceUuid);
  } else {
    void loadList();
  }
}

export {
  openAlliancesModal,
  openCreateAllianceModal,
};

export type {
  AlliancesModalCallbacks,
};
