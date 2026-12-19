import { orderTotalFromPairPrice } from "@/app/lib/lens-pricing";
import { buildOrderTierSnapshot, type ResolvedPricingTier } from "./pricing-tier-math";
import { roundMoney } from "./tax-calc";

export class NegotiatedPriceError extends Error {
  constructor(message: string, readonly code = "NEGOTIATED_PRICE_INVALID", readonly status = 400) {
    super(message);
    this.name = "NegotiatedPriceError";
  }
}

/** Money on one catalog retail order (pair price, piece qty). Tier is applied exactly once. */
export function computeNegotiatedOrderLine(input: {
  listPairPrice: number;
  pairUnitPrice?: number | null;
  pieceQuantity: number;
  tier: ResolvedPricingTier;
  discountAmount?: number | null;
  discountPercent?: number | null;
}) {
  if (!Number.isInteger(input.pieceQuantity) || input.pieceQuantity <= 0) {
    throw new NegotiatedPriceError("Quantity must be a positive whole number.", "INVALID_QUANTITY");
  }
  const listPairPrice = Number(input.listPairPrice);
  const rawPairUnitPrice = input.pairUnitPrice == null ? listPairPrice : Number(input.pairUnitPrice);
  if (!Number.isFinite(listPairPrice) || listPairPrice <= 0 ||
      !Number.isFinite(rawPairUnitPrice) || rawPairUnitPrice <= 0) {
    throw new NegotiatedPriceError("Pair price must be greater than zero.");
  }
  const pairUnitPrice = roundMoney(rawPairUnitPrice);
  if (pairUnitPrice <= 0 || pairUnitPrice > roundMoney(listPairPrice)) {
    throw new NegotiatedPriceError("Admin pair price must be positive and cannot exceed the current list price.");
  }
  const gross = orderTotalFromPairPrice(pairUnitPrice, input.pieceQuantity);
  const tier = buildOrderTierSnapshot(input.tier, gross);
  const percent = input.discountPercent == null ? null : Number(input.discountPercent);
  if (percent !== null && (!Number.isFinite(percent) || percent < 0 || percent > 100)) {
    throw new NegotiatedPriceError("Discount percent must be between 0 and 100.");
  }
  const providedAmount = input.discountAmount == null ? null : Number(input.discountAmount);
  if (providedAmount !== null && (!Number.isFinite(providedAmount) || providedAmount < 0)) {
    throw new NegotiatedPriceError("Discount amount must be zero or greater.");
  }
  // Explicit amount wins if both amount and percent are provided; percent is
  // a UI alternative and never a second reduction.
  const discountAmount = roundMoney(
    providedAmount ?? (tier.totalAfterTier * (percent ?? 0)) / 100
  );
  if (discountAmount > tier.totalAfterTier) {
    throw new NegotiatedPriceError("Discount cannot exceed the amount after tier pricing.");
  }
  return {
    listPairPrice: roundMoney(listPairPrice),
    pairUnitPrice,
    gross,
    tier,
    negotiatedDiscountAmount: discountAmount,
    negotiatedDiscountPercent: providedAmount !== null ? null : percent,
    taxableBeforeLoyalty: roundMoney(tier.totalAfterTier - discountAmount),
  };
}
