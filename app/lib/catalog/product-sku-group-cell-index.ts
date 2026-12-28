/**
 * Pure cell index for ProductSkuGroup members.
 * Inclusive 0.25 grid over each member's SPH×CYL bounds (optional axis).
 */

import { steppedRange } from "./lens-product-range";
import { isPlusCompoundSvRange } from "./sv-plano-rule";

export const PRODUCT_SKU_GROUP_POWER_STEP = 0.25;

export type SkuGroupMemberBounds = {
  variantId: string;
  skuCode?: string;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  /** Null / undefined → axis key "NA". */
  axis?: number | null;
  /** Lens family code; enables the SV plano rule. */
  familyCode?: string | null;
};

export type SkuGroupCellHit = {
  variantId: string;
  axisKey: string;
  sph: number;
  cyl: number;
};

export type SkuGroupCollision = {
  key: string;
  axisKey: string;
  sph: number;
  cyl: number;
  variantIds: string[];
  skuCodes: string[];
};

export type SkuGroupCellIndex = {
  /** axis|sph|cyl → owning variantId */
  map: Map<string, string>;
  collisions: SkuGroupCollision[];
  cells: SkuGroupCellHit[];
};

export function axisKeyFor(axis: number | null | undefined): string {
  return axis == null || Number.isNaN(axis) ? "NA" : String(Math.trunc(axis));
}

export function cellKey(axisKey: string, sph: number, cyl: number): string {
  return `${axisKey}|${sph.toFixed(2)}|${cyl.toFixed(2)}`;
}

export function buildSkuGroupCellIndex(
  members: SkuGroupMemberBounds[]
): SkuGroupCellIndex {
  const map = new Map<string, string>();
  const skuByVariant = new Map(
    members.map((m) => [m.variantId, m.skuCode ?? m.variantId])
  );
  const collisionAcc = new Map<
    string,
    { axisKey: string; sph: number; cyl: number; variantIds: Set<string> }
  >();
  const cells: SkuGroupCellHit[] = [];

  for (const member of members) {
    const axisKey = axisKeyFor(member.axis);
    const sphs = steppedRange(
      Number(member.sphMin),
      Number(member.sphMax),
      PRODUCT_SKU_GROUP_POWER_STEP
    );
    const cyls = steppedRange(
      Number(member.cylMin),
      Number(member.cylMax),
      PRODUCT_SKU_GROUP_POWER_STEP
    );
    const blockPlano = isPlusCompoundSvRange(member.familyCode, member);
    for (const sph of sphs) {
      if (blockPlano && sph === 0) continue;
      for (const cyl of cyls) {
        if (blockPlano && cyl === 0) continue;
        const key = cellKey(axisKey, sph, cyl);
        const existing = map.get(key);
        if (existing && existing !== member.variantId) {
          let acc = collisionAcc.get(key);
          if (!acc) {
            acc = {
              axisKey,
              sph,
              cyl,
              variantIds: new Set([existing]),
            };
            collisionAcc.set(key, acc);
          }
          acc.variantIds.add(member.variantId);
          continue;
        }
        if (!existing) {
          map.set(key, member.variantId);
          cells.push({ variantId: member.variantId, axisKey, sph, cyl });
        }
      }
    }
  }

  const collisions: SkuGroupCollision[] = [...collisionAcc.entries()].map(
    ([key, acc]) => ({
      key,
      axisKey: acc.axisKey,
      sph: acc.sph,
      cyl: acc.cyl,
      variantIds: [...acc.variantIds],
      skuCodes: [...acc.variantIds].map(
        (id) => skuByVariant.get(id) ?? id
      ),
    })
  );

  return { map, collisions, cells };
}

/** Legal CYL values for a SPH (and optional axis) from a built index. */
export function allowedCylBySphFromIndex(
  index: SkuGroupCellIndex,
  axisKey = "NA"
): Record<string, number[]> {
  const bySph = new Map<string, Set<number>>();
  for (const cell of index.cells) {
    if (cell.axisKey !== axisKey) continue;
    const sphKey = cell.sph.toFixed(2);
    let set = bySph.get(sphKey);
    if (!set) {
      set = new Set();
      bySph.set(sphKey, set);
    }
    set.add(cell.cyl);
  }
  const out: Record<string, number[]> = {};
  for (const [sph, set] of bySph) {
    out[sph] = [...set].sort((a, b) => a - b);
  }
  return out;
}
