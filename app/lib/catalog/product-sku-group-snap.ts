/**
 * Pure SPH/CYL snap helpers for grouped picker (shared client/server logic).
 */

const EPS = 1e-6;

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < EPS;
}

/** Normalize to catalog 0.25 grid (2 decimals). */
export function normalizePowerStep(value: number, step = 0.25): number {
  return Number((Math.round(value / step) * step).toFixed(2));
}

/**
 * On SPH change: keep current CYL if still legal; else max |cyl| among legal;
 * else 0.
 */
export function snapCylForSph(
  currentCyl: number,
  legalCyls: number[]
): number {
  if (legalCyls.length === 0) return 0;
  if (legalCyls.some((c) => near(c, currentCyl))) {
    return normalizePowerStep(currentCyl);
  }
  let best = legalCyls[0]!;
  let bestAbs = Math.abs(best);
  for (const c of legalCyls) {
    const a = Math.abs(c);
    if (a > bestAbs + EPS) {
      best = c;
      bestAbs = a;
    }
  }
  return normalizePowerStep(best);
}

export function isLegalPair(
  sph: number,
  cyl: number,
  allowedCylBySph: Record<string, number[]>
): boolean {
  const key = normalizePowerStep(sph).toFixed(2);
  const legal = allowedCylBySph[key] ?? [];
  const nCyl = normalizePowerStep(cyl);
  return legal.some((c) => near(c, nCyl));
}
