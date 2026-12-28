/**
 * Resolve SPH/CYL(/axis) selection against an active ProductSkuGroup
 * or an ungrouped range card.
 */

import { prisma } from "../prisma";
import {
  buildRangeCardDisplayName,
  parseRangeCardKey,
  rangeCardKey,
} from "./catalog-range-card";
import { getCatalogReservedForPowers } from "./catalog-stock-position";
import {
  axisKeyFor,
  buildSkuGroupCellIndex,
  cellKey,
  type SkuGroupMemberBounds,
} from "./product-sku-group-cell-index";
import { isProductSkuGroupingEnabled } from "./product-sku-group-feature-flags";
import { ProductSkuGroupError } from "./product-sku-group-errors";
import {
  skuGroupLabelFor,
  skuGroupNameProductSelect,
} from "./product-sku-group-identity";
import { pickRangeChild } from "./product-sku-group-resolve-child";
import { normalizePowerStep } from "./product-sku-group-snap";
import {
  isBlockedSvPlanoCell,
  PLANO_NOT_ALLOWED,
  PLANO_NOT_ALLOWED_MESSAGE,
} from "./sv-plano-rule";

function num(d: { toNumber?: () => number } | number): number {
  return typeof d === "number" ? d : Number(d);
}

export type ResolveSelectionInput = {
  productId: string;
  sph: number;
  cyl: number;
  axis?: number | null;
  groupId?: string | null;
  rangeKey?: string | null;
  addition?: number | null;
  noAddition?: boolean;
  eye?: string | null;
};

export type ResolveSelectionResult = {
  /** Null when no catalog leaf exists yet for this power (resolve is read-only). */
  lensProductPowerId: string | null;
  variantId: string;
  groupId: string | null;
  rangeKey: string;
  sellingPrice: number;
  available: number;
  sph: number;
  cyl: number;
  axis: number | null;
  addition: number | null;
  eye: string | null;
  name: string;
  variantName: string;
  skuCode: string;
};

const variantSelect = {
  id: true,
  productId: true,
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
  purchasePrice: true,
  sellingPrice: true,
  addition: { select: { value: true } },
} as const;

const resolveInclude = {
  product: { select: skuGroupNameProductSelect },
  members: {
    orderBy: { sortOrder: "asc" as const },
    include: { variant: { select: variantSelect } },
  },
};

type ResolveVariant = {
  id: string;
  productId: string;
  skuCode: string;
  name: string;
  isActive: boolean;
  sphMin: unknown;
  sphMax: unknown;
  cylMin: unknown;
  cylMax: unknown;
  axis: number | null;
  eye: string | null;
  powerRangeId: string;
  axisId: string | null;
  purchasePrice: unknown;
  sellingPrice: unknown;
  addition: { value: unknown } | null;
};

function cardOf(v: { powerRangeId: string; axisId: string | null }) {
  return rangeCardKey(v.powerRangeId, v.axisId);
}

function additionOf(v: { addition: { value: unknown } | null }): number | null {
  return v.addition?.value != null ? Number(v.addition.value) : null;
}

function boundsOf(v: ResolveVariant, familyCode: string): SkuGroupMemberBounds {
  return {
    variantId: v.id,
    familyCode,
    skuCode: v.skuCode,
    sphMin: Number(v.sphMin),
    sphMax: Number(v.sphMax),
    cylMin: Number(v.cylMin),
    cylMax: Number(v.cylMax),
    axis: v.axis,
  };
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
  const requestedRangeKey = input.rangeKey?.trim() || null;
  if (requestedGroupId && requestedRangeKey) {
    throw new ProductSkuGroupError(
      "Send either groupId or rangeKey, not both.",
      400,
      "VALIDATION"
    );
  }
  const strict = Boolean(requestedGroupId || requestedRangeKey);

  const activeGroups = await prisma.productSkuGroup.findMany({
    where: { productId: input.productId, isActive: true },
    include: resolveInclude,
    orderBy: { createdAt: "asc" },
  });

  let variants: ResolveVariant[];
  let groupId: string | null = null;
  let label: string;
  let sellingPrice: number;
  let familyCode: string;

  if (requestedRangeKey) {
    const parsed = parseRangeCardKey(requestedRangeKey);
    if (!parsed) {
      throw new ProductSkuGroupError("Invalid rangeKey.", 400, "VALIDATION");
    }
    const key = rangeCardKey(parsed.powerRangeId, parsed.axisId);
    const owner = activeGroups.find((g) =>
      g.members.some((m) => cardOf(m.variant) === key)
    );
    if (owner) {
      throw new ProductSkuGroupError(
        "This range belongs to an active group. Use groupId.",
        409,
        "RANGE_IN_GROUP"
      );
    }
    const rows = await prisma.lensProductVariant.findMany({
      where: {
        productId: input.productId,
        powerRangeId: parsed.powerRangeId,
        axisId: parsed.axisId,
        isActive: true,
      },
      select: {
        ...variantSelect,
        product: { select: skuGroupNameProductSelect },
      },
      orderBy: { skuCode: "asc" },
    });
    const first = rows[0];
    if (!first) {
      throw new ProductSkuGroupError(
        "No active range matches that rangeKey.",
        409,
        "NO_ACTIVE_RANGE"
      );
    }
    variants = rows;
    familyCode = first.product.family.code;
    sellingPrice = num(first.sellingPrice);
    label = buildRangeCardDisplayName({
      ...first,
      sphMin: num(first.sphMin),
      sphMax: num(first.sphMax),
      cylMin: num(first.cylMin),
      cylMax: num(first.cylMax),
      purchasePrice: num(first.purchasePrice),
      sellingPrice,
      addition: null,
    });
  } else {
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

    variants = group.members.map((m) => m.variant).filter((v) => v.isActive);
    if (strict) {
      const cards = [...new Map(variants.map((v) => [cardOf(v), v])).values()];
      if (cards.length > 0) {
        variants = await prisma.lensProductVariant.findMany({
          where: {
            productId: input.productId,
            isActive: true,
            OR: cards.map((c) => ({
              powerRangeId: c.powerRangeId,
              axisId: c.axisId,
            })),
          },
          select: variantSelect,
          orderBy: { skuCode: "asc" },
        });
      }
    }
    groupId = group.id;
    familyCode = group.product.family.code;
    sellingPrice = num(group.sellingPrice);
    label = skuGroupLabelFor(
      group.name,
      group.product,
      group.members.map((m) => m.variant)
    );
  }

  const rangeReps = new Map<string, ResolveVariant>();
  for (const v of variants) {
    const key = cardOf(v);
    if (!rangeReps.has(key)) rangeReps.set(key, v);
  }
  const bounds = [...rangeReps.values()].map((v) => boundsOf(v, familyCode));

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
  let variantId = index.map.get(cellKey(axisKeyFor(axis), sph, cyl));

  if (!variantId && axis == null) {
    const axes = [
      ...new Set(bounds.map((m) => m.axis).filter((a): a is number => a != null)),
    ];
    if (axes.length === 1) {
      variantId = index.map.get(cellKey(axisKeyFor(axes[0]), sph, cyl));
    }
  }

  const representative = variantId
    ? variants.find((v) => v.id === variantId)
    : undefined;
  if (!representative) {
    const inBand = (value: number, a: number, b: number) =>
      value >= Math.min(a, b) && value <= Math.max(a, b);
    const blocked = bounds.some(
      (b) =>
        (axis == null || b.axis === axis) &&
        inBand(sph, b.sphMin, b.sphMax) &&
        inBand(cyl, b.cylMin, b.cylMax) &&
        isBlockedSvPlanoCell(familyCode, b, sph, cyl)
    );
    if (blocked) {
      throw new ProductSkuGroupError(PLANO_NOT_ALLOWED_MESSAGE, 409, PLANO_NOT_ALLOWED);
    }
    throw new ProductSkuGroupError(
      `SPH ${sph.toFixed(2)} / CYL ${cyl.toFixed(2)} is not available for this product.`,
      409,
      "ILLEGAL_SELECTION"
    );
  }

  const cardKey = cardOf(representative);
  const siblings = variants
    .filter((v) => cardOf(v) === cardKey)
    .map((v) => ({ variant: v, id: v.id, addition: additionOf(v), eye: v.eye }));

  const wantedAddition =
    input.addition != null && Number.isFinite(Number(input.addition))
      ? Number(input.addition)
      : null;
  const wantedEye = input.eye?.trim() ? input.eye.trim().toUpperCase() : null;

  const picked = pickRangeChild(siblings, {
    representativeId: representative.id,
    addition: wantedAddition,
    noAddition: input.noAddition === true,
    eye: wantedEye,
    strict,
  });
  const leafVariant = picked.variant;
  if (!groupId) {
    sellingPrice = Number(leafVariant.sellingPrice);
    if (!(sellingPrice > 0)) {
      throw new ProductSkuGroupError(
        "This power has no selling price.",
        409,
        "POWER_NOT_PRICED"
      );
    }
  }

  const leaf = await prisma.lensProductPower.findFirst({
    where: {
      lensProductVariantId: leafVariant.id,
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
    variantId: leafVariant.id,
    groupId,
    rangeKey: cardKey,
    sellingPrice,
    available,
    sph,
    cyl,
    axis: leafVariant.axis,
    addition: picked.addition,
    eye: leafVariant.eye,
    name: label,
    variantName: leafVariant.name,
    skuCode: leafVariant.skuCode,
  };
}
