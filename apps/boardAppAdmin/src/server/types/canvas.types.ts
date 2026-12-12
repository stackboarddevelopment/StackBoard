type CanvasLifecycleState = 'SCHEDULED' | 'ACTIVE' | 'ARCHIVED';

type CanvasVisibilityMode = 'HIDDEN' | 'VISIBLE_ON_START' | 'ALWAYS_VISIBLE';

interface AdminCanvasItem {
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
  status: string;
  thumbnailUrl: string | null;
  updatedAt: string;
  uuid: string;
  visibilityMode: CanvasVisibilityMode;
  width: number;
}

interface AdminCanvasInput {
  description?: string | null;
  endDate?: string | null;
  height: number;
  isActive?: boolean;
  name: string;
  palette: string[];
  pixelBatchLimit: number;
  startDate?: string | null;
  thumbnailUrl?: string | null;
  visibilityMode: CanvasVisibilityMode;
  width: number;
}

export type {
  AdminCanvasInput,
  AdminCanvasItem,
  CanvasLifecycleState,
  CanvasVisibilityMode,
};
