import { orderTotalFromPairPrice } from "@/app/lib/lens-pricing";
import { buildOrderTierSnapshot, type ResolvedPricingTier } from "./pricing-tier-math";
import { roundMoney } from "./tax-calc";

/**
 * Discriminator stored on Order.pricingModelVersion.
 * v1 = tier was computed on the admin-edited gross and the invoice subtracted
 *      tier + negotiated + loyalty from unitPrice × qty.
 * v2 = tier is computed on the LIST gross; the charged pair price already
 *      contains the tier benefit, so the invoice must not subtract it again.
 */
export const ORDER_PRICING_MODEL_V2 = 2;

export class NegotiatedPriceError extends Error {
  constructor(message: string, readonly code = "NEGOTIATED_PRICE_INVALID", readonly status = 400) {
    super(message);
    this.name = "NegotiatedPriceError";
  }
}

/**
 * Money on one catalog retail order (pair price, piece qty).
 * Order of operations (product decision D1 = Option A, 2026-12-19):
 *   list → tier (on list) → admin unit price (defaults to list-after-tier) → extra discount.
 * Tier is applied exactly once.
 */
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
  const listPairPrice = roundMoney(Number(input.listPairPrice));
  if (!Number.isFinite(listPairPrice) || listPairPrice <= 0) {
    throw new NegotiatedPriceError("Pair price must be greater than zero.");
  }

  // 1. Tier snapshot is computed from the LIST gross, never from the admin edit.
  const listGross = orderTotalFromPairPrice(listPairPrice, input.pieceQuantity);
  const tier = buildOrderTierSnapshot(input.tier, listGross);

  // 2. Default charged pair = list pair less tier (pairs = pieces / 2).
  const defaultPairPrice = roundMoney(tier.totalAfterTier / (input.pieceQuantity / 2));

  // 3. Admin override is the final charged pair; it defaults to the tier-adjusted pair.
  const rawPairUnitPrice =
    input.pairUnitPrice == null ? defaultPairPrice : Number(input.pairUnitPrice);
  if (!Number.isFinite(rawPairUnitPrice) || rawPairUnitPrice <= 0) {
    throw new NegotiatedPriceError("Pair price must be greater than zero.");
  }
  const pairUnitPrice = roundMoney(rawPairUnitPrice);

  // 4. Validate against list (above-list 400 is kept).
  if (pairUnitPrice <= 0 || pairUnitPrice > listPairPrice) {
    throw new NegotiatedPriceError("Admin pair price must be positive and cannot exceed the current list price.");
  }

  // 5. Line gross uses the charged pair, not the list gross.
  const gross = orderTotalFromPairPrice(pairUnitPrice, input.pieceQuantity);

  const percent = input.discountPercent == null ? null : Number(input.discountPercent);
  if (percent !== null && (!Number.isFinite(percent) || percent < 0 || percent > 100)) {
    throw new NegotiatedPriceError("Discount percent must be between 0 and 100.");
  }
  const providedAmount = input.discountAmount == null ? null : Number(input.discountAmount);
  if (providedAmount !== null && (!Number.isFinite(providedAmount) || providedAmount < 0)) {
    throw new NegotiatedPriceError("Discount amount must be zero or greater.");
  }

  // 6. Extra negotiated discount is off the charged gross (amount wins over percent).
  const discountAmount = roundMoney(providedAmount ?? (gross * (percent ?? 0)) / 100);
  if (discountAmount > gross) {
    throw new NegotiatedPriceError("Discount cannot exceed the charged amount.");
  }

  return {
    listPairPrice,
    listGross,
    defaultPairPrice,
    pairUnitPrice,
    gross,
    tier,
    negotiatedDiscountAmount: discountAmount,
    negotiatedDiscountPercent: providedAmount !== null ? null : percent,
    taxableBeforeLoyalty: roundMoney(gross - discountAmount),
  };
}
