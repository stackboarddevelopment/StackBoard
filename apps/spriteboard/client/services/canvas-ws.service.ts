interface WsPaletteColor {
  colorIndex: number;
  hexColor: string;
  isEnabled: boolean;
  name: string | null;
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

interface WsChatMessage {
  allianceRole: string | null;
  allianceUuid: string | null;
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

type WsServerMessage =
  | {
      authenticated: boolean;
      canvas: WsCanvasMeta | null;
      chunkSize: number;
      quota: WsQuotaInfo | null;
      revision: number;
      type: 'welcome';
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
    pixels: Array<{ colorIndex: number; x: number; y: number }>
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

  public sendChatMessage(channel: WsChatChannel, content: string): boolean {
    return this.send({
      channel,
      content,
      type: 'chat_send',
    });
  }

  public deleteChatMessage(messageId: string): boolean {
    return this.send({
      messageId,
      type: 'chat_delete',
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
  WsAuthUser,
  WsCanvasMeta,
  WsChatChannel,
  WsChatMessage,
  WsChunkPayload,
  WsCreateOverlayRoomPayload,
  WsOverlayRoom,
  WsPaletteColor,
  WsPlacedPixel,
  WsQuotaInfo,
  WsServerMessage,
  WsUpdateOverlayRoomPayload
};
