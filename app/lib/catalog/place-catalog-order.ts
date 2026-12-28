import {
  CartLineType, LedgerEntryType, LensType, OrderStatus,
  TransactionStatus, TransactionType,
} from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { calculateCatalogReservation, recordCatalogReservation, CatalogOrderStockError } from "./catalog-order-stock";
import { nextProcurementRequestPublicId } from "@/app/lib/procurement-requests";
import { createOriginalPowerVersion } from "@/app/lib/alternate-power-workflow";
import { createInvoiceFromOrder } from "@/app/lib/finance/create-invoice-from-order";
import { assertHardCreditAtCheckout } from "@/app/lib/finance/credit-limit";
import { resolveCustomerPricingTier } from "@/app/lib/finance/pricing-tier";
import { computeNegotiatedOrderLine, NegotiatedPriceError, ORDER_PRICING_MODEL_V2 } from "@/app/lib/finance/negotiate-line-math";
import { roundMoney } from "@/app/lib/finance/tax-calc";
import { assertAdminNegotiationAllowed } from "@/app/lib/finance/admin-order-negotiate-feature-flags";
import { orderTotalFromPairPrice } from "@/app/lib/lens-pricing";
import { resolveCheckoutRedemption, applyOrderRedemption } from "@/app/lib/loyalty/redeem";
import { generateUniqueOrderNumber } from "@/app/lib/order-numbers";
import { dispatchSlotForNow } from "@/app/lib/dispatch-cutoff";
import { resolveOrderAssigneeId, assignmentCreateFields } from "@/app/lib/assign-order-to-employee";
import { resolveOrderAttribution, buildOnBehalfActivityMessage } from "@/app/lib/order-attribution";
import { notifyStaffOfNewOrder } from "@/app/lib/staff-notifications";
import { logOrderActivity } from "@/app/lib/order-activity";
import { AuditAction, AuditModule, recordAuditEvent, type AuditRequestContext } from "@/app/lib/audit";
import { resolveOrderSkuGroupSnapshot } from "./product-sku-group-order-snapshot";

const FAMILY_LENS_TYPE: Record<string, LensType> = {
  SV: LensType.SINGLE_VISION,
  KT: LensType.KRYPTOK,
  V2: LensType.PROGRESSIVE,
};

export async function placeCatalogOrder(input: {
  powerId: string;
  quantity: number;
  live: boolean;
  customerId: string;
  actorId: string;
  actorRole: string;
  checkoutBatchId?: string | null;
  redeemPoints?: number | null;
  deliveryServiceId?: string | null;
  notes?: string | null;
  pairUnitPrice?: number | null;
  negotiatedDiscountAmount?: number | null;
  negotiatedDiscountPercent?: number | null;
  negotiationReason?: string | null;
  negotiationBelowCostConfirmed?: boolean;
  /** List pair price the admin quote displayed; when echoed, drift inside the tx → 409. */
  expectedListPairPrice?: number | null;
  request?: AuditRequestContext | null;
  /** Wholesale matrix cells use the same atomic LIVE stock path, one order per cell. */
  lineType?: "WHOLESALE";
  powerKey?: string;
}) {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new CatalogOrderStockError("Quantity must be a positive whole number.", 400, "INVALID_QUANTITY");
  }
  const requestedNegotiation = input.pairUnitPrice !== undefined ||
    input.negotiatedDiscountAmount !== undefined || input.negotiatedDiscountPercent !== undefined;
  if (input.lineType === "WHOLESALE" && requestedNegotiation) {
    throw new NegotiatedPriceError("Wholesale negotiation is not part of Finance V1.");
  }
  assertAdminNegotiationAllowed(input.actorRole, requestedNegotiation);
  const negotiationReason = input.negotiationReason?.trim().slice(0, 300) || null;
  if (requestedNegotiation && !negotiationReason) {
    throw new NegotiatedPriceError(
      "A reason is required for a negotiated price.",
      "NEGOTIATION_REASON_REQUIRED",
      400
    );
  }
  const [quote, quoteGroup] = await Promise.all([
    prisma.lensProductPower.findUnique({
      where: { id: input.powerId },
      select: { lensProductVariant: { select: { sellingPrice: true } } },
    }),
    resolveOrderSkuGroupSnapshot(input.powerId),
  ]);
  const quotePrice = quote
    ? (quoteGroup?.listPairPrice ?? Number(quote.lensProductVariant.sellingPrice))
    : 0;
  if (!(quotePrice > 0)) {
    throw new CatalogOrderStockError("A priced catalog power is required.", 400, "POWER_NOT_PRICED");
  }
  if (input.deliveryServiceId) {
    const service = await prisma.deliveryService.findUnique({
      where: { id: input.deliveryServiceId }, select: { isActive: true },
    });
    if (!service?.isActive) {
      throw new CatalogOrderStockError("Selected delivery service is not available.", 400, "DELIVERY_INVALID");
    }
  }
  const tierDefinition = await resolveCustomerPricingTier(input.customerId);
  const quoted = computeNegotiatedOrderLine({
    listPairPrice: quotePrice,
    pairUnitPrice: input.pairUnitPrice,
    pieceQuantity: input.quantity,
    tier: tierDefinition,
    discountAmount: input.negotiatedDiscountAmount,
    discountPercent: input.negotiatedDiscountPercent,
  });
  const customer = await prisma.user.findUnique({
    where: { id: input.customerId },
    select: { id: true, name: true, businessName: true, email: true, accountAction: true, creditAllowed: true, creditLimit: true },
  });
  if (!customer) throw new CatalogOrderStockError("Customer not found.", 404, "CUSTOMER_NOT_FOUND");
  const batchId = input.checkoutBatchId?.trim().slice(0, 64) || null;
  const assigneeId = await resolveOrderAssigneeId({ checkoutBatchId: batchId });
  const cutoff = await dispatchSlotForNow();
  const orderNumber = await generateUniqueOrderNumber();
  const attribution = resolveOrderAttribution({
    session: { role: input.actorRole, userId: input.actorId },
    customerUserId: input.customerId,
  });
  const actor = await prisma.user.findUnique({
    where: { id: input.actorId }, select: { name: true, email: true },
  });
  const actorName = actor?.name?.trim() || actor?.email || null;
  const auditActor = { actorType: "HUMAN" as const, actorUserId: input.actorId, actorName };
  const customerLabel = customer.businessName?.trim() || customer.name?.trim() || customer.email || "A customer";

  const created = await prisma.$transaction(async (tx) => {
    // Serialize credit checks per customer, then read authoritative values (I-16).
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${input.customerId} FOR UPDATE`;
    const lockedCustomer = await tx.user.findUnique({
      where: { id: input.customerId },
      select: { id: true, accountAction: true, creditAllowed: true, creditLimit: true },
    });
    if (!lockedCustomer) {
      throw new CatalogOrderStockError("Customer not found.", 404, "CUSTOMER_NOT_FOUND");
    }
    const { leaf, available, reservedQuantity } = await calculateCatalogReservation(
      tx, input.powerId, input.quantity, input.live
    );
    const lensType = FAMILY_LENS_TYPE[leaf.lensProductVariant.product.family.code];
    if (!lensType) throw new CatalogOrderStockError("Unsupported catalog family.", 400, "FAMILY_UNSUPPORTED");
    // Single list-price rule (I-10): active group price if present, else variant price.
    // A group/variant price mismatch is data drift, not a dead order.
    const skuGroupSnap = await resolveOrderSkuGroupSnapshot(leaf.id, tx);
    const price = Number(leaf.lensProductVariant.sellingPrice);
    if (!skuGroupSnap && !(price > 0)) {
      throw new CatalogOrderStockError("A priced catalog power is required.", 400, "POWER_NOT_PRICED");
    }
    const listPairPrice = skuGroupSnap?.listPairPrice ?? price;
    if (!(listPairPrice > 0)) {
      throw new CatalogOrderStockError("Catalog list price is invalid.", 409, "PRICE_CHANGED");
    }
    if (skuGroupSnap?.listPairPrice != null && skuGroupSnap.listPairPrice !== price) {
      console.warn(
        `[catalog-price-drift] group ${skuGroupSnap.productSkuGroupId} list ${skuGroupSnap.listPairPrice} != variant ${price} (power ${leaf.id})`
      );
    }
    // Mid-flight drift check against what the admin quote displayed, when echoed.
    if (
      input.expectedListPairPrice != null &&
      roundMoney(Number(input.expectedListPairPrice)) !== roundMoney(listPairPrice)
    ) {
      throw new CatalogOrderStockError("Catalog price changed. Review the order and retry.", 409, "PRICE_CHANGED");
    }
    const pricing = computeNegotiatedOrderLine({
      listPairPrice, pairUnitPrice: input.pairUnitPrice, pieceQuantity: input.quantity,
      tier: tierDefinition, discountAmount: input.negotiatedDiscountAmount,
      discountPercent: input.negotiatedDiscountPercent,
    });
    // D7: below-cost gate for negotiated lines only (warn + confirm + audit).
    const purchasePrice = Number(leaf.lensProductVariant.purchasePrice ?? 0);
    const netPerPair = pricing.taxableBeforeLoyalty / (input.quantity / 2);
    const belowCost = requestedNegotiation && purchasePrice > 0 && netPerPair < purchasePrice;
    if (belowCost && input.negotiationBelowCostConfirmed !== true) {
      throw new NegotiatedPriceError(
        "This price is below purchase cost. Confirm to proceed.",
        "BELOW_COST_CONFIRM_REQUIRED",
        409
      );
    }
    // Hard credit gate inside the tx, after the per-customer lock (I-16).
    const credit = await assertHardCreditAtCheckout(lockedCustomer, pricing.taxableBeforeLoyalty, tx);
    if (!credit.ok) throw new CatalogOrderStockError(credit.message, 403, "CREDIT_LIMIT");
    const needsProcurement = reservedQuantity < input.quantity;
    const redemption = await resolveCheckoutRedemption({
      customerId: input.customerId,
      redeemPoints: input.actorRole === "CUSTOMER" ? input.redeemPoints : null,
      orderGross: pricing.taxableBeforeLoyalty,
      db: tx,
    });
    if (redemption.error) throw new CatalogOrderStockError(redemption.error, 400, "LOYALTY_INVALID");

    const reference = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const transaction = await tx.transaction.create({
      data: {
        reference, amount: pricing.taxableBeforeLoyalty, currency: "INR", type: TransactionType.CREDIT,
        status: TransactionStatus.COMPLETED, description: `Sale for order: ${reference}`, userId: input.actorId,
      },
    });
    await tx.ledgerEntry.create({
      data: {
        transactionId: transaction.id, entryType: LedgerEntryType.CREDIT,
        amount: pricing.taxableBeforeLoyalty, description: `Sale for order: ${reference}`,
      },
    });

    const order = await tx.order.create({
      data: {
        orderNumber, checkoutBatchId: batchId, userId: input.customerId,
        ...assignmentCreateFields(assigneeId), ...attribution,
        lineType: input.lineType === "WHOLESALE" ? CartLineType.WHOLESALE : CartLineType.RETAIL,
        lensType, lensProductPowerId: leaf.id,
        productSkuGroupId: skuGroupSnap?.productSkuGroupId ?? null,
        productSkuGroupLabel: skuGroupSnap?.productSkuGroupLabel ?? null,
        quantity: input.quantity, reservedQuantity, pickedQuantity: 0,
        unitPrice: pricing.pairUnitPrice, totalAmount: pricing.taxableBeforeLoyalty,
        listUnitPrice: input.lineType === "WHOLESALE" ? null : pricing.listPairPrice,
        negotiatedDiscountAmount: input.lineType === "WHOLESALE" ? 0 : pricing.negotiatedDiscountAmount,
        negotiatedDiscountPercent: input.lineType === "WHOLESALE" ? null : pricing.negotiatedDiscountPercent,
        tierCode: pricing.tier.tierCode, tierDiscountPercent: pricing.tier.tierDiscountPercent,
        tierDiscountAmount: pricing.tier.tierDiscountAmount,
        pricingModelVersion: input.lineType === "WHOLESALE" ? 1 : ORDER_PRICING_MODEL_V2,
        sph: leaf.sph, cyl: leaf.cyl, axis: leaf.lensProductVariant.axis,
        add: leaf.lensProductVariant.addition?.value ?? null, eye: leaf.lensProductVariant.eye,
        status: needsProcurement ? OrderStatus.AWAITING_PROCUREMENT : OrderStatus.PENDING,
        notes: input.notes?.trim() || null, transactionId: transaction.id,
        deliveryServiceId: input.deliveryServiceId || null,
        ...cutoff,
      },
    });
    if (input.lineType === "WHOLESALE") {
      await tx.wholesaleOrderLineItem.create({
        data: {
          orderId: order.id,
          powerKey: input.powerKey?.trim() || leaf.id,
          lensProductPowerId: leaf.id,
          productSkuGroupId: skuGroupSnap?.productSkuGroupId ?? null,
          productSkuGroupLabel: skuGroupSnap?.productSkuGroupLabel ?? null,
          quantity: input.quantity,
          reservedQuantity,
          unitPrice: listPairPrice,
          totalAmount: orderTotalFromPairPrice(listPairPrice, input.quantity),
          sph: leaf.sph,
          cyl: leaf.cyl,
          axis: leaf.lensProductVariant.axis,
          add: leaf.lensProductVariant.addition?.value ?? null,
          needsProcurement,
        },
      });
    } else {
      await createOriginalPowerVersion(tx, order, input.actorId);
    }
    await recordCatalogReservation({
      tx, powerId: leaf.id, orderId: order.id, quantity: reservedQuantity,
      onHand: leaf.quantity, actor: auditActor, request: input.request,
    });
    if (needsProcurement) {
      const shortage = input.quantity - reservedQuantity;
      const pr = await tx.procurementRequest.create({
        data: {
          publicId: await nextProcurementRequestPublicId(tx), source: "ORDER_SHORTAGE",
          status: "OPEN", lensProductPowerId: leaf.id, orderId: order.id,
          requiredQuantity: shortage, requestedQuantity: shortage,
          stockAtTrigger: leaf.quantity, availableAtTrigger: available,
          minStockAtTrigger: leaf.minStock, targetStockAtTrigger: leaf.targetStock,
          triggerReason: `Order ${order.orderNumber} shortage`, createdById: input.actorId,
        },
      });
      await recordAuditEvent(tx, {
        action: AuditAction.PROCUREMENT_REQUEST_CREATED, module: AuditModule.INVENTORY,
        entityType: "ProcurementRequest", entityId: pr.id, actor: auditActor,
        request: input.request ?? null,
        context: { orderId: order.id, lensProductPowerId: leaf.id, quantity: shortage },
        activityMessage: `Procurement shortage ${shortage} for catalog order ${order.orderNumber}`,
      });
    }
    const { invoiceId } = await createInvoiceFromOrder({
      orderId: order.id, loyaltyDiscount: redemption.loyaltyDiscount, tx,
    });
    await applyOrderRedemption({
      customerId: input.customerId, orderId: order.id, invoiceId,
      loyaltyDiscount: redemption.loyaltyDiscount, db: tx,
    });
    const message = buildOnBehalfActivityMessage({
      orderNumber: order.orderNumber, orderId: order.id, customerLabel,
      sessionRole: input.actorRole, actorLabel: actorName,
    });
    await recordAuditEvent(tx, {
      action: AuditAction.ORDER_CREATED, module: AuditModule.ORDER,
      entityType: "Order", entityId: order.id, actor: auditActor,
      request: input.request ?? null,
      context: {
        orderNumber, lensProductPowerId: leaf.id, quantity: input.quantity, reservedQuantity,
        listUnitPrice: pricing.listPairPrice,
        unitPrice: pricing.pairUnitPrice,
        tierCode: pricing.tier.tierCode,
        tierDiscountAmount: pricing.tier.tierDiscountAmount,
        negotiatedDiscountAmount: pricing.negotiatedDiscountAmount,
        negotiatedDiscountPercent: pricing.negotiatedDiscountPercent,
        negotiationReason,
        belowCost,
        groupId: skuGroupSnap?.productSkuGroupId ?? null,
        groupLabel: skuGroupSnap?.productSkuGroupLabel ?? null,
      },
      relatedRefs: { transactionId: transaction.id },
      activityMessage: message,
    });
    if (attribution.placedByUserId) {
      await logOrderActivity(tx, {
        orderId: order.id, actorUserId: input.actorId, action: "ORDER_CREATED_ON_BEHALF",
        message, metadata: { orderSource: attribution.orderSource, customerUserId: input.customerId },
      });
    }
    return { order, transaction, invoiceId, needsProcurement };
  }, { maxWait: 10_000, timeout: 60_000 });

  await notifyStaffOfNewOrder(created.order.id, customerLabel, assigneeId).catch((error) => {
    console.error("Catalog order staff notification failed:", error);
  });
  return created;
}
