/**
 * Generated display name for a ProductSkuGroup: product attributes followed by
 * every member range, e.g. `Dreamz 1.60 BR +4, +3/+1, +2/+2`. Client-safe.
 */

import {
  extremePowerBound,
  normalizePowerValue,
} from "./catalog-power-select-options";
import { lensProductNameAttrWords } from "./lens-product-sku";

export type SkuGroupNameProduct = {
  family?: { code?: string | null } | null;
  base?: { code?: string | null } | null;
  material?: { code?: string | null } | null;
  index?: { code?: string | null } | null;
  color?: { name?: string | null; code?: string | null } | null;
  coating?: { name?: string | null; code?: string | null } | null;
};

export type SkuGroupNameRange = {
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis?: number | null;
};

function shortPower(value: number): string {
  const v = normalizePowerValue(value);
  if (v === 0) return "0";
  return `${v > 0 ? "+" : "-"}${Math.abs(v)}`;
}

export function formatSkuGroupRangeToken(range: SkuGroupNameRange): string {
  const sph = extremePowerBound(range.sphMin, range.sphMax);
  const cyl = extremePowerBound(range.cylMin, range.cylMax);
  if (normalizePowerValue(cyl) === 0) return shortPower(sph);
  return `${shortPower(sph)}/${shortPower(cyl)}`;
}

export function skuGroupProductPrefix(product: SkuGroupNameProduct | null | undefined): string {
  if (!product?.family?.code || !product.base?.code) return "";
  return lensProductNameAttrWords({
    familyCode: product.family.code,
    baseCode: product.base.code,
    materialCode: product.material?.code ?? null,
    indexCode: product.index?.code ?? null,
    colorLabel: product.color?.name?.trim() || product.color?.code || null,
    coatingLabel: product.coating?.name?.trim() || product.coating?.code || null,
  })
    .filter(Boolean)
    .join(" ");
}

export function formatSkuGroupRanges(ranges: SkuGroupNameRange[]): string {
  const unique = new Map<string, SkuGroupNameRange>();
  for (const r of ranges) {
    const key = `${r.sphMin}|${r.sphMax}|${r.cylMin}|${r.cylMax}|${r.axis ?? "none"}`;
    if (!unique.has(key)) unique.set(key, r);
  }
  const list = [...unique.values()].toSorted((a, b) => {
    const sa = Math.abs(extremePowerBound(a.sphMin, a.sphMax));
    const sb = Math.abs(extremePowerBound(b.sphMin, b.sphMax));
    if (sa !== sb) return sb - sa;
    const ca = Math.abs(extremePowerBound(a.cylMin, a.cylMax));
    const cb = Math.abs(extremePowerBound(b.cylMin, b.cylMax));
    if (ca !== cb) return cb - ca;
    return (b.axis ?? -1) - (a.axis ?? -1);
  });
  const axes = new Set(list.map((r) => r.axis ?? null));
  if (axes.size > 1) {
    return list
      .map((r) => {
        const token = formatSkuGroupRangeToken(r);
        return r.axis != null ? `${token} ${Math.trunc(r.axis)}°` : token;
      })
      .join(", ");
  }
  const joined = list.map(formatSkuGroupRangeToken).join(", ");
  const axis = list[0]?.axis;
  return axis != null && joined ? `${joined} ${Math.trunc(axis)}°` : joined;
}

export function buildSkuGroupName(
  product: SkuGroupNameProduct | null | undefined,
  ranges: SkuGroupNameRange[]
): string {
  return [skuGroupProductPrefix(product), formatSkuGroupRanges(ranges)]
    .filter(Boolean)
    .join(" ") || "Grouped product";
}

export function resolveSkuGroupLabel(
  storedName: string | null | undefined,
  product: SkuGroupNameProduct | null | undefined,
  ranges: SkuGroupNameRange[]
): string {
  return storedName?.trim() || buildSkuGroupName(product, ranges);
}

/** Persist null when the submitted name is blank or equals the generated one. */
export function storedSkuGroupName(
  submitted: string | null | undefined,
  generated: string
): string | null {
  const name = submitted?.trim();
  if (!name || name === generated) return null;
  return name;
}
