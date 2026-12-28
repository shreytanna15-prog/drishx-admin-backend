/**
 * Plus compound single vision ranges do not offer plano cells:
 * any cell with SPH 0 or CYL 0 is blocked on those ranges.
 */

export const PLANO_NOT_ALLOWED = "PLANO_NOT_ALLOWED";

export const PLANO_NOT_ALLOWED_MESSAGE =
  "Plano powers (SPH 0 or CYL 0) are not available on plus compound single vision ranges.";

export type SvPlanoBounds = {
  sphMin: unknown;
  sphMax: unknown;
  cylMin: unknown;
  cylMax: unknown;
};

function isZero(value: number): boolean {
  return Math.abs(value) < 0.005;
}

/** True for an SV range with a plus SPH band and a non-zero CYL band. */
export function isPlusCompoundSvRange(
  familyCode: string | null | undefined,
  bounds: SvPlanoBounds
): boolean {
  if (familyCode?.toUpperCase() !== "SV") return false;
  const sphA = Number(bounds.sphMin);
  const sphB = Number(bounds.sphMax);
  const sphLow = Math.min(sphA, sphB);
  const sphHigh = Math.max(sphA, sphB);
  if (!(sphLow >= 0 && sphHigh > 0)) return false;
  const cylA = Number(bounds.cylMin);
  const cylB = Number(bounds.cylMax);
  if (!Number.isFinite(cylA) || !Number.isFinite(cylB)) return false;
  return !isZero(cylA) || !isZero(cylB);
}

export function isBlockedSvPlanoCell(
  familyCode: string | null | undefined,
  bounds: SvPlanoBounds,
  sph: number,
  cyl: number
): boolean {
  return (isZero(sph) || isZero(cyl)) && isPlusCompoundSvRange(familyCode, bounds);
}

/** Variant fields needed to evaluate the rule. */
export const svPlanoVariantSelect = {
  sphMin: true,
  sphMax: true,
  cylMin: true,
  cylMax: true,
  product: { select: { family: { select: { code: true } } } },
} as const;

export function isBlockedSvPlanoLeaf(
  variant: SvPlanoBounds & { product: { family: { code: string } } },
  sph: unknown,
  cyl: unknown
): boolean {
  return isBlockedSvPlanoCell(variant.product.family.code, variant, Number(sph), Number(cyl));
}
