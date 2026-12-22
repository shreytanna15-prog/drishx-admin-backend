/**
 * Pure legacy-vs-catalog parity comparison (no Prisma) so it is unit-testable.
 * Compares only rows that are explicitly mapped via LensProductPower.legacyLensId,
 * because the legacy tables hold far more rows than the catalog by design.
 */
export type LegacyLensRow = {
  id: string;
  lensType: "SINGLE_VISION" | "KRYPTOK" | "PROGRESSIVE";
  sph: number | null;
  cyl: number | null;
  price: number;
  quantity: number;
};

export type CatalogPowerRow = {
  id: string;
  legacyLensId: string;
  legacyLensType: string;
  sph: number;
  cyl: number;
  price: number;
  quantity: number;
};

export type ParityMismatch = {
  legacyLensId: string;
  legacyLensType: string;
  field: "sph" | "cyl" | "price" | "quantity";
  legacy: number;
  catalog: number;
};

export type ParityResult = {
  legacyRows: number;
  catalogMappedRows: number;
  mapped: number;
  unmappedLegacy: number;
  missingLegacy: Array<{ legacyLensId: string; legacyLensType: string }>;
  mismatches: ParityMismatch[];
};

const POWER_EPS = 1e-9;
const PRICE_EPS = 0.01;

function samePower(a: number | null, b: number): boolean {
  return Math.abs((a ?? 0) - b) <= POWER_EPS;
}

export function compareLegacyParity(
  legacy: LegacyLensRow[],
  catalog: CatalogPowerRow[]
): ParityResult {
  const legacyByKey = new Map<string, LegacyLensRow>();
  for (const row of legacy) {
    legacyByKey.set(`${row.lensType}:${row.id}`, row);
  }
  const mappedKeys = new Set<string>();
  const missingLegacy: ParityResult["missingLegacy"] = [];
  const mismatches: ParityMismatch[] = [];
  let mapped = 0;

  for (const row of catalog) {
    const key = `${row.legacyLensType}:${row.legacyLensId}`;
    mappedKeys.add(key);
    const legacyRow = legacyByKey.get(key);
    if (!legacyRow) {
      missingLegacy.push({
        legacyLensId: row.legacyLensId,
        legacyLensType: row.legacyLensType,
      });
      continue;
    }
    mapped += 1;
    if (!samePower(legacyRow.sph, row.sph)) {
      mismatches.push({ legacyLensId: row.legacyLensId, legacyLensType: row.legacyLensType, field: "sph", legacy: legacyRow.sph ?? 0, catalog: row.sph });
    }
    if (!samePower(legacyRow.cyl, row.cyl)) {
      mismatches.push({ legacyLensId: row.legacyLensId, legacyLensType: row.legacyLensType, field: "cyl", legacy: legacyRow.cyl ?? 0, catalog: row.cyl });
    }
    if (Math.abs(legacyRow.price - row.price) > PRICE_EPS) {
      mismatches.push({ legacyLensId: row.legacyLensId, legacyLensType: row.legacyLensType, field: "price", legacy: legacyRow.price, catalog: row.price });
    }
    if (legacyRow.quantity !== row.quantity) {
      mismatches.push({ legacyLensId: row.legacyLensId, legacyLensType: row.legacyLensType, field: "quantity", legacy: legacyRow.quantity, catalog: row.quantity });
    }
  }

  return {
    legacyRows: legacy.length,
    catalogMappedRows: catalog.length,
    mapped,
    unmappedLegacy: legacy.filter((row) => !mappedKeys.has(`${row.lensType}:${row.id}`)).length,
    missingLegacy,
    mismatches,
  };
}

/** Hard failures = identity broken; price/qty drift is reported but tolerated. */
export function parityHardFailures(result: ParityResult): number {
  return (
    result.missingLegacy.length +
    result.mismatches.filter((m) => m.field === "sph" || m.field === "cyl").length
  );
}
