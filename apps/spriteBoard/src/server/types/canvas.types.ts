interface CanvasPixel {
  color: string;
  placement_id?: number | null;
  x: number;
  y: number;
}

interface CanvasPlacementRect {
  height: number;
  width: number;
  x: number;
  y: number;
}

type CanvasPlacementVoteValue = 'dislike' | 'like' | null;
type CanvasType = 'logo' | 'place' | 'secret';

interface CanvasPlacementPublic {
  author_name: string | null;
  country_code?: string | null;
  dislikes_count: number;
  height: number;
  id: number;
  is_anonymous: boolean;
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
  canvas_type: CanvasType;
  closed_at?: string | null;
  created_at: string;
  description: string | null;
  has_secret_image?: boolean;
  height: number;
  is_closed: boolean;
  name: string;
  place_palette?: string[];
  price_per_pixel_cents: number;
  translations?: CanvasTranslationsMap;
  updated_at: string;
  uuid: string;
  width: number;
}

interface CanvasRecord extends CanvasSummary {
  id: number;
  is_active: boolean;
  is_public: boolean;
  owner_user_id: number | null;
}

interface CanvasPricingSummary {
  amountCents: number;
  discountCents: number;
  discountPercent: number;
  effectivePricePerPixelCents: number;
  pixelCount: number;
  pricePerPixelCents: number;
  subtotalCents: number;
}

type CanvasPlacementEventType = 'click' | 'hover' | 'redirect';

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

interface UserCanvasDesignsResult {
  designs: UserCanvasDesignItem[];
  hasMore: boolean;
  isPro: boolean;
}

interface DeleteUserCanvasDesignsResult {
  deletedCount: number;
  deletedUuids: string[];
  ok: boolean;
}

interface UpdateUserCanvasDesignResult {
  design: {
    author_name?: string | null;
    country_code?: string | null;
    is_anonymous?: boolean;
    link_url: string | null;
    title: string | null;
    uuid: string;
  };
  ok: boolean;
}

interface CanvasPlacementIntentResult {
  amountCents: number;
  canvasUuid: string;
  clientSecret: string;
  currency: string;
  discountCents: number;
  discountPercent: number;
  effectivePricePerPixelCents: number;
  paymentIntentId: string;
  pixelCount: number;
  placementUuid: string;
  pricePerPixelCents: number;
  publishableKey: string;
  s3Url?: string;
  subtotalCents: number;
}

interface CanvasPlacementConfirmResult {
  ok: boolean;
  pixelCount: number;
  pixels: CanvasPixel[];
  placement: CanvasPlacementPublic;
  placementUuid: string;
  s3Url: string;
}

interface CanvasPlacementVoteResult {
  dislikesCount: number;
  likesCount: number;
  ok: boolean;
  placementUuid: string;
  userVote: CanvasPlacementVoteValue;
}

interface PlaceSessionResult {
  authenticated: boolean;
  isPro: boolean;
  maxBatch: number;
  palette: string[];
  rechargeSeconds: number;
  token: string | null;
  wsUrl: string;
}

export type {
  CanvasPixel,
  CanvasPlacementConfirmResult,
  CanvasPlacementEventType,
  CanvasPlacementIntentResult,
  CanvasPlacementPublic,
  CanvasPlacementRect,
  CanvasPlacementVoteResult,
  CanvasPlacementVoteValue,
  CanvasPricingSummary,
  CanvasRecord,
  CanvasSummary,
  CanvasTranslationEntry,
  CanvasTranslationsMap,
  CanvasType,
  DeleteUserCanvasDesignsResult,
  PlaceSessionResult,
  UpdateUserCanvasDesignResult,
  UserCanvasDesignItem,
  UserCanvasDesignsResult
};
