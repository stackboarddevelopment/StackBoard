type CanvasLifecycleState = 'SCHEDULED' | 'ACTIVE' | 'ARCHIVED';

type CanvasStatus = 'active' | 'archived' | 'draft' | 'paused' | 'scheduled';

type CanvasVisibilityMode = 'HIDDEN' | 'VISIBLE_ON_START' | 'ALWAYS_VISIBLE';

interface CanvasItem {
  createdAt: string;
  description: string | null;
  endDate: string | null;
  height: number;
  id: number;
  isActive: boolean;
  isVisible: boolean;
  lifecycleState: CanvasLifecycleState;
  name: string;
  palette: string[];
  pixelBatchLimit: number;
  startDate: string | null;
  status: CanvasStatus;
  thumbnailUrl: string | null;
  updatedAt: string;
  uuid: string;
  visibilityMode: CanvasVisibilityMode;
  width: number;
}

interface CanvasListResponse {
  canvases?: CanvasItem[];
  error?: string;
  ok?: boolean;
}

interface CanvasDetailResponse {
  canvas?: CanvasItem;
  error?: string;
  ok?: boolean;
  wsUrl?: string;
}

interface PixelPlacement {
  color: string;
  x: number;
  y: number;
}

interface RechargeState {
  available: number;
  max: number;
  nextRechargeAtMs: number | null;
  rechargeIntervalMs: number;
  serverNowMs: number;
}

interface RoomJoinedInfo {
  authenticated: boolean;
  connectionId: string;
  connections: number;
  recharge: RechargeState | null;
  room: string;
  user: string;
}

export type {
  CanvasDetailResponse,
  CanvasItem,
  CanvasLifecycleState,
  CanvasListResponse,
  CanvasStatus,
  CanvasVisibilityMode,
  PixelPlacement,
  RechargeState,
  RoomJoinedInfo,
};
