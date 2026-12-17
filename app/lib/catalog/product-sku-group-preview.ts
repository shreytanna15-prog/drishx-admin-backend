/**
 * Admin preview matrix for ProductSkuGroup membership.
 */

import { prisma } from "../prisma";
import {
  allowedCylBySphFromIndex,
  buildSkuGroupCellIndex,
  cellKey,
  PRODUCT_SKU_GROUP_POWER_STEP,
  type SkuGroupMemberBounds,
} from "./product-sku-group-cell-index";
import { ProductSkuGroupError } from "./product-sku-group-errors";
import { steppedRange } from "./lens-product-range";

const PREVIEW_COLORS = ["#FDE68A", "#FDBA74", "#93C5FD", "#A7F3D0", "#FBCFE8", "#DDD6FE"];

function num(d: { toNumber?: () => number } | number): number {
  return typeof d === "number" ? d : Number(d);
}

export type PreviewCell = {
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
  cells: PreviewCell[];
  allowedCylBySph: Record<string, number[]>;
  collisions: ReturnType<typeof buildSkuGroupCellIndex>["collisions"];
};

export async function previewProductSkuGroup(
  productId: string,
  memberVariantIds?: string[]
): Promise<SkuGroupPreview> {
  const product = await prisma.lensProduct.findUnique({
    where: { id: productId },
    select: { id: true },
  });
  if (!product) {
    throw new ProductSkuGroupError("Product not found.", 404, "NOT_FOUND");
  }

  let ids = memberVariantIds?.map(String).filter(Boolean) ?? [];

  if (ids.length === 0) {
    const group = await prisma.productSkuGroup.findUnique({
      where: { productId },
      include: {
        members: { orderBy: { sortOrder: "asc" }, select: { variantId: true } },
      },
    });
    ids = group?.members.map((m) => m.variantId) ?? [];
  }

  if (ids.length === 0) {
    return {
      sphValues: [],
      cylValues: [],
      legend: [],
      cells: [],
      allowedCylBySph: {},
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
  const ordered = ids.map((id) => byId.get(id)!);

  const members: SkuGroupMemberBounds[] = ordered.map((v) => ({
    variantId: v.id,
    skuCode: v.skuCode,
    sphMin: num(v.sphMin),
    sphMax: num(v.sphMax),
    cylMin: num(v.cylMin),
    cylMax: num(v.cylMax),
    axis: v.axis,
  }));

  const index = buildSkuGroupCellIndex(members);
  const collisionByKey = new Map(index.collisions.map((c) => [c.key, c]));

  let sphMin = Infinity;
  let sphMax = -Infinity;
  let cylMin = Infinity;
  let cylMax = -Infinity;
  for (const m of members) {
    sphMin = Math.min(sphMin, m.sphMin);
    sphMax = Math.max(sphMax, m.sphMax);
    cylMin = Math.min(cylMin, m.cylMin);
    cylMax = Math.max(cylMax, m.cylMax);
  }

  const sphValues = steppedRange(sphMin, sphMax, PRODUCT_SKU_GROUP_POWER_STEP);
  const cylValues = steppedRange(cylMin, cylMax, PRODUCT_SKU_GROUP_POWER_STEP);

  const legend = ordered.map((v, i) => ({
    variantId: v.id,
    skuCode: v.skuCode,
    color: PREVIEW_COLORS[i % PREVIEW_COLORS.length]!,
  }));

  const cells: PreviewCell[] = [];
  for (const sph of sphValues) {
    for (const cyl of cylValues) {
      const key = cellKey("NA", sph, cyl);
      // Prefer NA axis for V1 preview; also check numbered axes if present
      let collision = collisionByKey.get(key);
      let owner = index.map.get(key);
      if (!collision && !owner) {
        for (const [ck, c] of collisionByKey) {
          if (ck.endsWith(`|${sph.toFixed(2)}|${cyl.toFixed(2)}`)) {
            collision = c;
            break;
          }
        }
        if (!owner) {
          for (const [mk, vid] of index.map) {
            if (mk.endsWith(`|${sph.toFixed(2)}|${cyl.toFixed(2)}`)) {
              owner = vid;
              break;
            }
          }
        }
      }

      if (collision) {
        cells.push({
          sph,
          cyl,
          variantId: null,
          status: "collision",
          skuCodes: collision.skuCodes,
        });
      } else if (owner) {
        cells.push({ sph, cyl, variantId: owner, status: "ok" });
      } else {
        cells.push({ sph, cyl, variantId: null, status: "empty" });
      }
    }
  }

  return {
    sphValues,
    cylValues,
    legend,
    cells,
    allowedCylBySph: allowedCylBySphFromIndex(index, "NA"),
    collisions: index.collisions,
  };
}
