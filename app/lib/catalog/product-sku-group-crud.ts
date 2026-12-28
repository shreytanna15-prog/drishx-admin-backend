/**
 * CRUD for ProductSkuGroup (admin). Multiple groups per product.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { AuditAction, AuditModule, recordAuditEvent } from "../audit";
import {
  buildAuditRequestContext,
  type AuditRequestContext,
} from "../audit/request-context";
import { rangeCardKey } from "./catalog-range-card";
import {
  assertGroupActivatable,
  collapseMembersToRangeGrain,
  findCrossGroupCollisions,
  type ActivateMemberInput,
} from "./product-sku-group-activate";
import { ProductSkuGroupError } from "./product-sku-group-errors";
import { buildSkuGroupCellIndex } from "./product-sku-group-cell-index";
import {
  skuGroupLabelFor,
  skuGroupNameProductSelect,
} from "./product-sku-group-identity";
import { storedSkuGroupName } from "./product-sku-group-name";
import {
  assertNoOpenStockCheck,
  lockLensProduct,
  replaceSkuGroupMembers,
  syncSkuGroupMembership,
} from "./range-card-write";

type Tx = Prisma.TransactionClient;

export type SkuGroupActor = {
  actorUserId: string;
  request?: AuditRequestContext | null;
};

export function skuGroupActor(
  actorUserId: string,
  req: Parameters<typeof buildAuditRequestContext>[0]
): SkuGroupActor {
  return { actorUserId, request: buildAuditRequestContext(req) };
}

const TX_OPTS = { maxWait: 10_000, timeout: 30_000 };

function dec(n: number): Prisma.Decimal {
  return new Prisma.Decimal(n);
}

function num(d: Prisma.Decimal | number): number {
  return typeof d === "number" ? d : Number(d);
}

const memberVariantSelect = {
  id: true,
  productId: true,
  skuCode: true,
  name: true,
  sellingPrice: true,
  purchasePrice: true,
  sphMin: true,
  sphMax: true,
  cylMin: true,
  cylMax: true,
  axis: true,
  isActive: true,
  additionId: true,
  eye: true,
  powerRangeId: true,
  axisId: true,
} satisfies Prisma.LensProductVariantSelect;

type MemberVariant = Prisma.LensProductVariantGetPayload<{
  select: typeof memberVariantSelect;
}>;

const groupInclude = {
  product: { select: skuGroupNameProductSelect },
  members: {
    orderBy: { sortOrder: "asc" as const },
    include: { variant: { select: memberVariantSelect } },
  },
} satisfies Prisma.ProductSkuGroupInclude;

type GroupRow = Prisma.ProductSkuGroupGetPayload<{ include: typeof groupInclude }>;

export type SerializedSkuGroup = ReturnType<typeof serializeGroup>;

function labelOf(group: GroupRow) {
  return skuGroupLabelFor(
    group.name,
    group.product,
    group.members.map((m) => m.variant)
  );
}

function cardOf(v: { powerRangeId: string; axisId: string | null }) {
  return rangeCardKey(v.powerRangeId, v.axisId);
}

export function serializeGroup(group: GroupRow) {
  return {
    id: group.id,
    productId: group.productId,
    name: group.name,
    label: labelOf(group),
    generatedName: skuGroupLabelFor(
      null,
      group.product,
      group.members.map((m) => m.variant)
    ),
    sellingPrice: num(group.sellingPrice),
    isActive: group.isActive,
    primaryVariantId: group.primaryVariantId,
    members: group.members.map((m) => ({
      id: m.id,
      variantId: m.variantId,
      sortOrder: m.sortOrder,
      skuCode: m.variant.skuCode,
      name: m.variant.name,
      sellingPrice: num(m.variant.sellingPrice),
      purchasePrice: num(m.variant.purchasePrice),
      sphMin: num(m.variant.sphMin),
      sphMax: num(m.variant.sphMax),
      cylMin: num(m.variant.cylMin),
      cylMax: num(m.variant.cylMax),
      axis: m.variant.axis,
      isActive: m.variant.isActive,
      powerRangeId: m.variant.powerRangeId,
      axisId: m.variant.axisId,
    })),
  };
}

function memberActivateInput(v: MemberVariant, familyCode: string): ActivateMemberInput {
  return {
    variantId: v.id,
    familyCode,
    productId: v.productId,
    skuCode: v.skuCode,
    sphMin: num(v.sphMin),
    sphMax: num(v.sphMax),
    cylMin: num(v.cylMin),
    cylMax: num(v.cylMax),
    axis: v.axis,
    isActive: v.isActive,
    sellingPrice: num(v.sellingPrice),
    additionId: v.additionId,
    eye: v.eye,
    powerRangeId: v.powerRangeId,
    axisId: v.axisId,
  };
}

async function auditGroup(
  tx: Tx,
  actor: SkuGroupActor | undefined,
  event: string,
  groupId: string,
  message: string,
  context: Record<string, unknown> = {}
) {
  await recordAuditEvent(tx, {
    action: AuditAction.SETTINGS_UPDATED,
    module: AuditModule.INVENTORY,
    entityType: "ProductSkuGroup",
    entityId: groupId,
    actor: actor
      ? { actorType: "HUMAN", actorUserId: actor.actorUserId, actorName: null }
      : { actorType: "SYSTEM", actorUserId: null, actorName: null },
    request: actor?.request ?? null,
    context: { event, ...context },
    activityMessage: message,
  });
}

function snapshotOf(group: GroupRow) {
  return {
    name: group.name,
    sellingPrice: num(group.sellingPrice),
    isActive: group.isActive,
    primaryVariantId: group.primaryVariantId,
    rangeKeys: [...new Set(group.members.map((m) => cardOf(m.variant)))],
  };
}

async function otherActiveGroups(tx: Tx, productId: string, groupId: string) {
  const groups = await tx.productSkuGroup.findMany({
    where: { productId, isActive: true, id: { not: groupId } },
    include: groupInclude,
  });
  return groups.map((g) => ({
    id: g.id,
    label: labelOf(g),
    members: collapseMembersToRangeGrain(
      g.members.map((m) => memberActivateInput(m.variant, g.product.family.code))
    ),
  }));
}

async function assertActivatable(
  tx: Tx,
  args: {
    groupId: string;
    productId: string;
    sellingPrice: number;
    primaryVariantId: string | null;
    members: MemberVariant[];
    familyCode: string;
    message: string;
  }
) {
  const [productVariants, others] = await Promise.all([
    tx.lensProductVariant.findMany({
      where: { productId: args.productId },
      select: { id: true, powerRangeId: true, axisId: true, isActive: true },
    }),
    otherActiveGroups(tx, args.productId, args.groupId),
  ]);
  const check = assertGroupActivatable({
    productId: args.productId,
    sellingPrice: args.sellingPrice,
    primaryVariantId: args.primaryVariantId,
    productVariants,
    members: args.members.map((m) => memberActivateInput(m, args.familyCode)),
    otherActiveGroups: others,
  });
  if (!check.ok) {
    const onlyCross = check.failures.every((f) => f.code === "CROSS_GROUP_COLLISION");
    throw new ProductSkuGroupError(
      onlyCross ? check.failures[0]!.message : args.message,
      409,
      onlyCross ? "CROSS_GROUP_COLLISION" : "GROUP_NOT_ACTIVATABLE",
      {
        messages: check.failures.map((f) => f.message),
        collisions: check.collisions,
      }
    );
  }
}

export async function listProductSkuGroups(productId: string) {
  const groups = await prisma.productSkuGroup.findMany({
    where: { productId },
    include: groupInclude,
    orderBy: { createdAt: "asc" },
  });
  return groups.map(serializeGroup);
}

export type SkuGroupListStatus = "all" | "active" | "draft";

export type SkuGroupListItem = {
  id: string;
  label: string;
  productId: string;
  productName: string;
  family: string;
  sellingPrice: number;
  rangeCount: number;
  status: "active" | "draft";
  updatedAt: string;
};

const attrSelect = { select: { code: true, name: true } } as const;

const groupListSelect = {
  id: true,
  productId: true,
  name: true,
  sellingPrice: true,
  isActive: true,
  updatedAt: true,
  product: {
    select: {
      family: attrSelect,
      base: attrSelect,
      material: attrSelect,
      index: attrSelect,
      color: attrSelect,
      coating: attrSelect,
      diameter: attrSelect,
      progressiveType: attrSelect,
    },
  },
  members: {
    select: {
      variant: {
        select: {
          powerRangeId: true,
          axisId: true,
          sphMin: true,
          sphMax: true,
          cylMin: true,
          cylMax: true,
          axis: true,
        },
      },
    },
  },
} satisfies Prisma.ProductSkuGroupSelect;

/** Every SKU group across products, newest change first. */
export async function listAllProductSkuGroups(params: {
  q?: string;
  status?: SkuGroupListStatus;
  page?: number;
  limit?: number;
}) {
  const page = Number.isFinite(params.page) ? Math.max(1, Math.floor(params.page!)) : 1;
  const limit = Number.isFinite(params.limit)
    ? Math.min(100, Math.max(1, Math.floor(params.limit!)))
    : 20;
  const needle = params.q?.trim().slice(0, 100).toLowerCase() ?? "";
  const where: Prisma.ProductSkuGroupWhereInput =
    params.status === "active"
      ? { isActive: true }
      : params.status === "draft"
        ? { isActive: false }
        : {};
  const orderBy: Prisma.ProductSkuGroupOrderByWithRelationInput[] = [
    { updatedAt: "desc" },
    { id: "asc" },
  ];

  const toRow = (g: Prisma.ProductSkuGroupGetPayload<{ select: typeof groupListSelect }>) => {
    const p = g.product;
    const attrs = [
      p.family,
      p.progressiveType,
      p.base,
      p.material,
      p.index,
      p.color,
      p.coating,
      p.diameter,
    ].flatMap((a) => (a ? [a] : []));
    const members = g.members.map((m) => m.variant);
    const item: SkuGroupListItem = {
      id: g.id,
      label: skuGroupLabelFor(g.name, p, members),
      productId: g.productId,
      productName: attrs.map((a) => a.code).join(" · "),
      family: p.family.code,
      sellingPrice: num(g.sellingPrice),
      rangeCount: new Set(members.map(cardOf)).size,
      status: g.isActive ? "active" : "draft",
      updatedAt: g.updatedAt.toISOString(),
    };
    return { item, attrs };
  };

  let items: SkuGroupListItem[];
  let total: number;
  if (needle) {
    // Generated labels are not stored, so search matches in memory.
    const rows = await prisma.productSkuGroup.findMany({ where, orderBy, select: groupListSelect });
    const hits = rows.flatMap((g) => {
      const { item, attrs } = toRow(g);
      const values = [item.label, item.productName, ...attrs.flatMap((a) => [a.code, a.name])];
      return values.some((v) => v.toLowerCase().includes(needle)) ? [item] : [];
    });
    total = hits.length;
    items = hits.slice((page - 1) * limit, page * limit);
  } else {
    const [count, rows] = await Promise.all([
      prisma.productSkuGroup.count({ where }),
      prisma.productSkuGroup.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        select: groupListSelect,
      }),
    ]);
    total = count;
    items = rows.map((g) => toRow(g).item);
  }
  return { items, page, limit, hasMore: page * limit < total, total };
}

export async function getProductSkuGroupById(groupId: string) {
  const group = await prisma.productSkuGroup.findUnique({
    where: { id: groupId },
    include: groupInclude,
  });
  if (!group) {
    throw new ProductSkuGroupError("SKU group not found.", 404, "NOT_FOUND");
  }
  return serializeGroup(group);
}

/** Legacy product-scoped GET: one group, none, or 409 if several exist. */
export async function getProductSkuGroup(productId: string) {
  const groups = await prisma.productSkuGroup.findMany({
    where: { productId },
    include: groupInclude,
    orderBy: { createdAt: "asc" },
  });
  if (groups.length === 0) return null;
  if (groups.length > 1) {
    throw new ProductSkuGroupError(
      "This product has more than one SKU group.",
      409,
      "MULTIPLE_GROUPS"
    );
  }
  return serializeGroup(groups[0]!);
}

export type UpsertSkuGroupInput = {
  productId: string;
  groupId?: string;
  name?: string | null;
  sellingPrice: number;
  primaryVariantId?: string | null;
  memberVariantIds: string[];
  actor?: SkuGroupActor;
};

export async function createProductSkuGroup(input: UpsertSkuGroupInput) {
  return saveProductSkuGroup({ ...input, groupId: undefined });
}

export async function upsertProductSkuGroup(input: UpsertSkuGroupInput) {
  if (input.groupId) return saveProductSkuGroup(input);
  const existing = await prisma.productSkuGroup.findMany({
    where: { productId: input.productId },
    select: { id: true },
  });
  if (existing.length > 1) {
    throw new ProductSkuGroupError(
      "This product has more than one SKU group.",
      409,
      "MULTIPLE_GROUPS"
    );
  }
  return saveProductSkuGroup({ ...input, groupId: existing[0]?.id });
}

/** Set the selling price on every child of the given range cards and audit it. */
async function repriceSkuGroupCards(
  tx: Tx,
  args: {
    group: GroupRow;
    cards: Set<string>;
    variants: Array<{ id: string; powerRangeId: string; axisId: string | null }>;
    sellingPrice: number;
    actor?: SkuGroupActor;
  }
) {
  const ids = args.variants.filter((v) => args.cards.has(cardOf(v))).map((v) => v.id);
  await tx.lensProductVariant.updateMany({
    where: { id: { in: ids } },
    data: { sellingPrice: dec(args.sellingPrice) },
  });
  await auditGroup(
    tx,
    args.actor,
    "PRODUCT_SKU_GROUP_PRICE_UPDATED",
    args.group.id,
    `SKU group price updated: ${labelOf(args.group)}`,
    {
      productId: args.group.productId,
      before: num(args.group.sellingPrice),
      after: args.sellingPrice,
      variantIds: ids,
    }
  );
}

async function saveProductSkuGroup(input: UpsertSkuGroupInput) {
  if (!(input.sellingPrice > 0)) {
    throw new ProductSkuGroupError(
      "sellingPrice must be greater than zero.",
      400,
      "VALIDATION"
    );
  }
  const rawIds = [...new Set(input.memberVariantIds.map(String))];
  if (rawIds.length === 0) {
    throw new ProductSkuGroupError(
      "Select at least two ranges.",
      400,
      "VALIDATION"
    );
  }

  const group = await prisma.$transaction(async (tx) => {
    await lockLensProduct(tx, input.productId);
    const product = await tx.lensProduct.findUnique({
      where: { id: input.productId },
      select: skuGroupNameProductSelect,
    });
    if (!product) {
      throw new ProductSkuGroupError("Product not found.", 404, "NOT_FOUND");
    }

    const all = await tx.lensProductVariant.findMany({
      where: { productId: input.productId },
      select: memberVariantSelect,
      orderBy: { skuCode: "asc" },
    });
    const byId = new Map(all.map((v) => [v.id, v]));
    const missing = rawIds.filter((id) => !byId.has(id));
    if (missing.length > 0) {
      const foreign = await tx.lensProductVariant.count({
        where: { id: { in: missing } },
      });
      throw foreign > 0
        ? new ProductSkuGroupError("Variant belongs to another product.", 400, "WRONG_PRODUCT")
        : new ProductSkuGroupError("One or more variants were not found.", 400, "VALIDATION");
    }

    const cards = [...new Set(rawIds.map((id) => cardOf(byId.get(id)!)))];
    if (cards.length < 2) {
      throw new ProductSkuGroupError(
        "A group needs at least two ranges.",
        400,
        "MIN_MEMBERS"
      );
    }

    const members: MemberVariant[] = [];
    for (const card of cards) {
      const children = all.filter((v) => cardOf(v) === card);
      const active = children.filter((v) => v.isActive);
      if (active.length === 0) {
        throw new ProductSkuGroupError(
          `Range ${children[0]!.name} is inactive and cannot be grouped.`,
          400,
          "INACTIVE_RANGE_CARD"
        );
      }
      members.push(...active);
    }
    const ids = members.map((m) => m.id);

    const existing = input.groupId
      ? await tx.productSkuGroup.findUnique({
          where: { id: input.groupId },
          include: groupInclude,
        })
      : null;
    if (input.groupId && !existing) {
      throw new ProductSkuGroupError("SKU group not found.", 404, "NOT_FOUND");
    }
    if (existing && existing.productId !== input.productId) {
      throw new ProductSkuGroupError(
        "SKU group belongs to another product.",
        400,
        "WRONG_PRODUCT"
      );
    }

    const cardSet = new Set(cards);
    const others = await tx.productSkuGroup.findMany({
      where: {
        productId: input.productId,
        ...(existing ? { id: { not: existing.id } } : {}),
      },
      include: groupInclude,
    });
    for (const other of others) {
      const taken = other.members.find((m) => cardSet.has(cardOf(m.variant)));
      if (taken) {
        throw new ProductSkuGroupError(
          `${taken.variant.name} is already in group "${labelOf(other)}".`,
          409,
          "VARIANT_IN_OTHER_GROUP"
        );
      }
    }

    let primaryVariantId = ids[0]!;
    const requestedPrimary = input.primaryVariantId || existing?.primaryVariantId;
    if (requestedPrimary) {
      const primary = byId.get(requestedPrimary);
      const match = primary
        ? members.find((m) => m.id === primary.id) ??
          members.find((m) => cardOf(m) === cardOf(primary))
        : undefined;
      if (match) primaryVariantId = match.id;
      else if (input.primaryVariantId) {
        throw new ProductSkuGroupError(
          "Primary variant must be one of the group members.",
          400,
          "INVALID_PRIMARY_VARIANT"
        );
      }
    }

    if (existing?.isActive) {
      const before = new Set(existing.members.map((m) => cardOf(m.variant)));
      const membershipChanged =
        before.size !== cardSet.size || cards.some((c) => !before.has(c));
      if (membershipChanged) {
        await assertNoOpenStockCheck(
          tx,
          input.productId,
          [...existing.members.map((m) => m.variant), ...members],
          existing.id
        );
      }
      let validated = members;
      if (Math.abs(num(existing.sellingPrice) - input.sellingPrice) >= 0.005) {
        await repriceSkuGroupCards(tx, {
          group: existing,
          cards: cardSet,
          variants: all,
          sellingPrice: input.sellingPrice,
          actor: input.actor,
        });
        const price = dec(input.sellingPrice);
        validated = members.map((m) => ({ ...m, sellingPrice: price }));
      }
      await assertActivatable(tx, {
        groupId: existing.id,
        productId: input.productId,
        sellingPrice: input.sellingPrice,
        primaryVariantId,
        members: validated,
        familyCode: product.family.code,
        message: "Cannot update an active group with invalid membership/prices.",
      });
    }

    const generated = skuGroupLabelFor(null, product, members);
    const name =
      input.name === undefined && existing
        ? existing.name
        : storedSkuGroupName(input.name, generated);

    const data = { name, sellingPrice: dec(input.sellingPrice), primaryVariantId };
    const row = existing
      ? await tx.productSkuGroup.update({ where: { id: existing.id }, data })
      : await tx.productSkuGroup.create({
          data: { ...data, productId: input.productId, isActive: false },
        });
    await replaceSkuGroupMembers(tx, row.id, ids);
    const saved = await tx.productSkuGroup.findUniqueOrThrow({
      where: { id: row.id },
      include: groupInclude,
    });
    await auditGroup(
      tx,
      input.actor,
      existing ? "PRODUCT_SKU_GROUP_UPDATED" : "PRODUCT_SKU_GROUP_CREATED",
      row.id,
      `SKU group ${existing ? "updated" : "created"}: ${labelOf(saved)}`,
      {
        productId: input.productId,
        before: existing ? snapshotOf(existing) : null,
        after: snapshotOf(saved),
      }
    );
    return saved;
  }, TX_OPTS);

  return serializeGroup(group);
}

async function loadGroupForProductAction(productIdOrGroupId: string) {
  const byId = await prisma.productSkuGroup.findUnique({
    where: { id: productIdOrGroupId },
    select: { id: true },
  });
  if (byId) return byId;
  const groups = await prisma.productSkuGroup.findMany({
    where: { productId: productIdOrGroupId },
    select: { id: true },
  });
  if (groups.length === 0) return null;
  if (groups.length > 1) {
    throw new ProductSkuGroupError(
      "This product has more than one SKU group.",
      409,
      "MULTIPLE_GROUPS"
    );
  }
  return groups[0]!;
}

async function withLockedGroup<T>(
  groupId: string,
  fn: (tx: Tx, group: GroupRow) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const seed = await tx.productSkuGroup.findUnique({
      where: { id: groupId },
      select: { productId: true },
    });
    if (!seed) {
      throw new ProductSkuGroupError("SKU group not found.", 404, "NOT_FOUND");
    }
    await lockLensProduct(tx, seed.productId);
    const group = await tx.productSkuGroup.findUnique({
      where: { id: groupId },
      include: groupInclude,
    });
    if (!group) {
      throw new ProductSkuGroupError("SKU group not found.", 404, "NOT_FOUND");
    }
    return fn(tx, group);
  }, TX_OPTS);
}

export async function activateProductSkuGroupById(
  groupId: string,
  actor?: SkuGroupActor
) {
  const updated = await withLockedGroup(groupId, async (tx) => {
    await syncSkuGroupMembership(tx, groupId);
    const group = await tx.productSkuGroup.findUniqueOrThrow({
      where: { id: groupId },
      include: groupInclude,
    });
    const members = group.members.map((m) => m.variant);
    if (!group.isActive) {
      await assertNoOpenStockCheck(tx, group.productId, members, groupId);
    }
    const primaryVariantId = group.primaryVariantId ?? members[0]?.id ?? null;
    await assertActivatable(tx, {
      groupId,
      productId: group.productId,
      sellingPrice: num(group.sellingPrice),
      primaryVariantId,
      members,
      familyCode: group.product.family.code,
      message: "GROUP_NOT_ACTIVATABLE",
    });
    const row = await tx.productSkuGroup.update({
      where: { id: groupId },
      data: { isActive: true, primaryVariantId },
      include: groupInclude,
    });
    await auditGroup(tx, actor, "PRODUCT_SKU_GROUP_ACTIVATED", groupId, `SKU group activated: ${labelOf(row)}`, {
      productId: row.productId,
      after: snapshotOf(row),
    });
    return row;
  });
  return serializeGroup(updated);
}

export async function deactivateProductSkuGroupById(
  groupId: string,
  actor?: SkuGroupActor
) {
  const updated = await withLockedGroup(groupId, async (tx, group) => {
    if (group.isActive) {
      await assertNoOpenStockCheck(
        tx,
        group.productId,
        group.members.map((m) => m.variant),
        groupId
      );
    }
    const row = await tx.productSkuGroup.update({
      where: { id: groupId },
      data: { isActive: false },
      include: groupInclude,
    });
    await auditGroup(tx, actor, "PRODUCT_SKU_GROUP_DEACTIVATED", groupId, `SKU group deactivated: ${labelOf(row)}`, {
      productId: row.productId,
    });
    return row;
  });
  return serializeGroup(updated);
}

export async function deleteProductSkuGroupById(
  groupId: string,
  actor?: SkuGroupActor
) {
  await withLockedGroup(groupId, async (tx, group) => {
    if (group.isActive) {
      throw new ProductSkuGroupError(
        "Deactivate the group before deleting it.",
        409,
        "GROUP_ACTIVE"
      );
    }
    await tx.productSkuGroup.delete({ where: { id: groupId } });
    await auditGroup(tx, actor, "PRODUCT_SKU_GROUP_DELETED", groupId, `SKU group deleted: ${labelOf(group)}`, {
      productId: group.productId,
      before: snapshotOf(group),
    });
  });
  return { ok: true as const };
}

/** Change the group price and every member card's selling price together. */
export async function updateProductSkuGroupPrice(
  groupId: string,
  sellingPrice: number,
  actor?: SkuGroupActor
) {
  if (!Number.isFinite(sellingPrice) || !(sellingPrice > 0)) {
    throw new ProductSkuGroupError(
      "sellingPrice must be greater than zero.",
      400,
      "VALIDATION"
    );
  }
  const updated = await withLockedGroup(groupId, async (tx, group) => {
    const cards = new Set(group.members.map((m) => cardOf(m.variant)));
    const variants = await tx.lensProductVariant.findMany({
      where: { productId: group.productId },
      select: { id: true, powerRangeId: true, axisId: true },
    });
    await repriceSkuGroupCards(tx, { group, cards, variants, sellingPrice, actor });
    return tx.productSkuGroup.update({
      where: { id: groupId },
      data: { sellingPrice: dec(sellingPrice) },
      include: groupInclude,
    });
  });
  return serializeGroup(updated);
}

export async function activateProductSkuGroup(productId: string, actor?: SkuGroupActor) {
  const group = await loadGroupForProductAction(productId);
  if (!group) {
    throw new ProductSkuGroupError("No SKU group on this product.", 404, "NOT_FOUND");
  }
  return activateProductSkuGroupById(group.id, actor);
}

export async function deactivateProductSkuGroup(productId: string, actor?: SkuGroupActor) {
  const group = await loadGroupForProductAction(productId);
  if (!group) {
    throw new ProductSkuGroupError("No SKU group on this product.", 404, "NOT_FOUND");
  }
  return deactivateProductSkuGroupById(group.id, actor);
}

export async function deleteProductSkuGroup(productId: string, actor?: SkuGroupActor) {
  const group = await loadGroupForProductAction(productId);
  if (!group) {
    throw new ProductSkuGroupError("No SKU group on this product.", 404, "NOT_FOUND");
  }
  return deleteProductSkuGroupById(group.id, actor);
}

/** Guard: variant is member of an active group. */
export async function assertVariantNotLockedByActiveGroup(
  variantId: string,
  action: "price" | "delete" | "deactivate"
): Promise<void> {
  const member = await prisma.productSkuGroupMember.findUnique({
    where: { variantId },
    include: {
      group: { select: { isActive: true, productId: true } },
      variant: { select: { skuCode: true } },
    },
  });
  if (member?.group.isActive) {
    const verb =
      action === "price"
        ? "change selling price"
        : action === "deactivate"
          ? "deactivate this variant"
          : "delete this variant";
    throw new ProductSkuGroupError(
      `Cannot ${verb} while SKU ${member.variant.skuCode} is in an active group. Deactivate the group first.`,
      409,
      "ACTIVE_GROUP_LOCK"
    );
  }
}

/** Active groups whose membership, price, or coverage is inconsistent. */
export async function listUnhealthyActiveSkuGroups() {
  const groups = await prisma.productSkuGroup.findMany({
    where: { isActive: true },
    include: groupInclude,
  });
  if (groups.length === 0) return [];
  const variants = await prisma.lensProductVariant.findMany({
    where: { productId: { in: [...new Set(groups.map((g) => g.productId))] }, isActive: true },
    select: { id: true, productId: true, powerRangeId: true, axisId: true },
  });
  const ranges = new Map(
    groups.map((g) => [
      g.id,
      collapseMembersToRangeGrain(
        g.members.filter((m) => m.variant.isActive).map((m) => memberActivateInput(m.variant, g.product.family.code))
      ),
    ])
  );

  const out: Array<{
    groupId: string;
    productId: string;
    name: string | null;
    messages: string[];
  }> = [];
  for (const group of groups) {
    const messages: string[] = [];
    const rangeMembers = ranges.get(group.id)!;
    const cards = new Set(group.members.map((m) => cardOf(m.variant)));
    const memberIds = new Set(group.members.map((m) => m.variantId));
    if (rangeMembers.length < 2) {
      messages.push("Active group has fewer than 2 range cards.");
    }
    const index = buildSkuGroupCellIndex(rangeMembers);
    if (index.collisions.length > 0) {
      messages.push(
        `Active group has ${index.collisions.length} overlapping power cell(s).`
      );
    }
    const missing = variants.filter(
      (v) => v.productId === group.productId && cards.has(cardOf(v)) && !memberIds.has(v.id)
    );
    if (missing.length > 0) {
      messages.push(`${missing.length} active SKU(s) on member ranges are missing from the group.`);
    }
    const price = num(group.sellingPrice);
    const drifted = group.members.filter(
      (m) => Math.abs(num(m.variant.sellingPrice) - price) >= 0.005
    );
    if (drifted.length > 0) {
      messages.push(`${drifted.length} member SKU(s) have a different selling price than the group.`);
    }
    for (const other of groups) {
      if (other.id === group.id || other.productId !== group.productId) continue;
      const overlap = findCrossGroupCollisions(index, ranges.get(other.id)!);
      if (overlap.length > 0) {
        messages.push(`Overlaps active group "${labelOf(other)}" on ${overlap.length} power cell(s).`);
      }
    }
    if (messages.length > 0) {
      out.push({
        groupId: group.id,
        productId: group.productId,
        name: labelOf(group),
        messages,
      });
    }
  }
  return out;
}
