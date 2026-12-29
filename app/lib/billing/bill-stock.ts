import type { Prisma } from "@prisma/client";
import type { AuditActor, AuditRequestContext } from "@/app/lib/audit";
import {
  cancelCatalogWholesaleLineStock,
  CatalogOrderStockError,
  changeCatalogWholesaleLinePicked,
  lockCatalogOrderPower,
} from "@/app/lib/catalog/catalog-order-stock";
import { changeExtraItemLinePicked, lockExtraItems, releaseExtraItemLine } from "@/app/lib/extra-items/stock";
import { BillingError } from "./billing-error";

type Tx = Prisma.TransactionClient;
type StockActor = { actor: AuditActor; actorUserId?: string | null; request?: AuditRequestContext | null };

export async function loadBillStockLines(tx: Tx, orderId: string) {
  const lens = await tx.wholesaleOrderLineItem.findMany({
    where: { orderId, lensProductPowerId: { not: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      orderId: true,
      lensProductPowerId: true,
      quantity: true,
      reservedQuantity: true,
      pickedQuantity: true,
    },
  });
  const extra = await tx.orderExtraItemLine.findMany({
    where: { orderId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return { lens, extra };
}

export type BillStockLines = Awaited<ReturnType<typeof loadBillStockLines>>;

async function lockLines(tx: Tx, lines: BillStockLines) {
  const powerIds = [...new Set(lines.lens.map((l) => l.lensProductPowerId!))].sort();
  for (const id of powerIds) await lockCatalogOrderPower(tx, id);
  await lockExtraItems(tx, lines.extra.map((l) => l.extraItemId));
}

export async function asStockError<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof BillingError) throw new CatalogOrderStockError(error.message, error.status, error.code);
    throw error;
  }
}

export function billStockTotals(lines: BillStockLines) {
  const all = [...lines.lens, ...lines.extra];
  return {
    reserved: all.reduce((s, l) => s + l.reservedQuantity, 0),
    picked: all.reduce((s, l) => s + l.pickedQuantity, 0),
  };
}

/** Distributes an order-level pick across lens lines and then extra item lines. */
export async function pickBillLines(tx: Tx, orderId: string, target: number, who: StockActor) {
  const lines = await loadBillStockLines(tx, orderId);
  await lockLines(tx, lines);
  let remaining = target;
  let picked = 0;
  const take = (reserved: number) => {
    const next = Math.max(0, Math.min(reserved, remaining));
    remaining -= next;
    picked += next;
    return next;
  };
  for (const line of lines.lens) {
    await changeCatalogWholesaleLinePicked({
      tx,
      line,
      newPickedQuantity: take(line.reservedQuantity),
      actor: who.actor,
      request: who.request,
    });
  }
  for (const line of lines.extra) {
    const next = take(line.reservedQuantity);
    await asStockError(() => changeExtraItemLinePicked(tx, line, next, who.actorUserId));
  }
  return picked;
}

export async function restoreBillLines(tx: Tx, orderId: string, who: StockActor) {
  const lines = await loadBillStockLines(tx, orderId);
  await lockLines(tx, lines);
  for (const line of lines.lens) {
    await cancelCatalogWholesaleLineStock({ tx, line, actor: who.actor, request: who.request });
  }
  for (const line of lines.extra) {
    await asStockError(() => releaseExtraItemLine(tx, line, who.actorUserId, "Order cancelled"));
  }
}
