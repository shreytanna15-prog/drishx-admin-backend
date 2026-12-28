/**
 * Admin preview matrix for ProductSkuGroup membership.
 */

import { prisma } from "../prisma";
import {
  allowedCylBySphFromIndex,
  axisKeyFor,
  buildSkuGroupCellIndex,
  PRODUCT_SKU_GROUP_POWER_STEP,
  type SkuGroupMemberBounds,
} from "./product-sku-group-cell-index";
import { ProductSkuGroupError } from "./product-sku-group-errors";
import { steppedRange } from "./lens-product-range";
import { buildAxisAwarePreviewCells } from "./product-sku-group-preview-math";
import { rangeCardKey } from "./catalog-range-card";

const PREVIEW_COLORS = ["#FDE68A", "#FDBA74", "#93C5FD", "#A7F3D0", "#FBCFE8", "#DDD6FE"];

function num(d: { toNumber?: () => number } | number): number {
  return typeof d === "number" ? d : Number(d);
}

export type PreviewCell = {
  /** Axis this cell belongs to; null = "NA" (members without an axis). */
  axis: number | null;
  sph: number;
  cyl: number;
  variantId: string | null;
  status: "ok" | "collision" | "empty";
  skuCodes?: string[];
};

export type SkuGroupPreview = {
  sphValues: number[];
  cylValues: number[];
  legend: { variantId: string; skuCode: string; color: string }[];
  /** Per-axis cells (never cross-axis). */
  cells: PreviewCell[];
  /** Distinct axes present, in index-key order ("NA" or "90" | "180" …). */
  axes: Array<{ axis: number | null; axisKey: string; allowedCylBySph: Record<string, number[]> }>;
  /** Legacy single map: the only axis when there is one, else the first axis. */
  allowedCylBySph: Record<string, number[]>;
  allowedCylBySphByAxis: Record<string, Record<string, number[]>>;
  collisions: ReturnType<typeof buildSkuGroupCellIndex>["collisions"];
};

export async function previewProductSkuGroup(
  productId: string,
  memberVariantIds?: string[],
  groupId?: string
): Promise<SkuGroupPreview> {
  const product = await prisma.lensProduct.findUnique({
    where: { id: productId },
    select: { id: true, family: { select: { code: true } } },
  });
  if (!product) {
    throw new ProductSkuGroupError("Product not found.", 404, "NOT_FOUND");
  }

  let ids = memberVariantIds?.map(String).filter(Boolean) ?? [];

  if (ids.length === 0) {
    if (groupId) {
      const group = await prisma.productSkuGroup.findUnique({
        where: { id: groupId },
        include: {
          members: { orderBy: { sortOrder: "asc" }, select: { variantId: true } },
        },
      });
      if (!group || group.productId !== productId) {
        throw new ProductSkuGroupError("SKU group not found.", 404, "NOT_FOUND");
      }
      ids = group.members.map((m) => m.variantId);
    } else {
      const groups = await prisma.productSkuGroup.findMany({
        where: { productId },
        include: {
          members: { orderBy: { sortOrder: "asc" }, select: { variantId: true } },
        },
      });
      if (groups.length > 1) {
        throw new ProductSkuGroupError(
          "This product has more than one SKU group.",
          409,
          "MULTIPLE_GROUPS"
        );
      }
      ids = groups[0]?.members.map((m) => m.variantId) ?? [];
    }
  }

  if (ids.length === 0) {
    return {
      sphValues: [],
      cylValues: [],
      legend: [],
      cells: [],
      axes: [],
      allowedCylBySph: {},
      allowedCylBySphByAxis: {},
      collisions: [],
    };
  }

  const variants = await prisma.lensProductVariant.findMany({
    where: { id: { in: ids }, productId },
  });
  if (variants.length !== ids.length) {
    throw new ProductSkuGroupError(
      "One or more variants were not found on this product.",
      400,
      "VALIDATION"
    );
  }

  const byId = new Map(variants.map((v) => [v.id, v]));
  const cardKeys = [
    ...new Set(ids.map((id) => {
      const v = byId.get(id)!;
      return rangeCardKey(v.powerRangeId, v.axisId);
    })),
  ];
  const activeSiblings = await prisma.lensProductVariant.findMany({
    where: {
      productId,
      isActive: true,
      powerRangeId: { in: [...new Set(variants.map((v) => v.powerRangeId))] },
    },
    orderBy: { skuCode: "asc" },
  });
  const firstActive = new Map<string, (typeof activeSiblings)[number]>();
  for (const v of activeSiblings) {
    const key = rangeCardKey(v.powerRangeId, v.axisId);
    if (!firstActive.has(key)) firstActive.set(key, v);
  }
  const rangeOrdered = cardKeys.flatMap((key) => {
    const v = firstActive.get(key);
    return v ? [v] : [];
  });
  if (rangeOrdered.length === 0) {
    return {
      sphValues: [],
      cylValues: [],
      legend: [],
      cells: [],
      axes: [],
      allowedCylBySph: {},
      allowedCylBySphByAxis: {},
      collisions: [],
    };
  }

  const members: SkuGroupMemberBounds[] = rangeOrdered.map((v) => ({
    variantId: v.id,
    skuCode: v.skuCode,
    sphMin: num(v.sphMin),
    sphMax: num(v.sphMax),
    cylMin: num(v.cylMin),
    cylMax: num(v.cylMax),
    axis: v.axis,
    familyCode: product.family.code,
  }));

  const index = buildSkuGroupCellIndex(members);

  let sphMin = Infinity;
  let sphMax = -Infinity;
  let cylMin = Infinity;
  let cylMax = -Infinity;
  for (const m of members) {
    sphMin = Math.min(sphMin, m.sphMin, m.sphMax);
    sphMax = Math.max(sphMax, m.sphMin, m.sphMax);
    cylMin = Math.min(cylMin, m.cylMin, m.cylMax);
    cylMax = Math.max(cylMax, m.cylMin, m.cylMax);
  }

  const sphValues = steppedRange(sphMin, sphMax, PRODUCT_SKU_GROUP_POWER_STEP);
  const cylValues = steppedRange(cylMin, cylMax, PRODUCT_SKU_GROUP_POWER_STEP);

  const legend = rangeOrdered.map((v, i) => ({
    variantId: v.id,
    skuCode: v.skuCode,
    color: PREVIEW_COLORS[i % PREVIEW_COLORS.length]!,
  }));

  const axisKeys = [...new Set(members.map((m) => axisKeyFor(m.axis)))].sort(
    (a, b) => (a === "NA" ? -1 : b === "NA" ? 1 : Number(a) - Number(b))
  );
  const allowedCylBySphByAxis: Record<string, Record<string, number[]>> = {};
  for (const axisKey of axisKeys) {
    allowedCylBySphByAxis[axisKey] = allowedCylBySphFromIndex(index, axisKey);
  }
  const cells: PreviewCell[] = buildAxisAwarePreviewCells(index, sphValues, cylValues, axisKeys);

  const axes = axisKeys.map((axisKey) => ({
    axis: axisKey === "NA" ? null : Number(axisKey),
    axisKey,
    allowedCylBySph: allowedCylBySphByAxis[axisKey]!,
  }));

  return {
    sphValues,
    cylValues,
    legend,
    cells,
    axes,
    // Legacy field: the only axis when single-axis, else the first axis's map.
    allowedCylBySph: axes[0]?.allowedCylBySph ?? {},
    allowedCylBySphByAxis,
    collisions: index.collisions,
  };
}
