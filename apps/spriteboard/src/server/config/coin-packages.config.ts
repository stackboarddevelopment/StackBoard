type CoinPackageId = 'starter' | 'builder' | 'creator' | 'alliance' | 'legend';
type CoinPackageBadgeType = 'none' | 'popular' | 'best_value';
type PixelLimitPackId = 'pixels_5' | 'pixels_15' | 'pixels_35' | 'pixels_75';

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

interface PixelLimitPack {
  coinCost: number;
  extraPixels: number;
  id: PixelLimitPackId;
}

const COIN_ACTION_COSTS = {
  createAlliance: 500,
  renameAlliance: 150,
} as const;

const MAX_BONUS_PIXEL_BATCH = 200;

const COIN_PACKAGES: CoinPackage[] = [
  {
    badgeType: 'none',
    baseCoins: 500,
    bonusCoins: 0,
    bonusPercent: 0,
    currency: 'USD',
    id: 'starter',
    priceUsd: 2.99,
    totalCoins: 500,
  },
  {
    badgeType: 'none',
    baseCoins: 1000,
    bonusCoins: 200,
    bonusPercent: 20,
    currency: 'USD',
    id: 'builder',
    priceUsd: 4.99,
    totalCoins: 1200,
  },
  {
    badgeType: 'popular',
    baseCoins: 2200,
    bonusCoins: 600,
    bonusPercent: 27,
    currency: 'USD',
    id: 'creator',
    priceUsd: 9.99,
    totalCoins: 2800,
  },
  {
    badgeType: 'none',
    baseCoins: 4800,
    bonusCoins: 1700,
    bonusPercent: 35,
    currency: 'USD',
    id: 'alliance',
    priceUsd: 19.99,
    totalCoins: 6500,
  },
  {
    badgeType: 'best_value',
    baseCoins: 12000,
    bonusCoins: 6000,
    bonusPercent: 50,
    currency: 'USD',
    id: 'legend',
    priceUsd: 49.99,
    totalCoins: 18000,
  },
];

const PIXEL_LIMIT_PACKS: PixelLimitPack[] = [
  {
    coinCost: 100,
    extraPixels: 5,
    id: 'pixels_5',
  },
  {
    coinCost: 250,
    extraPixels: 15,
    id: 'pixels_15',
  },
  {
    coinCost: 500,
    extraPixels: 35,
    id: 'pixels_35',
  },
  {
    coinCost: 950,
    extraPixels: 75,
    id: 'pixels_75',
  },
];

function getCoinPackageById(rawId: unknown): CoinPackage | null {
  if (typeof rawId !== 'string') {
    return null;
  }
  return COIN_PACKAGES.find((p) => p.id === rawId) || null;
}

function getPixelLimitPackById(rawId: unknown): PixelLimitPack | null {
  if (typeof rawId !== 'string') {
    return null;
  }
  return PIXEL_LIMIT_PACKS.find((p) => p.id === rawId) || null;
}

export {
  COIN_ACTION_COSTS,
  COIN_PACKAGES,
  MAX_BONUS_PIXEL_BATCH,
  PIXEL_LIMIT_PACKS,
  getCoinPackageById,
  getPixelLimitPackById,
};

export type {
  CoinPackage,
  CoinPackageBadgeType,
  CoinPackageId,
  PixelLimitPack,
  PixelLimitPackId,
};
