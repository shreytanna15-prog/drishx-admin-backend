import {
  CartLineType, LedgerEntryType, LensType, OrderStatus,
  TransactionStatus, TransactionType,
  type CartReservation,
} from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { computeCatalogReservation } from "./catalog-order-reservation-core";
import {
  assertSellableCatalogPower, CatalogOrderStockError, lockCatalogOrderPower, recordCatalogReservation,
} from "./catalog-order-stock";
import { getCatalogReservedForPowers } from "./catalog-stock-position";
import { resolveOrderSkuGroupSnapshots } from "./product-sku-group-order-snapshot";
import { orderTotalFromPairPrice } from "@/app/lib/lens-pricing";
import { resolveCustomerPricingTier, buildOrderTierSnapshot } from "@/app/lib/finance/pricing-tier";
import { roundMoney } from "@/app/lib/finance/tax-calc";
import { assertHardCreditAtCheckout } from "@/app/lib/finance/credit-limit";
import { createInvoiceFromOrder } from "@/app/lib/finance/create-invoice-from-order";
import { resolveCheckoutRedemption, applyOrderRedemption } from "@/app/lib/loyalty/redeem";
import { generateUniqueOrderNumber } from "@/app/lib/order-numbers";
import { resolveOrderAssigneeId, assignmentCreateFields } from "@/app/lib/assign-order-to-employee";
import { resolveOrderAttribution, buildOnBehalfActivityMessage } from "@/app/lib/order-attribution";
import { dispatchSlotForNow } from "@/app/lib/dispatch-cutoff";
import { notifyStaffOfNewOrder } from "@/app/lib/staff-notifications";
import { logOrderActivity } from "@/app/lib/order-activity";
import { nextProcurementRequestPublicId } from "@/app/lib/procurement-requests";
import { AuditAction, AuditModule, recordAuditEvent, type AuditRequestContext } from "@/app/lib/audit";

const FAMILY_LENS_TYPE: Record<string, LensType> = {
  SV: LensType.SINGLE_VISION,
  KT: LensType.KRYPTOK,
  V2: LensType.PROGRESSIVE,
};

/**
 * One wholesale order containing many catalog power cells (no legacy lens identity).
 * LIVE orders require every cell to be fully covered; non-live cells may raise a shortage.
 */
export async function placeCatalogWholesaleBatch(input: {
  rows: CartReservation[];
  productId: string;
  customerId: string;
  actorId: string;
  actorRole: string;
  live: boolean;
  checkoutBatchId?: string | null;
  redeemPoints?: number | null;
  deliveryServiceId?: string | null;
  notes?: string | null;
  request?: AuditRequestContext | null;
}) {
  const ids = input.rows
    .map((row) => row.lensProductPowerId)
    .filter((id): id is string => Boolean(id));
  if (ids.length !== input.rows.length || ids.length === 0 || new Set(ids).size !== ids.length) {
    throw new CatalogOrderStockError(
      "Each wholesale cell needs a distinct catalog power.", 400, "POWER_NOT_FOUND"
    );
  }
  for (const row of input.rows) {
    if (!Number.isInteger(row.quantity) || row.quantity <= 0) {
      throw new CatalogOrderStockError(
        "Wholesale cell quantity must be a positive whole number.", 400, "INVALID_QUANTITY"
      );
    }
  }
  if (input.deliveryServiceId) {
    const service = await prisma.deliveryService.findUnique({
      where: { id: input.deliveryServiceId }, select: { isActive: true },
    });
    if (!service?.isActive) {
      throw new CatalogOrderStockError("Selected delivery service is not available.", 400, "DELIVERY_INVALID");
    }
  }

  const tier = await resolveCustomerPricingTier(input.customerId);
  const customer = await prisma.user.findUnique({
    where: { id: input.customerId },
    select: {
      id: true, name: true, businessName: true, email: true,
      accountAction: true, creditAllowed: true, creditLimit: true,
    },
  });
  if (!customer) throw new CatalogOrderStockError("Customer not found.", 404, "CUSTOMER_NOT_FOUND");
  const actorUser = await prisma.user.findUnique({
    where: { id: input.actorId }, select: { name: true, email: true },
  });
  const actorName = actorUser?.name?.trim() || actorUser?.email || null;
  const auditActor = { actorType: "HUMAN" as const, actorUserId: input.actorId, actorName };
  const assignedToId = await resolveOrderAssigneeId({ checkoutBatchId: input.checkoutBatchId ?? null });
  const orderNumber = await generateUniqueOrderNumber();
  const cutoff = await dispatchSlotForNow();
  const attribution = resolveOrderAttribution({
    session: { role: input.actorRole, userId: input.actorId },
    customerUserId: input.customerId,
  });
  const batchId = input.checkoutBatchId?.trim().slice(0, 64) || null;
  const customerLabel =
    customer.businessName?.trim() || customer.name?.trim() || customer.email || "A customer";

  const created = await prisma.$transaction(async (tx) => {
    // Sort locks to avoid lock-order deadlocks across simultaneous matrix checkouts.
    const leaves = new Map<string, Awaited<ReturnType<typeof lockCatalogOrderPower>>>();
    for (const id of [...ids].sort()) {
      const leaf = await lockCatalogOrderPower(tx, id);
      assertSellableCatalogPower(leaf);
      leaves.set(id, leaf);
    }
    const committed = await getCatalogReservedForPowers(ids, tx);
    const skuGroups = await resolveOrderSkuGroupSnapshots(ids, tx);

    const lines = input.rows.map((row) => {
      const leaf = leaves.get(row.lensProductPowerId!)!;
      if (leaf.lensProductVariant.product.id !== input.productId) {
        throw new CatalogOrderStockError(
          "Wholesale powers must belong to the selected product.", 400, "POWER_NOT_FOUND"
        );
      }
      const lensType = FAMILY_LENS_TYPE[leaf.lensProductVariant.product.family.code];
      if (!lensType) {
        throw new CatalogOrderStockError("Unsupported catalog family.", 400, "FAMILY_UNSUPPORTED");
      }
      const skuGroup = skuGroups.get(leaf.id) ?? null;
      const price = skuGroup?.listPairPrice ?? Number(leaf.lensProductVariant.sellingPrice);
      if (!(price > 0)) {
        throw new CatalogOrderStockError("Catalog power is not priced.", 400, "POWER_NOT_PRICED");
      }
      let reservation: ReturnType<typeof computeCatalogReservation>;
      try {
        reservation = computeCatalogReservation({
          onHand: leaf.quantity,
          blockedQty: leaf.blockedQty,
          openReserved: committed.get(leaf.id) ?? 0,
          quantity: row.quantity,
          live: input.live,
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === "INSUFFICIENT_CATALOG_STOCK") {
          throw new CatalogOrderStockError(
            `SPH ${leaf.sph} / CYL ${leaf.cyl}: ${(err as Error).message}`,
            409, "INSUFFICIENT_CATALOG_STOCK"
          );
        }
        throw err;
      }
      const amount = orderTotalFromPairPrice(price, row.quantity);
      return { row, leaf, lensType, price, amount, reservation, skuGroup };
    });

    const totalAmount = lines.reduce((sum, line) => sum + line.amount, 0);
    const snapshot = buildOrderTierSnapshot(tier, totalAmount);
    const credit = await assertHardCreditAtCheckout(customer, snapshot.totalAfterTier);
    if (!credit.ok) throw new CatalogOrderStockError(credit.message, 403, "CREDIT_LIMIT");
    const redemption = await resolveCheckoutRedemption({
      customerId: input.customerId,
      redeemPoints: input.actorRole === "CUSTOMER" ? (input.redeemPoints ?? null) : null,
      orderGross: snapshot.totalAfterTier,
      db: tx,
    });
    if (redemption.error) {
      throw new CatalogOrderStockError(redemption.error, 400, "LOYALTY_INVALID");
    }

    const totalQuantity = lines.reduce((sum, line) => sum + line.row.quantity, 0);
    const reservedTotal = lines.reduce((sum, line) => sum + line.reservation.reservedQuantity, 0);
    const needsProcurement = lines.some((line) => line.reservation.shortage > 0);
    const reference = `ORD-W-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const transaction = await tx.transaction.create({
      data: {
        reference, amount: snapshot.totalAfterTier, currency: "INR",
        type: TransactionType.CREDIT, status: TransactionStatus.COMPLETED,
        description: `Sale for order: ${reference}`, userId: input.actorId,
      },
    });
    await tx.ledgerEntry.create({
      data: {
        transactionId: transaction.id, entryType: LedgerEntryType.CREDIT,
        amount: snapshot.totalAfterTier, description: `Sale for order: ${reference}`,
      },
    });

    const order = await tx.order.create({
      data: {
        orderNumber, checkoutBatchId: batchId, userId: input.customerId,
        ...assignmentCreateFields(assignedToId), ...attribution,
        lineType: CartLineType.WHOLESALE, lensType: lines[0]!.lensType,
        quantity: totalQuantity, reservedQuantity: reservedTotal, pickedQuantity: 0,
        // Header is identity only for wholesale (lensProductPowerId stays null for
        // reserved math). unitPrice is a per-piece average so reports never mistake
        // the first line's price for the whole order price (I-20).
        unitPrice: totalQuantity > 0 ? roundMoney(Number(snapshot.totalAfterTier) / totalQuantity) : 0,
        totalAmount: snapshot.totalAfterTier,
        tierCode: snapshot.tierCode, tierDiscountPercent: snapshot.tierDiscountPercent,
        tierDiscountAmount: snapshot.tierDiscountAmount,
        status: needsProcurement ? OrderStatus.AWAITING_PROCUREMENT : OrderStatus.PENDING,
        notes: input.notes?.trim() || null,
        deliveryServiceId: input.deliveryServiceId || null,
        transactionId: transaction.id, ...cutoff,
      },
    });

    await tx.wholesaleOrderLineItem.createMany({
      data: lines.map(({ row, leaf, price, amount, reservation, skuGroup }) => ({
        orderId: order.id, powerKey: row.cartLineKey, lensProductPowerId: leaf.id,
        productSkuGroupId: skuGroup?.productSkuGroupId ?? null,
        productSkuGroupLabel: skuGroup?.productSkuGroupLabel ?? null,
        quantity: row.quantity, reservedQuantity: reservation.reservedQuantity,
        pickedQuantity: 0, unitPrice: price, totalAmount: amount,
        sph: leaf.sph, cyl: leaf.cyl, axis: leaf.lensProductVariant.axis,
        add: leaf.lensProductVariant.addition?.value ?? null,
        eye: leaf.lensProductVariant.eye,
        needsProcurement: reservation.shortage > 0,
      })),
    });

    for (const { leaf, reservation } of lines) {
      if (reservation.reservedQuantity > 0) {
        await recordCatalogReservation({
          tx, powerId: leaf.id, orderId: order.id,
          quantity: reservation.reservedQuantity, onHand: leaf.quantity,
          actor: auditActor, request: input.request,
        });
      }
      if (reservation.shortage > 0) {
        const pr = await tx.procurementRequest.create({
          data: {
            publicId: await nextProcurementRequestPublicId(tx),
            source: "ORDER_SHORTAGE", status: "OPEN",
            lensProductPowerId: leaf.id, orderId: order.id,
            requiredQuantity: reservation.shortage, requestedQuantity: reservation.shortage,
            stockAtTrigger: leaf.quantity, availableAtTrigger: reservation.available,
            minStockAtTrigger: leaf.minStock, targetStockAtTrigger: leaf.targetStock,
            triggerReason: `Order ${order.orderNumber} shortage`,
            createdById: input.actorId,
          },
        });
        await recordAuditEvent(tx, {
          action: AuditAction.PROCUREMENT_REQUEST_CREATED, module: AuditModule.INVENTORY,
          entityType: "ProcurementRequest", entityId: pr.id, actor: auditActor,
          request: input.request ?? null,
          context: { orderId: order.id, lensProductPowerId: leaf.id, quantity: reservation.shortage },
          activityMessage: `Procurement shortage ${reservation.shortage} for catalog order ${order.orderNumber}`,
        });
      }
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
        orderNumber, productId: input.productId, powerIds: ids,
        quantity: totalQuantity, reservedQuantity: reservedTotal,
      },
      relatedRefs: { transactionId: transaction.id },
      activityMessage: message,
    });
    if (attribution.placedByUserId) {
      await logOrderActivity(tx, {
        orderId: order.id, actorUserId: input.actorId,
        action: "ORDER_CREATED_ON_BEHALF",
        message,
        metadata: { orderSource: attribution.orderSource, customerUserId: input.customerId },
      });
    }
    return {
      order,
      lineItemCount: lines.length,
      procurementCount: lines.filter((line) => line.reservation.shortage > 0).length,
    };
  }, { maxWait: 10_000, timeout: 120_000 });

  await notifyStaffOfNewOrder(created.order.id, `${customerLabel} (wholesale batch)`, assignedToId)
    .catch((error) => {
      console.error("Catalog wholesale staff notification failed:", error);
    });
  return created;
}
