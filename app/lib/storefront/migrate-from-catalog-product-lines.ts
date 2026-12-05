/**
 * Reconstruct StorefrontCard rows from legacy CatalogProductLine (Stock Overview cards).
 *
 * Parity = same card names / family / sort / active on the new attribute architecture.
 * Narrow AND recipes for system wholesale names; CROSS + specials = name-only (no filters).
 *
 * Does not write CatalogProductLine / CoatingFilterLabel. Does not pin/exclude products.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import {
  KRYPTOK_WHOLESALE_ITEMS,
} from "@/app/lib/kryptok-wholesale-catalog";
import {
  PROGRESSIVE_WHOLESALE_ITEMS,
} from "@/app/lib/progressive-wholesale-catalog";
import {
  SINGLE_VISION_WHOLESALE_ITEMS,
} from "@/app/lib/single-vision-wholesale-catalog";
import {
  createStorefrontCard,
  updateStorefrontCard,
  type StorefrontFilterInput,
} from "@/app/lib/storefront/storefront-catalog";
import { normalizeFamilyCode } from "@/app/lib/storefront/storefront-catalog-core";

export type LegacyLensType = "single-vision" | "kryptok" | "progressive";

export type RecipeFilterCodes = {
  baseCode?: string;
  materialCode?: string;
  /** Match LensIndex.value (e.g. 1.67). */
  indexValue?: number;
};

export type CardRecipe =
  | { mode: "filter"; filters: RecipeFilterCodes }
  | { mode: "name-only" };

export type MigrateSourceLine = {
  name: string;
  lensType: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  source: "catalogProductLine" | "wholesaleFallback";
};

export type MigrateCardAction =
  | "wouldCreate"
  | "wouldUpdate"
  | "created"
  | "updated"
  | "skipped"
  | "blocked";

export type MigrateCardRowResult = {
  name: string;
  lensType: string;
  familyCode: string | null;
  familyId: string | null;
  recipeMode: CardRecipe["mode"];
  filterCodes: RecipeFilterCodes | null;
  resolvedFilters: StorefrontFilterInput | null;
  action: MigrateCardAction;
  existingCardId: string | null;
  matchedParentCount: number | null;
  reason?: string;
};

export type StorefrontCardMigrateReport = {
  mode: "dry-run" | "apply";
  updateExisting: boolean;
  source: "catalogProductLine" | "wholesaleFallback";
  lineCount: number;
  wouldCreate: number;
  wouldUpdate: number;
  created: number;
  updated: number;
  skipped: number;
  blocked: number;
  rows: MigrateCardRowResult[];
};

const LENS_TYPE_TO_FAMILY: Record<LegacyLensType, string> = {
  "single-vision": "SV",
  kryptok: "KT",
  progressive: "V2",
};

/** Narrow AND recipes keyed by normalized card name. */
const RECIPE_BY_NAME: Record<string, CardRecipe> = {
  // SV
  "H/C": { mode: "filter", filters: { baseCode: "HC", materialCode: "PLAIN" } },
  "PG H/C": { mode: "filter", filters: { baseCode: "HC", materialCode: "PG" } },
  BRC: { mode: "filter", filters: { baseCode: "BRC", materialCode: "PLAIN" } },
  "POLY BRC": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "POLY" },
  },
  "PG BRC": { mode: "filter", filters: { baseCode: "BRC", materialCode: "PG" } },
  "PG POLY BRC": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "PG_POLY" },
  },
  "BRC 1.67": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "PLAIN", indexValue: 1.67 },
  },
  // KT
  "HC KT": { mode: "filter", filters: { baseCode: "HC", materialCode: "PLAIN" } },
  "PG HC KT": {
    mode: "filter",
    filters: { baseCode: "HC", materialCode: "PG" },
  },
  "BRC KT": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "PLAIN" },
  },
  "PG BRC KT": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "PG" },
  },
  "POLY BRC KT": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "POLY" },
  },
  CROSS: { mode: "name-only" },
  // V2
  "HC V2": { mode: "filter", filters: { baseCode: "HC", materialCode: "PLAIN" } },
  "PG HC V2": {
    mode: "filter",
    filters: { baseCode: "HC", materialCode: "PG" },
  },
  "BRC V2": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "PLAIN" },
  },
  "POLY BRC V2": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "POLY" },
  },
  "PG BRC V2": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "PG" },
  },
  "PG POLY BRC V2": {
    mode: "filter",
    filters: { baseCode: "BRC", materialCode: "PG_POLY" },
  },
};

export function normalizeCardNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toUpperCase();
}

export function lookupCardRecipe(name: string): CardRecipe {
  const key = normalizeCardNameKey(name);
  return RECIPE_BY_NAME[key] ?? { mode: "name-only" };
}

export function familyCodeFromLensType(lensType: string): string | null {
  const key = lensType.trim().toLowerCase();
  if (key === "single-vision" || key === "kryptok" || key === "progressive") {
    return LENS_TYPE_TO_FAMILY[key];
  }
  return normalizeFamilyCode(lensType);
}

function emptyFilterInput(): StorefrontFilterInput {
  return {
    baseId: null,
    materialId: null,
    indexId: null,
    coatingId: null,
    colorId: null,
    diameterId: null,
    progressiveTypeId: null,
  };
}

type AttrCaches = {
  bases: Map<string, string>;
  materials: Map<string, string>;
  indexesByValue: Map<string, string>;
  families: Map<string, string>;
};

async function loadAttrCaches(): Promise<AttrCaches> {
  const [bases, materials, indexes, families] = await Promise.all([
    prisma.lensBase.findMany({ select: { id: true, code: true } }),
    prisma.lensMaterial.findMany({ select: { id: true, code: true } }),
    prisma.lensIndex.findMany({ select: { id: true, value: true } }),
    prisma.lensFamily.findMany({ select: { id: true, code: true } }),
  ]);

  const indexesByValue = new Map<string, string>();
  for (const row of indexes) {
    if (row.value == null) continue;
    const key = Number(row.value).toFixed(2);
    if (!indexesByValue.has(key)) indexesByValue.set(key, row.id);
  }

  return {
    bases: new Map(bases.map((b) => [b.code.toUpperCase(), b.id])),
    materials: new Map(materials.map((m) => [m.code.toUpperCase(), m.id])),
    indexesByValue,
    families: new Map(families.map((f) => [f.code.toUpperCase(), f.id])),
  };
}

function resolveFilterCodes(
  codes: RecipeFilterCodes,
  caches: AttrCaches
): { filters: StorefrontFilterInput } | { error: string } {
  const filters: StorefrontFilterInput = emptyFilterInput();

  if (codes.baseCode) {
    const id = caches.bases.get(codes.baseCode.toUpperCase());
    if (!id) return { error: `LensBase code not found: ${codes.baseCode}` };
    filters.baseId = id;
  }
  if (codes.materialCode) {
    const id = caches.materials.get(codes.materialCode.toUpperCase());
    if (!id) {
      return { error: `LensMaterial code not found: ${codes.materialCode}` };
    }
    filters.materialId = id;
  }
  if (codes.indexValue != null) {
    const key = Number(codes.indexValue).toFixed(2);
    const id = caches.indexesByValue.get(key);
    if (!id) {
      return { error: `LensIndex value not found: ${codes.indexValue}` };
    }
    filters.indexId = id;
  }

  return { filters };
}

async function countMatchingParents(
  familyId: string,
  filters: StorefrontFilterInput | null
): Promise<number> {
  const where: Prisma.LensProductWhereInput = {
    familyId,
    isActive: true,
  };
  if (filters?.baseId) where.baseId = filters.baseId;
  if (filters?.materialId) where.materialId = filters.materialId;
  if (filters?.indexId) where.indexId = filters.indexId;
  if (filters?.coatingId) where.coatingId = filters.coatingId;
  if (filters?.colorId) where.colorId = filters.colorId;
  if (filters?.diameterId) where.diameterId = filters.diameterId;
  if (filters?.progressiveTypeId) {
    where.progressiveTypeId = filters.progressiveTypeId;
  }
  return prisma.lensProduct.count({ where });
}

export async function loadMigrateSourceLines(): Promise<{
  source: "catalogProductLine" | "wholesaleFallback";
  lines: MigrateSourceLine[];
}> {
  const rows = await prisma.catalogProductLine.findMany({
    orderBy: [{ lensType: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });

  if (rows.length > 0) {
    return {
      source: "catalogProductLine",
      lines: rows.map((row) => ({
        name: row.name,
        lensType: row.lensType,
        description: row.description,
        sortOrder: row.sortOrder,
        isActive: row.isActive,
        source: "catalogProductLine" as const,
      })),
    };
  }

  const fallback: MigrateSourceLine[] = [];
  const batches: Array<{ type: LegacyLensType; names: readonly string[] }> = [
    { type: "single-vision", names: SINGLE_VISION_WHOLESALE_ITEMS },
    { type: "kryptok", names: KRYPTOK_WHOLESALE_ITEMS },
    { type: "progressive", names: PROGRESSIVE_WHOLESALE_ITEMS },
  ];
  for (const batch of batches) {
    batch.names.forEach((name, index) => {
      fallback.push({
        name,
        lensType: batch.type,
        description: null,
        sortOrder: index,
        isActive: true,
        source: "wholesaleFallback",
      });
    });
  }

  return { source: "wholesaleFallback", lines: fallback };
}

async function planOrApplyRows(options: {
  mode: "dry-run" | "apply";
  updateExisting: boolean;
  allowWrite?: boolean;
}): Promise<StorefrontCardMigrateReport> {
  if (options.mode === "apply") {
    if (!options.allowWrite) {
      throw new Error("Storefront card migrate apply refused: allowWrite is false.");
    }
    if (process.env.STOREFRONT_CARD_MIGRATE_ALLOW_WRITE !== "1") {
      throw new Error(
        "Storefront card migrate apply refused: set STOREFRONT_CARD_MIGRATE_ALLOW_WRITE=1."
      );
    }
    if (
      process.env.NODE_ENV === "production" &&
      process.env.ALLOW_PRODUCTION_STOREFRONT_CARD_MIGRATE !== "1"
    ) {
      throw new Error(
        "Storefront card migrate apply refused: production guard. Set ALLOW_PRODUCTION_STOREFRONT_CARD_MIGRATE=1 only after explicit approval."
      );
    }
  }

  const { source, lines } = await loadMigrateSourceLines();
  const caches = await loadAttrCaches();

  const rows: MigrateCardRowResult[] = [];
  let wouldCreate = 0;
  let wouldUpdate = 0;
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let blocked = 0;

  for (const line of lines) {
    const familyCode = familyCodeFromLensType(line.lensType);
    const recipe = lookupCardRecipe(line.name);
    const filterCodes =
      recipe.mode === "filter" ? recipe.filters : null;

    if (!familyCode) {
      blocked += 1;
      rows.push({
        name: line.name,
        lensType: line.lensType,
        familyCode: null,
        familyId: null,
        recipeMode: recipe.mode,
        filterCodes,
        resolvedFilters: null,
        action: "blocked",
        existingCardId: null,
        matchedParentCount: null,
        reason: `Unknown lensType / family: ${line.lensType}`,
      });
      continue;
    }

    const familyId = caches.families.get(familyCode);
    if (!familyId) {
      blocked += 1;
      rows.push({
        name: line.name,
        lensType: line.lensType,
        familyCode,
        familyId: null,
        recipeMode: recipe.mode,
        filterCodes,
        resolvedFilters: null,
        action: "blocked",
        existingCardId: null,
        matchedParentCount: null,
        reason: `LensFamily not found for code ${familyCode}`,
      });
      continue;
    }

    let resolvedFilters: StorefrontFilterInput | null = null;
    if (recipe.mode === "filter") {
      const resolved = resolveFilterCodes(recipe.filters, caches);
      if ("error" in resolved) {
        blocked += 1;
        rows.push({
          name: line.name,
          lensType: line.lensType,
          familyCode,
          familyId,
          recipeMode: recipe.mode,
          filterCodes,
          resolvedFilters: null,
          action: "blocked",
          existingCardId: null,
          matchedParentCount: null,
          reason: resolved.error,
        });
        continue;
      }
      resolvedFilters = resolved.filters;
    } else {
      resolvedFilters = emptyFilterInput();
    }

    const existing = await prisma.storefrontCard.findUnique({
      where: {
        familyId_name: { familyId, name: line.name.trim() },
      },
      select: { id: true },
    });

    // Name-only cards have no attribute membership until pins; report 0 matched.
    const matchedParentCount =
      recipe.mode === "filter"
        ? await countMatchingParents(familyId, resolvedFilters)
        : 0;

    if (existing && !options.updateExisting) {
      skipped += 1;
      rows.push({
        name: line.name,
        lensType: line.lensType,
        familyCode,
        familyId,
        recipeMode: recipe.mode,
        filterCodes,
        resolvedFilters,
        action: "skipped",
        existingCardId: existing.id,
        matchedParentCount,
        reason: "Card already exists (pass --update-existing to patch).",
      });
      continue;
    }

    if (options.mode === "dry-run") {
      if (existing) {
        wouldUpdate += 1;
        rows.push({
          name: line.name,
          lensType: line.lensType,
          familyCode,
          familyId,
          recipeMode: recipe.mode,
          filterCodes,
          resolvedFilters,
          action: "wouldUpdate",
          existingCardId: existing.id,
          matchedParentCount,
        });
      } else {
        wouldCreate += 1;
        rows.push({
          name: line.name,
          lensType: line.lensType,
          familyCode,
          familyId,
          recipeMode: recipe.mode,
          filterCodes,
          resolvedFilters,
          action: "wouldCreate",
          existingCardId: null,
          matchedParentCount,
        });
      }
      continue;
    }

    // apply
    if (existing) {
      await updateStorefrontCard(existing.id, {
        description: line.description,
        sortOrder: line.sortOrder,
        isActive: line.isActive,
        filters: resolvedFilters ?? emptyFilterInput(),
      });
      updated += 1;
      rows.push({
        name: line.name,
        lensType: line.lensType,
        familyCode,
        familyId,
        recipeMode: recipe.mode,
        filterCodes,
        resolvedFilters,
        action: "updated",
        existingCardId: existing.id,
        matchedParentCount,
      });
    } else {
      const createdCard = await createStorefrontCard({
        familyId,
        name: line.name.trim(),
        description: line.description,
        sortOrder: line.sortOrder,
        filters:
          recipe.mode === "filter" && resolvedFilters
            ? {
                baseId: resolvedFilters.baseId,
                materialId: resolvedFilters.materialId,
                indexId: resolvedFilters.indexId,
              }
            : undefined,
      });
      if (!line.isActive) {
        await updateStorefrontCard(createdCard.id, { isActive: false });
      }
      created += 1;
      rows.push({
        name: line.name,
        lensType: line.lensType,
        familyCode,
        familyId,
        recipeMode: recipe.mode,
        filterCodes,
        resolvedFilters,
        action: "created",
        existingCardId: createdCard.id,
        matchedParentCount,
      });
    }
  }

  return {
    mode: options.mode,
    updateExisting: options.updateExisting,
    source,
    lineCount: lines.length,
    wouldCreate,
    wouldUpdate,
    created,
    updated,
    skipped,
    blocked,
    rows,
  };
}

/** Read-only plan of Storefront cards to create/update. */
export async function runStorefrontCardMigrateDryRun(options?: {
  updateExisting?: boolean;
}): Promise<StorefrontCardMigrateReport> {
  return planOrApplyRows({
    mode: "dry-run",
    updateExisting: options?.updateExisting ?? false,
  });
}

/** Apply Storefront card migration. Env-gated — do not run on production casually. */
export async function applyStorefrontCardMigrate(options: {
  allowWrite: boolean;
  updateExisting?: boolean;
}): Promise<StorefrontCardMigrateReport> {
  return planOrApplyRows({
    mode: "apply",
    updateExisting: options.updateExisting ?? false,
    allowWrite: options.allowWrite,
  });
}
