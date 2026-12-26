/**
 * CRUD for ProductSkuGroup (admin).
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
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
    })),
  };
}

export async function getProductSkuGroup(productId: string) {
  const group = await prisma.productSkuGroup.findUnique({
    where: { productId },
    include: groupInclude,
  });
  return group ? serializeGroup(group) : null;
}

export type UpsertSkuGroupInput = {
  productId: string;
  name?: string | null;
  sellingPrice: number;
  primaryVariantId?: string | null;
  memberVariantIds: string[];
};

export async function upsertProductSkuGroup(input: UpsertSkuGroupInput) {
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

  const ids = [...new Set(input.memberVariantIds.map(String))];
  if (ids.length === 0) {
    throw new ProductSkuGroupError(
      "Select at least one member SKU.",
      400,
      "VALIDATION"
    );
  }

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
  for (const v of variants) {
    if (v.productId !== input.productId) {
      throw new ProductSkuGroupError(
        `Variant ${v.skuCode} belongs to another product.`,
        400,
        "WRONG_PRODUCT"
      );
    }
  }

  // Reject if any variant already in another product's group
  const taken = await prisma.productSkuGroupMember.findMany({
    where: {
      variantId: { in: ids },
      group: { productId: { not: input.productId } },
    },
    include: { group: { select: { productId: true } }, variant: { select: { skuCode: true } } },
  });
  if (taken.length > 0) {
    throw new ProductSkuGroupError(
      `SKU ${taken[0]!.variant.skuCode} is already in another group.`,
      409,
      "VARIANT_IN_OTHER_GROUP"
    );
  }

  if (input.primaryVariantId && !ids.includes(input.primaryVariantId)) {
    throw new ProductSkuGroupError(
      "Primary variant must be one of the group members.",
      400,
      "INVALID_PRIMARY_VARIANT"
    );
  }

  const existing = await prisma.productSkuGroup.findUnique({
    where: { productId: input.productId },
    include: groupInclude,
  });

  // No silent default to the first member: keep the existing primary if it is
  // still a member, otherwise leave it null (picker uses member order).
  const primaryVariantId = input.primaryVariantId
    ?? (existing?.primaryVariantId && ids.includes(existing.primaryVariantId)
      ? existing.primaryVariantId
      : null);

  // If currently active, validate the would-be state before writing
  if (existing?.isActive) {
    const activeOnProduct = await prisma.lensProductVariant.findMany({
      where: { productId: input.productId, isActive: true },
      select: { id: true },
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    const check = assertGroupActivatable({
      productId: input.productId,
      sellingPrice: input.sellingPrice,
      primaryVariantId,
      activeProductVariantIds: activeOnProduct.map((v) => v.id),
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

  const group = await prisma.$transaction(async (tx) => {
    const row = existing
      ? await tx.productSkuGroup.update({
          where: { id: existing.id },
          data: {
            name: input.name?.trim() || null,
            sellingPrice: dec(input.sellingPrice),
            primaryVariantId,
          },
        })
      : await tx.productSkuGroup.create({
          data: {
            productId: input.productId,
            name: input.name?.trim() || null,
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

export async function activateProductSkuGroup(productId: string) {
  const group = await prisma.productSkuGroup.findUnique({
    where: { productId },
    include: groupInclude,
  });
  if (!group) {
    throw new ProductSkuGroupError("No SKU group on this product.", 404, "NOT_FOUND");
  }

  const activeOnProduct = await prisma.lensProductVariant.findMany({
    where: { productId, isActive: true },
    select: { id: true },
  });

  const check = assertGroupActivatable({
    productId,
    sellingPrice: num(group.sellingPrice),
    primaryVariantId: group.primaryVariantId,
    activeProductVariantIds: activeOnProduct.map((v) => v.id),
    members: group.members.map((m) => ({
      variantId: m.variantId,
      productId: m.variant.productId,
      skuCode: m.variant.skuCode,
      sphMin: num(m.variant.sphMin),
      sphMax: num(m.variant.sphMax),
      cylMin: num(m.variant.cylMin),
      cylMax: num(m.variant.cylMax),
      axis: m.variant.axis,
      isActive: m.variant.isActive,
      sellingPrice: num(m.variant.sellingPrice),
      additionId: m.variant.additionId,
      eye: m.variant.eye,
    })),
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

export async function deactivateProductSkuGroup(productId: string) {
  const group = await prisma.productSkuGroup.findUnique({
    where: { productId },
    include: groupInclude,
  });
  if (!group) {
    throw new ProductSkuGroupError("No SKU group on this product.", 404, "NOT_FOUND");
  }
  const updated = await prisma.productSkuGroup.update({
    where: { id: group.id },
    data: { isActive: false },
    include: groupInclude,
  });
  return serializeGroup(updated);
}

export async function deleteProductSkuGroup(productId: string) {
  const group = await prisma.productSkuGroup.findUnique({
    where: { productId },
    select: { id: true, isActive: true },
  });
  if (!group) {
    throw new ProductSkuGroupError("No SKU group on this product.", 404, "NOT_FOUND");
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

/** Guard: variant is member of an active group. */
export async function assertVariantNotLockedByActiveGroup(
  variantId: string,
  action: "price" | "delete" | "deactivate"
): Promise<void> {
  const member = await prisma.productSkuGroupMember.findUnique({
    where: { variantId },
    include: { group: { select: { isActive: true, productId: true } }, variant: { select: { skuCode: true } } },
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
            select: { id: true, isActive: true, skuCode: true, sphMin: true, sphMax: true, cylMin: true, cylMax: true, axis: true },
          },
        },
      },
    },
  });
  const out: Array<{ groupId: string; productId: string; name: string | null; messages: string[] }> = [];
  for (const group of groups) {
    const active = group.members.filter((m) => m.variant.isActive);
    const messages: string[] = [];
    if (active.length < 2) messages.push("Active group has fewer than 2 active member variants.");
    if (active.length >= 2) {
      const index = buildSkuGroupCellIndex(
        active.map((m) => ({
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
        messages.push(`Active group has ${index.collisions.length} overlapping power cell(s).`);
      }
    }
    if (messages.length > 0) {
      out.push({ groupId: group.id, productId: group.productId, name: group.name, messages });
    }
  }
  return out;
}
