import type { PixelPlacement, RechargeState, RoomJoinedInfo } from '../types/canvas.types.js';

interface CanvasRoomConnection {
  disconnect: () => void;
  placePixels: (pixels: PixelPlacement[]) => boolean;
}

interface CanvasSnapshotFrame {
  height: number;
  rgb: Uint8Array;
  width: number;
}

interface ConnectCanvasRoomParams {
  canvasUuid: string;
  onArchived?: () => void;
  onError?: (code: string, message: string) => void;
  onPixelsPlaced?: (pixels: PixelPlacement[]) => void;
  onPlacementAccepted?: (placedCount: number, recharge: RechargeState) => void;
  onRoomJoined?: (info: RoomJoinedInfo) => void;
  onSnapshot?: (snapshot: CanvasSnapshotFrame) => void;
  userLabel: string;
  wsBaseUrl: string;
}

async function decodeSnapshotFrame(buffer: ArrayBuffer): Promise<CanvasSnapshotFrame | null> {
  if (buffer.byteLength < 10) return null;
  const view = new DataView(buffer);
  const frameType = view.getUint8(0);
  if (frameType !== 0x01) return null;

  const width = view.getUint32(1, true);
  const height = view.getUint32(5, true);
  if (width === 0 || height === 0) return null;

  const compressed = buffer.slice(9);
  const decompressedStream = new Blob([compressed])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  const rawBuffer = await new Response(decompressedStream).arrayBuffer();
  const rgb = new Uint8Array(rawBuffer);

  if (rgb.byteLength < width * height * 3) {
    return null;
  }

  return { height, rgb, width };
}

function connectCanvasRoom(params: ConnectCanvasRoomParams): CanvasRoomConnection {
  const cleanBaseUrl = params.wsBaseUrl.trim().replace(/\/+$/, '');
  const endpoint = `${cleanBaseUrl}/ws/c/${encodeURIComponent(params.canvasUuid)}?user=${encodeURIComponent(params.userLabel)}`;
  let socket: WebSocket | null = null;
  let closedManually = false;

  try {
    socket = new WebSocket(endpoint);
    socket.binaryType = 'arraybuffer';

    socket.addEventListener('open', () => {
      console.info(`[SpriteboardWS] Connected to room ${params.canvasUuid} as ${params.userLabel}`);
    });

    socket.addEventListener('message', (event: MessageEvent) => {
      if (event.data instanceof ArrayBuffer) {
        void decodeSnapshotFrame(event.data)
          .then((snapshot) => {
            if (snapshot && params.onSnapshot) {
              params.onSnapshot(snapshot);
            }
          })
          .catch((err) => {
            console.warn('[SpriteboardWS] Failed decoding binary snapshot:', err);
          });
        return;
      }

      if (typeof event.data !== 'string') return;
      try {
        const payload = JSON.parse(event.data) as Record<string, any>;
        if (payload.type === 'room_joined') {
          console.info(
            `[SpriteboardWS] Joined room ${payload.room} (conn: ${payload.connectionId}, auth: ${Boolean(payload.authenticated)}, connections: ${payload.connections})`
          );
          params.onRoomJoined?.({
            authenticated: Boolean(payload.authenticated),
            connectionId: String(payload.connectionId || ''),
            connections: Number(payload.connections || 0),
            recharge: payload.recharge || null,
            room: String(payload.room || params.canvasUuid),
            user: String(payload.user || params.userLabel),
          });
        } else if (payload.type === 'pixels_placed' && Array.isArray(payload.pixels)) {
          params.onPixelsPlaced?.(payload.pixels as PixelPlacement[]);
        } else if (payload.type === 'placement_accepted' && payload.recharge) {
          params.onPlacementAccepted?.(
            Number(payload.placedCount || 0),
            payload.recharge as RechargeState
          );
        } else if (payload.type === 'canvas_archived') {
          params.onArchived?.();
        } else if (payload.type === 'error') {
          params.onError?.(String(payload.code || 'ERROR'), String(payload.message || 'Unknown error'));
        }
      } catch {}
    });

    socket.addEventListener('close', (event: CloseEvent) => {
      console.info(`[SpriteboardWS] Disconnected from room ${params.canvasUuid} (code: ${event.code})`);
    });

    socket.addEventListener('error', () => {
      if (!closedManually) {
        console.warn(`[SpriteboardWS] Connection error in room ${params.canvasUuid}`);
      }
    });
  } catch (err) {
    console.warn(`[SpriteboardWS] Failed to open WebSocket for room ${params.canvasUuid}:`, err);
  }

  return {
    disconnect: () => {
      closedManually = true;
      if (!socket) return;
      if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
        socket.close(1000, 'Leaving canvas');
      }
      socket = null;
    },
    placePixels: (pixels: PixelPlacement[]): boolean => {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        return false;
      }
      socket.send(
        JSON.stringify({
          pixels,
          type: 'place_pixels',
        })
      );
      return true;
    },
  };
}

export {
  connectCanvasRoom,
  decodeSnapshotFrame,
};

export type {
  CanvasRoomConnection,
  CanvasSnapshotFrame,
  ConnectCanvasRoomParams
};
