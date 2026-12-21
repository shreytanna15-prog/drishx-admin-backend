/**
 * Resolve SPH/CYL(/axis) selection against an active ProductSkuGroup.
 */

import { prisma } from "../prisma";
import { getCatalogReservedForPowers } from "./catalog-stock-position";
import {
  axisKeyFor,
  buildSkuGroupCellIndex,
  cellKey,
  type SkuGroupMemberBounds,
} from "./product-sku-group-cell-index";
import { isProductSkuGroupingEnabled } from "./product-sku-group-feature-flags";
import { ProductSkuGroupError } from "./product-sku-group-errors";
import { normalizePowerStep } from "./product-sku-group-snap";

function num(d: { toNumber?: () => number } | number): number {
  return typeof d === "number" ? d : Number(d);
}

export type ResolveSelectionInput = {
  productId: string;
  sph: number;
  cyl: number;
  axis?: number | null;
};

export type ResolveSelectionResult = {
  /** Null when no catalog leaf exists yet for this power (resolve is read-only). */
  lensProductPowerId: string | null;
  variantId: string;
  groupId: string;
  sellingPrice: number;
  available: number;
  sph: number;
  cyl: number;
  axis: number | null;
  addition: number | null;
  eye: string | null;
  name: string;
};

export async function resolveGroupedPowerSelection(
  input: ResolveSelectionInput
): Promise<ResolveSelectionResult> {
  if (!isProductSkuGroupingEnabled()) {
    throw new ProductSkuGroupError(
      "Product SKU grouping is disabled.",
      409,
      "GROUPING_DISABLED"
    );
  }

  const sph = normalizePowerStep(Number(input.sph));
  const cyl = normalizePowerStep(Number(input.cyl));
  if (!Number.isFinite(sph) || !Number.isFinite(cyl)) {
    throw new ProductSkuGroupError("Invalid SPH/CYL.", 400, "VALIDATION");
  }

  const group = await prisma.productSkuGroup.findUnique({
    where: { productId: input.productId },
    include: {
      members: {
        orderBy: { sortOrder: "asc" },
        include: {
          variant: {
            select: {
              id: true,
              skuCode: true,
              name: true,
              isActive: true,
              sphMin: true,
              sphMax: true,
              cylMin: true,
              cylMax: true,
              axis: true,
              eye: true,
              addition: { select: { value: true } },
            },
          },
        },
      },
    },
  });

  if (!group || !group.isActive) {
    throw new ProductSkuGroupError(
      "No active SKU group for this product.",
      409,
      "NO_ACTIVE_GROUP"
    );
  }

  const activeMembers = group.members.filter((m) => m.variant.isActive);
  const bounds: SkuGroupMemberBounds[] = activeMembers.map((m) => ({
    variantId: m.variant.id,
    skuCode: m.variant.skuCode,
    sphMin: num(m.variant.sphMin),
    sphMax: num(m.variant.sphMax),
    cylMin: num(m.variant.cylMin),
    cylMax: num(m.variant.cylMax),
    axis: m.variant.axis,
  }));

  const index = buildSkuGroupCellIndex(bounds);
  if (index.collisions.length > 0) {
    throw new ProductSkuGroupError(
      "Active group has overlapping power cells.",
      409,
      "GROUP_COLLISION"
    );
  }

  const axis =
    input.axis != null && Number.isFinite(Number(input.axis))
      ? Math.trunc(Number(input.axis))
      : null;
  const ak = axisKeyFor(axis);
  const key = cellKey(ak, sph, cyl);
  let variantId = index.map.get(key);

  // If client omitted axis but group has a single axis, try that
  if (!variantId && axis == null) {
    const axes = [
      ...new Set(
        bounds
          .map((m) => m.axis)
          .filter((a): a is number => a != null)
      ),
    ];
    if (axes.length === 1) {
      variantId = index.map.get(cellKey(axisKeyFor(axes[0]), sph, cyl));
    } else if (axes.length === 0) {
      // already tried NA
    }
  }

  if (!variantId) {
    throw new ProductSkuGroupError(
      `SPH ${sph.toFixed(2)} / CYL ${cyl.toFixed(2)} is not available for this product.`,
      409,
      "ILLEGAL_SELECTION"
    );
  }

  const member = activeMembers.find((m) => m.variantId === variantId);
  if (!member) {
    throw new ProductSkuGroupError(
      "Resolved variant is not an active group member.",
      409,
      "ILLEGAL_SELECTION"
    );
  }

  // Read-only resolve (I-28): never create a catalog leaf during customer browse.
  // The leaf is created at add-to-cart / place where the quantity is real and auth exists.
  const leaf = await prisma.lensProductPower.findFirst({
    where: {
      lensProductVariantId: variantId,
      sph: { equals: sph },
      cyl: { equals: cyl },
    },
    select: { id: true, quantity: true, blockedQty: true },
  });
  const reserved = leaf
    ? await getCatalogReservedForPowers([leaf.id])
    : new Map<string, number>();
  const available = leaf
    ? Math.max(0, leaf.quantity - leaf.blockedQty - (reserved.get(leaf.id) ?? 0))
    : 0;

  return {
    lensProductPowerId: leaf?.id ?? null,
    variantId,
    groupId: group.id,
    sellingPrice: num(group.sellingPrice),
    available,
    sph,
    cyl,
    axis: member.variant.axis,
    addition:
      member.variant.addition?.value != null
        ? Number(member.variant.addition.value)
        : null,
    eye: member.variant.eye,
    name: member.variant.name,
  };
}
