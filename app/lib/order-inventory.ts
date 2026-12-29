import { CartLineType, LensType, OrderStatus, PowerVersionStatus, Prisma, type Order } from "@prisma/client";
import { prisma } from "./prisma";
import { logOrderActivity } from "./order-activity";
import { planWholesaleLinePick } from "./catalog/wholesale-line-pick-plan";
import { decrementLensStock, incrementLensStock } from "./cart-reservations";
import {
  AuditAction,
  AuditModule,
  recordAuditEvent,
  systemActor,
  type AuditActor,
  type AuditRequestContext,
} from "./audit";
import { singleChange } from "./audit/diff";
import {
  cancelCatalogOrderStock,
  cancelCatalogWholesaleLineStock,
  changeCatalogOrderPicked,
  changeCatalogWholesaleLinePicked,
  CatalogOrderStockError,
  lockCatalogOrderPower,
  recordCatalogReservation,
  type CatalogWholesaleLine,
} from "./catalog/catalog-order-stock";
import { getCatalogReservedForPowers } from "./catalog/catalog-stock-position";
import {
  asStockError,
  billStockTotals,
  loadBillStockLines,
  pickBillLines,
  restoreBillLines,
} from "./billing/bill-stock";
import { changeExtraItemLinePicked } from "./extra-items/stock";

export type StockAuditOptions = {
  actorUserId?: string;
  actorName?: string;
  orderId?: string;
  request?: AuditRequestContext | null;
};

function stockAuditPayload<M extends "STOCK_PICKED" | "STOCK_DECREMENTED" | "STOCK_RESTORED" | "STOCK_INCREMENTED">(
  opts: StockAuditOptions | undefined,
  movementType: M
) {
  if (!opts) return undefined;
  return {
    actorUserId: opts.actorUserId,
    actorName: opts.actorName,
    orderId: opts.orderId,
    movementType,
    request: opts.request,
  };
}

/** Order statuses that hold reserved (not yet picked) stock. */
export const ACTIVE_RESERVATION_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.PICKING,
  OrderStatus.PACKED,
  OrderStatus.DISPATCHED,
  OrderStatus.PARTIALLY_FULFILLED,
  OrderStatus.AWAITING_PROCUREMENT,
];

function lensIdField(lensType: LensType): "singleVisionLensId" | "kryptokLensId" | "progressiveLensId" {
  if (lensType === LensType.SINGLE_VISION) return "singleVisionLensId";
  if (lensType === LensType.KRYPTOK) return "kryptokLensId";
  return "progressiveLensId";
}

export function getOrderLensId(order: Pick<Order, "lensType" | "singleVisionLensId" | "kryptokLensId" | "progressiveLensId">): string | null {
  if (order.lensType === LensType.SINGLE_VISION) return order.singleVisionLensId;
  if (order.lensType === LensType.KRYPTOK) return order.kryptokLensId;
  if (order.lensType === LensType.PROGRESSIVE) return order.progressiveLensId;
  return null;
}

type WholesaleOrderShape = Pick<
  Order,
  "id" | "lineType" | "lensType" | "singleVisionLensId" | "kryptokLensId" | "progressiveLensId" | "lensProductPowerId"
>;

/**
 * Grouped catalog wholesale orders carry their stock intent on
 * WholesaleOrderLineItem rows instead of one order-level power id.
 */
async function loadCatalogWholesaleLines(
  orderId: string,
  db: Prisma.TransactionClient | typeof prisma = prisma
): Promise<CatalogWholesaleLine[]> {
  return db.wholesaleOrderLineItem.findMany({
    where: { orderId, lensProductPowerId: { not: null } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true, orderId: true, lensProductPowerId: true,
      quantity: true, reservedQuantity: true, pickedQuantity: true,
    },
  });
}

function isCatalogNativeWholesale(
  order: WholesaleOrderShape,
  lines: readonly CatalogWholesaleLine[]
): boolean {
  return (
    order.lineType === CartLineType.WHOLESALE &&
    !order.lensProductPowerId &&
    !getOrderLensId(order) &&
    lines.length > 0
  );
}

/** Units still held against inventory for open orders (reserved but not yet picked). */
export async function getCommittedQuantity(lensType: LensType, lensId: string): Promise<number> {
  const field = lensIdField(lensType);
  const orders = await prisma.order.findMany({
    where: {
      lensType,
      [field]: lensId,
      status: { in: ACTIVE_RESERVATION_STATUSES },
    },
    select: { reservedQuantity: true, pickedQuantity: true },
  });

  return orders.reduce(
    (sum, row) => sum + Math.max(0, row.reservedQuantity - row.pickedQuantity),
    0
  );
}

export async function getAvailableQuantity(lensType: LensType, lensId: string, onHand: number): Promise<number> {
  const committed = await getCommittedQuantity(lensType, lensId);
  return Math.max(0, onHand - committed);
}

/** Allocate stock when an order is placed (no physical decrement yet). */
export async function computeOrderReservedQuantity(
  lensType: LensType,
  lensId: string,
  onHand: number,
  orderQty: number
): Promise<number> {
  const available = await getAvailableQuantity(lensType, lensId, onHand);
  return Math.min(orderQty, available);
}

/** Decrement lens stock when staff marks the line packed / picked. */
export async function fulfillOrderPick(
  order: Order,
  audit?: StockAuditOptions
): Promise<Order> {
  if (order.lensProductPowerId || order.isBill) {
    return setOrderPickedQuantity(order, order.reservedQuantity, audit);
  }
  if (order.lineType === CartLineType.WHOLESALE && !getOrderLensId(order)) {
    const wholesaleLines = await loadCatalogWholesaleLines(order.id);
    if (isCatalogNativeWholesale(order, wholesaleLines)) {
      return setOrderPickedQuantity(order, order.reservedQuantity, audit);
    }
  }
  const lensId = getOrderLensId(order);
  const toPick = Math.max(0, order.reservedQuantity - order.pickedQuantity);
  if (!lensId || toPick <= 0) {
    return order;
  }

  await decrementLensStock(
    order.lensType,
    lensId,
    toPick,
    stockAuditPayload(audit, "STOCK_PICKED")
  );
  const updated = await prisma.order.update({
    where: { id: order.id },
    data: { pickedQuantity: order.pickedQuantity + toPick },
  });
  if (updated.lineType === "RETAIL") {
    await prisma.orderPowerVersion.updateMany({
      where: { orderId: updated.id, status: PowerVersionStatus.ACTIVE },
      data: {
        pickedQuantity: updated.pickedQuantity,
        reservedQuantity: updated.reservedQuantity,
      },
    });
  }
  return updated;
}

/** Set picked units for a line (adjusts lens stock by the delta). */
export async function setOrderPickedQuantity(
  order: Order,
  newPickedQuantity: number,
  audit?: StockAuditOptions,
  orderUpdate?: Prisma.OrderUpdateInput
): Promise<Order> {
  return prisma.$transaction(async (tx) => {
    // Serialize picks against the same order; any freeze rejection rolls back
    // both the legacy stock movement and the catalog blocked balance.
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;
    const current = await tx.order.findUnique({ where: { id: order.id } });
    if (!current) throw new Error("Order not found.");
    if (current.isBill) {
      if (current.status === OrderStatus.CANCELLED) {
        throw new CatalogOrderStockError("This bill is cancelled.", 409, "ORDER_CANCELLED");
      }
      if (orderUpdate?.status && current.status !== order.status) {
        throw new CatalogOrderStockError("This bill changed. Reload it and try again.", 409, "ORDER_CHANGED");
      }
      const target = Math.max(0, Math.min(current.quantity, Math.floor(newPickedQuantity)));
      const pickedQuantity = await pickBillLines(tx, current.id, target, billStockActor(audit));
      return tx.order.update({ where: { id: current.id }, data: { ...orderUpdate, pickedQuantity } });
    }
    const lensId = getOrderLensId(current);
    const clamped = Math.max(0, Math.min(current.quantity, Math.floor(newPickedQuantity)));
    const delta = clamped - current.pickedQuantity;
    const wholesaleCandidate =
      current.lineType === CartLineType.WHOLESALE && !current.lensProductPowerId && !lensId;
    // Wholesale always reconciles its lines even when the order total is unchanged,
    // so legacy order-level picks cannot strand line reservations.
    if (delta === 0 && !orderUpdate && !wholesaleCandidate) return current;

    const wholesaleLines = wholesaleCandidate
      ? await loadCatalogWholesaleLines(current.id, tx)
      : [];

    let pickedForOrder = clamped;
    if (isCatalogNativeWholesale(current, wholesaleLines)) {
      // Distribute the order-level pick across lines (cart order, capped by
      // each line's own reservation) so catalog stock moves per power.
      let remaining = clamped;
      pickedForOrder = 0;
      for (const line of wholesaleLines) {
        const lineTarget = Math.max(0, Math.min(line.reservedQuantity, remaining));
        remaining -= lineTarget;
        pickedForOrder += lineTarget;
        await changeCatalogWholesaleLinePicked({
          tx,
          line,
          newPickedQuantity: lineTarget,
          actor: audit?.actorUserId
            ? { actorType: "HUMAN", actorUserId: audit.actorUserId, actorName: audit.actorName ?? null }
            : systemActor(),
          request: audit?.request,
        });
      }
    } else if (current.lensProductPowerId) {
      await changeCatalogOrderPicked({
        tx,
        order: current,
        newPickedQuantity: clamped,
        actor: audit?.actorUserId
          ? { actorType: "HUMAN", actorUserId: audit.actorUserId, actorName: audit.actorName ?? null }
          : systemActor(),
        request: audit?.request,
      });
    } else if (lensId) {
      if (delta > 0) {
        await decrementLensStock(
          current.lensType,
          lensId,
          delta,
          stockAuditPayload(audit, "STOCK_PICKED"),
          tx
        );
      } else {
        await incrementLensStock(
          current.lensType,
          lensId,
          -delta,
          stockAuditPayload(audit, "STOCK_RESTORED"),
          tx
        );
      }
    }

    const prevShort = Math.max(0, current.quantity - current.pickedQuantity);
    const addedShort = Math.max(0, current.quantity - clamped) - prevShort;
    if (addedShort > 0 && lensId && !current.lensProductPowerId) {
      const { incrementCatalogBlockedByLegacyLens } = await import(
        "@/app/lib/catalog/catalog-stock-block"
      );
      await incrementCatalogBlockedByLegacyLens({
        lensType: current.lensType,
        lensId,
        shortQty: addedShort,
        actorUserId: audit?.actorUserId ?? null,
        actorName: audit?.actorName ?? null,
        request: audit?.request,
        referenceId: current.id,
        client: tx,
      });
    }

    const updated = await tx.order.update({
      where: { id: current.id },
      data: { ...orderUpdate, pickedQuantity: pickedForOrder },
    });
    if (updated.lineType === "RETAIL") {
      await tx.orderPowerVersion.updateMany({
        where: { orderId: updated.id, status: PowerVersionStatus.ACTIVE },
        data: {
          pickedQuantity: clamped,
          reservedQuantity: updated.reservedQuantity,
        },
      });
    }
    return updated;
  }, { maxWait: 10_000, timeout: order.isBill ? 60_000 : 20_000 });
}

function billStockActor(audit?: StockAuditOptions) {
  const actor: AuditActor = audit?.actorUserId
    ? { actorType: "HUMAN", actorUserId: audit.actorUserId, actorName: audit.actorName ?? null }
    : systemActor();
  return { actor, actorUserId: audit?.actorUserId ?? null, request: audit?.request };
}

/** Applies a bill's pick and status change together. */
export async function updateBillOrder(input: {
  orderId: string;
  fromStatus: OrderStatus;
  pickedQuantity: number | null;
  fillPick: boolean;
  updateData: Prisma.OrderUpdateInput;
  audit?: StockAuditOptions;
}): Promise<Order> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${input.orderId} FOR UPDATE`;
    const current = await tx.order.findUniqueOrThrow({ where: { id: input.orderId } });
    if (current.status !== input.fromStatus) {
      throw new CatalogOrderStockError("This bill changed. Reload it and try again.", 409, "ORDER_CHANGED");
    }
    const target = input.pickedQuantity ?? (input.fillPick ? current.reservedQuantity : null);
    const pickedQuantity =
      target === null
        ? current.pickedQuantity
        : await pickBillLines(
            tx,
            current.id,
            Math.max(0, Math.min(current.quantity, Math.floor(target))),
            billStockActor(input.audit)
          );
    return tx.order.update({ where: { id: current.id }, data: { ...input.updateData, pickedQuantity } });
  }, { maxWait: 10_000, timeout: 60_000 });
}

/** Pick/restore one extra item line on a bill. */
export async function setExtraItemLinePickedQuantity(
  orderId: string,
  lineId: string,
  target: number,
  audit?: StockAuditOptions
): Promise<Order> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new CatalogOrderStockError("Order not found.", 404, "ORDER_NOT_FOUND");
    if (!order.isBill) throw new CatalogOrderStockError("This order is not a bill.", 400, "NOT_A_BILL");
    const pickableStatuses: OrderStatus[] = [
      OrderStatus.PENDING, OrderStatus.PICKING,
      OrderStatus.PARTIALLY_FULFILLED, OrderStatus.AWAITING_PROCUREMENT,
    ];
    if (!pickableStatuses.includes(order.status)) {
      throw new CatalogOrderStockError("This order can no longer be picked.", 409, "PICK_NOT_ALLOWED");
    }
    const line = await tx.orderExtraItemLine.findFirst({ where: { id: lineId, orderId } });
    if (!line) throw new CatalogOrderStockError("Extra item line not found.", 404, "LINE_NOT_FOUND");
    await asStockError(() => changeExtraItemLinePicked(tx, line, target, audit?.actorUserId));
    const { picked } = billStockTotals(await loadBillStockLines(tx, orderId));
    const updated = await tx.order.update({ where: { id: orderId }, data: { pickedQuantity: picked } });
    if (target !== line.pickedQuantity) {
      await logOrderActivity(tx, {
        orderId,
        actorUserId: audit?.actorUserId,
        action: "PICK_QTY_UPDATED",
        message: `${line.name} picked quantity set to ${target}.`,
        metadata: { extraItemLineId: lineId, pickedQuantity: target },
      });
    }
    return updated;
  }, { maxWait: 10_000, timeout: 20_000 });
}

/** Pick/restore one catalog wholesale power without redistributing other lines. */
export async function setCatalogWholesaleLinePickedQuantity(
  orderId: string,
  lineId: string,
  target: number,
  audit?: StockAuditOptions
): Promise<Order> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new CatalogOrderStockError("Order not found.", 404, "ORDER_NOT_FOUND");
    const pickableStatuses: OrderStatus[] = [
      OrderStatus.PENDING, OrderStatus.PICKING,
      OrderStatus.PARTIALLY_FULFILLED, OrderStatus.AWAITING_PROCUREMENT,
    ];
    if (!pickableStatuses.includes(order.status)) {
      throw new CatalogOrderStockError("This order can no longer be picked.", 409, "PICK_NOT_ALLOWED");
    }

    const lines = await loadCatalogWholesaleLines(orderId, tx);
    const lineCount = await tx.wholesaleOrderLineItem.count({ where: { orderId } });
    if (!isCatalogNativeWholesale(order, lines) || lines.length !== lineCount) {
      throw new CatalogOrderStockError("This is not a grouped catalog wholesale order.", 400, "NOT_CATALOG_WHOLESALE");
    }
    const plan = planWholesaleLinePick(lines, lineId, target);
    if (!plan.ok) throw new CatalogOrderStockError(plan.message, plan.status, plan.code);
    const { line, pickedQuantity } = plan;

    await changeCatalogWholesaleLinePicked({
      tx,
      line,
      newPickedQuantity: target,
      actor: audit?.actorUserId
        ? { actorType: "HUMAN", actorUserId: audit.actorUserId, actorName: audit.actorName ?? null }
        : systemActor(),
      request: audit?.request,
    });
    const extraPicked = order.isBill
      ? (await tx.orderExtraItemLine.aggregate({ where: { orderId }, _sum: { pickedQuantity: true } }))._sum
          .pickedQuantity ?? 0
      : 0;
    const updated = await tx.order.update({
      where: { id: orderId },
      data: { pickedQuantity: pickedQuantity + extraPicked },
    });
    if (target !== line.pickedQuantity) {
      await logOrderActivity(tx, {
        orderId,
        actorUserId: audit?.actorUserId,
        action: "PICK_QTY_UPDATED",
        message: `Wholesale power line picked quantity set to ${target}.`,
        metadata: { lineId, lensProductPowerId: line.lensProductPowerId, pickedQuantity: target },
      });
    }
    return updated;
  }, { maxWait: 10_000, timeout: 20_000 });
}

/** Restore inventory when a picked order is cancelled or deleted. */
export async function restorePickedStock(
  order: Pick<Order, "lineType" | "lensType" | "singleVisionLensId" | "kryptokLensId" | "progressiveLensId" | "lensProductPowerId" | "reservedQuantity" | "pickedQuantity" | "id"> &
    Partial<Pick<Order, "isBill">>,
  audit?: StockAuditOptions,
  db?: import("@prisma/client").Prisma.TransactionClient | typeof import("./prisma").prisma
) {
  if (order.lensProductPowerId) {
    const restore = async (tx: import("@prisma/client").Prisma.TransactionClient) => {
      const full = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
      await cancelCatalogOrderStock({
        tx, order: full,
        actor: audit?.actorUserId
          ? { actorType: "HUMAN", actorUserId: audit.actorUserId, actorName: audit.actorName ?? null }
          : systemActor(),
        request: audit?.request,
      });
    };
    if (db && db !== prisma) return restore(db as import("@prisma/client").Prisma.TransactionClient);
    return prisma.$transaction(restore, { maxWait: 10_000, timeout: 20_000 });
  }

  const actor: AuditActor = audit?.actorUserId
    ? { actorType: "HUMAN", actorUserId: audit.actorUserId, actorName: audit.actorName ?? null }
    : systemActor();

  if (order.lineType === CartLineType.WHOLESALE && !getOrderLensId(order)) {
    const restoreWholesale = async (tx: import("@prisma/client").Prisma.TransactionClient) => {
      const isBill =
        order.isBill ??
        (await tx.order.findUnique({ where: { id: order.id }, select: { isBill: true } }))?.isBill;
      if (isBill) {
        await restoreBillLines(tx, order.id, billStockActor(audit));
        return;
      }
      const lines = await loadCatalogWholesaleLines(order.id, tx);
      if (!isCatalogNativeWholesale(order, lines)) return;
      for (const line of lines) {
        await cancelCatalogWholesaleLineStock({ tx, line, actor, request: audit?.request });
      }
    };
    if (db && db !== prisma) {
      await restoreWholesale(db as import("@prisma/client").Prisma.TransactionClient);
      return;
    }
    await prisma.$transaction(restoreWholesale, { maxWait: 10_000, timeout: 20_000 });
    return;
  }

  const lensId = getOrderLensId(order);
  if (!lensId || order.pickedQuantity <= 0) return;
  await incrementLensStock(
    order.lensType,
    lensId,
    order.pickedQuantity,
    stockAuditPayload(
      audit ? { ...audit, orderId: audit.orderId ?? order.id } : undefined,
      "STOCK_RESTORED"
    ),
    db ?? prisma
  );
}

async function readLensOnHand(lensType: LensType, lensId: string): Promise<number> {
  if (lensType === LensType.SINGLE_VISION) {
    const lens = await prisma.singleVisionLens.findUnique({ where: { id: lensId }, select: { quantity: true } });
    return lens?.quantity ?? 0;
  }
  if (lensType === LensType.KRYPTOK) {
    const lens = await prisma.kryptokLens.findUnique({ where: { id: lensId }, select: { quantity: true } });
    return lens?.quantity ?? 0;
  }
  const lens = await prisma.progressiveLens.findUnique({ where: { id: lensId }, select: { quantity: true } });
  return lens?.quantity ?? 0;
}

/** After stock intake, move a procurement order back to the active orders queue when stock allows. */
export async function fulfillProcurementOrder(orderId: string): Promise<Order | null> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || (order.status !== OrderStatus.AWAITING_PROCUREMENT && order.status !== OrderStatus.PARTIALLY_FULFILLED)) {
    return null;
  }

  if (order.lensProductPowerId) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const live = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      if (!live.lensProductPowerId || (live.status !== OrderStatus.AWAITING_PROCUREMENT && live.status !== OrderStatus.PARTIALLY_FULFILLED)) {
        return live;
      }
      const leaf = await lockCatalogOrderPower(tx, live.lensProductPowerId);
      const committed = (await getCatalogReservedForPowers([leaf.id], tx)).get(leaf.id) ?? 0;
      const available = Math.max(0, leaf.quantity - leaf.blockedQty - committed);
      const nextReserved = Math.min(live.quantity, live.reservedQuantity + available);
      const nextStatus = nextReserved >= live.quantity ? OrderStatus.PENDING
        : nextReserved > 0 ? OrderStatus.PARTIALLY_FULFILLED : OrderStatus.AWAITING_PROCUREMENT;
      if (nextReserved === live.reservedQuantity && nextStatus === live.status) return live;
      const updated = await tx.order.update({
        where: { id: orderId }, data: { reservedQuantity: nextReserved, status: nextStatus },
      });
      await tx.orderPowerVersion.updateMany({
        where: { orderId, status: PowerVersionStatus.ACTIVE },
        data: { reservedQuantity: nextReserved },
      });
      await recordCatalogReservation({
        tx, powerId: leaf.id, orderId, quantity: nextReserved - live.reservedQuantity,
        onHand: leaf.quantity, actor: systemActor(),
      });
      await recordAuditEvent(tx, {
        action: AuditAction.SYSTEM_ORDER_COVERAGE_RECALCULATED,
        module: AuditModule.SYSTEM, entityType: "Order", entityId: orderId,
        actor: systemActor(),
        changes: [
          ...singleChange("reservedQuantity", live.reservedQuantity, nextReserved),
          ...singleChange("status", live.status, nextStatus),
        ],
        activityMessage: `Catalog procurement coverage recalculated → ${nextStatus}`,
      });
      if (nextReserved >= live.quantity) {
        await resolveOrderShortageRequests(orderId, live.quantity, tx);
      }
      return updated;
    }, { maxWait: 10_000, timeout: 30_000 });
  }

  if (order.lineType === CartLineType.WHOLESALE && !getOrderLensId(order)) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const live = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      if (
        live.lineType !== CartLineType.WHOLESALE ||
        live.lensProductPowerId ||
        getOrderLensId(live) ||
        (live.status !== OrderStatus.AWAITING_PROCUREMENT &&
          live.status !== OrderStatus.PARTIALLY_FULFILLED)
      ) {
        return live;
      }
      const lines = await loadCatalogWholesaleLines(orderId, tx);
      if (!isCatalogNativeWholesale(live, lines)) return live;

      let reservedTotal = 0;
      let fullyCovered = true;
      for (const line of lines) {
        const powerId = line.lensProductPowerId!;
        const leaf = await lockCatalogOrderPower(tx, powerId);
        const committed = (await getCatalogReservedForPowers([powerId], tx)).get(powerId) ?? 0;
        const available = Math.max(0, leaf.quantity - leaf.blockedQty - committed);
        const nextReserved = Math.min(line.quantity, line.reservedQuantity + available);
        reservedTotal += nextReserved;
        if (nextReserved < line.quantity) fullyCovered = false;
        if (nextReserved > line.reservedQuantity) {
          await tx.wholesaleOrderLineItem.update({
            where: { id: line.id }, data: { reservedQuantity: nextReserved },
          });
          await recordCatalogReservation({
            tx, powerId, orderId, quantity: nextReserved - line.reservedQuantity,
            onHand: leaf.quantity, actor: systemActor(),
          });
        }
      }

      if (live.isBill) {
        const extras = await tx.orderExtraItemLine.findMany({ where: { orderId } });
        for (const extra of extras) {
          reservedTotal += extra.reservedQuantity;
          if (extra.reservedQuantity < extra.quantity) fullyCovered = false;
        }
      }

      const nextStatus = fullyCovered
        ? OrderStatus.PENDING
        : reservedTotal > 0
          ? OrderStatus.PARTIALLY_FULFILLED
          : OrderStatus.AWAITING_PROCUREMENT;
      if (reservedTotal === live.reservedQuantity && nextStatus === live.status) return live;

      const updated = await tx.order.update({
        where: { id: orderId }, data: { reservedQuantity: reservedTotal, status: nextStatus },
      });
      await recordAuditEvent(tx, {
        action: AuditAction.SYSTEM_ORDER_COVERAGE_RECALCULATED,
        module: AuditModule.SYSTEM, entityType: "Order", entityId: orderId,
        actor: systemActor(),
        changes: [
          ...singleChange("reservedQuantity", live.reservedQuantity, reservedTotal),
          ...singleChange("status", live.status, nextStatus),
        ],
        activityMessage: `Wholesale catalog procurement coverage recalculated → ${nextStatus}`,
      });
      if (fullyCovered) {
        await resolveOrderShortageRequests(orderId, live.quantity, tx);
      }
      return updated;
    }, { maxWait: 10_000, timeout: 30_000 });
  }

  const lensId = getOrderLensId(order);
  if (!lensId) {
    return null;
  }

  const onHand = await readLensOnHand(order.lensType, lensId);
  const reservedQty = await computeOrderReservedQuantity(
    order.lensType,
    lensId,
    onHand,
    order.quantity
  );

  const nextStatus =
    reservedQty >= order.quantity
      ? OrderStatus.PENDING
      : reservedQty > 0
        ? OrderStatus.PARTIALLY_FULFILLED
        : OrderStatus.AWAITING_PROCUREMENT;

  return prisma.order.update({
    where: { id: orderId },
    data: {
      status: nextStatus,
      reservedQuantity: reservedQty,
    },
  }).then(async (updated) => {
    if (updated.lineType === "RETAIL") {
      await prisma.orderPowerVersion.updateMany({
        where: { orderId: updated.id, status: PowerVersionStatus.ACTIVE },
        data: { reservedQuantity: reservedQty },
      });
    }

    await recordAuditEvent(prisma, {
      action: AuditAction.SYSTEM_ORDER_COVERAGE_RECALCULATED,
      module: AuditModule.SYSTEM,
      entityType: "Order",
      entityId: orderId,
      actor: systemActor(),
      changes: [
        ...singleChange("status", order.status, nextStatus),
        ...singleChange("reservedQuantity", order.reservedQuantity, reservedQty),
      ],
      context: { orderNumber: order.orderNumber },
      activityMessage: `Procurement coverage recalculated → ${nextStatus}`,
    });

    // Once the order is fully covered from stock, any ORDER_SHORTAGE
    // procurement request raised for it has served its purpose. Close it as
    // satisfied rather than leaving a phantom "buy more" requirement open.
    if (reservedQty >= order.quantity) {
      await resolveOrderShortageRequests(orderId, order.quantity);
    }

    return updated;
  });
}

/**
 * Close every open ORDER_SHORTAGE request for an order that is now fully
 * covered. History is preserved — only the status advances.
 */
async function resolveOrderShortageRequests(
  orderId: string, orderQuantity: number,
  db: typeof prisma | import("@prisma/client").Prisma.TransactionClient = prisma
) {
  const open = await db.procurementRequest.findMany({
    where: {
      orderId,
      source: "ORDER_SHORTAGE",
      status: { in: ["OPEN", "UNDER_REVIEW", "APPROVED"] },
    },
    select: { id: true, publicId: true, receivedQuantity: true, requestedQuantity: true },
  });

  for (const request of open) {
    const stillNeeded = Math.max(0, request.requestedQuantity - request.receivedQuantity);
    await db.procurementRequest.update({
      where: { id: request.id },
      data: {
        status: stillNeeded > 0 ? "CANCELLED" : "RESOLVED",
        resolvedAt: new Date(),
        resolutionReason:
          stillNeeded > 0
            ? `Order fully covered from stock (${orderQuantity} units); remaining requirement withdrawn`
            : "Order fully covered from stock",
      },
    });
  }
}
