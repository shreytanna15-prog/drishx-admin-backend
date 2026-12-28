/** Pure sell-picker builder: one entry per active group and ungrouped range. */

import type { CatalogRangeCard, RangeCardVariantInput } from "./catalog-range-card";
import { collapseToSellProducts } from "./catalog-sell-product";
import {
  allowedCylBySphFromIndex,
  axisKeyFor,
  buildSkuGroupCellIndex,
} from "./product-sku-group-cell-index";
import { isPlusCompoundSvRange } from "./sv-plano-rule";

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

export type SellPickerRangeOptions = {
  rangeKey: string;
  axis: number | null;
  axisKey: string;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  additions: number[];
  eyes: string[];
  /** Exact ADD × eye combinations that exist on this range card. */
  combinations: Array<{ addition: number | null; eye: string | null }>;
  /** True when SPH 0 or CYL 0 cells are blocked on this range. */
  blocksPlano?: boolean;
};

export type SellPickerProduct = {
  kind: "group" | "range";
  key: string;
  groupId: string | null;
  rangeKey: string | null;
  label: string;
  sellingPrice: number;
  axes: number[];
  axisKeys: string[];
  additions: number[];
  eyes: string[];
  ranges: SellPickerRangeOptions[];
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  sphValues?: number[];
  allowedCylBySphByAxis?: Record<string, Record<string, number[]>>;
};

export type SellPickerDto = {
  groupingEnabled: true;
  mode: "sell";
  products: SellPickerProduct[];
  degraded: Array<{
    reason: "COLLISION" | "INSUFFICIENT_MEMBERS";
    productId: string;
    groupId: string;
    label: string;
    messages: string[];
  }>;
};

function rangeOptions(
  card: CatalogRangeCard,
  familyCode: string | null | undefined
): SellPickerRangeOptions {
  const r = card.representative;
  const combinations = card.children
    .filter((c) => c.isActive)
    .map((c) => ({
      addition: c.addition?.value != null ? Number(c.addition.value) : null,
      eye: c.eye ?? null,
    }));
  return {
    rangeKey: card.key,
    axis: card.axis,
    axisKey: axisKeyFor(card.axis),
    // Stored ranges may run high to low; clients compare against ordered bounds.
    sphMin: Math.min(r.sphMin, r.sphMax),
    sphMax: Math.max(r.sphMin, r.sphMax),
    cylMin: Math.min(r.cylMin, r.cylMax),
    cylMax: Math.max(r.cylMin, r.cylMax),
    additions: uniqueSorted(
      combinations.flatMap((c) => (c.addition != null ? [c.addition] : []))
    ),
    eyes: [...new Set(combinations.flatMap((c) => (c.eye ? [c.eye] : [])))].sort(),
    combinations,
    ...(isPlusCompoundSvRange(familyCode, r) ? { blocksPlano: true } : {}),
  };
}

function rangeIndex(ranges: SellPickerRangeOptions[], familyCode: string | null | undefined) {
  return buildSkuGroupCellIndex(
    ranges.map((r) => ({ ...r, variantId: r.rangeKey, familyCode }))
  );
}

function powerSeries(ranges: SellPickerRangeOptions[], familyCode: string | null | undefined) {
  const index = rangeIndex(ranges, familyCode);
  const allowedCylBySphByAxis: Record<string, Record<string, number[]>> = {};
  for (const ak of new Set(ranges.map((r) => r.axisKey))) {
    allowedCylBySphByAxis[ak] = allowedCylBySphFromIndex(index, ak);
  }
  return {
    sphValues: uniqueSorted(index.cells.map((c) => c.sph)),
    allowedCylBySphByAxis,
  };
}

/** Pure builder for the sell picker. */
export function buildSellPicker(
  variants: RangeCardVariantInput[],
  groups: Array<{
    id: string;
    productId: string;
    label: string;
    sellingPrice: number;
    memberVariantIds: string[];
  }>,
  rangeKey?: string | null,
  familyCode?: string | null
): SellPickerDto {
  const family = familyCode ?? variants[0]?.product?.family?.code ?? null;
  const degraded: SellPickerDto["degraded"] = [];
  const products: SellPickerProduct[] = [];
  for (const item of collapseToSellProducts(variants, groups)) {
    if (item.kind === "range" && !(item.sellingPrice > 0)) continue;
    const cards = item.kind === "group" ? item.cards : [item.card];
    const ranges = cards.map((card) => rangeOptions(card, family));
    if (item.kind === "group") {
      const group = groups.find((g) => g.id === item.groupId)!;
      if (ranges.length < 2) {
        degraded.push({
          reason: "INSUFFICIENT_MEMBERS",
          productId: group.productId,
          groupId: group.id,
          label: group.label,
          messages: ["Active group has fewer than 2 range cards."],
        });
        continue;
      }
      const index = rangeIndex(ranges, family);
      if (index.collisions.length > 0) {
        degraded.push({
          reason: "COLLISION",
          productId: group.productId,
          groupId: group.id,
          label: group.label,
          messages: ["Active group has overlapping power ranges (collision)."],
        });
        continue;
      }
    }
    const axisKeys = [...new Set(ranges.map((r) => r.axisKey))].sort((a, b) =>
      a === "NA" ? 1 : b === "NA" ? -1 : Number(a) - Number(b)
    );
    const withSeries = item.kind === "group" || item.key === rangeKey;
    products.push({
      kind: item.kind,
      key: item.key,
      groupId: item.kind === "group" ? item.groupId : null,
      rangeKey: item.kind === "range" ? item.key : null,
      label: item.label,
      sellingPrice: item.sellingPrice,
      axes: uniqueSorted(ranges.flatMap((r) => (r.axis != null ? [r.axis] : []))),
      axisKeys,
      additions: uniqueSorted(ranges.flatMap((r) => r.additions)),
      eyes: [...new Set(ranges.flatMap((r) => r.eyes))].sort(),
      ranges,
      sphMin: Math.min(...ranges.map((r) => r.sphMin)),
      sphMax: Math.max(...ranges.map((r) => r.sphMax)),
      cylMin: Math.min(...ranges.map((r) => r.cylMin)),
      cylMax: Math.max(...ranges.map((r) => r.cylMax)),
      ...(withSeries ? powerSeries(ranges, family) : {}),
    });
  }
  return { groupingEnabled: true, mode: "sell", products, degraded };
}
