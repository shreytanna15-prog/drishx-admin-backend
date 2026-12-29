import type { LensType, Prisma } from "@prisma/client";
import type { AuditActor, AuditRequestContext } from "@/app/lib/audit";
import { AuditAction, AuditModule, recordAuditEvent, singleChange } from "@/app/lib/audit";
import { restockExtraItemReturn } from "@/app/lib/extra-items/stock";
import { prisma } from "@/app/lib/prisma";
import {
  RETURN_ALWAYS_RESERVE_STATUSES,
  ReturnEligibilityError,
  statusReservesReturnQuantity,
} from "@/app/lib/return-eligibility-policy";
import { ReturnRequestStatus } from "@/app/lib/return-request-status";
import { FAMILY_LENS_TYPE } from "./bill-build";

type Tx = Prisma.TransactionClient;

export type BillReturnLine = {
  orderId: string;
  lensType: LensType;
  lensProductPowerId: string | null;
  extraItemLineId: string | null;
  label: string;
  quantity: number;
  eye: string | null;
  sph: number | null;
  cyl: number | null;
  axis: number | null;
  add: number | null;
};

const num = (v: unknown) => (v == null ? null : Number(v));

export async function loadBillReturnLines(orderIds: string[]) {
  const lines = new Map<string, BillReturnLine>();
  if (orderIds.length === 0) return lines;
  const rows = await prisma.invoiceLine.findMany({
    where: { invoice: { orderId: { in: orderIds } } },
    include: {
      invoice: { select: { orderId: true, order: { select: { lensType: true } } } },
      extraItemLine: true,
      wholesaleLineItem: {
        include: {
          lensProductPower: {
            select: { lensProductVariant: { select: { product: { select: { family: { select: { code: true } } } } } } },
          },
        },
      },
    },
  });
  for (const row of rows) {
    const orderId = row.invoice.orderId;
    const fallbackType = row.invoice.order.lensType;
    const lens = row.wholesaleLineItem;
    const extra = row.extraItemLine;
    if (lens?.lensProductPowerId) {
      const family = lens.lensProductPower?.lensProductVariant.product.family.code ?? "";
      const name = row.itemName || row.description;
      lines.set(`${orderId}:LENS:${lens.lensProductPowerId}`, {
        orderId,
        lensType: FAMILY_LENS_TYPE[family] ?? fallbackType,
        lensProductPowerId: lens.lensProductPowerId,
        extraItemLineId: null,
        label: row.powerLabel ? `${name} · ${row.powerLabel}` : name,
        quantity: lens.quantity,
        eye: lens.eye,
        sph: num(lens.sph),
        cyl: num(lens.cyl),
        axis: lens.axis,
        add: num(lens.add),
      });
    } else if (extra) {
      lines.set(`${orderId}:EXTRA:${extra.id}`, {
        orderId,
        lensType: fallbackType,
        lensProductPowerId: null,
        extraItemLineId: extra.id,
        label: row.itemName || extra.name,
        quantity: extra.quantity,
        eye: null,
        sph: null,
        cyl: null,
        axis: null,
        add: null,
      });
    }
  }
  return lines;
}

export function resolveBillReturnLine(
  lines: Map<string, BillReturnLine>,
  input: { orderId: string; powerId: unknown; extraItemLineId: unknown; quantity: number; requestType: string }
) {
  const powerId = typeof input.powerId === "string" ? input.powerId.trim() : "";
  const extraId = typeof input.extraItemLineId === "string" ? input.extraItemLineId.trim() : "";
  if (!powerId === !extraId) throw new ReturnEligibilityError("Choose which bill item you are returning.");
  const line = lines.get(extraId ? `${input.orderId}:EXTRA:${extraId}` : `${input.orderId}:LENS:${powerId}`);
  if (!line) throw new ReturnEligibilityError("That item is not part of the selected bill.");
  if (!Number.isInteger(input.quantity)) {
    throw new ReturnEligibilityError("Return quantity must be a whole number.");
  }
  if (line.extraItemLineId && input.requestType === "REPLACEMENT") {
    throw new ReturnEligibilityError("Extra items can only be returned for credit.");
  }
  return line;
}

/** Caps returns on each extra item line. Lens lines use the per-power cap. */
export async function assertExtraItemReturnCapacity(
  tx: Tx,
  items: Array<{ extraItemLineId?: string | null; quantity: number }>,
  excludeReturnRequestId?: string
) {
  const requested = new Map<string, number>();
  for (const item of items) {
    if (!item.extraItemLineId) continue;
    requested.set(item.extraItemLineId, (requested.get(item.extraItemLineId) ?? 0) + Number(item.quantity));
  }
  if (requested.size === 0) return;
  const ids = [...requested.keys()];
  const lines = await tx.orderExtraItemLine.findMany({ where: { id: { in: ids } } });
  const prior = await tx.returnRequestItem.findMany({
      where: {
        extraItemLineId: { in: ids },
        ...(excludeReturnRequestId ? { returnRequestId: { not: excludeReturnRequestId } } : {}),
        returnRequest: {
          OR: [
            { status: { in: RETURN_ALWAYS_RESERVE_STATUSES as never[] } },
            { status: ReturnRequestStatus.CLOSED, decisionType: { in: ["CREDIT", "REPLACEMENT"] } },
          ],
        },
      },
      select: { extraItemLineId: true, quantity: true, returnRequest: { select: { status: true, decisionType: true } } },
  });
  const used = new Map<string, number>();
  for (const row of prior) {
    if (!row.extraItemLineId || !statusReservesReturnQuantity(row.returnRequest.status, row.returnRequest.decisionType)) {
      continue;
    }
    used.set(row.extraItemLineId, (used.get(row.extraItemLineId) ?? 0) + Number(row.quantity));
  }
  const byId = new Map(lines.map((l) => [l.id, l]));
  for (const [id, qty] of requested) {
    const line = byId.get(id);
    if (!line) throw new ReturnEligibilityError("That item is no longer on the bill.");
    const remaining = line.quantity - (used.get(id) ?? 0);
    if (qty > remaining) {
      throw new ReturnEligibilityError(
        remaining > 0
          ? `Only ${remaining} unit(s) of ${line.name} can still be returned.`
          : `All units of ${line.name} are already pending return.`
      );
    }
  }
}

export async function setExtraItemReturnRestockedQuantity(input: {
  tx: Tx;
  returnItemId: string;
  targetQuantity: number;
  actor: AuditActor;
  request?: AuditRequestContext | null;
  reason: string;
}) {
  const { tx } = input;
  await tx.$queryRaw`SELECT "id" FROM "ReturnRequestItem" WHERE "id" = ${input.returnItemId} FOR UPDATE`;
  const item = await tx.returnRequestItem.findUniqueOrThrow({ where: { id: input.returnItemId } });
  if (!item.extraItemLineId) throw new Error("Return item is not an extra item.");
  if (!Number.isInteger(input.targetQuantity) || input.targetQuantity < 0 || input.targetQuantity > item.quantity) {
    throw new Error("Saleable return quantity must be a whole number within the returned quantity.");
  }
  const delta = input.targetQuantity - item.saleableRestockedQuantity;
  if (delta === 0) return item;
  await restockExtraItemReturn(tx, {
    extraItemLineId: item.extraItemLineId,
    delta,
    actorUserId: input.actor.actorUserId ?? null,
    notes: input.reason,
  });
  const updated = await tx.returnRequestItem.update({
    where: { id: item.id },
    data: { saleableRestockedQuantity: input.targetQuantity },
  });
  await recordAuditEvent(tx, {
    action: delta > 0 ? AuditAction.STOCK_RETURNED : AuditAction.STOCK_ADJUSTED,
    module: AuditModule.INVENTORY,
    entityType: "OrderExtraItemLine",
    entityId: item.extraItemLineId,
    actor: input.actor,
    request: input.request ?? null,
    reasonText: input.reason,
    changes: singleChange("saleableRestockedQuantity", item.saleableRestockedQuantity, input.targetQuantity),
    context: { returnRequestId: item.returnRequestId, returnItemId: item.id, orderId: item.originalOrderId, delta },
    activityMessage: `Saleable return ${item.saleableRestockedQuantity} → ${input.targetQuantity} units`,
  });
  return updated;
}
