import { CustomerTaxType, InvoiceStatus, type Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { invoiceContactSnapshot } from "@/app/lib/billing/bill-parties";
import { getCompanyFinanceSettings, resolveProductTax } from "./company-settings";
import { nextInvoiceNumber } from "./invoice-number";
import { resolvePlaceOfSupply } from "./place-of-supply";
import { roundMoney } from "./tax-calc";
import { ORDER_PRICING_MODEL_V2 } from "./negotiate-line-math";
import {
  computeInvoicePricingFromOrder,
  computeInvoicePricingFromWholesaleLines,
} from "./invoice-order-pricing";
import { postCustomerLedgerInvoice } from "./customer-ledger";
import { postSalesInvoiceJournal } from "./journal";
import { checkCreditLimitWarning } from "./credit-limit";
import {
  MarkPaidWithoutSettlementError,
  resolveMarkPaidInvoiceSettlement,
} from "./mark-paid-settlement";

export {
  MarkPaidWithoutSettlementError,
  resolveMarkPaidInvoiceSettlement,
} from "./mark-paid-settlement";

export type CreateInvoiceFromOrderInput = {
  orderId: string;
  /**
   * Mark invoice PAID only when grand total is ~0 (e.g. free replacement).
   * Nonzero markPaid is rejected — record a real payment in Finance instead.
   */
  markPaid?: boolean;
  /** Loyalty points redeemed against this order (in ₹). Reduces taxable + GST. */
  loyaltyDiscount?: number;
  tx?: Prisma.TransactionClient;
};

const MARK_PAID_MONEY_EPS = 0.009;

function powerLabel(order: {
  sph?: unknown;
  cyl?: unknown;
  axis?: number | null;
  add?: unknown;
  eye?: string | null;
}): string | null {
  const parts: string[] = [];
  if (order.sph != null) parts.push(`SPH ${order.sph}`);
  if (order.cyl != null) parts.push(`CYL ${order.cyl}`);
  if (order.axis != null) parts.push(`AXIS ${order.axis}`);
  if (order.add != null) parts.push(`ADD ${order.add}`);
  if (order.eye != null && String(order.eye).trim()) {
    parts.push(`Eye ${String(order.eye).trim()}`);
  }
  return parts.length ? parts.join(" / ") : null;
}

function lensLabel(order: {
  lensType: string;
  productSkuGroupLabel?: string | null;
  lensProductPower?: {
    lensProductVariant: { skuCode: string; name: string; product: { base: { name: string } } };
  } | null;
  singleVisionLens?: { brand: string; category?: string | null; item?: string | null } | null;
  kryptokLens?: { brand?: string | null; category?: string | null; item?: string | null } | null;
  progressiveLens?: { brand: string; item: string; category?: string | null } | null;
  bifocalLens?: { brand: string; item: string } | null;
  oriVisionLens?: { brand: string; item?: string | null } | null;
  magnusLens?: { category?: string | null; item?: string | null } | null;
}): { description: string; productName: string | null; lensId: string | null } {
  const groupLabel = order.productSkuGroupLabel?.trim();
  if (groupLabel) {
    return {
      description: groupLabel,
      productName:
        order.lensProductPower?.lensProductVariant.product.base.name ??
        groupLabel.split(" · ")[0] ??
        groupLabel,
      lensId: null,
    };
  }
  if (order.lensProductPower) {
    const variant = order.lensProductPower.lensProductVariant;
    return {
      description: `${variant.name} (${variant.skuCode})`,
      productName: variant.product.base.name,
      lensId: null,
    };
  }
  switch (order.lensType) {
    case "SINGLE_VISION": {
      const l = order.singleVisionLens;
      return {
        description: [l?.category, l?.brand, l?.item].filter(Boolean).join(" — ") || "Single Vision",
        productName: l?.category || l?.brand || null,
        lensId: null,
      };
    }
    case "KRYPTOK": {
      const l = order.kryptokLens;
      return {
        description: [l?.category, l?.brand, l?.item].filter(Boolean).join(" — ") || "Kryptok",
        productName: l?.category || l?.brand || null,
        lensId: null,
      };
    }
    case "PROGRESSIVE": {
      const l = order.progressiveLens;
      return {
        description: [l?.category, l?.brand, l?.item].filter(Boolean).join(" — ") || "Progressive",
        productName: l?.item || l?.brand || null,
        lensId: null,
      };
    }
    case "BIFOCAL": {
      const l = order.bifocalLens;
      return {
        description: [l?.brand, l?.item].filter(Boolean).join(" — ") || "Bifocal",
        productName: l?.item || l?.brand || null,
        lensId: null,
      };
    }
    case "ORI_VISION": {
      const l = order.oriVisionLens;
      return {
        description: [l?.brand, l?.item].filter(Boolean).join(" — ") || "Ori Vision",
        productName: l?.brand || null,
        lensId: null,
      };
    }
    case "MAGNUS": {
      const l = order.magnusLens;
      return {
        description: [l?.category, l?.item].filter(Boolean).join(" — ") || "Magnus",
        productName: l?.category || l?.item || null,
        lensId: null,
      };
    }
    default:
      return { description: order.lensType, productName: null, lensId: null };
  }
}

function catalogLensType(lensType: string): string {
  switch (lensType) {
    case "SINGLE_VISION":
      return "single-vision";
    case "KRYPTOK":
      return "kryptok";
    case "PROGRESSIVE":
      return "progressive";
    default:
      return lensType.toLowerCase().replace(/_/g, "-");
  }
}

/**
 * Creates a GST tax invoice for an order (1:1). Idempotent if invoice already exists.
 */
export async function createInvoiceFromOrder(
  input: CreateInvoiceFromOrderInput
): Promise<{ invoiceId: string; creditLimitWarning?: string | null }> {
  const db = input.tx ?? prisma;

  const existing = await db.invoice.findUnique({
    where: { orderId: input.orderId },
    select: { id: true },
  });
  if (existing) {
    return { invoiceId: existing.id };
  }

  const order = await db.order.findUniqueOrThrow({
    where: { id: input.orderId },
    include: {
      user: true,
      singleVisionLens: true,
      kryptokLens: true,
      progressiveLens: true,
      bifocalLens: true,
      oriVisionLens: true,
      magnusLens: true,
      lensProductPower: { include: { lensProductVariant: { include: { product: { include: { base: true } } } } } },
      wholesaleLineItems: true,
    },
  });

  const settings = await getCompanyFinanceSettings();
  const pos = resolvePlaceOfSupply({
    companyState: settings.state,
    companyStateCode: settings.stateCode,
    customerBillingState: order.user.billingState,
    customerBillingGstState: order.user.billingGstState,
    customerGstRegistrationState: order.user.gstRegistrationState,
  });

  const label = lensLabel(order);
  let lensProductId = order.lensProductPower?.lensProductVariant.product.id ?? null;
  let taxProductName = label.productName;
  const firstLinePowerId = order.wholesaleLineItems.find((w) => w.lensProductPowerId)?.lensProductPowerId;
  if (!lensProductId && firstLinePowerId) {
    const leaf = await db.lensProductPower.findUnique({
      where: { id: firstLinePowerId },
      select: { lensProductVariant: { select: { product: { select: { id: true, base: { select: { name: true } } } } } } },
    });
    if (leaf) {
      lensProductId = leaf.lensProductVariant.product.id;
      taxProductName = leaf.lensProductVariant.product.base.name;
    }
  }
  const tax = await resolveProductTax({
    lensProductId,
    lensType: catalogLensType(order.lensType),
    productName: taxProductName,
  });

  // Catalog Order.unitPrice is per pair; Order.quantity is pieces.
  // Wholesale with line items: bill from those lines (never header×qty alone).
  // Retail / header-only: single pair→piece conversion.
  // Idempotent early-return above ensures this never rewrites issued invoices.
  const loyaltyDiscount = roundMoney(Number(input.loyaltyDiscount) || 0);
  // Tier discount is snapshotted on the order at placement (before GST).
  // v2 orders (D1 Option A) already include the tier benefit inside unitPrice,
  // so subtracting the snapshot again would double-count it. v1 keeps old math.
  const pricingModelVersion = Number((order as { pricingModelVersion?: number }).pricingModelVersion ?? 1);
  const tierDiscount =
    pricingModelVersion >= ORDER_PRICING_MODEL_V2
      ? 0
      : roundMoney(Number(order.tierDiscountAmount) || 0);
  const negotiatedDiscount = roundMoney(Number(order.negotiatedDiscountAmount) || 0);
  const preTaxDiscount = roundMoney(tierDiscount + negotiatedDiscount + loyaltyDiscount);
  const isWholesaleWithLines =
    order.lineType === "WHOLESALE" && order.wholesaleLineItems.length > 0;

  const wholesalePricingRaw = isWholesaleWithLines
    ? computeInvoicePricingFromWholesaleLines({
        lines: order.wholesaleLineItems.map((w) => ({
          pairUnitPrice: Number(w.unitPrice) || 0,
          pieceQuantity: Number(w.quantity) || 0,
          powerLabel: powerLabel({
            sph: w.sph,
            cyl: w.cyl,
            axis: w.axis,
            add: w.add,
            eye: null,
          }),
          description: w.productSkuGroupLabel?.trim() || label.description,
        })),
        discountAmount: preTaxDiscount,
        gstRatePercent: tax.gstRatePercent,
        isInterState: pos.isInterState,
      })
    : null;
  const wholesalePricing =
    wholesalePricingRaw && wholesalePricingRaw.lines.length > 0
      ? wholesalePricingRaw
      : null;

  const retailPricing = !wholesalePricing
    ? computeInvoicePricingFromOrder({
        pairUnitPrice: Number(order.unitPrice) || 0,
        pieceQuantity: Number(order.quantity) || 1,
        discountAmount: preTaxDiscount,
        gstRatePercent: tax.gstRatePercent,
        isInterState: pos.isInterState,
      })
    : null;

  const totals = wholesalePricing?.totals ?? retailPricing!.totals;
  const issuedAt = new Date();
  const dueDays = settings.paymentTermsDays ?? 30;
  const dueDate = new Date(issuedAt);
  dueDate.setDate(dueDate.getDate() + dueDays);

  const { number: invoiceNumber, financialYear } = await nextInvoiceNumber(
    issuedAt,
    db
  );

  const settlement = resolveMarkPaidInvoiceSettlement({
    markPaid: Boolean(input.markPaid),
    grandTotal: totals.grandTotal,
  });
  if (!settlement.ok) {
    throw new MarkPaidWithoutSettlementError(settlement.error);
  }
  const { status, amountPaid, amountOutstanding } = settlement;

  const customerType =
    order.user.customerType ??
    (order.user.gstNumber
      ? CustomerTaxType.REGISTERED
      : CustomerTaxType.UNREGISTERED);

  const lensId =
    order.singleVisionLensId ||
    order.kryptokLensId ||
    order.progressiveLensId ||
    order.bifocalLensId ||
    order.oriVisionLensId ||
    order.magnusLensId ||
    order.lensProductPowerId;

  const invoiceLines = wholesalePricing
    ? wholesalePricing.lines.map((prepared, index) => {
        const taxLine = totals.lines[index]!;
        return {
          lineNumber: index + 1,
          description: prepared.description || label.description,
          sku: order.lensType,
          lensType: order.lensType,
          lensId,
          powerLabel: prepared.powerLabel,
          hsnCode: tax.hsnCode,
          quantity: prepared.quantity,
          unitPrice: prepared.unitPrice,
          discountAmount: taxLine.discountAmount,
          taxableAmount: taxLine.taxableAmount,
          gstRatePercent: taxLine.gstRatePercent,
          cgstAmount: taxLine.cgstAmount,
          sgstAmount: taxLine.sgstAmount,
          igstAmount: taxLine.igstAmount,
          lineTotal: taxLine.lineTotal,
        };
      })
    : [
        {
          lineNumber: 1,
          description: label.description,
          sku: order.lensType,
          lensType: order.lensType,
          lensId,
          powerLabel: powerLabel(order),
          hsnCode: tax.hsnCode,
          quantity: retailPricing!.quantity,
          unitPrice: retailPricing!.unitPrice,
          // Pair list can contain odd paise; retain the half-paise piece snapshot.
          listUnitPrice: order.listUnitPrice == null ? null : Number(order.listUnitPrice) / 2,
          discountAmount: totals.lines[0]!.discountAmount,
          taxableAmount: totals.lines[0]!.taxableAmount,
          gstRatePercent: totals.lines[0]!.gstRatePercent,
          cgstAmount: totals.lines[0]!.cgstAmount,
          sgstAmount: totals.lines[0]!.sgstAmount,
          igstAmount: totals.lines[0]!.igstAmount,
          lineTotal: totals.lines[0]!.lineTotal,
        },
      ];

  const invoice = await db.invoice.create({
    data: {
      invoiceNumber,
      userId: order.userId,
      orderId: order.id,
      amount: totals.grandTotal,
      status,
      issuedAt,
      dueDate,
      paymentTerms: `${dueDays} days`,
      financialYear,
      placeOfSupplyState: pos.placeOfSupplyState,
      placeOfSupplyCode: pos.placeOfSupplyCode,
      isInterState: pos.isInterState,
      taxIncomplete: tax.fromDefault,
      grossAmount: totals.grossAmount,
      discountAmount: totals.discountAmount,
      taxableAmount: totals.taxableAmount,
      cgstAmount: totals.cgstAmount,
      sgstAmount: totals.sgstAmount,
      igstAmount: totals.igstAmount,
      roundingAdjustment: totals.roundingAdjustment,
      amountPaid,
      amountOutstanding,
      companyGstin: settings.gstin,
      companyLegalName: settings.legalName,
      companyState: settings.state,
      companyStateCode: settings.stateCode,
      customerGstin: order.user.gstNumber,
      customerLegalName:
        order.user.billingLegalName ||
        order.user.legalBusinessName ||
        order.user.businessName ||
        order.user.name,
      customerBillingState: order.user.billingState || order.user.state,
      ...invoiceContactSnapshot(settings, order.user),
      customerTypeSnapshot: customerType,
      lines: {
        create: invoiceLines,
      },
    },
  });

  // Zero-value replacement invoices: skip AR / journal postings (nothing to settle).
  if (
    (status === InvoiceStatus.ISSUED || status === InvoiceStatus.PAID) &&
    Math.abs(totals.grandTotal) > MARK_PAID_MONEY_EPS
  ) {
    await postCustomerLedgerInvoice({
      customerId: order.userId,
      invoiceId: invoice.id,
      amount: totals.grandTotal,
      description: `Invoice ${invoiceNumber}`,
      tx: input.tx,
    });
    await postSalesInvoiceJournal({
      invoiceId: invoice.id,
      taxable: totals.taxableAmount,
      cgst: totals.cgstAmount,
      sgst: totals.sgstAmount,
      igst: totals.igstAmount,
      total: totals.grandTotal,
      tx: input.tx,
    });
  }

  const creditLimitWarning = await checkCreditLimitWarning(
    order.userId,
    totals.grandTotal
  );

  return { invoiceId: invoice.id, creditLimitWarning };
}
