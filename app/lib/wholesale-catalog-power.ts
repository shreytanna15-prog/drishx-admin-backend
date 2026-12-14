import { LensType, Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { normalizeStockPower } from "@/app/lib/catalog/lens-product-stock-core";

export type WholesalePowerCell = {
  powerKey: string;
  sph: number;
  cyl: number | null;
};

/** Stable lookup key for legacy lens + matrix cell coordinates. */
export function wholesaleCatalogCellKey(sph: number, cyl: number | null): string {
  return `${normalizeStockPower(sph)}:${normalizeStockPower(cyl ?? 0)}`;
}

function powerDec(value: number): Prisma.Decimal {
  return new Prisma.Decimal(normalizeStockPower(value).toFixed(2));
}

/**
 * Resolve catalog power leaves for wholesale matrix cells.
 * Keys in the returned map are wholesale line `powerKey` values.
 */
export async function batchResolveWholesaleCatalogPowerIds(input: {
  lensType: LensType;
  lensId: string;
  cells: WholesalePowerCell[];
  powerIdOverrides?: Record<string, string> | null;
}): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  const overrides = input.powerIdOverrides ?? {};
  const needsLegacy: WholesalePowerCell[] = [];

  for (const cell of input.cells) {
    const override = overrides[cell.powerKey]?.trim();
    if (override) {
      result.set(cell.powerKey, override);
      continue;
    }
    needsLegacy.push(cell);
  }

  const overrideIds = [...new Set([...result.values()].filter(Boolean) as string[])];
  if (overrideIds.length > 0) {
    const existing = await prisma.lensProductPower.findMany({
      where: { id: { in: overrideIds } },
      select: { id: true },
    });
    const found = new Set(existing.map((row) => row.id));
    for (const [key, id] of result.entries()) {
      if (id && !found.has(id)) {
        result.set(key, null);
      }
    }
  }

  if (needsLegacy.length === 0) {
    for (const cell of input.cells) {
      if (!result.has(cell.powerKey)) {
        result.set(cell.powerKey, null);
      }
    }
    return result;
  }

  const orClauses = needsLegacy.map((cell) => ({
    sph: powerDec(cell.sph),
    cyl: powerDec(cell.cyl ?? 0),
  }));

  const rows =
    orClauses.length > 0
      ? await prisma.lensProductPower.findMany({
          where: {
            legacyLensType: input.lensType,
            legacyLensId: input.lensId,
            OR: orClauses,
          },
          select: { id: true, sph: true, cyl: true },
        })
      : [];

  const byCell = new Map<string, string>();
  for (const row of rows) {
    const key = wholesaleCatalogCellKey(Number(row.sph), Number(row.cyl));
    byCell.set(key, row.id);
  }

  for (const cell of needsLegacy) {
    const key = wholesaleCatalogCellKey(cell.sph, cell.cyl);
    result.set(cell.powerKey, byCell.get(key) ?? null);
  }

  for (const cell of input.cells) {
    if (!result.has(cell.powerKey)) {
      result.set(cell.powerKey, null);
    }
  }

  return result;
}

export type WholesaleCatalogLeafStock = {
  id: string;
  quantity: number;
  blockedQty: number;
  pairUnitPrice: number;
};

/** Fetch on-hand and pair price for resolved catalog wholesale cells. */
export async function batchLoadWholesaleCatalogLeaves(
  powerIds: string[]
): Promise<Map<string, WholesaleCatalogLeafStock>> {
  const unique = [...new Set(powerIds.filter(Boolean))];
  const map = new Map<string, WholesaleCatalogLeafStock>();
  if (unique.length === 0) return map;

  const rows = await prisma.lensProductPower.findMany({
    where: { id: { in: unique } },
    select: {
      id: true,
      quantity: true,
      blockedQty: true,
      lensProductVariant: { select: { sellingPrice: true } },
    },
  });

  for (const row of rows) {
    map.set(row.id, {
      id: row.id,
      quantity: row.quantity,
      blockedQty: row.blockedQty,
      pairUnitPrice: Number(row.lensProductVariant.sellingPrice),
    });
  }
  return map;
}