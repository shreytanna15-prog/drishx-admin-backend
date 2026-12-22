/**
 * Legacy ↔ catalog parity snapshot (read-only).
 *
 * Loads every legacy lens row (SingleVisionLens / KryptokLens / ProgressiveLens)
 * and every catalog power that carries a legacy mapping
 * (LensProductPower.legacyLensId), compares them, prints a summary and writes
 * the snapshot to tests/fixtures/legacy-lens/parity-snapshot.json.
 *
 * Exit code 1 when a mapping points at a missing legacy row or SPH/CYL differs
 * (identity broken). Price / quantity drift is reported but tolerated.
 *
 * Usage: npx tsx --env-file=.env scripts/legacy-lens-parity.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "../app/lib/prisma";
import {
  compareLegacyParity,
  parityHardFailures,
  type LegacyLensRow,
} from "../app/lib/catalog/legacy-parity-core";

async function loadLegacyRows(): Promise<LegacyLensRow[]> {
  const [sv, kt, v2] = await Promise.all([
    prisma.singleVisionLens.findMany({ select: { id: true, sph: true, cyl: true, price: true, quantity: true } }),
    prisma.kryptokLens.findMany({ select: { id: true, sph: true, cyl: true, price: true, quantity: true } }),
    prisma.progressiveLens.findMany({ select: { id: true, sph: true, cyl: true, price: true, quantity: true } }),
  ]);
  const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
  return [
    ...sv.map((r) => ({ id: r.id, lensType: "SINGLE_VISION" as const, sph: num(r.sph), cyl: num(r.cyl), price: Number(r.price), quantity: r.quantity })),
    ...kt.map((r) => ({ id: r.id, lensType: "KRYPTOK" as const, sph: num(r.sph), cyl: num(r.cyl), price: Number(r.price), quantity: r.quantity })),
    ...v2.map((r) => ({ id: r.id, lensType: "PROGRESSIVE" as const, sph: num(r.sph), cyl: num(r.cyl), price: Number(r.price), quantity: r.quantity })),
  ];
}

async function main() {
  const legacy = await loadLegacyRows();
  const mapped = await prisma.lensProductPower.findMany({
    where: { legacyLensId: { not: null }, legacyLensType: { not: null } },
    select: {
      id: true,
      legacyLensId: true,
      legacyLensType: true,
      sph: true,
      cyl: true,
      quantity: true,
      lensProductVariant: { select: { sellingPrice: true } },
    },
  });

  const result = compareLegacyParity(
    legacy,
    mapped.map((row) => ({
      id: row.id,
      legacyLensId: row.legacyLensId!,
      legacyLensType: row.legacyLensType!,
      sph: Number(row.sph),
      cyl: Number(row.cyl),
      price: Number(row.lensProductVariant.sellingPrice),
      quantity: row.quantity,
    }))
  );

  console.log("=== LEGACY ↔ CATALOG PARITY ===");
  console.log(`legacy rows:        ${result.legacyRows}`);
  console.log(`catalog mapped rows: ${result.catalogMappedRows}`);
  console.log(`mapped pairs:       ${result.mapped}`);
  console.log(`unmapped legacy:    ${result.unmappedLegacy}  (expected: catalog is a subset)`);
  console.log(`missing legacy:     ${result.missingLegacy.length}`);
  for (const m of result.missingLegacy.slice(0, 10)) {
    console.log(`  ⚠ ${m.legacyLensType}:${m.legacyLensId} not found in legacy tables`);
  }
  const byField = result.mismatches.reduce<Record<string, number>>((acc, m) => {
    acc[m.field] = (acc[m.field] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`mismatches:         ${result.mismatches.length} ${JSON.stringify(byField)}`);
  for (const m of result.mismatches.filter((x) => x.field === "sph" || x.field === "cyl").slice(0, 10)) {
    console.log(`  ⚠ ${m.legacyLensType}:${m.legacyLensId} ${m.field} legacy=${m.legacy} catalog=${m.catalog}`);
  }

  const dir = join(process.cwd(), "tests", "fixtures", "legacy-lens");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "parity-snapshot.json");
  writeFileSync(
    file,
    JSON.stringify({ capturedAt: new Date().toISOString(), result }, null, 2)
  );
  console.log(`snapshot written: ${file}`);

  const hard = parityHardFailures(result);
  if (hard > 0) {
    console.log(`FAIL: ${hard} hard failure(s) (missing legacy rows or SPH/CYL drift).`);
    process.exitCode = 1;
  } else {
    console.log("PASS: every catalog legacy mapping resolves with matching SPH/CYL.");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
