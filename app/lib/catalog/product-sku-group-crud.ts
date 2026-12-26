/**
 * CRUD for ProductSkuGroup (admin). Multiple groups per product.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { rangeCardKey } from "./catalog-range-card";
import { assertGroupActivatable } from "./product-sku-group-activate";
import { ProductSkuGroupError } from "./product-sku-group-errors";
import { buildSkuGroupCellIndex } from "./product-sku-group-cell-index";

function dec(n: number): Prisma.Decimal {
  return new Prisma.Decimal(n);
}

function num(d: Prisma.Decimal | number): number {
  return typeof d === "number" ? d : Number(d);
}

const groupInclude = {
  members: {
    orderBy: { sortOrder: "asc" as const },
    include: {
      variant: {
        select: {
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
        },
      },
    },
  },
} as const;

export type SerializedSkuGroup = ReturnType<typeof serializeGroup>;

export function serializeGroup(
  group: Prisma.ProductSkuGroupGetPayload<{ include: typeof groupInclude }>
) {
  return {
    id: group.id,
    productId: group.productId,
    name: group.name,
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

function memberActivateInput(
  v: Prisma.ProductSkuGroupGetPayload<{
    include: typeof groupInclude;
  }>["members"][number]["variant"]
) {
  return {
    variantId: v.id,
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

async function productVariantsForActivate(productId: string) {
  return prisma.lensProductVariant.findMany({
    where: { productId },
    select: {
      id: true,
      powerRangeId: true,
      axisId: true,
      isActive: true,
    },
  });
}

async function expandMemberIdsToRangeSiblings(
  productId: string,
  ids: string[]
): Promise<string[]> {
  const selected = await prisma.lensProductVariant.findMany({
    where: { id: { in: ids } },
    select: { id: true, productId: true, powerRangeId: true, axisId: true },
  });
  if (selected.length !== ids.length) {
    throw new ProductSkuGroupError(
      "One or more variants were not found.",
      400,
      "VALIDATION"
    );
  }
  for (const v of selected) {
    if (v.productId !== productId) {
      throw new ProductSkuGroupError(
        `Variant belongs to another product.`,
        400,
        "WRONG_PRODUCT"
      );
    }
  }
  const cards = new Set(
    selected.map((v) => rangeCardKey(v.powerRangeId, v.axisId))
  );
  const all = await prisma.lensProductVariant.findMany({
    where: { productId },
    select: { id: true, powerRangeId: true, axisId: true, skuCode: true },
    orderBy: { skuCode: "asc" },
  });
  return all
    .filter((v) => cards.has(rangeCardKey(v.powerRangeId, v.axisId)))
    .map((v) => v.id);
}

function defaultGroupName(
  variants: Array<{ rangeLabel?: string; sphMin: Prisma.Decimal | number; cylMin: Prisma.Decimal | number; axis: number | null }>
) {
  const labels = [
    ...new Set(
      variants.map((v) => {
        const range = `${num(v.sphMin)}/${num(v.cylMin)}`;
        return v.axis != null ? `${range} ${Math.trunc(v.axis)}` : range;
      })
    ),
  ];
  return labels.join(" + ") || "SKU group";
}

export async function listProductSkuGroups(productId: string) {
  const groups = await prisma.productSkuGroup.findMany({
    where: { productId },
    include: groupInclude,
    orderBy: { createdAt: "asc" },
  });
  return groups.map(serializeGroup);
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
};

async function assertMembersAvailable(
  productId: string,
  ids: string[],
  groupId?: string
) {
  const taken = await prisma.productSkuGroupMember.findMany({
    where: {
      variantId: { in: ids },
      ...(groupId ? { groupId: { not: groupId } } : {}),
    },
    include: {
      group: { select: { id: true, productId: true } },
      variant: { select: { skuCode: true } },
    },
  });
  if (taken.length > 0) {
    throw new ProductSkuGroupError(
      `SKU ${taken[0]!.variant.skuCode} is already in another group.`,
      409,
      "VARIANT_IN_OTHER_GROUP"
    );
  }
  void productId;
}

export async function createProductSkuGroup(input: UpsertSkuGroupInput) {
  return saveProductSkuGroup({ ...input, groupId: undefined, createOnly: true });
}

export async function upsertProductSkuGroup(input: UpsertSkuGroupInput) {
  if (input.groupId) {
    return saveProductSkuGroup({ ...input, createOnly: false });
  }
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
  return saveProductSkuGroup({
    ...input,
    groupId: existing[0]?.id,
    createOnly: existing.length === 0,
  });
}

async function saveProductSkuGroup(
  input: UpsertSkuGroupInput & { createOnly: boolean }
) {
  const product = await prisma.lensProduct.findUnique({
    where: { id: input.productId },
    select: { id: true },
  });
  if (!product) {
    throw new ProductSkuGroupError("Product not found.", 404, "NOT_FOUND");
  }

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
      "Select at least one member range.",
      400,
      "VALIDATION"
    );
  }

  const ids = await expandMemberIdsToRangeSiblings(input.productId, rawIds);
  const variants = await prisma.lensProductVariant.findMany({
    where: { id: { in: ids } },
  });
  if (variants.length !== ids.length) {
    throw new ProductSkuGroupError(
      "One or more variants were not found.",
      400,
      "VALIDATION"
    );
  }

  let existing = input.groupId
    ? await prisma.productSkuGroup.findUnique({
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
  if (input.createOnly) existing = null;

  await assertMembersAvailable(input.productId, ids, existing?.id);

  let primaryVariantId: string | null = null;
  if (input.primaryVariantId) {
    if (ids.includes(input.primaryVariantId)) {
      primaryVariantId = input.primaryVariantId;
    } else {
      const primary = await prisma.lensProductVariant.findUnique({
        where: { id: input.primaryVariantId },
        select: { productId: true, powerRangeId: true, axisId: true },
      });
      const match = primary
        ? variants.find(
            (v) =>
              rangeCardKey(v.powerRangeId, v.axisId) ===
              rangeCardKey(primary.powerRangeId, primary.axisId)
          )
        : null;
      if (!primary || primary.productId !== input.productId || !match) {
        throw new ProductSkuGroupError(
          "Primary variant must be one of the group members.",
          400,
          "INVALID_PRIMARY_VARIANT"
        );
      }
      primaryVariantId = match.id;
    }
  } else if (
    existing?.primaryVariantId &&
    ids.includes(existing.primaryVariantId)
  ) {
    primaryVariantId = existing.primaryVariantId;
  }

  if (existing?.isActive) {
    const productVariants = await productVariantsForActivate(input.productId);
    const byId = new Map(variants.map((v) => [v.id, v]));
    const check = assertGroupActivatable({
      productId: input.productId,
      sellingPrice: input.sellingPrice,
      primaryVariantId,
      productVariants,
      members: ids.map((id) => {
        const v = byId.get(id)!;
        return {
          variantId: v.id,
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
      }),
    });
    if (!check.ok) {
      throw new ProductSkuGroupError(
        "Cannot update an active group with invalid membership/prices.",
        409,
        "GROUP_NOT_ACTIVATABLE",
        {
          messages: check.failures.map((f) => f.message),
          collisions: check.collisions,
        }
      );
    }
  }

  const name = input.name?.trim() || defaultGroupName(variants);

  const group = await prisma.$transaction(async (tx) => {
    const row = existing
      ? await tx.productSkuGroup.update({
          where: { id: existing.id },
          data: {
            name,
            sellingPrice: dec(input.sellingPrice),
            primaryVariantId,
          },
        })
      : await tx.productSkuGroup.create({
          data: {
            productId: input.productId,
            name,
            sellingPrice: dec(input.sellingPrice),
            primaryVariantId,
            isActive: false,
          },
        });

    await tx.productSkuGroupMember.deleteMany({ where: { groupId: row.id } });
    await tx.productSkuGroupMember.createMany({
      data: ids.map((variantId, sortOrder) => ({
        groupId: row.id,
        variantId,
        sortOrder,
      })),
    });

    return tx.productSkuGroup.findUniqueOrThrow({
      where: { id: row.id },
      include: groupInclude,
    });
  });

  return serializeGroup(group);
}

async function loadGroupForProductAction(productIdOrGroupId: string) {
  const byId = await prisma.productSkuGroup.findUnique({
    where: { id: productIdOrGroupId },
    include: groupInclude,
  });
  if (byId) return byId;
  const groups = await prisma.productSkuGroup.findMany({
    where: { productId: productIdOrGroupId },
    include: groupInclude,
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

export async function activateProductSkuGroupById(groupId: string) {
  const group = await prisma.productSkuGroup.findUnique({
    where: { id: groupId },
    include: groupInclude,
  });
  if (!group) {
    throw new ProductSkuGroupError("SKU group not found.", 404, "NOT_FOUND");
  }

  const productVariants = await productVariantsForActivate(group.productId);
  const check = assertGroupActivatable({
    productId: group.productId,
    sellingPrice: num(group.sellingPrice),
    primaryVariantId: group.primaryVariantId,
    productVariants,
    members: group.members.map((m) => memberActivateInput(m.variant)),
  });

  if (!check.ok) {
    throw new ProductSkuGroupError(
      "GROUP_NOT_ACTIVATABLE",
      409,
      "GROUP_NOT_ACTIVATABLE",
      {
        messages: check.failures.map((f) => f.message),
        collisions: check.collisions,
      }
    );
  }

  const updated = await prisma.productSkuGroup.update({
    where: { id: group.id },
    data: { isActive: true },
    include: groupInclude,
  });
  return serializeGroup(updated);
}

export async function deactivateProductSkuGroupById(groupId: string) {
  const group = await prisma.productSkuGroup.findUnique({
    where: { id: groupId },
    include: groupInclude,
  });
  if (!group) {
    throw new ProductSkuGroupError("SKU group not found.", 404, "NOT_FOUND");
  }
  const updated = await prisma.productSkuGroup.update({
    where: { id: group.id },
    data: { isActive: false },
    include: groupInclude,
  });
  return serializeGroup(updated);
}

export async function deleteProductSkuGroupById(groupId: string) {
  const group = await prisma.productSkuGroup.findUnique({
    where: { id: groupId },
    select: { id: true, isActive: true },
  });
  if (!group) {
    throw new ProductSkuGroupError("SKU group not found.", 404, "NOT_FOUND");
  }
  if (group.isActive) {
    throw new ProductSkuGroupError(
      "Deactivate the group before deleting it.",
      409,
      "GROUP_ACTIVE"
    );
  }
  await prisma.productSkuGroup.delete({ where: { id: group.id } });
  return { ok: true as const };
}

export async function activateProductSkuGroup(productId: string) {
  const group = await loadGroupForProductAction(productId);
  if (!group) {
    throw new ProductSkuGroupError("No SKU group on this product.", 404, "NOT_FOUND");
  }
  return activateProductSkuGroupById(group.id);
}

export async function deactivateProductSkuGroup(productId: string) {
  const group = await loadGroupForProductAction(productId);
  if (!group) {
    throw new ProductSkuGroupError("No SKU group on this product.", 404, "NOT_FOUND");
  }
  return deactivateProductSkuGroupById(group.id);
}

export async function deleteProductSkuGroup(productId: string) {
  const group = await loadGroupForProductAction(productId);
  if (!group) {
    throw new ProductSkuGroupError("No SKU group on this product.", 404, "NOT_FOUND");
  }
  return deleteProductSkuGroupById(group.id);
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

/** Active groups that would degrade to the legacy list (picker health, I-24). */
export async function listUnhealthyActiveSkuGroups() {
  const groups = await prisma.productSkuGroup.findMany({
    where: { isActive: true },
    include: {
      members: {
        include: {
          variant: {
            select: {
              id: true,
              isActive: true,
              skuCode: true,
              sphMin: true,
              sphMax: true,
              cylMin: true,
              cylMax: true,
              axis: true,
              powerRangeId: true,
              axisId: true,
            },
          },
        },
      },
    },
  });
  const out: Array<{
    groupId: string;
    productId: string;
    name: string | null;
    messages: string[];
  }> = [];
  for (const group of groups) {
    const active = group.members.filter((m) => m.variant.isActive);
    const messages: string[] = [];
    const cards = new Set(
      active.map((m) => rangeCardKey(m.variant.powerRangeId, m.variant.axisId))
    );
    if (cards.size < 2) {
      messages.push("Active group has fewer than 2 range cards.");
    }
    if (cards.size >= 2) {
      const seen = new Set<string>();
      const collapsed = active.filter((m) => {
        const key = rangeCardKey(m.variant.powerRangeId, m.variant.axisId);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const index = buildSkuGroupCellIndex(
        collapsed.map((m) => ({
          variantId: m.variant.id,
          skuCode: m.variant.skuCode,
          sphMin: num(m.variant.sphMin),
          sphMax: num(m.variant.sphMax),
          cylMin: num(m.variant.cylMin),
          cylMax: num(m.variant.cylMax),
          axis: m.variant.axis,
        }))
      );
      if (index.collisions.length > 0) {
        messages.push(
          `Active group has ${index.collisions.length} overlapping power cell(s).`
        );
      }
    }
    if (messages.length > 0) {
      out.push({
        groupId: group.id,
        productId: group.productId,
        name: group.name,
        messages,
      });
    }
  }
  return out;
}
