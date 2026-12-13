interface WsPaletteColor {
  colorIndex: number;
  hexColor: string;
  isEnabled: boolean;
  name: string | null;
  sortOrder: number;
}

interface WsScheduledAction {
  actionType: 'expand' | 'reset' | string;
  id: number;
  scheduledAt: string;
  targetHeight: number | null;
  targetWidth: number | null;
}

interface WsCanvasMeta {
  backgroundColor: string;
  description: string | null;
  endsAt: string | null;
  generation: number;
  height: number;
  id: number;
  isReadOnly: boolean;
  name: string;
  palette: WsPaletteColor[];
  pixelBatchLimit: number;
  pixelRechargeSeconds: number;
  scheduledActions?: WsScheduledAction[];
  slug: string;
  startsAt: string | null;
  status: string;
  uuid: string;
  width: number;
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
  generation: number;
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

type WsServerMessage =
  | {
      authenticated: boolean;
      canvas: WsCanvasMeta | null;
      chunkSize: number;
      chunksX: number;
      chunksY: number;
      quota: WsQuotaInfo | null;
      revision: number;
      type: 'welcome';
      user: WsAuthUser | null;
    }
  | ({ type: 'chunk_data' } & WsChunkPayload)
  | {
      canvasId: number;
      generation: number;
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
      chunksX: number;
      chunksY: number;
      revision: number;
      type: 'canvas_expanded' | 'canvas_reset' | 'canvas_switched' | 'canvas_updated';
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
      type: 'pong';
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

  public placePixels(
    canvasId: number,
    generation: number,
    pixels: Array<{ colorIndex: number; x: number; y: number }>
  ): boolean {
    if (pixels.length === 0) {
      return false;
    }
    return this.send({
      canvasId,
      generation,
      pixels,
      type: 'place_pixels',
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
  WsChunkPayload,
  WsPaletteColor,
  WsPlacedPixel,
  WsQuotaInfo,
  WsScheduledAction,
  WsServerMessage
};
