type PixelTuple = [number, number, string];

interface CanvasWsCallbacks {
  onCanvasChanged?: () => void;
  onPixelsPlaced?: (pixels: PixelTuple[]) => void;
  onResyncRequired?: () => void;
}

class CanvasWebSocketClient {
  private callbacks: CanvasWsCallbacks;
  private canvasUuid: string;
  private isDestroyed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private socket: WebSocket | null = null;
  private wsBaseUrl: string;

  constructor(wsBaseUrl: string, canvasUuid: string, callbacks: CanvasWsCallbacks) {
    this.wsBaseUrl = wsBaseUrl.replace(/\/+$/, '');
    this.canvasUuid = canvasUuid;
    this.callbacks = callbacks;
    this.connect();
  }

  private buildSocketUrl(): string {
    if (this.wsBaseUrl) {
      return `${this.wsBaseUrl}/ws/canvas/${encodeURIComponent(this.canvasUuid)}`;
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.hostname}:3003/ws/canvas/${encodeURIComponent(this.canvasUuid)}`;
  }

  private connect(): void {
    if (this.isDestroyed) return;

    try {
      const ws = new WebSocket(this.buildSocketUrl());
      this.socket = ws;

      ws.addEventListener('open', () => {
        this.reconnectAttempts = 0;
      });

      ws.addEventListener('message', (event) => {
        if (typeof event.data !== 'string') return;
        try {
          const msg = JSON.parse(event.data) as {
            pixels?: PixelTuple[];
            type?: string;
          };
          if (msg.type === 'pixels_placed' && Array.isArray(msg.pixels)) {
            this.callbacks.onPixelsPlaced?.(msg.pixels);
          } else if (msg.type === 'canvas_changed') {
            this.callbacks.onCanvasChanged?.();
          } else if (msg.type === 'resync_required') {
            this.callbacks.onResyncRequired?.();
          }
        } catch {}
      });

      ws.addEventListener('close', () => {
        if (this.socket === ws) {
          this.socket = null;
        }
        this.scheduleReconnect();
      });

      ws.addEventListener('error', () => {
        ws.close();
      });
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.isDestroyed || this.reconnectTimer !== null) return;
    const delayMs = Math.min(15000, 1000 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 5);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  public destroy(): void {
    this.isDestroyed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.close();
      } catch {}
      this.socket = null;
    }
  }
}

export {
  CanvasWebSocketClient
};

export type {
  CanvasWsCallbacks,
  PixelTuple
};
