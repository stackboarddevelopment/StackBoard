import { getApi, postApi } from './api.service.js';

type CoinPackageBadgeType = 'none' | 'popular' | 'best_value';
type CoinPackageId = 'starter' | 'builder' | 'creator' | 'alliance' | 'legend';
type PixelLimitPackId = 'pixels_5' | 'pixels_15' | 'pixels_35' | 'pixels_75';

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
  costs: CoinActionCosts;
  error?: string;
  maxBatch?: number;
  maxBonusPixelBatch: number;
  ok: boolean;
  pixelPacks: PixelLimitPack[];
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

export {
  buyPixelLimitPack,
  confirmCoinPayment,
  createCoinPaymentIntent,
  getCoinPackages,
  getCoinShop,
  getCoinsBalance,
};

export type {
  BuyPixelLimitResponse,
  CoinActionCosts,
  CoinPackage,
  CoinPackageBadgeType,
  CoinPackageId,
  CoinPackagesResponse,
  CoinShopResponse,
  CoinsBalanceResponse,
  ConfirmCoinPaymentResponse,
  CreateCoinIntentResponse,
  PixelLimitPack,
  PixelLimitPackId,
};
