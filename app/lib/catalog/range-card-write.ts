/**
 * Single writer for range × axis card prices and status.
 */

import { Prisma } from "@prisma/client";
import { AuditAction, AuditModule, recordAuditEvent } from "../audit";
import { rangeCardKey } from "./catalog-range-card";
import { ProductSkuGroupError } from "./product-sku-group-errors";
import { isProductSkuGroupingEnabled } from "./product-sku-group-feature-flags";

type Tx = Prisma.TransactionClient;

export async function lockLensProduct(tx: Tx, productId: string) {
  await tx.$queryRaw`SELECT "id" FROM "LensProduct" WHERE "id" = ${productId} FOR UPDATE`;
}

/** Fail with STOCK_CHECK_OPEN when any of these range cards or groups is frozen. */
export async function assertNoOpenStockCheck(
  tx: Tx,
  productId: string,
  variants: Array<{ powerRangeId: string; axisId: string | null }>,
  groupIds?: string | string[],
  action = "changing this group"
) {
  if (variants.length === 0) return;
  const cards = new Set(variants.map((v) => rangeCardKey(v.powerRangeId, v.axisId)));
  const groupKeys = new Set(
    (groupIds == null ? [] : Array.isArray(groupIds) ? groupIds : [groupIds]).map(
      (id) => `sku-group:${id}`
    )
  );
  const sessions = await tx.catalogStockCheckSession.findMany({
    where: {
      status: { in: ["OPEN", "SUBMITTED", "RESOLVING"] },
      OR: [{ productId }, { productId: null }],
    },
    select: { publicId: true, groupKey: true, seedVariantId: true, productId: true },
  });
  if (sessions.length === 0) return;
  const seeds = await tx.lensProductVariant.findMany({
    where: {
      id: { in: sessions.flatMap((s) => (s.seedVariantId ? [s.seedVariantId] : [])) },
      productId,
    },
    select: { id: true, powerRangeId: true, axisId: true },
  });
  const seedCard = new Map(seeds.map((s) => [s.id, rangeCardKey(s.powerRangeId, s.axisId)]));
  for (const s of sessions) {
    const card = s.seedVariantId ? seedCard.get(s.seedVariantId) : undefined;
    const hit =
      (s.groupKey != null && groupKeys.has(s.groupKey)) ||
      (card && cards.has(card)) ||
      (s.productId === productId && !s.seedVariantId);
    if (hit) {
      throw new ProductSkuGroupError(
        `Stock check ${s.publicId} is still open on one of these ranges. Finish or cancel it before ${action}.`,
        409,
        "STOCK_CHECK_OPEN"
      );
    }
  }
}

/** Replace a group's members with the given ordered variant ids. */
export async function replaceSkuGroupMembers(
  tx: Tx,
  groupId: string,
  variantIds: string[]
) {
  await tx.productSkuGroupMember.deleteMany({ where: { groupId } });
  await tx.productSkuGroupMember.createMany({
    data: variantIds.map((variantId, sortOrder) => ({
      groupId,
      variantId,
      sortOrder,
    })),
  });
}

/**
 * Bring a group's membership in line with the active children of its cards.
 * A fully inactive card keeps its existing members so activation can report it.
 */
export async function syncSkuGroupMembership(tx: Tx, groupId: string) {
  const group = await tx.productSkuGroup.findUniqueOrThrow({
    where: { id: groupId },
    select: {
      productId: true,
      primaryVariantId: true,
      members: {
        orderBy: { sortOrder: "asc" },
        select: {
          variantId: true,
          variant: { select: { powerRangeId: true, axisId: true } },
        },
      },
    },
  });
  const cards = [
    ...new Set(
      group.members.map((m) =>
        rangeCardKey(m.variant.powerRangeId, m.variant.axisId)
      )
    ),
  ];
  const variants = await tx.lensProductVariant.findMany({
    where: { productId: group.productId },
    select: { id: true, powerRangeId: true, axisId: true, isActive: true },
    orderBy: { skuCode: "asc" },
  });
  const current = new Set(group.members.map((m) => m.variantId));
  const next: string[] = [];
  for (const card of cards) {
    const children = variants.filter(
      (v) => rangeCardKey(v.powerRangeId, v.axisId) === card
    );
    const active = children.filter((v) => v.isActive);
    next.push(
      ...(active.length > 0
        ? active
        : children.filter((v) => current.has(v.id))
      ).map((v) => v.id)
    );
  }
  const changed =
    next.length !== current.size || next.some((id) => !current.has(id));
  if (changed) await replaceSkuGroupMembers(tx, groupId, next);
  if (group.primaryVariantId && !next.includes(group.primaryVariantId)) {
    const old = variants.find((v) => v.id === group.primaryVariantId);
    const replacement =
      (old &&
        variants.find(
          (v) =>
            next.includes(v.id) &&
            rangeCardKey(v.powerRangeId, v.axisId) ===
              rangeCardKey(old.powerRangeId, old.axisId)
        )?.id) ??
      next[0] ??
      null;
    await tx.productSkuGroup.update({
      where: { id: groupId },
      data: { primaryVariantId: replacement },
    });
  }
  return next;
}

export type RangeCardWriteInput = {
  variantId: string;
  purchasePrice?: number;
  sellingPrice?: number;
  isActive?: boolean;
  actorUserId: string;
  source?: "catalog" | "intake";
};

export async function writeRangeCard(tx: Tx, input: RangeCardWriteInput) {
  const seed = await tx.lensProductVariant.findUnique({
    where: { id: input.variantId },
    select: { productId: true, powerRangeId: true, axisId: true, skuCode: true },
  });
  if (!seed) {
    throw new ProductSkuGroupError("Variant not found.", 404, "NOT_FOUND");
  }
  await lockLensProduct(tx, seed.productId);

  const siblings = await tx.lensProductVariant.findMany({
    where: {
      productId: seed.productId,
      powerRangeId: seed.powerRangeId,
      axisId: seed.axisId,
    },
    select: {
      id: true,
      purchasePrice: true,
      sellingPrice: true,
      isActive: true,
      skuGroupMember: {
        select: {
          group: { select: { id: true, isActive: true, sellingPrice: true } },
        },
      },
    },
    orderBy: [{ isActive: "desc" }, { skuCode: "asc" }],
  });
  const group = siblings.find((s) => s.skuGroupMember)?.skuGroupMember?.group;

  if (group?.isActive && isProductSkuGroupingEnabled()) {
    if (
      input.sellingPrice !== undefined &&
      Number(group.sellingPrice) !== Number(input.sellingPrice)
    ) {
      throw new ProductSkuGroupError(
        `Cannot change selling price while this range is in an active group priced at ₹${Number(group.sellingPrice)}. Change the group price or deactivate the group first.`,
        409,
        "ACTIVE_GROUP_LOCK"
      );
    }
    if (input.isActive === false && siblings.some((s) => s.isActive)) {
      throw new ProductSkuGroupError(
        "Cannot deactivate this range while it is in an active group. Deactivate the group or remove this range first.",
        409,
        "ACTIVE_GROUP_LOCK"
      );
    }
  }

  const rep = siblings[0]!;
  const before = {
    purchasePrice: Number(rep.purchasePrice),
    sellingPrice: Number(rep.sellingPrice),
    isActive: siblings.some((s) => s.isActive),
  };
  const after = {
    purchasePrice: input.purchasePrice ?? before.purchasePrice,
    sellingPrice: input.sellingPrice ?? before.sellingPrice,
    isActive: input.isActive ?? before.isActive,
  };

  const data: Prisma.LensProductVariantUpdateManyMutationInput = {};
  if (input.purchasePrice !== undefined) data.purchasePrice = input.purchasePrice;
  if (input.sellingPrice !== undefined) data.sellingPrice = input.sellingPrice;
  if (input.isActive !== undefined) data.isActive = input.isActive;

  const childVariantIds = siblings.map((s) => s.id);
  if (Object.keys(data).length > 0) {
    await tx.lensProductVariant.updateMany({
      where: { id: { in: childVariantIds } },
      data,
    });
  }

  if (group && input.isActive !== undefined) {
    await syncSkuGroupMembership(tx, group.id);
  }

  const changes = (Object.keys(before) as Array<keyof typeof before>).flatMap(
    (field) =>
      before[field] === after[field]
        ? []
        : [{ field, before: before[field], after: after[field] }]
  );

  if (input.source !== "intake" || changes.length > 0) {
    await recordAuditEvent(tx, {
      action: AuditAction.SETTINGS_UPDATED,
      module: AuditModule.INVENTORY,
      entityType: "LensProductVariant",
      entityId: input.variantId,
      actor: {
        actorType: "HUMAN",
        actorUserId: input.actorUserId,
        actorName: null,
      },
      changes,
      context: {
        event: "LENS_PRODUCT_RANGE_CARD_UPDATED",
        source: input.source ?? "catalog",
        skuCode: seed.skuCode,
        powerRangeId: seed.powerRangeId,
        axisId: seed.axisId,
        childVariantIds,
        before,
        after,
      },
      activityMessage: `Lens range updated: ${seed.skuCode}`,
    });
  }

  return { childVariantIds, before, after };
}

export type IntakeRangeCardPriceLine = {
  variantId: string;
  purchasePrice: number;
  sellingPrice: number;
  quantity: number;
};

/**
 * Apply intake prices per range card. Selling prices on one card must agree;
 * differing purchase costs are averaged by quantity. Writes each card once.
 */
export async function applyIntakeRangeCardPrices(
  tx: Tx,
  lines: IntakeRangeCardPriceLine[],
  actorUserId: string
) {
  if (lines.length === 0) return;
  const variants = await tx.lensProductVariant.findMany({
    where: { id: { in: lines.map((l) => l.variantId) } },
    select: { id: true, productId: true, powerRangeId: true, axisId: true, skuCode: true },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));
  const perCard = new Map<string, IntakeRangeCardPriceLine[]>();
  for (const line of lines) {
    const v = byId.get(line.variantId);
    if (!v) continue;
    const key = `${v.productId}::${rangeCardKey(v.powerRangeId, v.axisId)}`;
    const card = perCard.get(key);
    if (!card) {
      perCard.set(key, [line]);
      continue;
    }
    if (card[0]!.sellingPrice !== line.sellingPrice) {
      throw new ProductSkuGroupError(
        `Two lines set different selling prices for the same range (${v.skuCode}). Use one selling price per range.`,
        400,
        "CONFLICTING_RANGE_PRICE"
      );
    }
    card.push(line);
  }
  for (const key of [...perCard.keys()].toSorted()) {
    const card = perCard.get(key)!;
    const first = card[0]!;
    let purchasePrice = first.purchasePrice;
    if (card.some((l) => l.purchasePrice !== first.purchasePrice)) {
      const totalQty = card.reduce((sum, l) => sum + Math.max(0, l.quantity), 0);
      const average =
        totalQty > 0
          ? card.reduce((sum, l) => sum + l.purchasePrice * Math.max(0, l.quantity), 0) /
            totalQty
          : card.reduce((sum, l) => sum + l.purchasePrice, 0) / card.length;
      purchasePrice = Math.round((average + Number.EPSILON) * 100) / 100;
    }
    await writeRangeCard(tx, {
      variantId: first.variantId,
      purchasePrice,
      sellingPrice: first.sellingPrice,
      actorUserId,
      source: "intake",
    });
  }
}
