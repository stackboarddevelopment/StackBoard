type CoinPackageId = 'starter' | 'builder' | 'creator' | 'alliance' | 'legend';
type CoinPackageBadgeType = 'none' | 'popular' | 'best_value';
type ContentPackFeature = 'eyedropper' | 'hex_picker';
type ContentPackId = 'palette_expanded_16';
type ContentPackItemType = 'color_pack';
type GadgetId = 'grenade' | 'tactical_missile' | 'missile_barrage' | 'orbital_laser' | 'nuclear_bomb';
type PixelLimitPackId = 'pixels_5' | 'pixels_15' | 'pixels_35' | 'pixels_75';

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

interface ContentPackColor {
  hexColor: string;
  name: string;
}

interface ContentPack {
  coinCost: number;
  colors: ContentPackColor[];
  features: ContentPackFeature[];
  id: ContentPackId;
  itemType: ContentPackItemType;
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

const CONTENT_PACKS: ContentPack[] = [
  {
    coinCost: 400,
    colors: [
      { hexColor: '#6D001A', name: 'Burgundy' },
      { hexColor: '#BE0039', name: 'Dark Red' },
      { hexColor: '#FFF8B8', name: 'Pale Yellow' },
      { hexColor: '#00CC78', name: 'Green' },
      { hexColor: '#00756F', name: 'Dark Teal' },
      { hexColor: '#009EAA', name: 'Teal' },
      { hexColor: '#00CCC0', name: 'Light Teal' },
      { hexColor: '#493AC1', name: 'Indigo' },
      { hexColor: '#6A5CFF', name: 'Periwinkle' },
      { hexColor: '#94B3FF', name: 'Lavender' },
      { hexColor: '#E4ABFF', name: 'Pale Purple' },
      { hexColor: '#DE107F', name: 'Magenta' },
      { hexColor: '#FF3881', name: 'Pink' },
      { hexColor: '#6D482F', name: 'Dark Brown' },
      { hexColor: '#FFB470', name: 'Beige' },
      { hexColor: '#515252', name: 'Dark Gray' },
    ],
    features: ['eyedropper', 'hex_picker'],
    id: 'palette_expanded_16',
    itemType: 'color_pack',
  },
];

const GADGET_PACKS: GadgetPack[] = [
  {
    coinCost: 150,
    cooldownSeconds: 45,
    fuseMs: 800,
    id: 'grenade',
    maxStack: 50,
    quantity: 3,
    radius: 4,
  },
  {
    coinCost: 120,
    cooldownSeconds: 120,
    fuseMs: 3000,
    id: 'tactical_missile',
    maxStack: 50,
    quantity: 1,
    radius: 6,
  },
  {
    coinCost: 240,
    cooldownSeconds: 240,
    fuseMs: 2500,
    id: 'missile_barrage',
    maxStack: 50,
    quantity: 1,
    radius: 20,
  },
  {
    coinCost: 280,
    cooldownSeconds: 300,
    fuseMs: 2500,
    id: 'orbital_laser',
    maxStack: 50,
    quantity: 1,
    radius: 22,
  },
  {
    coinCost: 600,
    cooldownSeconds: 900,
    fuseMs: 5000,
    id: 'nuclear_bomb',
    maxStack: 10,
    quantity: 1,
    radius: 18,
  },
];

const HQ_SHIELD_PACK: HqShieldPack = {
  coinCost: 800,
  durationHours: 24,
  id: 'hq_shield_24h',
};

function getGadgetPackById(rawId: unknown): GadgetPack | null {
  if (typeof rawId !== 'string') {
    return null;
  }
  return GADGET_PACKS.find((g) => g.id === rawId) || null;
}

function getCoinPackageById(rawId: unknown): CoinPackage | null {
  if (typeof rawId !== 'string') {
    return null;
  }
  return COIN_PACKAGES.find((p) => p.id === rawId) || null;
}

function getContentPackById(rawId: unknown): ContentPack | null {
  if (typeof rawId !== 'string') {
    return null;
  }
  return CONTENT_PACKS.find((p) => p.id === rawId) || null;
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
  CONTENT_PACKS,
  GADGET_PACKS,
  HQ_SHIELD_PACK,
  MAX_BONUS_PIXEL_BATCH,
  PIXEL_LIMIT_PACKS,
  getCoinPackageById,
  getContentPackById,
  getGadgetPackById,
  getPixelLimitPackById,
};

export type {
  CoinPackage,
  CoinPackageBadgeType,
  CoinPackageId,
  ContentPack,
  ContentPackColor,
  ContentPackFeature,
  ContentPackId,
  ContentPackItemType,
  GadgetId,
  GadgetPack,
  HqShieldPack,
  PixelLimitPack,
  PixelLimitPackId,
};
