interface WsPaletteColor {
  colorIndex: number;
  hexColor: string;
  isEnabled: boolean;
  name: string | null;
  packId?: string | null;
  sortOrder: number;
}

interface WsCanvasMeta {
  id: number;
  isReadOnly: boolean;
  name: string;
  palette: WsPaletteColor[];
  pixelBatchLimit: number;
  pixelRechargeSeconds: number;
  slug: string;
  startsAt: string | null;
  status: string;
  uuid: string;
}

interface WsQuotaInfo {
  available: number;
  blockedUntil: string | null;
  isBlocked: boolean;
  maxBatch: number;
  nextRechargeSeconds: number;
  rechargeSeconds: number;
}

interface WsAuthUser {
  id: number;
  username: string;
}

interface WsChunkPayload {
  canvasId: number;
  customData?: string;
  cx: number;
  cy: number;
  data: string;
  height: number;
  revision: number;
  width: number;
  x0: number;
  y0: number;
}

interface WsPlacedPixel {
  colorIndex: number;
  hexColor: string;
  x: number;
  y: number;
}

type WsChatChannel = 'alliance' | 'global';

type WsChatAttachmentRequest =
  | { allianceUuid?: string; kind: 'alliance' }
  | { kind: 'coords'; label?: string; x: number; y: number }
  | { kind: 'overlay'; roomId: string };

interface WsChatAttachmentAlliance {
  allianceUuid: string;
  avatarUrl: string | null;
  hqPlaced: boolean;
  hqX: number | null;
  hqY: number | null;
  kind: 'alliance';
  memberCount: number;
  name: string;
  totalPixelsPlaced: number;
}

interface WsChatAttachmentOverlay {
  height: number;
  hostUsername: string;
  imageUrl: string | null;
  kind: 'overlay';
  memberCount: number;
  roomId: string;
  title: string;
  width: number;
  x: number;
  y: number;
}

interface WsChatAttachmentCoords {
  kind: 'coords';
  label: string | null;
  x: number;
  y: number;
}

type WsChatAttachment =
  | WsChatAttachmentAlliance
  | WsChatAttachmentCoords
  | WsChatAttachmentOverlay;

interface WsChatMessage {
  allianceRole: string | null;
  allianceUuid: string | null;
  attachment?: WsChatAttachment | null;
  channel: WsChatChannel;
  content: string;
  createdAt: string;
  id: string;
  userId: number;
  username: string;
}

interface WsOverlayRoom {
  allianceUuid: string;
  canvasId: number;
  createdAt: string;
  height: number;
  hostConnected: boolean;
  hostUserId: number;
  hostUsername: string;
  imageS3Key: string | null;
  imageUrl: string | null;
  locked: boolean;
  maxMembers: number;
  memberCount: number;
  naturalHeight: number;
  naturalWidth: number;
  opacity: number;
  pixelated: boolean;
  roomId: string;
  title: string;
  updatedAt: string;
  width: number;
  x: number;
  y: number;
}

interface WsCreateOverlayRoomPayload {
  height?: number;
  imageS3Key?: string;
  imageUrl?: string;
  maxMembers?: number;
  naturalHeight?: number;
  naturalWidth?: number;
  opacity?: number;
  pixelated?: boolean;
  title: string;
  width?: number;
  x?: number;
  y?: number;
}

interface WsUpdateOverlayRoomPayload {
  height?: number;
  imageS3Key?: string;
  imageUrl?: string;
  locked?: boolean;
  maxMembers?: number;
  naturalHeight?: number;
  naturalWidth?: number;
  opacity?: number;
  pixelated?: boolean;
  roomId: string;
  title?: string;
  width?: number;
  x?: number;
  y?: number;
}

interface WsActiveShield {
  allianceId: number;
  allianceName: string;
  allianceUuid: string;
  canvasId: number;
  expiresAt: string;
  expiresAtMs?: number;
  hqHeight: number;
  hqWidth: number;
  hqX: number;
  hqY: number;
  id: number;
}

interface WsGadgetSubTarget {
  delayMs: number;
  x: number;
  y: number;
}

type WsServerMessage =
  | {
      activeShields?: WsActiveShield[];
      authenticated: boolean;
      canvas: WsCanvasMeta | null;
      chunkSize: number;
      gadgetCooldowns?: Record<string, number>;
      gadgets?: Record<string, number>;
      quota: WsQuotaInfo | null;
      revision: number;
      type: 'welcome';
      unlockedItems?: string[];
      user: WsAuthUser | null;
    }
  | ({ type: 'chunk_data' } & WsChunkPayload)
  | {
      canvasId: number;
      maxCx: number;
      maxCy: number;
      minCx: number;
      minCy: number;
      revision: number;
      truncated?: boolean;
      type: 'viewport_synced';
    }
  | {
      canvasId: number;
      pixels: WsPlacedPixel[];
      revision: number;
      type: 'pixels_placed';
      userId: number;
      username: string;
    }
  | {
      ok: boolean;
      quota: WsQuotaInfo;
      revision: number;
      type: 'placement_ack';
    }
  | {
      canvas: WsCanvasMeta | null;
      chunkSize: number;
      revision: number;
      type: 'canvas_switched' | 'canvas_updated';
    }
  | {
      canvasId: number;
      data: {
        blockedUntil?: string | null;
        isBlocked?: boolean;
      } | null;
      type: 'participant_updated';
      userId: number;
    }
  | {
      code: string;
      message: string;
      quota?: WsQuotaInfo | null;
      type: 'error';
    }
  | {
      allianceUuid: string | null;
      rooms: WsOverlayRoom[];
      type: 'overlay_rooms_list';
    }
  | {
      isHost: boolean;
      room: WsOverlayRoom;
      type: 'overlay_room_joined';
    }
  | {
      room: WsOverlayRoom;
      type: 'overlay_room_updated';
    }
  | {
      reason: string;
      roomId: string;
      type: 'overlay_room_closed';
    }
  | {
      allianceUuid: string;
      canvasId: number;
      type: 'overlay_rooms_changed';
    }
  | {
      code: string;
      message: string;
      type: 'overlay_error';
    }
  | {
      canvasId: number;
      data: string;
      height: number;
      revision: number;
      type: 'stamp_applied';
      userId: number;
      username: string;
      width: number;
      x: number;
      y: number;
    }
  | {
      type: 'pong';
    }
  | {
      allianceName: string | null;
      allianceUuid: string | null;
      channel: WsChatChannel;
      messages: WsChatMessage[];
      myRole: string | null;
      type: 'chat_history';
    }
  | {
      message: WsChatMessage;
      type: 'chat_message';
    }
  | {
      allianceUuid: string | null;
      channel: WsChatChannel;
      messageId: string;
      type: 'chat_message_deleted';
    }
  | {
      code: string;
      message: string;
      type: 'chat_error';
    }
  | {
      canvasId: number;
      fuseMs: number;
      gadgetId: string;
      launchId: string;
      orientation?: string;
      subTargets?: WsGadgetSubTarget[];
      type: 'gadget_launched';
      userId: number;
      username: string;
      x: number;
      y: number;
    }
  | {
      blockedCount: number;
      blockedShieldUuids: string[];
      canvasId: number;
      erased: Array<[number, number]>;
      gadgetId: string;
      isFinal: boolean;
      launchId: string;
      orientation?: string;
      revision: number;
      type: 'gadget_impact';
      x: number;
      y: number;
    }
  | {
      cooldownSeconds: number;
      fuseMs: number;
      gadgetId: string;
      launchId: string;
      ok: boolean;
      remainingQuantity: number;
      subTargets?: WsGadgetSubTarget[];
      type: 'gadget_ack';
    }
  | {
      code: string;
      message: string;
      retryAfterSeconds?: number | null;
      type: 'gadget_error';
    }
  | {
      activeShields: WsActiveShield[];
      canvasId: number;
      type: 'shields_updated';
    };

type WsMessageListener = (msg: WsServerMessage) => void;
type WsStatusListener = (status: 'connected' | 'connecting' | 'disconnected') => void;

class CanvasWsClient {
  private destroyed = false;
  private messageListeners = new Set<WsMessageListener>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private socket: WebSocket | null = null;
  private statusListeners = new Set<WsStatusListener>();
  private url: string;

  constructor(url: string) {
    this.url = url;
  }

  public connect(): void {
    if (this.destroyed || !this.url) {
      return;
    }
    this.clearTimers();
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.notifyStatus('connecting');
    const ws = new WebSocket(this.url);
    this.socket = ws;

    ws.addEventListener('open', () => {
      if (this.destroyed || this.socket !== ws) {
        ws.close();
        return;
      }
      this.reconnectAttempts = 0;
      this.notifyStatus('connected');
      this.pingTimer = setInterval(() => {
        this.send({ type: 'ping' });
      }, 25000);
    });

    ws.addEventListener('message', (event: MessageEvent) => {
      if (this.destroyed || typeof event.data !== 'string') {
        return;
      }
      try {
        const parsed = JSON.parse(event.data) as WsServerMessage;
        for (const listener of this.messageListeners) {
          listener(parsed);
        }
      } catch {}
    });

    ws.addEventListener('close', () => {
      if (this.socket === ws) {
        this.socket = null;
      }
      this.clearTimers();
      this.notifyStatus('disconnected');
      if (!this.destroyed) {
        this.scheduleReconnect();
      }
    });

    ws.addEventListener('error', () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    });
  }

  public reconnectNow(): void {
    if (this.destroyed) {
      return;
    }
    this.clearTimers();
    this.reconnectAttempts = 0;
    if (this.socket) {
      const prev = this.socket;
      this.socket = null;
      prev.close();
    }
    this.connect();
  }

  public destroy(): void {
    this.destroyed = true;
    this.clearTimers();
    if (this.socket) {
      const prev = this.socket;
      this.socket = null;
      prev.close();
    }
    this.messageListeners.clear();
    this.statusListeners.clear();
  }

  public onMessage(listener: WsMessageListener): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  public onStatus(listener: WsStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public requestChunks(chunks: Array<{ cx: number; cy: number }>): void {
    if (chunks.length === 0) {
      return;
    }
    this.send({ chunks, type: 'request_chunks' });
  }

  public requestViewport(minCx: number, maxCx: number, minCy: number, maxCy: number): boolean {
    return this.send({
      maxCx,
      maxCy,
      minCx,
      minCy,
      type: 'request_viewport',
    });
  }

  public placePixels(
    canvasId: number,
    pixels: Array<{ colorIndex: number; customHex?: string; x: number; y: number }>
  ): boolean {
    if (pixels.length === 0) {
      return false;
    }
    return this.send({
      canvasId,
      pixels,
      type: 'place_pixels',
    });
  }

  public listOverlayRooms(): boolean {
    return this.send({ type: 'overlay_list_rooms' });
  }

  public createOverlayRoom(payload: WsCreateOverlayRoomPayload): boolean {
    return this.send({
      ...payload,
      type: 'overlay_create_room',
    });
  }

  public joinOverlayRoom(roomId: string): boolean {
    return this.send({
      roomId,
      type: 'overlay_join_room',
    });
  }

  public leaveOverlayRoom(roomId: string): boolean {
    return this.send({
      roomId,
      type: 'overlay_leave_room',
    });
  }

  public updateOverlayRoom(payload: WsUpdateOverlayRoomPayload): boolean {
    return this.send({
      ...payload,
      type: 'overlay_update_room',
    });
  }

  public closeOverlayRoom(roomId: string): boolean {
    return this.send({
      roomId,
      type: 'overlay_close_room',
    });
  }

  public requestChatHistory(channel: WsChatChannel): boolean {
    return this.send({
      channel,
      type: 'chat_history',
    });
  }

  public sendChatMessage(
    channel: WsChatChannel,
    content: string,
    attachment?: WsChatAttachmentRequest | null
  ): boolean {
    const payload: Record<string, unknown> = {
      channel,
      content,
      type: 'chat_send',
    };
    if (attachment) {
      payload.attachment = attachment;
    }
    return this.send(payload);
  }

  public deleteChatMessage(messageId: string): boolean {
    return this.send({
      messageId,
      type: 'chat_delete',
    });
  }

  public useGadget(
    canvasId: number,
    gadgetId: string,
    x: number,
    y: number,
    orientation?: 'horizontal' | 'vertical'
  ): boolean {
    return this.send({
      canvasId,
      gadgetId,
      orientation,
      type: 'use_gadget',
      x,
      y,
    });
  }

  private send(payload: unknown): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.socket.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private notifyStatus(status: 'connected' | 'connecting' | 'disconnected'): void {
    for (const listener of this.statusListeners) {
      listener(status);
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.destroyed) {
      return;
    }
    const delay = Math.min(15000, 1000 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private clearTimers(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

export {
  CanvasWsClient
};

export type {
  WsActiveShield,
  WsAuthUser,
  WsCanvasMeta,
  WsChatAttachment,
  WsChatAttachmentAlliance,
  WsChatAttachmentCoords,
  WsChatAttachmentOverlay,
  WsChatAttachmentRequest,
  WsChatChannel,
  WsChatMessage,
  WsChunkPayload,
  WsCreateOverlayRoomPayload,
  WsGadgetSubTarget,
  WsOverlayRoom,
  WsPaletteColor,
  WsPlacedPixel,
  WsQuotaInfo,
  WsServerMessage,
  WsUpdateOverlayRoomPayload
};
