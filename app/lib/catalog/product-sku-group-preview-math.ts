/**
 * Pure axis-aware preview cell builder (I-25). No prisma import so it is
 * unit-testable; product-sku-group-preview.ts feeds it the DB-loaded index.
 */
import {
  cellKey,
  type SkuGroupCellIndex,
} from "./product-sku-group-cell-index";

export type AxisPreviewCell = {
  axis: number | null;
  sph: number;
  cyl: number;
  variantId: string | null;
  status: "ok" | "collision" | "empty";
  skuCodes?: string[];
};

export function buildAxisAwarePreviewCells(
  index: SkuGroupCellIndex,
  sphValues: number[],
  cylValues: number[],
  axisKeys: string[]
): AxisPreviewCell[] {
  const collisionByKey = new Map(index.collisions.map((c) => [c.key, c]));
  const cells: AxisPreviewCell[] = [];
  for (const axisKey of axisKeys) {
    const axis = axisKey === "NA" ? null : Number(axisKey);
    for (const sph of sphValues) {
      for (const cyl of cylValues) {
        const key = cellKey(axisKey, sph, cyl);
        const collision = collisionByKey.get(key);
        const owner = index.map.get(key);
        if (collision) {
          cells.push({ axis, sph, cyl, variantId: null, status: "collision", skuCodes: collision.skuCodes });
        } else if (owner) {
          cells.push({ axis, sph, cyl, variantId: owner, status: "ok" });
        } else {
          cells.push({ axis, sph, cyl, variantId: null, status: "empty" });
        }
      }
    }
  }
  return cells;
}
