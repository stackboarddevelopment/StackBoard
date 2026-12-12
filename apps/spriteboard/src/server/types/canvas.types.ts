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

export type {
  CanvasItem,
  CanvasLifecycleState,
  CanvasStatus,
  CanvasVisibilityMode,
};
