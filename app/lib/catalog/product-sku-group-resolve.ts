/**
 * Resolve SPH/CYL(/axis) selection against an active ProductSkuGroup.
 */

import { prisma } from "../prisma";
import { rangeCardKey } from "./catalog-range-card";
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
  groupId?: string | null;
  addition?: number | null;
  eye?: string | null;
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

const resolveInclude = {
  members: {
    orderBy: { sortOrder: "asc" as const },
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
          powerRangeId: true,
          axisId: true,
          addition: { select: { value: true } },
        },
      },
    },
  },
};

function collapseMembersToRangeGrain<
  T extends { variant: { powerRangeId: string; axisId: string | null } },
>(members: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const member of members) {
    const key = rangeCardKey(member.variant.powerRangeId, member.variant.axisId);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(member);
  }
  return out;
}

function additionOf(member: {
  variant: { addition: { value: unknown } | null };
}): number | null {
  return member.variant.addition?.value != null
    ? Number(member.variant.addition.value)
    : null;
}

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

  const requestedGroupId = input.groupId?.trim() || null;
  const activeGroups = await prisma.productSkuGroup.findMany({
    where: { productId: input.productId, isActive: true },
    include: resolveInclude,
    orderBy: { createdAt: "asc" },
  });

  let group = requestedGroupId
    ? activeGroups.find((g) => g.id === requestedGroupId) ?? null
    : null;

  if (requestedGroupId && !group) {
    throw new ProductSkuGroupError(
      "No active SKU group matches that groupId.",
      409,
      "NO_ACTIVE_GROUP"
    );
  }

  if (!group) {
    if (activeGroups.length === 0) {
      throw new ProductSkuGroupError(
        "No active SKU group for this product.",
        409,
        "NO_ACTIVE_GROUP"
      );
    }
    if (activeGroups.length > 1) {
      throw new ProductSkuGroupError(
        "This product has more than one active SKU group. Pass groupId.",
        409,
        "GROUP_REQUIRED"
      );
    }
    group = activeGroups[0]!;
  }

  const activeMembers = group.members.filter((m) => m.variant.isActive);
  const rangeMembers = collapseMembersToRangeGrain(activeMembers);
  const bounds: SkuGroupMemberBounds[] = rangeMembers.map((m) => ({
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
    }
  }

  if (!variantId) {
    throw new ProductSkuGroupError(
      `SPH ${sph.toFixed(2)} / CYL ${cyl.toFixed(2)} is not available for this product.`,
      409,
      "ILLEGAL_SELECTION"
    );
  }

  const representative = activeMembers.find((m) => m.variantId === variantId);
  if (!representative) {
    throw new ProductSkuGroupError(
      "Resolved variant is not an active group member.",
      409,
      "ILLEGAL_SELECTION"
    );
  }

  const cardKey = rangeCardKey(
    representative.variant.powerRangeId,
    representative.variant.axisId
  );
  let siblings = activeMembers.filter(
    (m) =>
      rangeCardKey(m.variant.powerRangeId, m.variant.axisId) === cardKey
  );

  const wantedAddition =
    input.addition != null && Number.isFinite(Number(input.addition))
      ? Number(input.addition)
      : null;
  const wantedEye = input.eye?.trim() ? input.eye.trim().toUpperCase() : null;

  if (wantedAddition != null) {
    siblings = siblings.filter((m) => {
      const add = additionOf(m);
      return add != null && Math.abs(add - wantedAddition) < 0.001;
    });
  }
  if (wantedEye) {
    siblings = siblings.filter(
      (m) => (m.variant.eye ?? "").toUpperCase() === wantedEye
    );
  }

  if (siblings.length === 0) {
    throw new ProductSkuGroupError(
      "No matching ADD/eye child SKU for this range.",
      409,
      "ILLEGAL_SELECTION"
    );
  }

  if (siblings.length > 1 && wantedAddition == null && !wantedEye) {
    const representativeStill = siblings.find(
      (m) => m.variantId === representative.variantId
    );
    siblings = [representativeStill ?? siblings[0]!];
  } else if (siblings.length > 1) {
    siblings = [siblings[0]!];
  }

  const member = siblings[0]!;
  const leafVariantId = member.variantId;

  const leaf = await prisma.lensProductPower.findFirst({
    where: {
      lensProductVariantId: leafVariantId,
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
    variantId: leafVariantId,
    groupId: group.id,
    sellingPrice: num(group.sellingPrice),
    available,
    sph,
    cyl,
    axis: member.variant.axis,
    addition: additionOf(member),
    eye: member.variant.eye,
    name: member.variant.name,
  };
}
