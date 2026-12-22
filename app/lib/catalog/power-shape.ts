/**
 * Power-shape helpers for the new catalog (LensProductPower).
 * Semantics mirror the legacy shop filter (app/lib/lens-power-shape-filter.ts):
 *   sph      = SPH present (non-zero), CYL missing/zero
 *   cyl      = CYL present (non-zero), SPH missing/zero
 *   compound = SPH and CYL both present (non-zero)
 */
import type { Prisma } from "@prisma/client";
import {
  buildPowerShapeWhere,
  type PowerShapeFilter,
} from "@/app/lib/lens-power-shape-filter";

export type PowerShape = PowerShapeFilter;

const POWER_EPS = 1e-9;

export const POWER_SHAPE_ORDER: PowerShape[] = ["sph", "cyl", "compound"];

/** Shape of a single SPH/CYL pair, or null when both are zero/missing. */
export function powerShapeFor(power: {
  sph: unknown;
  cyl?: unknown | null;
}): PowerShape | null {
  const sph = power.sph === null || power.sph === undefined ? 0 : Number(power.sph);
  const cyl = power.cyl === null || power.cyl === undefined ? 0 : Number(power.cyl);
  const hasSph = Number.isFinite(sph) && Math.abs(sph) > POWER_EPS;
  const hasCyl = Number.isFinite(cyl) && Math.abs(cyl) > POWER_EPS;
  if (hasSph && hasCyl) return "compound";
  if (hasSph) return "sph";
  if (hasCyl) return "cyl";
  return null;
}

/** Distinct shapes present in a power list, in legacy chip order. */
export function availablePowerShapes(
  powers: Array<{ sph: unknown; cyl?: unknown | null }>
): PowerShape[] {
  const seen = new Set<PowerShape>();
  for (const power of powers) {
    const shape = powerShapeFor(power);
    if (shape) seen.add(shape);
  }
  return POWER_SHAPE_ORDER.filter((shape) => seen.has(shape));
}

/**
 * Prisma where fragment for LensProductPower. Both sph and cyl are required
 * Decimals on this model, so nullability is false/false.
 */
export function powerShapeWhere(
  shape: PowerShape | null | undefined
): Prisma.LensProductPowerWhereInput | null {
  const where = buildPowerShapeWhere(shape, {
    sphNullable: false,
    cylNullable: false,
  });
  return where as Prisma.LensProductPowerWhereInput | null;
}
