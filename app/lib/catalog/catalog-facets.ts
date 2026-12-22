/**
 * Storefront catalog facets on the new architecture.
 * Replaces the legacy /api/lenses/coatings payload:
 *   { coatings: string[], powerShapes: ["sph" | "cyl" | "compound"] }
 */
import { prisma } from "@/app/lib/prisma";
import { normalizeFamilyCode } from "@/app/lib/storefront/storefront-catalog-core";
import {
  buildCatalogFacets,
  type CatalogFacets,
} from "./catalog-facets-core";

export { buildCatalogFacets, normalizeCoatingNames } from "./catalog-facets-core";
export type { CatalogFacets } from "./catalog-facets-core";

/**
 * Facets for a family (SV/KT/V2 or alias). `includeInactive` is used by the
 * staff screens, matching the legacy endpoint which counted every legacy row.
 */
export async function listCatalogFacets(opts: {
  family?: string | null;
  includeInactive?: boolean;
} = {}): Promise<CatalogFacets> {
  const raw = opts.family?.trim();
  const familyCode = raw ? normalizeFamilyCode(raw) : null;
  if (raw && !familyCode) {
    throw new Error("Invalid family.");
  }

  const products = await prisma.lensProduct.findMany({
    where: {
      ...(familyCode ? { family: { code: familyCode } } : {}),
      ...(opts.includeInactive ? {} : { isActive: true }),
    },
    select: {
      coating: { select: { name: true } },
      variants: {
        where: opts.includeInactive ? {} : { isActive: true },
        select: { powers: { select: { sph: true, cyl: true } } },
      },
    },
  });

  return buildCatalogFacets({
    coatingNames: products.map((p) => p.coating?.name ?? null),
    powers: products.flatMap((p) => p.variants.flatMap((v) => v.powers)),
  });
}
