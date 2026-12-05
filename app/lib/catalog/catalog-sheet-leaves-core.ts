/**
 * Pure helpers for ensuring matrix-allowed sheet leaves (no Prisma / I/O).
 */

import type { CatalogMatrixModel } from "@/app/lib/catalog/catalog-matrix";
import {
  encodeStockLeafKey,
  normalizeStockPower,
} from "@/app/lib/catalog/lens-product-stock-core";

export type AllowedSheetLeafKey = {
  variantId: string;
  sph: number;
  cyl: number;
  key: string;
};

export const ENSURE_LEAF_CHUNK_SIZE = 500;
/** Safety ceiling above normal matrix size (MAX_MATRIX_POWERS × ADD columns). */
export const MAX_ENSURE_LEAF_KEYS = 10_000;

/** Pure: walk matrix cells → allowed present leaves for the given sheet variants. */
export function collectAllowedLeafKeysFromMatrix(
  matrix: CatalogMatrixModel,
  sheetVariantIds: ReadonlySet<string>
): AllowedSheetLeafKey[] {
  const byKey = new Map<string, AllowedSheetLeafKey>();
  for (const sheet of matrix.sheets) {
    for (const row of sheet.rows) {
      for (const cell of Object.values(row.cells)) {
        if (!cell.present || !cell.allowed || !cell.variantId) continue;
        if (!sheetVariantIds.has(cell.variantId)) continue;
        const sph = normalizeStockPower(cell.cellKey.sph);
        const cyl = normalizeStockPower(cell.cellKey.cyl);
        const key = encodeStockLeafKey(cell.variantId, sph, cyl);
        if (!byKey.has(key)) {
          byKey.set(key, { variantId: cell.variantId, sph, cyl, key });
        }
      }
    }
  }
  return [...byKey.values()];
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  if (size <= 0) throw new Error("chunk size must be positive");
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export function diffMissingLeafKeys(
  allowed: AllowedSheetLeafKey[],
  existingKeys: ReadonlySet<string>
): AllowedSheetLeafKey[] {
  return allowed.filter((k) => !existingKeys.has(k.key));
}
