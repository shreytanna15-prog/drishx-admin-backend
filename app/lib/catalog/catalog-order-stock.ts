import { Prisma, type Order } from "@prisma/client";
import {
  AuditAction, AuditModule, recordAuditEvent, singleChange,
  type AuditActor, type AuditRequestContext,
} from "@/app/lib/audit";
import { assertCatalogPowersNotFrozen } from "@/app/lib/catalog/catalog-stock-freeze";
import { computeCatalogReservation } from "@/app/lib/catalog/catalog-order-reservation-core";
import { getCatalogReservedForPowers } from "@/app/lib/catalog/catalog-stock-position";
import {
  isBlockedSvPlanoLeaf,
  PLANO_NOT_ALLOWED,
  PLANO_NOT_ALLOWED_MESSAGE,
  type SvPlanoBounds,
} from "@/app/lib/catalog/sv-plano-rule";

type Tx = Prisma.TransactionClient;

export class CatalogOrderStockError extends Error {
  constructor(message: string, readonly status = 409, readonly code = "CATALOG_STOCK_UNAVAILABLE") {
    super(message);
    this.name = "CatalogOrderStockError";
  }
}

/** Lock the leaf before reading its committed orders, so concurrent checkouts cannot oversell. */
export async function lockCatalogOrderPower(tx: Tx, powerId: string) {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "LensProductPower" WHERE "id" = ${powerId} FOR UPDATE
  `;
  if (!locked.length) throw new CatalogOrderStockError("Catalog power not found.", 404, "POWER_NOT_FOUND");
  await assertCatalogPowersNotFrozen([powerId], { client: tx });
  const leaf = await tx.lensProductPower.findUniqueOrThrow({
    where: { id: powerId },
    include: { lensProductVariant: { include: { product: { include: { family: true } }, addition: true } } },
  });
  if (!leaf.lensProductVariant.isActive || !leaf.lensProductVariant.product.isActive) {
    throw new CatalogOrderStockError("Catalog variant is inactive.", 409, "VARIANT_INACTIVE");
  }
  return leaf;
}

/** Rejects powers that may not be newly sold. */
export function assertSellableCatalogPower(leaf: {
  sph: unknown;
  cyl: unknown;
  lensProductVariant: SvPlanoBounds & { product: { family: { code: string } } };
}) {
  if (isBlockedSvPlanoLeaf(leaf.lensProductVariant, leaf.sph, leaf.cyl)) {
    throw new CatalogOrderStockError(PLANO_NOT_ALLOWED_MESSAGE, 409, PLANO_NOT_ALLOWED);
  }
}

/** Live orders require full coverage. Non-live orders may raise a shortage for the remainder. */
export async function calculateCatalogReservation(
  tx: Tx, powerId: string, quantity: number, live: boolean
) {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new CatalogOrderStockError("Quantity must be a positive whole number.", 400, "INVALID_QUANTITY");
  }
  const leaf = await lockCatalogOrderPower(tx, powerId);
  assertSellableCatalogPower(leaf);
  const reserved = (await getCatalogReservedForPowers([powerId], tx)).get(powerId) ?? 0;
  try {
    const result = computeCatalogReservation({
      onHand: leaf.quantity,
      blockedQty: leaf.blockedQty,
      openReserved: reserved,
      quantity,
      live,
    });
    return {
      leaf,
      available: result.available,
      reservedQuantity: result.reservedQuantity,
    };
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "INSUFFICIENT_CATALOG_STOCK") {
      throw new CatalogOrderStockError(
        (err as Error).message,
        409,
        "INSUFFICIENT_CATALOG_STOCK"
      );
    }
    throw err;
  }
}

async function writeMovement(input: {
  tx: Tx;
  orderId: string;
  powerId: string;
  actor: AuditActor;
  request?: AuditRequestContext | null;
  type: "RESERVED" | "RELEASED" | "PICKED" | "RESTORED" | "RETURNED";
  quantity: number;
  onHandBefore: number;
  onHandAfter: number;
}) {
  const { tx, orderId, powerId, actor, type, quantity, onHandBefore, onHandAfter } = input;
  if (quantity <= 0) return;
  const action = {
    RESERVED: AuditAction.STOCK_RESERVED,
    RELEASED: AuditAction.STOCK_RELEASED,
    PICKED: AuditAction.STOCK_PICKED,
    RESTORED: AuditAction.STOCK_RESTORED,
    RETURNED: AuditAction.STOCK_RETURNED,
  }[type];
  await tx.stockMovement.create({
    data: {
      lensProductPowerId: powerId,
      movementType: type,
      quantityDelta: onHandAfter - onHandBefore,
      quantityBefore: onHandBefore,
      quantityAfter: onHandAfter,
      sourceType: "Order",
      referenceId: orderId,
      orderId,
      actorUserId: actor.actorUserId ?? null,
      notes: `${type.toLowerCase()} ${quantity} unit(s)`,
    },
  });
  await recordAuditEvent(tx, {
    action,
    module: AuditModule.INVENTORY,
    entityType: "LensProductPower",
    entityId: powerId,
    actor,
    request: input.request ?? null,
    changes: type === "PICKED" || type === "RESTORED" || type === "RETURNED"
      ? singleChange("quantity", onHandBefore, onHandAfter)
      : singleChange("reservedQuantity", type === "RESERVED" ? 0 : quantity, type === "RESERVED" ? quantity : 0),
    context: { orderId, quantity, movementType: type },
    activityMessage: `Catalog stock ${type.toLowerCase()} ${quantity} unit(s) for order ${orderId}`,
  });
}

export async function recordCatalogReservation(input: {
  tx: Tx; powerId: string; orderId: string; quantity: number; onHand: number;
  actor: AuditActor; request?: AuditRequestContext | null;
}) {
  await writeMovement({ ...input, type: "RESERVED", onHandBefore: input.onHand, onHandAfter: input.onHand });
}

/** Caller owns the order-row lock and applies pickedQuantity in the same transaction. */
export async function changeCatalogOrderPicked(input: {
  tx: Tx; order: Order; newPickedQuantity: number; actor: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const { order, tx, actor, request } = input;
  if (!order.lensProductPowerId) return;
  const delta = input.newPickedQuantity - order.pickedQuantity;
  if (!delta) return;
  const leaf = await lockCatalogOrderPower(tx, order.lensProductPowerId);
  if (delta > 0 && (delta > order.reservedQuantity - order.pickedQuantity ||
      leaf.quantity - leaf.blockedQty < delta)) {
    throw new CatalogOrderStockError("Cannot pack unreserved or blocked catalog stock.");
  }
  const after = leaf.quantity - delta;
  if (after < 0) throw new CatalogOrderStockError("Insufficient physical catalog stock.");
  await tx.lensProductPower.update({
    where: { id: leaf.id }, data: { quantity: after },
  });
  await writeMovement({
    tx, orderId: order.id, powerId: leaf.id, actor, request,
    type: delta > 0 ? "PICKED" : "RESTORED",
    quantity: Math.abs(delta), onHandBefore: leaf.quantity, onHandAfter: after,
  });
}

/** Cancel/rollback: restore picked stock, then release the still-held reservation. */
export async function cancelCatalogOrderStock(input: {
  tx: Tx; order: Order; actor: AuditActor; request?: AuditRequestContext | null;
}) {
  const { tx, order, actor, request } = input;
  if (!order.lensProductPowerId) return;
  const leaf = await lockCatalogOrderPower(tx, order.lensProductPowerId);
  if (order.pickedQuantity > 0) {
    await tx.lensProductPower.update({
      where: { id: leaf.id }, data: { quantity: { increment: Math.floor(order.pickedQuantity) } },
    });
    await writeMovement({
      tx, orderId: order.id, powerId: leaf.id, actor, request,
      type: "RESTORED", quantity: order.pickedQuantity,
      onHandBefore: leaf.quantity, onHandAfter: leaf.quantity + order.pickedQuantity,
    });
  }
  const release = Math.max(0, order.reservedQuantity - order.pickedQuantity);
  await writeMovement({
    tx, orderId: order.id, powerId: leaf.id, actor, request,
    type: "RELEASED", quantity: release,
    onHandBefore: leaf.quantity + order.pickedQuantity,
    onHandAfter: leaf.quantity + order.pickedQuantity,
  });
}

export type CatalogWholesaleLine = {
  id: string;
  orderId: string;
  lensProductPowerId: string | null;
  quantity: number;
  reservedQuantity: number;
  pickedQuantity: number;
};

/** Caller owns the order-row lock. Adjusts one wholesale line's picked units and catalog stock. */
export async function changeCatalogWholesaleLinePicked(input: {
  tx: Tx;
  line: CatalogWholesaleLine;
  newPickedQuantity: number;
  actor: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const { tx, line, actor, request } = input;
  if (!line.lensProductPowerId) return;
  const clamped = Math.max(
    0,
    Math.min(line.reservedQuantity, Math.floor(input.newPickedQuantity))
  );
  const delta = clamped - line.pickedQuantity;
  if (delta === 0) return;

  const leaf = await lockCatalogOrderPower(tx, line.lensProductPowerId);
  if (delta > 0 && leaf.quantity - leaf.blockedQty < delta) {
    throw new CatalogOrderStockError("Cannot pack unreserved or blocked catalog stock.");
  }
  const after = delta > 0 ? leaf.quantity - delta : leaf.quantity + Math.abs(delta);
  if (after < 0) throw new CatalogOrderStockError("Insufficient physical catalog stock.");
  await tx.lensProductPower.update({ where: { id: leaf.id }, data: { quantity: after } });
  await writeMovement({
    tx, orderId: line.orderId, powerId: leaf.id, actor, request,
    type: delta > 0 ? "PICKED" : "RESTORED",
    quantity: Math.abs(delta), onHandBefore: leaf.quantity, onHandAfter: after,
  });
  await tx.wholesaleOrderLineItem.update({
    where: { id: line.id }, data: { pickedQuantity: clamped },
  });
}

/** Cancel/rollback for a grouped wholesale line: restore picked units and release the hold. */
export async function cancelCatalogWholesaleLineStock(input: {
  tx: Tx;
  line: CatalogWholesaleLine;
  actor: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const { tx, line, actor, request } = input;
  if (!line.lensProductPowerId) return;
  const leaf = await lockCatalogOrderPower(tx, line.lensProductPowerId);
  if (line.pickedQuantity > 0) {
    await tx.lensProductPower.update({
      where: { id: leaf.id }, data: { quantity: { increment: Math.floor(line.pickedQuantity) } },
    });
    await writeMovement({
      tx, orderId: line.orderId, powerId: leaf.id, actor, request,
      type: "RESTORED", quantity: line.pickedQuantity,
      onHandBefore: leaf.quantity, onHandAfter: leaf.quantity + line.pickedQuantity,
    });
  }
  const release = Math.max(0, line.reservedQuantity - line.pickedQuantity);
  await writeMovement({
    tx, orderId: line.orderId, powerId: leaf.id, actor, request,
    type: "RELEASED", quantity: release,
    onHandBefore: leaf.quantity + line.pickedQuantity,
    onHandAfter: leaf.quantity + line.pickedQuantity,
  });
}
