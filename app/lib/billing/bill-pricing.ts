import { invoiceLineFromPairPrice } from "@/app/lib/lens-pricing";
import { computeNegotiatedOrderLine, NegotiatedPriceError } from "@/app/lib/finance/negotiate-line-math";
import type { ResolvedPricingTier } from "@/app/lib/finance/pricing-tier-math";
import { calculateInvoiceTotals, roundMoney } from "@/app/lib/finance/tax-calc";

export type BillLineKind = "LENS" | "EXTRA";

export type BillPriceInput = {
  kind: BillLineKind;
  quantity: number;
  /** Per pair for lenses, per unit for extra items. */
  listPrice: number;
  unitPrice?: number | null;
  discountAmount?: number | null;
  discountPercent?: number | null;
  gstRatePercent: number;
  purchasePrice?: number | null;
};

export type BillPriceLine = {
  kind: BillLineKind;
  quantity: number;
  listPrice: number;
  defaultPrice: number;
  unitPrice: number;
  gross: number;
  discountAmount: number;
  discountPercent: number | null;
  taxable: number;
  tierDiscountAmount: number;
  invoiceUnitPrice: number;
  invoiceListUnitPrice: number;
  adjusted: boolean;
  belowCost: boolean;
};

function priceExtra(input: BillPriceInput) {
  const listPrice = roundMoney(Number(input.listPrice));
  if (!Number.isFinite(listPrice) || listPrice <= 0) {
    throw new NegotiatedPriceError("Item price must be greater than zero.");
  }
  const raw = input.unitPrice == null ? listPrice : Number(input.unitPrice);
  const unitPrice = roundMoney(raw);
  if (!Number.isFinite(raw) || unitPrice <= 0 || unitPrice > listPrice) {
    throw new NegotiatedPriceError("Unit price must be positive and cannot exceed the list price.");
  }
  const gross = roundMoney(unitPrice * input.quantity);
  const percent = input.discountPercent == null ? null : Number(input.discountPercent);
  if (percent !== null && (!Number.isFinite(percent) || percent < 0 || percent > 100)) {
    throw new NegotiatedPriceError("Discount percent must be between 0 and 100.");
  }
  const provided = input.discountAmount == null ? null : Number(input.discountAmount);
  if (provided !== null && (!Number.isFinite(provided) || provided < 0)) {
    throw new NegotiatedPriceError("Discount amount must be zero or greater.");
  }
  const discountAmount = roundMoney(provided ?? (gross * (percent ?? 0)) / 100);
  if (discountAmount > gross) {
    throw new NegotiatedPriceError("Discount cannot exceed the charged amount.");
  }
  return {
    listPrice,
    defaultPrice: listPrice,
    unitPrice,
    gross,
    discountAmount,
    discountPercent: provided !== null ? null : percent,
    taxable: roundMoney(gross - discountAmount),
    tierDiscountAmount: 0,
    invoiceUnitPrice: unitPrice,
    invoiceListUnitPrice: listPrice,
  };
}

function priceLens(input: BillPriceInput, tier: ResolvedPricingTier) {
  const p = computeNegotiatedOrderLine({
    listPairPrice: input.listPrice,
    pairUnitPrice: input.unitPrice,
    pieceQuantity: input.quantity,
    tier,
    discountAmount: input.discountAmount,
    discountPercent: input.discountPercent,
  });
  const invoice = invoiceLineFromPairPrice(p.pairUnitPrice, input.quantity);
  return {
    listPrice: p.listPairPrice,
    defaultPrice: p.defaultPairPrice,
    unitPrice: p.pairUnitPrice,
    gross: roundMoney(p.gross),
    discountAmount: p.negotiatedDiscountAmount,
    discountPercent: p.negotiatedDiscountPercent,
    taxable: p.taxableBeforeLoyalty,
    tierDiscountAmount: p.tier.tierDiscountAmount,
    invoiceUnitPrice: invoice.unitPrice,
    invoiceListUnitPrice: p.listPairPrice / 2,
  };
}

export function priceBillLine(input: BillPriceInput, tier: ResolvedPricingTier): BillPriceLine {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new NegotiatedPriceError("Quantity must be a positive whole number.", "INVALID_QUANTITY");
  }
  const base = input.kind === "LENS" ? priceLens(input, tier) : priceExtra(input);
  const adjusted = base.unitPrice !== base.defaultPrice || base.discountAmount > 0;
  const cost = Number(input.purchasePrice ?? 0);
  const units = input.kind === "LENS" ? input.quantity / 2 : input.quantity;
  const belowCost = cost > 0 && base.taxable / units < cost;
  return { kind: input.kind, quantity: input.quantity, ...base, adjusted, belowCost };
}

export function priceBill(lines: BillPriceInput[], tier: ResolvedPricingTier, isInterState: boolean) {
  const priced = lines.map((line) => priceBillLine(line, tier));
  const totals = calculateInvoiceTotals(
    priced.map((line, i) => ({
      quantity: line.quantity,
      unitPrice: line.invoiceUnitPrice,
      discountAmount: line.discountAmount,
      gstRatePercent: lines[i]!.gstRatePercent,
    })),
    isInterState
  );
  return {
    lines: priced,
    totals,
    tierDiscountAmount: roundMoney(priced.reduce((s, l) => s + l.tierDiscountAmount, 0)),
    adjusted: priced.some((l) => l.adjusted),
    belowCost: priced.some((l) => l.belowCost),
  };
}
