const DEFAULT_PRICE_PER_PIXEL_CENTS = 50;
const MIN_STRIPE_CHARGE_CENTS = 50;

interface CanvasClientPricing {
  amountCents: number;
  discountCents: number;
  discountPercent: number;
  effectivePricePerPixelCents: number;
  pixelCount: number;
  pricePerPixelCents: number;
  subtotalCents: number;
}

function getCanvasVolumeDiscountPercent(_pixelCount: number): number {
  return 0;
}

function calculateCanvasPlacementPricing(
  pixelCount: number,
  basePricePerPixelCents: number
): CanvasClientPricing {
  const safePixelCount = Math.max(0, Math.floor(pixelCount));
  const pricePerPixelCents = Math.max(1, Math.floor(basePricePerPixelCents || DEFAULT_PRICE_PER_PIXEL_CENTS));
  const subtotalCents = safePixelCount * pricePerPixelCents;
  const discountPercent = getCanvasVolumeDiscountPercent(safePixelCount);
  const discountedCents = Math.round((subtotalCents * (100 - discountPercent)) / 100);
  const amountCents = safePixelCount > 0 ? Math.max(MIN_STRIPE_CHARGE_CENTS, discountedCents) : 0;
  const discountCents = Math.max(0, subtotalCents - amountCents);
  const effectivePricePerPixelCents = safePixelCount > 0
    ? Number((amountCents / safePixelCount).toFixed(2))
    : pricePerPixelCents;

  return {
    amountCents,
    discountCents,
    discountPercent,
    effectivePricePerPixelCents,
    pixelCount: safePixelCount,
    pricePerPixelCents,
    subtotalCents,
  };
}

function formatUsdFromCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatUnitUsdFromCents(cents: number): string {
  const dollars = cents / 100;
  const fixed3 = dollars.toFixed(3);
  return fixed3.endsWith('0') ? `$${dollars.toFixed(2)}` : `$${fixed3}`;
}

export {
  calculateCanvasPlacementPricing,
  formatUnitUsdFromCents,
  formatUsdFromCents,
  getCanvasVolumeDiscountPercent
};

export type {
  CanvasClientPricing
};
