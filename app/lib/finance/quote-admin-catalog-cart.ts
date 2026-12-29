import { prisma } from "@/app/lib/prisma";
import { resolveCustomerPricingTier } from "./pricing-tier";
import { computeNegotiatedOrderLine, NegotiatedPriceError } from "./negotiate-line-math";
import { computeInvoicePricingFromOrder } from "./invoice-order-pricing";
import { getCompanyFinanceSettings, resolveProductTax } from "./company-settings";
import { resolvePlaceOfSupply } from "./place-of-supply";
import { roundMoney } from "./tax-calc";
import { resolveOrderSkuGroupSnapshots } from "@/app/lib/catalog/product-sku-group-order-snapshot";
import { assertSellableCatalogPower } from "@/app/lib/catalog/catalog-order-stock";

const FAMILY_TYPE: Record<string, string> = { SV: "single-vision", KT: "kryptok", V2: "progressive" };

/** Read-only admin cart preview using the same pricing and tax helpers as place. */
export async function quoteAdminCatalogCart(input: {
  customerId: string;
  lines: Array<{
    powerId: string;
    quantity: number;
    pairUnitPrice?: number;
    negotiatedDiscountAmount?: number;
    negotiatedDiscountPercent?: number;
  }>;
}) {
  if (input.lines.length === 0 || input.lines.length > 40) {
    throw new NegotiatedPriceError("Choose 1–40 catalog lines to preview.");
  }
  const customer = await prisma.user.findUnique({ where: { id: input.customerId } });
  if (!customer || customer.role !== "CUSTOMER") {
    throw new NegotiatedPriceError("Customer not found.", "CUSTOMER_NOT_FOUND", 404);
  }
  const [tier, settings] = await Promise.all([
    resolveCustomerPricingTier(customer.id), getCompanyFinanceSettings(),
  ]);
  const pos = resolvePlaceOfSupply({
    companyState: settings.state,
    companyStateCode: settings.stateCode,
    customerBillingState: customer.billingState,
    customerBillingGstState: customer.billingGstState,
    customerGstRegistrationState: customer.gstRegistrationState,
  });
  const groups = await resolveOrderSkuGroupSnapshots(input.lines.map((line) => line.powerId));
  const items = await Promise.all(input.lines.map(async (line) => {
    const leaf = await prisma.lensProductPower.findUnique({
      where: { id: line.powerId },
      include: { lensProductVariant: { include: { product: { include: { base: true, family: true } } } } },
    });
    if (!leaf || !leaf.lensProductVariant.isActive || !leaf.lensProductVariant.product.isActive) {
      throw new NegotiatedPriceError("Catalog power is unavailable.", "POWER_NOT_FOUND", 404);
    }
    assertSellableCatalogPower(leaf);
    const variant = leaf.lensProductVariant;
    if (!FAMILY_TYPE[variant.product.family.code]) {
      throw new NegotiatedPriceError("Unsupported catalog family.", "FAMILY_UNSUPPORTED", 400);
    }
    const group = groups.get(leaf.id) ?? null;
    const listPairPrice = group?.listPairPrice ?? Number(variant.sellingPrice);
    if (!(listPairPrice > 0)) {
      throw new NegotiatedPriceError("Catalog list price is invalid. Refresh and retry.", "PRICE_CHANGED", 409);
    }
    const pricing = computeNegotiatedOrderLine({
      listPairPrice, pairUnitPrice: line.pairUnitPrice, pieceQuantity: line.quantity,
      tier, discountAmount: line.negotiatedDiscountAmount,
      discountPercent: line.negotiatedDiscountPercent,
    });
    const tax = await resolveProductTax({
      lensProductId: variant.product.id,
      lensType: FAMILY_TYPE[variant.product.family.code],
      productName: variant.product.base.name,
    });
    const invoice = computeInvoicePricingFromOrder({
      pairUnitPrice: pricing.pairUnitPrice, pieceQuantity: line.quantity,
      // v2: tier is already inside pairUnitPrice (D1 Option A) — never subtract it again.
      discountAmount: pricing.negotiatedDiscountAmount,
      gstRatePercent: tax.gstRatePercent,
      isInterState: pos.isInterState,
    });
    return {
      powerId: leaf.id,
      productSkuGroupId: group?.productSkuGroupId ?? null,
      productSkuGroupLabel: group?.groupLabel ?? null,
      listPairPrice: pricing.listPairPrice,
      pairUnitPrice: pricing.pairUnitPrice,
      pieceQuantity: line.quantity,
      gross: invoice.lineGross,
      tierDiscountAmount: pricing.tier.tierDiscountAmount,
      negotiatedDiscountAmount: pricing.negotiatedDiscountAmount,
      negotiatedDiscountPercent: pricing.negotiatedDiscountPercent,
      taxableAmount: invoice.totals.taxableAmount,
      gstAmount: roundMoney(invoice.totals.cgstAmount + invoice.totals.sgstAmount + invoice.totals.igstAmount),
      grandTotal: invoice.totals.grandTotal,
      belowCost: pricing.pairUnitPrice < Number(variant.purchasePrice),
      taxIncomplete: tax.fromDefault,
    };
  }));
  return {
    items,
    total: roundMoney(items.reduce((sum, item) => sum + item.grandTotal, 0)),
    taxIncomplete: items.some((item) => item.taxIncomplete),
  };
}
