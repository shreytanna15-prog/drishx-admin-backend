import type { Prisma } from "@prisma/client";
import { prisma, withDbRetry } from "@/app/lib/prisma";
import type { ResolvedPricingTier } from "@/app/lib/finance/pricing-tier-math";
import { roundMoney, type TaxLineResult } from "@/app/lib/finance/tax-calc";
import { BillingError } from "./billing-error";
import { billLineKey, billPowerInclude, type SavedLineSnapshot } from "./bill-build";
import { toBillDateString } from "./bill-dates";
import { billEditPolicy, canCancelBill, canHandoverBill } from "./bill-policy";
import { priceBillLine, type BillLineKind } from "./bill-pricing";
import type { BillQuoteLine, SavedBill } from "./bill-types";

type Db = Prisma.TransactionClient | typeof prisma;

export async function loadSavedBill(db: Db, invoiceId: string) {
  const invoice = await db.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      user: true,
      lines: { orderBy: { lineNumber: "asc" } },
      _count: { select: { paymentAllocations: true, creditNotes: true, creditNoteAllocations: true } },
      order: {
        include: {
          wholesaleLineItems: { include: { lensProductPower: { include: billPowerInclude } } },
          extraItemLines: { include: { extraItem: true } },
        },
      },
    },
  });
  if (!invoice) throw new BillingError("Bill not found.", 404, "NOT_FOUND");
  if (!invoice.order.isBill) throw new BillingError("This invoice is not a bill.", 400, "NOT_A_BILL");
  const pendingClaimCount = await db.paymentClaimItem.count({
    where: { invoiceId, claim: { status: "PENDING" } },
  });
  const activeReturnCount = await db.returnRequest.count({
    where: {
      status: { not: "REJECTED" },
      OR: [
        { primaryInvoiceId: invoiceId },
        { primaryOrderId: invoice.orderId },
        { items: { some: { originalOrderId: invoice.orderId } } },
      ],
    },
  });
  const order = invoice.order;
  const lensById = new Map(order.wholesaleLineItems.map((l) => [l.id, l]));
  const extraById = new Map(order.extraItemLines.map((l) => [l.id, l]));
  const lines = invoice.lines.flatMap((line) => {
    const lens = line.wholesaleLineItemId ? lensById.get(line.wholesaleLineItemId) : undefined;
    const extra = line.extraItemLineId ? extraById.get(line.extraItemLineId) : undefined;
    if (!lens && !extra) return [];
    const kind: BillLineKind = lens ? "LENS" : "EXTRA";
    const itemId = lens ? lens.lensProductPowerId! : extra!.extraItemId;
    const listUnit = Number(line.listUnitPrice ?? line.unitPrice);
    const listPrice = roundMoney(lens ? listUnit * 2 : listUnit);
    const source = lens ?? extra!;
    const snapshot: SavedLineSnapshot = {
      listPrice,
      itemName: line.itemName ?? line.description,
      description: line.description,
      powerLabel: line.powerLabel,
      sku: line.sku,
      unitLabel: line.unitLabel ?? "pcs",
      gstProfileId: line.gstProfileId,
      gstProfileName: line.gstProfileName,
      hsnCode: line.hsnCode ?? "",
      gstRatePercent: Number(line.gstRatePercent),
      reserved: Math.max(0, source.reservedQuantity - source.pickedQuantity),
      skuGroup: lens?.productSkuGroupId
        ? {
            productSkuGroupId: lens.productSkuGroupId,
            productSkuGroupLabel: lens.productSkuGroupLabel ?? "",
            groupLabel: line.itemName ?? "",
            listPairPrice: listPrice,
          }
        : null,
    };
    return [
      {
        line,
        kind,
        itemId,
        key: billLineKey(kind, itemId),
        sourceId: source.id,
        unitPrice: Number(source.unitPrice),
        quantity: source.quantity,
        purchasePrice: Number(
          lens ? (lens.lensProductPower?.lensProductVariant.purchasePrice ?? 0) : extra!.extraItem.purchasePrice
        ),
        snapshot,
      },
    ];
  });
  const stockLines = [...order.wholesaleLineItems, ...order.extraItemLines];
  const policyInput = {
    isBill: order.isBill,
    invoiceStatus: invoice.status,
    amountPaid: Number(invoice.amountPaid),
    paymentAllocationCount: invoice._count.paymentAllocations,
    creditNoteCount: invoice._count.creditNotes,
    creditNoteAllocationCount: invoice._count.creditNoteAllocations,
    pendingClaimCount,
    activeReturnCount,
    orderStatus: order.status,
    pickedQuantity: Math.max(order.pickedQuantity, stockLines.reduce((s, l) => s + l.pickedQuantity, 0)),
  };
  const tierPercent = Number(order.tierDiscountPercent ?? 0);
  const tier: ResolvedPricingTier = {
    id: invoice.user.pricingTierId ?? "",
    code: order.tierCode ?? "D",
    discountPercent: tierPercent,
    isBase: tierPercent === 0,
  };
  return {
    invoice,
    order,
    lines,
    tier,
    snapshots: new Map(lines.map((l) => [l.key, l.snapshot])),
    policy: billEditPolicy(policyInput),
    canCancel: canCancelBill(policyInput),
    canHandover: canHandoverBill({ ...order, lines: stockLines }),
  };
}

export async function getSavedBill(invoiceId: string): Promise<SavedBill> {
  const saved = await withDbRetry(() => loadSavedBill(prisma, invoiceId));
  const { invoice, order, tier } = saved;
  const lines: BillQuoteLine[] = saved.lines.map((l) => {
    const tax: TaxLineResult = {
      grossAmount: roundMoney(Number(l.line.taxableAmount) + Number(l.line.discountAmount)),
      discountAmount: Number(l.line.discountAmount),
      taxableAmount: Number(l.line.taxableAmount),
      gstRatePercent: Number(l.line.gstRatePercent),
      cgstAmount: Number(l.line.cgstAmount),
      sgstAmount: Number(l.line.sgstAmount),
      igstAmount: Number(l.line.igstAmount),
      lineTotal: Number(l.line.lineTotal),
    };
    const priced = priceBillLine(
      {
        kind: l.kind,
        quantity: l.quantity,
        listPrice: l.snapshot.listPrice,
        unitPrice: l.unitPrice,
        discountAmount: tax.discountAmount,
        gstRatePercent: tax.gstRatePercent,
        purchasePrice: l.purchasePrice,
      },
      tier
    );
    return {
      kind: l.kind,
      itemId: l.itemId,
      itemName: l.snapshot.itemName,
      description: l.snapshot.description,
      powerLabel: l.snapshot.powerLabel,
      sku: l.snapshot.sku,
      unitLabel: l.snapshot.unitLabel,
      priceUnitLabel: l.kind === "LENS" ? "pair" : l.snapshot.unitLabel,
      quantity: l.quantity,
      listPrice: l.snapshot.listPrice,
      defaultPrice: priced.defaultPrice,
      unitPrice: l.unitPrice,
      purchasePrice: l.purchasePrice,
      discountAmount: tax.discountAmount,
      discountPercent: l.line.discountPercent == null ? null : Number(l.line.discountPercent),
      gstProfileId: l.snapshot.gstProfileId,
      gstProfileName: l.snapshot.gstProfileName,
      hsnCode: l.snapshot.hsnCode,
      gstRatePercent: tax.gstRatePercent,
      available: l.snapshot.reserved,
      shortage: 0,
      belowCost: priced.belowCost,
      adjusted: priced.adjusted,
      tax,
    };
  });
  const billDate = toBillDateString(invoice.issuedAt ?? invoice.createdAt);
  return {
    invoiceId: invoice.id,
    orderId: order.id,
    orderNumber: order.orderNumber,
    orderStatus: order.status,
    invoiceStatus: invoice.status,
    invoiceNumber: invoice.invoiceNumber,
    updatedAt: invoice.updatedAt.toISOString(),
    billDate,
    dueDate: invoice.dueDate ? toBillDateString(invoice.dueDate) : billDate,
    placeOfSupplyCode: invoice.placeOfSupplyCode ?? "",
    company: {
      name: invoice.companyLegalName ?? "",
      tradeName: invoice.companyTradeName ?? "",
      gstin: invoice.companyGstin ?? "",
      address: invoice.companyAddress ?? "",
      phone: invoice.companyPhone ?? "",
      email: invoice.companyEmail ?? "",
    },
    customer: {
      name: invoice.customerLegalName ?? "",
      gstin: invoice.customerGstin ?? "",
      address: invoice.customerAddress ?? "",
      phone: invoice.customerPhone ?? "",
      email: invoice.customerEmail ?? "",
    },
    customerId: invoice.userId,
    footerNotes: invoice.footerNotes ?? "",
    bankDetails: invoice.bankDetails ?? "",
    notes: order.notes ?? "",
    deliveryServiceId: order.deliveryServiceId,
    stockMode: order.wholesaleLineItems.some((l) => l.needsProcurement || l.reservedQuantity < l.quantity)
      ? "NON_LIVE"
      : "LIVE",
    tier,
    lines,
    totals: {
      grossAmount: Number(invoice.grossAmount),
      discountAmount: Number(invoice.discountAmount),
      taxableAmount: Number(invoice.taxableAmount),
      cgstAmount: Number(invoice.cgstAmount),
      sgstAmount: Number(invoice.sgstAmount),
      igstAmount: Number(invoice.igstAmount),
      roundingAdjustment: Number(invoice.roundingAdjustment),
      grandTotal: Number(invoice.amount),
      lines: lines.map((l) => l.tax),
    },
    isInterState: invoice.isInterState,
    ...saved.policy,
    canHandover: saved.canHandover,
    canCancel: saved.canCancel,
  };
}
