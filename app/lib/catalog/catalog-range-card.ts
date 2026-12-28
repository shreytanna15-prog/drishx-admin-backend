/**
 * Query-time catalog range identity: power range × axis.
 * ADD / eye stay on child LensProductVariant rows and do not multiply list rows.
 */

import { formatPowerRangeCompact } from "./catalog-power-select-options";
import {
  buildLensProductName,
  buildLensProductSkuCode,
} from "./lens-product-sku";

const MONEY_EPS = 0.005;

export type RangeCardVariantInput = {
  id: string;
  productId: string;
  powerRangeId: string;
  axisId: string | null;
  additionId?: string | null;
  skuCode: string;
  name: string;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis: number | null;
  eye?: string | null;
  purchasePrice: number;
  sellingPrice: number;
  isActive: boolean;
  rangeLabel?: string;
  addition?: { code?: string | null; value?: number | null } | null;
  product?: {
    family?: { code?: string | null } | null;
    base?: { code?: string | null } | null;
    material?: { code?: string | null } | null;
    index?: { code?: string | null } | null;
    color?: { name?: string | null; code?: string | null } | null;
    coating?: { name?: string | null; code?: string | null } | null;
  } | null;
};

export type CatalogRangeCard<T extends RangeCardVariantInput = RangeCardVariantInput> =
  {
    key: string;
    productId: string;
    powerRangeId: string;
    axisId: string | null;
    axis: number | null;
    rangeLabel: string;
    childVariantIds: string[];
    children: T[];
    representative: T;
    purchasePrice: number;
    sellingPrice: number;
    isActive: boolean;
    priceMismatch: boolean;
    statusMixed: boolean;
    displaySku: string;
    displayName: string;
  };

export function rangeCardKey(
  powerRangeId: string,
  axisId: string | null | undefined
): string {
  return `${powerRangeId}|${axisId?.trim() ? axisId : "none"}`;
}

function moneyEq(a: number, b: number): boolean {
  return Math.abs(a - b) < MONEY_EPS;
}

function representativeOf<T extends RangeCardVariantInput>(children: T[]): T {
  return children.toSorted(
    (a, b) =>
      Number(b.isActive) - Number(a.isActive) ||
      a.skuCode.localeCompare(b.skuCode)
  )[0]!;
}

export function parseRangeCardKey(
  key: string
): { powerRangeId: string; axisId: string | null } | null {
  const [powerRangeId, axisId, extra] = key.split("|");
  if (!powerRangeId || !axisId || extra !== undefined) return null;
  return { powerRangeId, axisId: axisId === "none" ? null : axisId };
}

export function buildRangeCardDisplayName(
  variant: RangeCardVariantInput
): string {
  const product = variant.product;
  if (product?.family?.code && product.base?.code) {
    return buildLensProductName({
      familyCode: product.family.code,
      baseCode: product.base.code,
      materialCode: product.material?.code ?? null,
      indexCode: product.index?.code ?? null,
      colorLabel: product.color?.name?.trim() || product.color?.code || null,
      coatingLabel:
        product.coating?.name?.trim() || product.coating?.code || null,
      axisValue: variant.axis,
      sphMin: variant.sphMin,
      sphMax: variant.sphMax,
      cylMin: variant.cylMin,
      cylMax: variant.cylMax,
    });
  }
  const axis =
    variant.axis != null && Number.isFinite(variant.axis)
      ? ` ${Math.trunc(variant.axis)}`
      : "";
  return `${variant.rangeLabel ?? variant.name}${axis}`.trim();
}

export function buildRangeCardDisplaySku(
  variant: RangeCardVariantInput
): string {
  const product = variant.product;
  if (product?.family?.code && product.base?.code) {
    return buildLensProductSkuCode({
      familyCode: product.family.code,
      baseCode: product.base.code,
      materialCode: product.material?.code ?? null,
      indexCode: product.index?.code ?? null,
      colorCode: product.color?.code ?? null,
      coatingCode: product.coating?.code ?? null,
      additionCode: null,
      eye: null,
      axisValue: variant.axis,
      sphMin: variant.sphMin,
      sphMax: variant.sphMax,
      cylMin: variant.cylMin,
      cylMax: variant.cylMax,
    });
  }
  return stripAddEyeFromSku(variant.skuCode, variant);
}

export function stripAddEyeFromSku(
  skuCode: string,
  variant: Pick<RangeCardVariantInput, "addition" | "eye">
): string {
  const drop = new Set<string>();
  const addCode = variant.addition?.code?.trim();
  if (addCode) drop.add(addCode.toUpperCase().replace(/\./g, "P"));
  const eye = variant.eye?.trim().toUpperCase();
  if (eye === "LEFT" || eye === "RIGHT") drop.add(eye);
  if (drop.size === 0) return skuCode;
  return skuCode
    .split("-")
    .filter((token) => !drop.has(token.toUpperCase()))
    .join("-");
}

export function collapseVariantsToRangeCards<T extends RangeCardVariantInput>(
  variants: T[]
): CatalogRangeCard<T>[] {
  const groups = new Map<string, T[]>();
  for (const variant of variants) {
    const key = rangeCardKey(variant.powerRangeId, variant.axisId);
    const list = groups.get(key);
    if (list) list.push(variant);
    else groups.set(key, [variant]);
  }

  const cards: CatalogRangeCard<T>[] = [];
  for (const [key, children] of groups) {
    const representative = representativeOf(children);
    const purchasePrice = representative.purchasePrice;
    const sellingPrice = representative.sellingPrice;
    const priceMismatch = children.some(
      (child) =>
        !moneyEq(child.purchasePrice, purchasePrice) ||
        !moneyEq(child.sellingPrice, sellingPrice)
    );
    const activeCount = children.filter((child) => child.isActive).length;
    cards.push({
      key,
      productId: representative.productId,
      powerRangeId: representative.powerRangeId,
      axisId: representative.axisId,
      axis: representative.axis,
      rangeLabel:
        representative.rangeLabel ??
        formatPowerRangeCompact(
          representative.sphMin,
          representative.sphMax,
          representative.cylMin,
          representative.cylMax
        ),
      childVariantIds: children.map((child) => child.id),
      children,
      representative,
      purchasePrice,
      sellingPrice,
      isActive: activeCount > 0,
      priceMismatch,
      statusMixed: activeCount > 0 && activeCount < children.length,
      displaySku: buildRangeCardDisplaySku(representative),
      displayName: buildRangeCardDisplayName(representative),
    });
  }

  return cards.toSorted((a, b) => {
    const rangeCmp = a.rangeLabel.localeCompare(b.rangeLabel);
    if (rangeCmp !== 0) return rangeCmp;
    if (a.axis == null && b.axis == null) return 0;
    if (a.axis == null) return 1;
    if (b.axis == null) return -1;
    return a.axis - b.axis;
  });
}

export function countRangeCards(variants: RangeCardVariantInput[]): number {
  return collapseVariantsToRangeCards(variants).length;
}

export function siblingIdsForVariant(
  variants: RangeCardVariantInput[],
  variantId: string
): string[] {
  const match = variants.find((row) => row.id === variantId);
  if (!match) return [];
  const key = rangeCardKey(match.powerRangeId, match.axisId);
  return variants
    .filter((row) => rangeCardKey(row.powerRangeId, row.axisId) === key)
    .map((row) => row.id);
}

export function serializedVariantToRangeInput(variant: {
  id: string;
  productId: string;
  powerRangeId: string;
  axisId: string | null;
  additionId?: string | null;
  skuCode: string;
  name: string;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis: number | null;
  eye?: string | null;
  purchasePrice: number;
  sellingPrice: number;
  isActive: boolean;
  rangeLabel?: string;
  addition?: { code?: string | null; value?: number | null } | null;
  product?: RangeCardVariantInput["product"];
}): RangeCardVariantInput {
  return {
    id: variant.id,
    productId: variant.productId,
    powerRangeId: variant.powerRangeId,
    axisId: variant.axisId,
    additionId: variant.additionId,
    skuCode: variant.skuCode,
    name: variant.name,
    sphMin: variant.sphMin,
    sphMax: variant.sphMax,
    cylMin: variant.cylMin,
    cylMax: variant.cylMax,
    axis: variant.axis,
    eye: variant.eye,
    purchasePrice: variant.purchasePrice,
    sellingPrice: variant.sellingPrice,
    isActive: variant.isActive,
    rangeLabel: variant.rangeLabel,
    addition: variant.addition,
    product: variant.product,
  };
}

export type SerializedRangeCard = {
  key: string;
  powerRangeId: string;
  axisId: string | null;
  axis: number | null;
  rangeLabel: string;
  childVariantIds: string[];
  representativeId: string;
  purchasePrice: number;
  sellingPrice: number;
  isActive: boolean;
  priceMismatch: boolean;
  statusMixed: boolean;
  displaySku: string;
  displayName: string;
  childCount: number;
};

export function serializeRangeCard(
  card: CatalogRangeCard
): SerializedRangeCard {
  return {
    key: card.key,
    powerRangeId: card.powerRangeId,
    axisId: card.axisId,
    axis: card.axis,
    rangeLabel: card.rangeLabel,
    childVariantIds: card.childVariantIds,
    representativeId: card.representative.id,
    purchasePrice: card.purchasePrice,
    sellingPrice: card.sellingPrice,
    isActive: card.isActive,
    priceMismatch: card.priceMismatch,
    statusMixed: card.statusMixed,
    displaySku: card.displaySku,
    displayName: card.displayName,
    childCount: card.childVariantIds.length,
  };
}
