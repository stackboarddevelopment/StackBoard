import { getApi, postApi } from './api.service.js';

type CoinPackageBadgeType = 'none' | 'popular' | 'best_value';
type CoinPackageId = 'starter' | 'builder' | 'creator' | 'alliance' | 'legend';
type ContentPackFeature = 'eyedropper' | 'hex_picker';
type ContentPackId = 'palette_expanded_16';
type ContentPackItemType = 'color_pack';
type GadgetId = 'grenade' | 'tactical_missile' | 'missile_barrage' | 'orbital_laser' | 'nuclear_bomb';
type PixelLimitPackId = 'pixels_5' | 'pixels_15' | 'pixels_35' | 'pixels_75';

interface ContentPackColor {
  hexColor: string;
  name: string;
}

interface ContentPack {
  coinCost: number;
  colors: ContentPackColor[];
  features?: ContentPackFeature[];
  id: ContentPackId;
  itemType: ContentPackItemType;
}

interface GadgetPack {
  coinCost: number;
  cooldownSeconds: number;
  fuseMs: number;
  id: GadgetId;
  maxStack: number;
  quantity: number;
  radius: number;
}

interface HqShieldPack {
  coinCost: number;
  durationHours: number;
  id: 'hq_shield_24h';
}

interface ActiveHqShield {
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

interface CoinActionCosts {
  createAlliance: number;
  renameAlliance: number;
}

interface PixelLimitPack {
  coinCost: number;
  extraPixels: number;
  id: PixelLimitPackId;
}

interface CoinPackage {
  badgeType: CoinPackageBadgeType;
  baseCoins: number;
  bonusCoins: number;
  bonusPercent: number;
  currency: 'USD';
  id: CoinPackageId;
  priceUsd: number;
  totalCoins: number;
}

interface CoinPackagesResponse {
  ok: boolean;
  packages: CoinPackage[];
  publishableKey: string;
}

interface CoinsBalanceResponse {
  coins_balance: number;
  coinsBalance: number;
  ok: boolean;
}

interface CreateCoinIntentResponse {
  amount?: number;
  clientSecret?: string;
  code?: string;
  coins?: number;
  currency?: string;
  error?: string;
  ok?: boolean;
  packageId?: CoinPackageId;
  paymentIntentId?: string;
  publishableKey?: string;
  success?: boolean;
}

interface ConfirmCoinPaymentResponse {
  code?: string;
  coinsAdded?: number;
  coinsBalance?: number;
  error?: string;
  ok?: boolean;
  packageId?: CoinPackageId;
  success?: boolean;
}

interface CoinShopResponse {
  bonusPixelBatch?: number;
  code?: string;
  coinsBalance?: number;
  contentPacks: ContentPack[];
  costs: CoinActionCosts;
  error?: string;
  gadgetPacks?: GadgetPack[];
  gadgets?: Record<string, number>;
  hqShieldPack?: HqShieldPack;
  maxBatch?: number;
  maxBonusPixelBatch: number;
  myAllianceHasHq?: boolean;
  myAllianceName?: string | null;
  myAllianceShield?: ActiveHqShield | null;
  ok: boolean;
  pixelPacks: PixelLimitPack[];
  unlockedItems?: string[];
}

interface BuyContentPackResponse {
  code?: string;
  coins_balance?: number;
  coinsBalance?: number;
  error?: string;
  ok: boolean;
  packId?: ContentPackId;
  unlockedItems?: string[];
}

interface BuyPixelLimitResponse {
  availablePixels?: number;
  bonusPixelBatch?: number;
  code?: string;
  coins_balance?: number;
  coinsBalance?: number;
  error?: string;
  maxBatch?: number;
  maxBonusPixelBatch?: number;
  ok: boolean;
  packId?: PixelLimitPackId;
}

interface BuyGadgetResponse {
  code?: string;
  coins_balance?: number;
  coinsBalance?: number;
  error?: string;
  gadgetId?: GadgetId;
  gadgets?: Record<string, number>;
  ok: boolean;
  quantityAdded?: number;
}

interface BuyHqShieldResponse {
  code?: string;
  coins_balance?: number;
  coinsBalance?: number;
  error?: string;
  ok: boolean;
  shield?: ActiveHqShield;
}

function getCoinPackages(): Promise<CoinPackagesResponse> {
  return getApi<CoinPackagesResponse>('/api/coins/packages');
}

function getCoinsBalance(): Promise<CoinsBalanceResponse> {
  return getApi<CoinsBalanceResponse>('/api/coins/balance');
}

function createCoinPaymentIntent(packageId: CoinPackageId): Promise<CreateCoinIntentResponse> {
  return postApi<CreateCoinIntentResponse>('/api/coins/create-intent', { packageId });
}

function confirmCoinPayment(paymentIntentId: string): Promise<ConfirmCoinPaymentResponse> {
  return postApi<ConfirmCoinPaymentResponse>('/api/coins/confirm', { paymentIntentId });
}

function getCoinShop(): Promise<CoinShopResponse> {
  return getApi<CoinShopResponse>('/api/coins/shop');
}

function buyPixelLimitPack(packId: PixelLimitPackId): Promise<BuyPixelLimitResponse> {
  return postApi<BuyPixelLimitResponse>('/api/coins/shop/pixel-limit', { packId });
}

function buyContentPack(packId: ContentPackId): Promise<BuyContentPackResponse> {
  return postApi<BuyContentPackResponse>('/api/coins/shop/content', { packId });
}

function buyGadgetPack(gadgetId: GadgetId): Promise<BuyGadgetResponse> {
  return postApi<BuyGadgetResponse>('/api/coins/shop/gadget', { gadgetId });
}

function buyHqShield(): Promise<BuyHqShieldResponse> {
  return postApi<BuyHqShieldResponse>('/api/coins/shop/hq-shield', {});
}

export {
  buyContentPack,
  buyGadgetPack,
  buyHqShield,
  buyPixelLimitPack,
  confirmCoinPayment,
  createCoinPaymentIntent,
  getCoinPackages,
  getCoinShop,
  getCoinsBalance,
};

export type {
  ActiveHqShield,
  BuyContentPackResponse,
  BuyGadgetResponse,
  BuyHqShieldResponse,
  BuyPixelLimitResponse,
  CoinActionCosts,
  CoinPackage,
  CoinPackageBadgeType,
  CoinPackageId,
  CoinPackagesResponse,
  CoinShopResponse,
  CoinsBalanceResponse,
  ConfirmCoinPaymentResponse,
  ContentPack,
  ContentPackColor,
  ContentPackFeature,
  ContentPackId,
  ContentPackItemType,
  CreateCoinIntentResponse,
  GadgetId,
  GadgetPack,
  HqShieldPack,
  PixelLimitPack,
  PixelLimitPackId,
};
