/**
 * Pure storefront facet helpers (no Prisma / env) so they are unit-testable.
 */
import { isHardcoatGradeCoating } from "@/app/lib/lens-power-shape-filter";
import { POWER_SHAPE_ORDER, availablePowerShapes, type PowerShape } from "./power-shape";

export type CatalogFacets = {
  coatings: string[];
  powerShapes: PowerShape[];
};

/** Dedupe coatings case-insensitively (keep first casing), drop grade-only labels, sort. */
export function normalizeCoatingNames(names: Array<string | null | undefined>): string[] {
  const seen = new Map<string, string>();
  for (const raw of names) {
    const value = raw?.trim() ?? "";
    if (!value) continue;
    const key = value.toLowerCase();
    if (!seen.has(key)) seen.set(key, value);
  }
  return [...seen.values()]
    .filter((name) => !isHardcoatGradeCoating(name))
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

export function buildCatalogFacets(input: {
  coatingNames: Array<string | null | undefined>;
  powers: Array<{ sph: unknown; cyl?: unknown | null }>;
}): CatalogFacets {
  const shapes = availablePowerShapes(input.powers);
  return {
    coatings: normalizeCoatingNames(input.coatingNames),
    powerShapes: POWER_SHAPE_ORDER.filter((shape) => shapes.includes(shape)),
  };
}
