import { ExtraItemMovementType, OrderStatus, type OrderExtraItemLine, type Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { BillingError } from "@/app/lib/billing/billing-error";

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;

const OPEN_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.PICKING,
  OrderStatus.PACKED,
  OrderStatus.DISPATCHED,
  OrderStatus.PARTIALLY_FULFILLED,
  OrderStatus.AWAITING_PROCUREMENT,
];

/** Locks extra items in sorted id order to avoid deadlocks. */
export async function lockExtraItems(tx: Tx, ids: readonly string[]) {
  const sorted = [...new Set(ids)].sort();
  for (const id of sorted) {
    await tx.$queryRaw`SELECT "id" FROM "ExtraItem" WHERE "id" = ${id} FOR UPDATE`;
  }
  const rows = await tx.extraItem.findMany({
    where: { id: { in: sorted } },
    include: { gstProfile: true },
  });
  return new Map(rows.map((r) => [r.id, r]));
}

export async function lockExtraItem(tx: Tx, id: string) {
  const item = (await lockExtraItems(tx, [id])).get(id);
  if (!item) throw new BillingError("Extra item not found.", 404, "NOT_FOUND");
  return item;
}

/** Units reserved on open orders and not yet picked. */
export async function getExtraItemReserved(
  ids: readonly string[],
  db: Db = prisma,
  excludeOrderId?: string
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (ids.length === 0) return result;
  const lines = await db.orderExtraItemLine.findMany({
    where: {
      extraItemId: { in: [...ids] },
      order: { status: { in: OPEN_ORDER_STATUSES } },
      ...(excludeOrderId ? { orderId: { not: excludeOrderId } } : {}),
    },
    select: { extraItemId: true, reservedQuantity: true, pickedQuantity: true },
  });
  for (const line of lines) {
    const open = Math.max(0, line.reservedQuantity - line.pickedQuantity);
    result.set(line.extraItemId, (result.get(line.extraItemId) ?? 0) + open);
  }
  return result;
}

export function extraItemAvailable(onHand: number, reserved: number) {
  return Math.max(0, onHand - reserved);
}

export async function recordExtraItemMovement(
  tx: Tx,
  input: {
    extraItemId: string;
    type: ExtraItemMovementType;
    quantity: number;
    delta: number;
    before: number;
    orderId?: string | null;
    actorUserId?: string | null;
    notes?: string | null;
  }
) {
  if (input.quantity <= 0 && input.type !== ExtraItemMovementType.OPENING) return;
  const after = input.before + input.delta;
  if (after < 0) {
    throw new BillingError("Not enough extra item stock.", 409, "INSUFFICIENT_STOCK");
  }
  if (input.delta !== 0) {
    await tx.extraItem.update({ where: { id: input.extraItemId }, data: { quantity: after } });
  }
  await tx.extraItemStockMovement.create({
    data: {
      extraItemId: input.extraItemId,
      movementType: input.type,
      quantity: input.quantity,
      quantityDelta: input.delta,
      quantityBefore: input.before,
      quantityAfter: after,
      orderId: input.orderId ?? null,
      actorUserId: input.actorUserId ?? null,
      notes: input.notes ?? null,
    },
  });
}

export async function changeExtraItemLinePicked(
  tx: Tx,
  line: OrderExtraItemLine,
  target: number,
  actorUserId?: string | null
) {
  if (!Number.isInteger(target) || target < 0 || target > line.reservedQuantity) {
    throw new BillingError(
      `Picked quantity for ${line.name} must be between 0 and ${line.reservedQuantity}.`,
      400,
      "PICK_OUT_OF_RANGE"
    );
  }
  const delta = target - line.pickedQuantity;
  if (delta === 0) return;
  const item = await lockExtraItem(tx, line.extraItemId);
  await recordExtraItemMovement(tx, {
    extraItemId: item.id,
    type: delta > 0 ? ExtraItemMovementType.PICKED : ExtraItemMovementType.RESTORED,
    quantity: Math.abs(delta),
    delta: -delta,
    before: item.quantity,
    orderId: line.orderId,
    actorUserId,
  });
  await tx.orderExtraItemLine.update({ where: { id: line.id }, data: { pickedQuantity: target } });
}

/** Returns picked units and releases the remaining reservation. */
export async function releaseExtraItemLine(
  tx: Tx,
  line: OrderExtraItemLine,
  actorUserId?: string | null,
  notes?: string
) {
  const item = await lockExtraItem(tx, line.extraItemId);
  await recordExtraItemMovement(tx, {
    extraItemId: item.id,
    type: ExtraItemMovementType.RESTORED,
    quantity: line.pickedQuantity,
    delta: line.pickedQuantity,
    before: item.quantity,
    orderId: line.orderId,
    actorUserId,
    notes,
  });
  await recordExtraItemMovement(tx, {
    extraItemId: item.id,
    type: ExtraItemMovementType.RELEASED,
    quantity: Math.max(0, line.reservedQuantity - line.pickedQuantity),
    delta: 0,
    before: item.quantity + line.pickedQuantity,
    orderId: line.orderId,
    actorUserId,
    notes,
  });
  await tx.orderExtraItemLine.update({
    where: { id: line.id },
    data: { reservedQuantity: 0, pickedQuantity: 0 },
  });
}

export async function restockExtraItemReturn(
  tx: Tx,
  input: { extraItemLineId: string; delta: number; actorUserId?: string | null; notes?: string }
) {
  if (input.delta === 0) return;
  const line = await tx.orderExtraItemLine.findUniqueOrThrow({ where: { id: input.extraItemLineId } });
  const item = await lockExtraItem(tx, line.extraItemId);
  if (input.delta < 0) {
    const reserved = (await getExtraItemReserved([item.id], tx)).get(item.id) ?? 0;
    if (extraItemAvailable(item.quantity, reserved) < -input.delta) {
      throw new BillingError("Those units are already reserved or sold.", 409, "INSUFFICIENT_STOCK");
    }
  }
  await recordExtraItemMovement(tx, {
    extraItemId: item.id,
    type: input.delta > 0 ? ExtraItemMovementType.RETURNED : ExtraItemMovementType.ADJUSTMENT,
    quantity: Math.abs(input.delta),
    delta: input.delta,
    before: item.quantity,
    orderId: line.orderId,
    actorUserId: input.actorUserId,
    notes: input.notes ?? "Return restock",
  });
}
