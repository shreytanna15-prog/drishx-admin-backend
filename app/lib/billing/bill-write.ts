import {
  CustomerTaxType,
  ExtraItemMovementType,
  LensType,
  type CompanyFinanceSettings,
  type Prisma,
  type User,
} from "@prisma/client";
import { AuditAction, AuditModule } from "@/app/lib/audit";
import { computeCatalogReservation } from "@/app/lib/catalog/catalog-order-reservation-core";
import {
  CatalogOrderStockError,
  lockCatalogOrderPower,
  recordCatalogReservation,
} from "@/app/lib/catalog/catalog-order-stock";
import { nextProcurementRequestPublicId } from "@/app/lib/procurement-requests";
import { assertAdminNegotiationAllowed } from "@/app/lib/finance/admin-order-negotiate-feature-flags";
import { ORDER_PRICING_MODEL_V2 } from "@/app/lib/finance/negotiate-line-math";
import { roundMoney } from "@/app/lib/finance/tax-calc";
import { lockExtraItems, recordExtraItemMovement } from "@/app/lib/extra-items/stock";
import { billingAudit, type BillingAudit } from "./audit";
import { BillingError } from "./billing-error";
import { billLineKey, buildBillSummary, type BuiltBill, type BuiltBillLine } from "./bill-build";
import { billDaysBetween, parseBillDate } from "./bill-dates";
import { bankDetailsText, companyParty, customerParty } from "./bill-parties";
import type { BillInput, BillLineInput } from "./bill-types";

type Tx = Prisma.TransactionClient;

export const BILL_TX = { maxWait: 15_000, timeout: 120_000 };

export type BillActor = BillingAudit & { userId: string; role: string };

export async function lockBillStock(tx: Tx, powerIds: string[], extraIds: string[]) {
  for (const id of [...new Set(powerIds)].sort()) await lockCatalogOrderPower(tx, id);
  await lockExtraItems(tx, extraIds);
}

export function stockIds(lines: BillLineInput[]) {
  return {
    powerIds: lines.filter((l) => l.kind === "LENS").map((l) => l.itemId),
    extraIds: lines.filter((l) => l.kind === "EXTRA").map((l) => l.itemId),
  };
}

export function assertBillPricing(bill: BuiltBill, input: BillInput, actor: BillActor) {
  assertAdminNegotiationAllowed(actor.role, bill.pricing.adjusted);
  if (!(bill.pricing.totals.grandTotal > 0)) {
    throw new BillingError("The bill total must be greater than zero.", 400, "ZERO_TOTAL");
  }
  if (bill.pricing.belowCost && !input.belowCostConfirmed) {
    throw new BillingError(
      "One or more prices are below purchase cost. Confirm to proceed.",
      409,
      "BELOW_COST_CONFIRM_REQUIRED"
    );
  }
}

export function adjustmentAudit(bill: BuiltBill, input: BillInput) {
  return {
    adjustmentReason: bill.pricing.adjusted ? (input.adjustmentReason ?? "Adjusted on bill") : null,
    belowCost: bill.pricing.belowCost,
    adjustments: bill.lines
      .filter((l) => l.price.adjusted)
      .map((l) => ({
        itemId: l.input.itemId,
        listPrice: l.price.listPrice,
        unitPrice: l.price.unitPrice,
        discountAmount: l.price.discountAmount,
        belowCost: l.price.belowCost,
      })),
  };
}

export function planReservations(bill: BuiltBill, live: boolean) {
  return bill.lines.map((line) => {
    if (line.extra) {
      if (line.available < line.input.quantity) {
        throw new BillingError(
          `${line.itemName}: only ${line.available} available.`,
          409,
          "INSUFFICIENT_STOCK"
        );
      }
      return { line, reservedQuantity: line.input.quantity, shortage: 0 };
    }
    try {
      const r = computeCatalogReservation({
        onHand: line.available,
        blockedQty: 0,
        openReserved: 0,
        quantity: line.input.quantity,
        live,
      });
      return { line, reservedQuantity: r.reservedQuantity, shortage: r.shortage };
    } catch (err) {
      if ((err as { code?: string }).code === "INSUFFICIENT_CATALOG_STOCK") {
        throw new CatalogOrderStockError(
          `${line.itemName} ${line.powerLabel ?? ""}: ${(err as Error).message}`,
          409,
          "INSUFFICIENT_CATALOG_STOCK"
        );
      }
      throw err;
    }
  });
}

export type ReservationPlan = ReturnType<typeof planReservations>;

export function orderHeaderFields(bill: BuiltBill, input: BillInput) {
  const quantity = bill.lines.reduce((s, l) => s + l.input.quantity, 0);
  const totals = bill.pricing.totals;
  return {
    isBill: true,
    billSummary: buildBillSummary(bill.lines.map((l) => l.itemName)),
    lensType: bill.lines.find((l) => l.lensType)?.lensType ?? LensType.SINGLE_VISION,
    quantity,
    unitPrice: roundMoney(totals.taxableAmount / quantity),
    totalAmount: totals.taxableAmount,
    negotiatedDiscountAmount: totals.discountAmount,
    tierCode: bill.quote.tier.code,
    tierDiscountPercent: bill.quote.tier.discountPercent,
    tierDiscountAmount: bill.pricing.tierDiscountAmount,
    pricingModelVersion: ORDER_PRICING_MODEL_V2,
    notes: input.notes,
    deliveryServiceId: input.deliveryServiceId,
  };
}

export async function assertDeliveryService(tx: Tx, id: string | null) {
  if (!id) return;
  const service = await tx.deliveryService.findUnique({ where: { id }, select: { isActive: true } });
  if (!service?.isActive) {
    throw new BillingError("Selected delivery service is not available.", 400, "DELIVERY_INVALID");
  }
}

/** Writes order lines, reservations, and shortage requests. Returns order line ids by bill line key. */
export async function writeBillLines(
  tx: Tx,
  order: { id: string; orderNumber: number | null },
  plan: ReservationPlan,
  actor: BillActor
) {
  const ids = new Map<string, string>();
  for (const { line, reservedQuantity, shortage } of plan) {
    const key = billLineKey(line.input.kind, line.input.itemId);
    if (line.power) {
      const leaf = line.power;
      const v = leaf.lensProductVariant;
      const row = await tx.wholesaleOrderLineItem.create({
        data: {
          orderId: order.id,
          powerKey: leaf.id,
          lensProductPowerId: leaf.id,
          productSkuGroupId: line.skuGroup?.productSkuGroupId ?? null,
          productSkuGroupLabel: line.skuGroup?.productSkuGroupLabel ?? null,
          quantity: line.input.quantity,
          reservedQuantity,
          pickedQuantity: 0,
          unitPrice: line.price.unitPrice,
          totalAmount: line.price.gross,
          sph: leaf.sph,
          cyl: leaf.cyl,
          axis: v.axis,
          add: v.addition?.value ?? null,
          eye: v.eye,
          needsProcurement: shortage > 0,
        },
      });
      ids.set(key, row.id);
      await recordCatalogReservation({
        tx,
        powerId: leaf.id,
        orderId: order.id,
        quantity: reservedQuantity,
        onHand: leaf.quantity,
        actor: actor.actor,
        request: actor.request,
      });
      if (shortage > 0) {
        const pr = await tx.procurementRequest.create({
          data: {
            publicId: await nextProcurementRequestPublicId(tx),
            source: "ORDER_SHORTAGE",
            status: "OPEN",
            lensProductPowerId: leaf.id,
            orderId: order.id,
            requiredQuantity: shortage,
            requestedQuantity: shortage,
            stockAtTrigger: leaf.quantity,
            availableAtTrigger: line.available,
            minStockAtTrigger: leaf.minStock,
            targetStockAtTrigger: leaf.targetStock,
            triggerReason: `Bill order ${order.orderNumber} shortage`,
            createdById: actor.userId,
          },
        });
        await billingAudit(tx, actor, {
          action: AuditAction.PROCUREMENT_REQUEST_CREATED,
          module: AuditModule.INVENTORY,
          entityType: "ProcurementRequest",
          entityId: pr.id,
          message: `Procurement shortage ${shortage} for bill order ${order.orderNumber}`,
          context: { orderId: order.id, lensProductPowerId: leaf.id, quantity: shortage },
        });
      }
    } else if (line.extra) {
      const row = await tx.orderExtraItemLine.create({
        data: {
          orderId: order.id,
          extraItemId: line.extra.id,
          name: line.itemName,
          quantity: line.input.quantity,
          reservedQuantity,
          pickedQuantity: 0,
          unitPrice: line.price.unitPrice,
          totalAmount: line.price.gross,
        },
      });
      ids.set(key, row.id);
      await recordExtraItemMovement(tx, {
        extraItemId: line.extra.id,
        type: ExtraItemMovementType.RESERVED,
        quantity: reservedQuantity,
        delta: 0,
        before: line.extra.quantity,
        orderId: order.id,
        actorUserId: actor.userId,
      });
    }
  }
  return ids;
}

export function invoiceLineData(line: BuiltBillLine, index: number, ids: Map<string, string>) {
  const sourceId = ids.get(billLineKey(line.input.kind, line.input.itemId)) ?? null;
  const isLens = line.input.kind === "LENS";
  return {
    lineNumber: index + 1,
    itemName: line.itemName,
    description: line.description,
    sku: line.sku,
    lensType: isLens ? line.lensType : null,
    lensId: isLens ? line.input.itemId : null,
    powerLabel: line.powerLabel,
    unitLabel: line.unitLabel,
    hsnCode: line.hsnCode,
    gstProfileId: line.gstProfileId,
    gstProfileName: line.gstProfileName,
    quantity: line.input.quantity,
    unitPrice: line.price.invoiceUnitPrice,
    listUnitPrice: line.price.invoiceListUnitPrice,
    discountAmount: line.tax.discountAmount,
    discountPercent: line.price.discountPercent,
    taxableAmount: line.tax.taxableAmount,
    gstRatePercent: line.tax.gstRatePercent,
    cgstAmount: line.tax.cgstAmount,
    sgstAmount: line.tax.sgstAmount,
    igstAmount: line.tax.igstAmount,
    lineTotal: line.tax.lineTotal,
    wholesaleLineItemId: isLens ? sourceId : null,
    extraItemLineId: isLens ? null : sourceId,
  };
}

export function invoiceHeaderData(
  bill: BuiltBill,
  input: BillInput,
  settings: CompanyFinanceSettings,
  customer: User,
  numbering: { number: string; financialYear: string }
) {
  const company = { ...companyParty(settings), ...input.company };
  const party = { ...customerParty(customer), ...input.customer };
  const t = bill.pricing.totals;
  const pos = bill.quote.placeOfSupply;
  const gstinChanged = (party.gstin || null) !== (customer.gstNumber || null);
  return {
    invoiceNumber: numbering.number,
    financialYear: numbering.financialYear,
    issuedAt: parseBillDate(input.billDate)!,
    dueDate: parseBillDate(input.dueDate)!,
    paymentTerms: `${billDaysBetween(input.billDate, input.dueDate)} days`,
    placeOfSupplyState: pos.placeOfSupplyState,
    placeOfSupplyCode: pos.placeOfSupplyCode,
    isInterState: pos.isInterState,
    taxIncomplete: false,
    amount: t.grandTotal,
    grossAmount: t.grossAmount,
    discountAmount: t.discountAmount,
    taxableAmount: t.taxableAmount,
    cgstAmount: t.cgstAmount,
    sgstAmount: t.sgstAmount,
    igstAmount: t.igstAmount,
    roundingAdjustment: t.roundingAdjustment,
    amountPaid: 0,
    amountOutstanding: t.grandTotal,
    companyLegalName: company.name || settings.legalName,
    companyTradeName: company.tradeName || null,
    companyGstin: company.gstin || null,
    companyState: settings.state,
    companyStateCode: settings.stateCode,
    companyAddress: company.address || null,
    companyPhone: company.phone || null,
    companyEmail: company.email || null,
    customerLegalName: party.name || customerParty(customer).name,
    customerGstin: party.gstin || null,
    customerBillingState: customer.billingState || customer.state || pos.placeOfSupplyState,
    customerAddress: party.address || null,
    customerPhone: party.phone || null,
    customerEmail: party.email || null,
    customerTypeSnapshot: gstinChanged
      ? party.gstin
        ? CustomerTaxType.REGISTERED
        : CustomerTaxType.UNREGISTERED
      : customer.customerType,
    footerNotes: (input.footerNotes ?? settings.invoiceFooterNotes) || null,
    bankDetails: (input.bankDetails ?? bankDetailsText(settings)) || null,
  };
}
