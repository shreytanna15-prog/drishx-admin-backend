/**
 * Pure helpers for Power-wise Inventory (no Prisma / I/O).
 * Spec: docs/stock-management/POWER-WISE-INVENTORY.md
 *
 * Level 2 lists matrix sheets (power range + axis), matching
 * `buildCatalogMatrix` grouping — ADD/eye are columns, not separate rows.
 */

import {
  classifyVariantPowerShape,
  type CatalogMatrixSheet,
} from "@/app/lib/catalog/catalog-matrix";
import { catalogAvailable } from "@/app/lib/catalog/catalog-stock-position-core";
import { encodeStockLeafKey } from "@/app/lib/catalog/lens-product-stock-core";

export class PowerWiseStockError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "POWER_WISE_ERROR") {
    super(message);
    this.name = "PowerWiseStockError";
    this.status = status;
    this.code = code;
  }
}

export type PowerWiseMatrixCell = {
  onHand: number;
  reserved: number;
  available: number;
  blocked: number;
};

export type PowerWiseSearchableCard = {
  name: string;
  familyName: string;
  baseName: string;
  materialName: string | null;
  coatingName: string | null;
  colorName: string | null;
  diameterName: string | null;
  progressiveTypeName: string | null;
};

/** Level 2 row = one catalog matrix sheet (range + axis). */
export type PowerWiseVariantFilterable = {
  skuCode: string;
  name: string;
  rangeLabel: string;
  axis: number | null;
  axes?: number[];
  memberSearch?: string;
  additions?: number[];
  eyes?: string[];
};

export type PowerWiseUngroupedVariant = {
  id: string;
  skuCode: string;
  name: string;
  isActive: boolean;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis: number | null;
  eye: string | null;
  addition: number | null;
  rangeLabel: string;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  totalBlocked: number;
  skuGroupId?: string | null;
  skuGroupLabel?: string | null;
};

export type PowerWiseMatrixGroupRow = {
  /** Representative variant id for Level 3 URL. */
  id: string;
  groupKey: string;
  skuCode: string;
  name: string;
  isActive: boolean;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  /** Sheet axis — null for pure sphere sheets (same as catalog matrix). */
  axis: number | null;
  rangeLabel: string;
  additions: number[];
  eyes: string[];
  variantCount: number;
  variantIds: string[];
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  totalBlocked: number;
  skuGroupId?: string;
  skuGroupLabel?: string;
  /** Every axis covered by a grouped row. */
  axes?: number[];
  memberSearch?: string;
};

/**
 * Same key as catalog `groupVariants`: shape|range|axis.
 * Sphere sheets ignore stored axis so ADD siblings stay on one sheet.
 */
export function powerWiseMatrixGroupKey(input: {
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis: number | null;
}): string {
  const shape = classifyVariantPowerShape(input);
  const axis = shape === "sphere" ? null : input.axis;
  return `${shape}|${input.sphMin}|${input.sphMax}|${input.cylMin}|${input.cylMax}|axis:${axis ?? "none"}`;
}

export const SKU_GROUP_SHEET_PREFIX = "sku-group:";

type StockSheetVariant = {
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis: number | null;
  skuGroupId?: string | null;
  skuGroupLabel?: string | null;
};

export function isSkuGroupSheetKey(key: string | null | undefined): boolean {
  return Boolean(key?.startsWith(SKU_GROUP_SHEET_PREFIX));
}

/** Level 2 sheet key: one per active SKU group, otherwise range + axis. */
export function stockSheetKey(variant: StockSheetVariant): string {
  return variant.skuGroupId
    ? `${SKU_GROUP_SHEET_PREFIX}${variant.skuGroupId}`
    : powerWiseMatrixGroupKey(variant);
}

export function stockSheetAxes(variants: StockSheetVariant[]): number[] {
  const axes = new Set<number>();
  for (const v of variants) {
    const axis = powerWiseSheetAxis(v);
    if (axis != null) axes.add(axis);
  }
  return [...axes].toSorted((a, b) => a - b);
}

/**
 * Resolve the stock sheet that owns `seed`.
 * Pass `groupKey` to reopen a stored sheet, e.g. an older range-level session
 * on a variant that has since been grouped.
 */
export function resolveStockSheet<T extends StockSheetVariant & { id: string }>(
  variants: T[],
  seed: T,
  groupKey?: string | null
): {
  groupKey: string;
  variants: T[];
  skuGroupId: string | null;
  skuGroupLabel: string | null;
  axis: number | null;
} {
  const current = stockSheetKey(seed);
  const rangeKey = powerWiseMatrixGroupKey(seed);
  const key = groupKey === rangeKey ? rangeKey : current;
  if (isSkuGroupSheetKey(key)) {
    const members = variants.filter((v) => v.skuGroupId === seed.skuGroupId);
    const axes = stockSheetAxes(members);
    return {
      groupKey: key,
      variants: members,
      skuGroupId: seed.skuGroupId ?? null,
      skuGroupLabel: seed.skuGroupLabel ?? null,
      axis: axes.length === 1 ? axes[0]! : null,
    };
  }
  return {
    groupKey: rangeKey,
    variants: variants.filter((v) => powerWiseMatrixGroupKey(v) === rangeKey),
    skuGroupId: null,
    skuGroupLabel: null,
    axis: powerWiseSheetAxis(seed),
  };
}

/** Distinct Level 2 sheets (active groups once, then power range + axis). */
export function countPowerWiseMatrixSheets(
  variants: StockSheetVariant[]
): number {
  const keys = new Set<string>();
  for (const variant of variants) {
    keys.add(stockSheetKey(variant));
  }
  return keys.size;
}

export function powerWiseSheetAxis(input: {
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis: number | null;
}): number | null {
  const shape = classifyVariantPowerShape(input);
  return shape === "sphere" ? null : input.axis;
}

function normalizeEyeLabel(eye: string | null): string | null {
  if (!eye) return null;
  const upper = eye.trim().toUpperCase();
  if (upper === "RIGHT" || upper === "RE") return "RE";
  if (upper === "LEFT" || upper === "LE") return "LE";
  return upper;
}

/** Collapse LensProductVariant rows into catalog matrix sheet groups. */
export function groupPowerWiseVariantsByMatrixSheet(
  rows: PowerWiseUngroupedVariant[]
): PowerWiseMatrixGroupRow[] {
  const groups = new Map<
    string,
    {
      members: PowerWiseUngroupedVariant[];
      sheetAxis: number | null;
    }
  >();

  for (const row of rows) {
    const groupKey = stockSheetKey(row);
    const existing = groups.get(groupKey);
    if (existing) {
      existing.members.push(row);
      continue;
    }
    groups.set(groupKey, {
      members: [row],
      sheetAxis: powerWiseSheetAxis(row),
    });
  }

  const out: PowerWiseMatrixGroupRow[] = [];
  for (const [groupKey, { members, sheetAxis }] of groups) {
    const sorted = members.toSorted((a, b) =>
      a.skuCode.localeCompare(b.skuCode)
    );
    const primary = sorted[0]!;
    const additions = [
      ...new Set(
        sorted
          .map((m) => m.addition)
          .filter((v): v is number => v != null && Number.isFinite(v))
      ),
    ].toSorted((a, b) => a - b);
    const eyes = [
      ...new Set(
        sorted
          .map((m) => normalizeEyeLabel(m.eye))
          .filter((v): v is string => Boolean(v))
      ),
    ].toSorted((a, b) => a.localeCompare(b));

    let totalOnHand = 0;
    let totalReserved = 0;
    let totalAvailable = 0;
    let totalBlocked = 0;
    for (const m of sorted) {
      totalOnHand += m.totalOnHand;
      totalReserved += m.totalReserved;
      totalAvailable += m.totalAvailable;
      totalBlocked += m.totalBlocked;
    }

    if (primary.skuGroupId) {
      const label = primary.skuGroupLabel || primary.rangeLabel;
      const axes = stockSheetAxes(sorted);
      out.push({
        id: (sorted.find((m) => m.isActive) ?? primary).id,
        groupKey,
        skuCode: primary.skuCode,
        name: label,
        isActive: sorted.some((m) => m.isActive),
        sphMin: Math.min(...sorted.map((m) => Math.min(m.sphMin, m.sphMax))),
        sphMax: Math.max(...sorted.map((m) => Math.max(m.sphMin, m.sphMax))),
        cylMin: Math.min(...sorted.map((m) => Math.min(m.cylMin, m.cylMax))),
        cylMax: Math.max(...sorted.map((m) => Math.max(m.cylMin, m.cylMax))),
        axis: axes.length === 1 ? axes[0]! : null,
        rangeLabel: label,
        additions,
        eyes,
        variantCount: sorted.length,
        variantIds: sorted.map((m) => m.id),
        totalOnHand,
        totalReserved,
        totalAvailable,
        totalBlocked,
        skuGroupId: primary.skuGroupId,
        skuGroupLabel: label,
        axes,
        memberSearch: sorted
          .flatMap((m) => [m.skuCode, m.rangeLabel])
          .join(" ")
          .toLowerCase(),
      });
      continue;
    }

    out.push({
      id: primary.id,
      groupKey,
      skuCode: primary.skuCode,
      name: primary.rangeLabel,
      isActive: sorted.some((m) => m.isActive),
      sphMin: primary.sphMin,
      sphMax: primary.sphMax,
      cylMin: primary.cylMin,
      cylMax: primary.cylMax,
      axis: sheetAxis,
      rangeLabel: primary.rangeLabel,
      additions,
      eyes,
      variantCount: sorted.length,
      variantIds: sorted.map((m) => m.id),
      totalOnHand,
      totalReserved,
      totalAvailable,
      totalBlocked,
    });
  }

  return out.toSorted((a, b) => {
    if (a.rangeLabel !== b.rangeLabel) {
      return a.rangeLabel.localeCompare(b.rangeLabel);
    }
    const aa = a.axis ?? Number.POSITIVE_INFINITY;
    const bb = b.axis ?? Number.POSITIVE_INFINITY;
    return bb - aa || a.skuCode.localeCompare(b.skuCode);
  });
}

export function zeroPowerWiseCell(): PowerWiseMatrixCell {
  return { onHand: 0, reserved: 0, available: 0, blocked: 0 };
}

/** Shared available formula for Power-wise cells. */
export function buildPowerWiseLeafCell(input: {
  onHand: number;
  blockedQty: number;
  reservedQty: number;
}): PowerWiseMatrixCell {
  return {
    onHand: input.onHand,
    reserved: input.reservedQty,
    available: catalogAvailable({
      onHand: input.onHand,
      blockedQty: input.blockedQty,
      reservedQty: input.reservedQty,
    }),
    blocked: input.blockedQty,
  };
}

export function buildPowerWiseProductName(
  parts: Array<string | null | undefined>
): string {
  return parts.filter(Boolean).join(" · ");
}

export function powerWiseProductMatchesQuery(
  card: PowerWiseSearchableCard,
  q: string
): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [
    card.name,
    card.familyName,
    card.baseName,
    card.materialName,
    card.coatingName,
    card.colorName,
    card.diameterName,
    card.progressiveTypeName,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(needle);
}

/** Valid matrix cells with no DB leaf → 0/0/0/0. */
export function fillMissingPowerWiseCells(
  sheets: CatalogMatrixSheet[],
  leaves: Record<string, PowerWiseMatrixCell>
): void {
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      for (const col of sheet.dataColumns) {
        const cell = row.cells[col.key];
        if (!cell?.allowed || !cell.present || !cell.variantId) continue;
        const key = encodeStockLeafKey(
          cell.variantId,
          cell.cellKey.sph,
          cell.cellKey.cyl
        );
        if (!leaves[key]) leaves[key] = zeroPowerWiseCell();
      }
    }
  }
}

export function filterPowerWiseVariants<T extends PowerWiseVariantFilterable>(
  rows: T[],
  filters: {
    q?: string;
    axis?: number;
  }
): T[] {
  let out = rows;
  const q = filters.q?.trim().toLowerCase();
  if (q) {
    out = out.filter((row) => {
      const addHay = (row.additions ?? [])
        .map((n) => n.toFixed(2))
        .join(" ");
      const eyeHay = (row.eyes ?? []).join(" ");
      return (
        row.skuCode.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.rangeLabel.toLowerCase().includes(q) ||
        Boolean(row.memberSearch?.includes(q)) ||
        Boolean(row.axes?.some((a) => String(a).includes(q))) ||
        addHay.includes(q) ||
        eyeHay.toLowerCase().includes(q) ||
        (row.axis != null && String(row.axis).includes(q))
      );
    });
  }
  if (filters.axis != null && Number.isFinite(filters.axis)) {
    out = out.filter(
      (row) =>
        (row.axis != null && Math.abs(row.axis - filters.axis!) < 1e-9) ||
        Boolean(row.axes?.some((a) => Math.abs(a - filters.axis!) < 1e-9))
    );
  }
  return out;
}

/** Shortage = configured rules and available at/below threshold. */
export function isPowerWiseShortage(input: {
  available: number;
  minStock: number;
  targetStock: number;
}): boolean {
  return (
    (input.minStock > 0 || input.targetStock > 0) &&
    input.available <= input.minStock
  );
}
