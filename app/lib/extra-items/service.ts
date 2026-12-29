import { ExtraItemMovementType, type Prisma } from "@prisma/client";
import { prisma, withDbRetry } from "@/app/lib/prisma";
import { AuditAction, AuditModule } from "@/app/lib/audit";
import { BillingError } from "@/app/lib/billing/billing-error";
import { billingAudit, type BillingAudit } from "@/app/lib/billing/audit";
import { toGstProfileRef } from "@/app/lib/finance/company-settings";
import { getSignedOrderImageUrl, uploadExtraItemImage } from "@/app/lib/supabase-storage";
import {
  extraItemAvailable,
  getExtraItemReserved,
  lockExtraItem,
  recordExtraItemMovement,
} from "./stock";
import { isLowStock, parseExtraItemInput, parseStockAdjustment, wholeNumber } from "./validation";

type ItemRow = Prisma.ExtraItemGetPayload<{ include: { gstProfile: true } }>;

const EXTRA_ITEM_TX = { maxWait: 15_000, timeout: 60_000 } as const;

async function serialize(item: ItemRow, reserved: number) {
  const available = extraItemAvailable(item.quantity, reserved);
  return {
    id: item.id,
    name: item.name,
    sku: item.sku,
    description: item.description,
    imageUrl: item.imageUrl ? await getSignedOrderImageUrl(item.imageUrl).catch(() => item.imageUrl) : null,
    purchasePrice: Number(item.purchasePrice),
    sellingPrice: Number(item.sellingPrice),
    quantity: item.quantity,
    reserved,
    available,
    minStock: item.minStock,
    lowStock: isLowStock(available, item.minStock),
    unit: item.unit,
    gstProfileId: item.gstProfileId,
    gstProfile: toGstProfileRef(item.gstProfile),
    archivedAt: item.archivedAt?.toISOString() ?? null,
  };
}

async function assertProfile(tx: Prisma.TransactionClient, id: string) {
  const profile = await tx.gstProfile.findUnique({ where: { id }, select: { id: true } });
  if (!profile) throw new BillingError("GST profile not found.", 404, "GST_PROFILE_NOT_FOUND");
}

export async function listExtraItems(params: { q?: string; page?: number; limit?: number; archived?: boolean }) {
  const page = Math.max(1, Math.floor(params.page || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(params.limit || 20)));
  const q = params.q?.trim();
  const where: Prisma.ExtraItemWhereInput = {
    archivedAt: params.archived ? { not: null } : null,
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { sku: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [rows, total] = await withDbRetry(() =>
    Promise.all([
      prisma.extraItem.findMany({
        where,
        include: { gstProfile: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.extraItem.count({ where }),
    ])
  );
  const reserved = await withDbRetry(() => getExtraItemReserved(rows.map((r) => r.id)));
  return {
    items: await Promise.all(rows.map((r) => serialize(r, reserved.get(r.id) ?? 0))),
    page,
    limit,
    total,
    hasMore: page * limit < total,
  };
}

export async function getExtraItem(id: string) {
  const item = await withDbRetry(() =>
    prisma.extraItem.findUnique({ where: { id }, include: { gstProfile: true } })
  );
  if (!item) throw new BillingError("Extra item not found.", 404, "NOT_FOUND");
  const [reserved, movements] = await withDbRetry(() =>
    Promise.all([
      getExtraItemReserved([id]),
      prisma.extraItemStockMovement.findMany({
        where: { extraItemId: id },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: { order: { select: { id: true, orderNumber: true } } },
      }),
    ])
  );
  return {
    ...(await serialize(item, reserved.get(id) ?? 0)),
    movements: movements.map((m) => ({
      id: m.id,
      movementType: m.movementType,
      quantity: m.quantity,
      quantityDelta: m.quantityDelta,
      quantityBefore: m.quantityBefore,
      quantityAfter: m.quantityAfter,
      notes: m.notes,
      createdAt: m.createdAt.toISOString(),
      order: m.order,
    })),
  };
}

export async function createExtraItem(body: Record<string, unknown>, audit: BillingAudit) {
  const input = parseExtraItemInput(body);
  const quantity = wholeNumber(body.quantity, "Opening stock", 0);
  const id = await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      await assertProfile(tx, input.gstProfileId);
      const item = await tx.extraItem.create({ data: input });
      await recordExtraItemMovement(tx, {
        extraItemId: item.id,
        type: ExtraItemMovementType.OPENING,
        quantity,
        delta: quantity,
        before: 0,
        actorUserId: audit.actor.actorUserId,
        notes: "Opening stock",
      });
      await billingAudit(tx, audit, {
        action: AuditAction.EXTRA_ITEM_CREATED,
        module: AuditModule.INVENTORY,
        entityType: "ExtraItem",
        entityId: item.id,
        message: `Extra item ${item.name} created`,
        context: { ...input, quantity },
      });
      return item.id;
    }, EXTRA_ITEM_TX)
  );
  return getExtraItem(id);
}

export async function updateExtraItem(id: string, body: Record<string, unknown>, audit: BillingAudit) {
  const input = parseExtraItemInput(body);
  await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      const item = await lockExtraItem(tx, id);
      if (item.archivedAt) throw new BillingError("Archived items cannot be edited.", 409, "ARCHIVED");
      await assertProfile(tx, input.gstProfileId);
      await tx.extraItem.update({
        where: { id },
        data: { ...input, ...(body.removeImage === true ? { imageUrl: null } : {}) },
      });
      await billingAudit(tx, audit, {
        action: AuditAction.EXTRA_ITEM_UPDATED,
        module: AuditModule.INVENTORY,
        entityType: "ExtraItem",
        entityId: id,
        message: `Extra item ${input.name} updated`,
        context: input,
      });
    }, EXTRA_ITEM_TX)
  );
  return getExtraItem(id);
}

export async function adjustExtraItemStock(id: string, body: Record<string, unknown>, audit: BillingAudit) {
  const { delta, reason } = parseStockAdjustment(body);
  await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      const item = await lockExtraItem(tx, id);
      if (item.archivedAt) throw new BillingError("Archived items cannot be adjusted.", 409, "ARCHIVED");
      const reserved = (await getExtraItemReserved([id], tx)).get(id) ?? 0;
      const next = item.quantity + delta;
      if (next < 0) throw new BillingError("Stock cannot go below zero.", 409, "INSUFFICIENT_STOCK");
      if (delta < 0 && next < reserved) {
        throw new BillingError(
          `${reserved} units are reserved on open bills. Stock cannot drop below that.`,
          409,
          "BELOW_RESERVED"
        );
      }
      await recordExtraItemMovement(tx, {
        extraItemId: id,
        type: ExtraItemMovementType.ADJUSTMENT,
        quantity: Math.abs(delta),
        delta,
        before: item.quantity,
        actorUserId: audit.actor.actorUserId,
        notes: reason,
      });
      await billingAudit(tx, audit, {
        action: AuditAction.EXTRA_ITEM_STOCK_ADJUSTED,
        module: AuditModule.INVENTORY,
        entityType: "ExtraItem",
        entityId: id,
        message: `Extra item ${item.name} stock adjusted by ${delta}`,
        context: { delta, before: item.quantity, after: next, reason },
      });
    }, EXTRA_ITEM_TX)
  );
  return getExtraItem(id);
}

export async function deleteExtraItem(id: string, audit: BillingAudit) {
  return withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      const item = await lockExtraItem(tx, id);
      const reserved = (await getExtraItemReserved([id], tx)).get(id) ?? 0;
      if (reserved > 0) {
        throw new BillingError("This item has units reserved on open bills.", 409, "ITEM_RESERVED");
      }
      const used = await tx.orderExtraItemLine.count({ where: { extraItemId: id } });
      if (used > 0) {
        await tx.extraItem.update({ where: { id }, data: { archivedAt: new Date() } });
      } else {
        await tx.extraItem.delete({ where: { id } });
      }
      await billingAudit(tx, audit, {
        action: AuditAction.EXTRA_ITEM_DELETED,
        module: AuditModule.INVENTORY,
        entityType: "ExtraItem",
        entityId: id,
        message: `Extra item ${item.name} ${used > 0 ? "archived" : "deleted"}`,
      });
      return { ok: true, archived: used > 0 };
    }, EXTRA_ITEM_TX)
  );
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function setExtraItemImage(id: string, file: unknown, audit: BillingAudit) {
  if (!(file instanceof File) || file.size === 0) throw new BillingError("Choose an image to upload.");
  if (!IMAGE_TYPES.has(file.type.toLowerCase())) throw new BillingError("Use a JPG, PNG, or WebP image.");
  if (file.size > 5 * 1024 * 1024) throw new BillingError("Image must be 5 MB or smaller.");
  const item = await withDbRetry(() =>
    prisma.extraItem.findUnique({ where: { id }, select: { id: true, archivedAt: true } })
  );
  if (!item) throw new BillingError("Extra item not found.", 404, "NOT_FOUND");
  if (item.archivedAt) throw new BillingError("Archived items cannot be edited.", 409, "ARCHIVED");
  const imageUrl = await uploadExtraItemImage(id, file);
  await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      await tx.extraItem.update({ where: { id }, data: { imageUrl } });
      await billingAudit(tx, audit, {
        action: AuditAction.EXTRA_ITEM_UPDATED,
        module: AuditModule.INVENTORY,
        entityType: "ExtraItem",
        entityId: id,
        message: "Extra item photo updated",
      });
    }, EXTRA_ITEM_TX)
  );
  return getExtraItem(id);
}
