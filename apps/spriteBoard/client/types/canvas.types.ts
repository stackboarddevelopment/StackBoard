interface CanvasPixel {
  color: string;
  placement_id?: number | null;
  x: number;
  y: number;
}

type CanvasPlacementVoteValue = 'dislike' | 'like' | null;
type CanvasType = 'logo' | 'place' | 'secret';

interface CanvasPlacementPublic {
  author_name?: string | null;
  country_code?: string | null;
  dislikes_count: number;
  height: number;
  id: number;
  is_anonymous?: boolean;
  likes_count: number;
  link_url: string | null;
  title: string | null;
  user_vote?: CanvasPlacementVoteValue;
  uuid: string;
  width: number;
  x: number;
  y: number;
}

interface CanvasTranslationEntry {
  description: string | null;
  name: string;
}

type CanvasTranslationsMap = Record<string, CanvasTranslationEntry>;

interface CanvasSummary {
  background_color: string;
  canvas_type?: CanvasType;
  closed_at?: string | null;
  created_at: string;
  description: string | null;
  has_secret_image?: boolean;
  height: number;
  is_closed?: boolean;
  name: string;
  place_palette?: string[];
  price_per_pixel_cents: number;
  translations?: CanvasTranslationsMap;
  updated_at: string;
  uuid: string;
  width: number;
}

interface CanvasListResponse {
  canvases?: CanvasSummary[];
  error?: string;
  hasMore?: boolean;
  ok: boolean;
}

interface CanvasDetailResponse {
  canvas?: CanvasSummary;
  error?: string;
  occupiedHiddenCoords?: number[];
  ok: boolean;
  onDemandPlacements?: boolean;
  placements?: CanvasPlacementPublic[];
  placementsCount?: number;
  pixels?: CanvasPixel[];
}

interface CanvasPlacementDetailResponse {
  error?: string;
  ok: boolean;
  placement?: CanvasPlacementPublic | null;
}

interface CanvasPlacementIntentResponse {
  amountCents?: number;
  canvasUuid?: string;
  clientSecret?: string;
  code?: string;
  currency?: string;
  discountCents?: number;
  discountPercent?: number;
  effectivePricePerPixelCents?: number;
  error?: string;
  ok: boolean;
  paymentIntentId?: string;
  pixelCount?: number;
  placementUuid?: string;
  pricePerPixelCents?: number;
  publishableKey?: string;
  s3Url?: string;
  subtotalCents?: number;
}

interface CanvasPlacementConfirmResponse {
  code?: string;
  error?: string;
  ok: boolean;
  pixelCount?: number;
  pixels?: CanvasPixel[];
  placement?: CanvasPlacementPublic;
  placementUuid?: string;
  s3Url?: string;
}

interface CanvasDrawerState {
  amountCents: number;
  backgroundColor: string;
  canBuy: boolean;
  discountCents: number;
  discountPercent: number;
  effectivePricePerPixelCents: number;
  fileName: string;
  hasTransparency: boolean;
  height: number;
  isAuthenticated: boolean;
  isInvalidLink: boolean;
  isOutOfBounds: boolean;
  isOverPixelLimit: boolean;
  linkUrl: string;
  maxPixels: number;
  overlapCount: number;
  pixelCount: number;
  pricePerPixelCents: number;
  subtotalCents: number;
  title: string;
  width: number;
  x: number;
  y: number;
}

interface CanvasDrawerHandlers {
  onBackgroundColorChange: (color: string) => void;
  onBuySpace: () => void;
  onClearPlacement: () => void;
  onFileSelected: (file: File) => void;
  onMetadataChange: (meta: { linkUrl: string; title: string }) => void;
}

interface SecretPixelDrawerState {
  amountCents: number;
  authorName: string;
  canBuy: boolean;
  countryCode: string;
  hasSecretImage: boolean;
  isAnonymous: boolean;
  isAuthenticated: boolean;
  isOccupied: boolean;
  isPro: boolean;
  maxMessageLength: number;
  message: string;
  pricePerPixelCents: number;
  x: number;
  y: number;
}

interface SecretPixelDrawerHandlers {
  onBuySecretPixel: () => void;
  onClearSelection: () => void;
  onSecretFormChange: (data: { authorName: string; countryCode: string; isAnonymous: boolean; message: string }) => void;
}

interface UserCanvasDesignItem {
  amount_cents: number;
  author_name: string | null;
  canvas_name: string;
  canvas_type?: CanvasType;
  canvas_uuid: string;
  click_count: number | null;
  completed_at: string | null;
  country_code?: string | null;
  created_at: string;
  discount_percent: number;
  dislikes_count: number;
  height: number;
  hidden_reason?: string | null;
  hover_count: number | null;
  is_anonymous: boolean;
  is_hidden?: boolean;
  likes_count: number;
  link_url: string | null;
  pixel_count: number;
  redirect_count: number | null;
  title: string | null;
  uuid: string;
  width: number;
  x: number;
  y: number;
}

interface UserCanvasDesignsResponse {
  designs?: UserCanvasDesignItem[];
  error?: string;
  hasMore?: boolean;
  isPro?: boolean;
  ok: boolean;
}

interface DeleteUserCanvasDesignsResponse {
  deletedCount?: number;
  deletedUuids?: string[];
  error?: string;
  ok: boolean;
}

interface UpdateUserCanvasDesignResponse {
  code?: string;
  design?: {
    author_name?: string | null;
    country_code?: string | null;
    is_anonymous?: boolean;
    link_url: string | null;
    title: string | null;
    uuid: string;
  };
  error?: string;
  ok: boolean;
}

interface CanvasPlacementVoteResponse {
  code?: string;
  dislikesCount?: number;
  error?: string;
  likesCount?: number;
  ok: boolean;
  placementUuid?: string;
  userVote?: CanvasPlacementVoteValue;
}

interface PlaceSessionResponse {
  authenticated?: boolean;
  error?: string;
  isPro?: boolean;
  maxBatch?: number;
  ok: boolean;
  palette?: string[];
  rechargeSeconds?: number;
  token?: string | null;
  wsUrl?: string;
}

interface PlaceDrawerState {
  available: number;
  isAuthenticated: boolean;
  isClosed: boolean;
  isPro: boolean;
  max: number;
  nextRechargeMs: number;
  onlineCount: number;
  palette: string[];
  rechargeSeconds: number;
  selectedColor: string;
  selectedColorIndex: number;
  selectedCount: number;
}

interface PlaceDrawerHandlers {
  onClearSelection: () => void;
  onSelectColor: (index: number, color: string) => void;
}

export type {
  CanvasDetailResponse,
  CanvasDrawerHandlers,
  CanvasDrawerState,
  CanvasListResponse,
  CanvasPixel,
  CanvasPlacementConfirmResponse,
  CanvasPlacementDetailResponse,
  CanvasPlacementIntentResponse,
  CanvasPlacementPublic,
  CanvasPlacementVoteResponse,
  CanvasPlacementVoteValue,
  CanvasSummary,
  CanvasTranslationEntry,
  CanvasTranslationsMap,
  CanvasType,
  DeleteUserCanvasDesignsResponse,
  PlaceDrawerHandlers,
  PlaceDrawerState,
  PlaceSessionResponse,
  SecretPixelDrawerHandlers,
  SecretPixelDrawerState,
  UpdateUserCanvasDesignResponse,
  UserCanvasDesignItem,
  UserCanvasDesignsResponse
};
