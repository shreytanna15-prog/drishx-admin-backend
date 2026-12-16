/**
 * Compare legacy wholesale lens facets (SV / KT / Progressive) to catalog
 * families, storefront cards, products, variants, and powers.
 *
 * Run: npx tsx scripts/compare-wholesale-legacy-to-catalog.ts
 * Out:  stdout JSON summary + docs/orders/WHOLESALE-LEGACY-MAP.md (when --write-md)
 *
 * Does not mutate data.
 */
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LensType } from "@prisma/client";
import { prisma } from "../app/lib/prisma";

const CUTOVER_FAMILY_CODES = ["SV", "KT", "V2"] as const;

type LegacyFacet = {
  lensType: LensType;
  category: string | null;
  brand: string;
  item: string | null;
  coating: string;
  lensCount: number;
  powerSampleCount: number;
};

type CatalogCardSummary = {
  familyCode: string;
  cardId: string;
  cardName: string;
  productCount: number;
  variantCount: number;
  powerCount: number;
};

function normalizeLabel(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function legacyTypeToFamilyCode(lensType: LensType): string | null {
  if (lensType === LensType.SINGLE_VISION) return "SV";
  if (lensType === LensType.KRYPTOK) return "KT";
  if (lensType === LensType.PROGRESSIVE) return "V2";
  return null;
}

async function loadLegacyFacets(lensType: LensType): Promise<LegacyFacet[]> {
  if (lensType === LensType.SINGLE_VISION) {
    const rows = await prisma.singleVisionLens.groupBy({
      by: ["category", "brand", "item", "coating"],
      where: { isDisabled: false },
      _count: { id: true },
    });
    return rows.map((row) => ({
      lensType,
      category: row.category,
      brand: row.brand,
      item: row.item,
      coating: row.coating,
      lensCount: row._count.id,
      powerSampleCount: row._count.id,
    }));
  }
  if (lensType === LensType.KRYPTOK) {
    const rows = await prisma.kryptokLens.groupBy({
      by: ["category", "brand", "item", "coating"],
      where: { isDisabled: false },
      _count: { id: true },
    });
    return rows.map((row) => ({
      lensType,
      category: row.category,
      brand: row.brand,
      item: row.item,
      coating: row.coating,
      lensCount: row._count.id,
      powerSampleCount: row._count.id,
    }));
  }
  const rows = await prisma.progressiveLens.groupBy({
    by: ["category", "brand", "item", "coating"],
    where: { isDisabled: false },
    _count: { id: true },
  });
  return rows.map((row) => ({
    lensType,
    category: row.category,
    brand: row.brand,
    item: row.item,
    coating: row.coating,
    lensCount: row._count.id,
    powerSampleCount: row._count.id,
  }));
}

async function loadCatalogCards(): Promise<CatalogCardSummary[]> {
  const cards = await prisma.storefrontCard.findMany({
    where: {
      isActive: true,
      family: { code: { in: [...CUTOVER_FAMILY_CODES] } },
    },
    select: {
      id: true,
      name: true,
      family: { select: { code: true } },
      baseId: true,
      materialId: true,
      indexId: true,
      coatingId: true,
      colorId: true,
      diameterId: true,
      progressiveTypeId: true,
      overrides: {
        select: { lensProductId: true, kind: true },
      },
    },
    orderBy: [{ family: { code: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
  });

  const summaries: CatalogCardSummary[] = [];
  for (const card of cards) {
    const filter: Record<string, unknown> = {
      isActive: true,
      family: { code: card.family.code },
    };
    if (card.baseId) filter.baseId = card.baseId;
    if (card.materialId) filter.materialId = card.materialId;
    if (card.indexId) filter.indexId = card.indexId;
    if (card.coatingId) filter.coatingId = card.coatingId;
    if (card.colorId) filter.colorId = card.colorId;
    if (card.diameterId) filter.diameterId = card.diameterId;
    if (card.progressiveTypeId) filter.progressiveTypeId = card.progressiveTypeId;

    const products = await prisma.lensProduct.findMany({
      where: filter,
      select: {
        id: true,
        variants: {
          where: { isActive: true },
          select: {
            id: true,
            _count: { select: { powers: true } },
          },
        },
      },
    });

    const excluded = new Set(
      card.overrides.filter((o) => o.kind === "EXCLUDE").map((o) => o.lensProductId)
    );
    const pinned = card.overrides
      .filter((o) => o.kind === "PIN")
      .map((o) => o.lensProductId);
    const matched = [
      ...products.filter((p) => !excluded.has(p.id)),
      // pinned ids may already be in matched; dedupe below
    ];
    const byId = new Map(matched.map((p) => [p.id, p]));
    if (pinned.length > 0) {
      const pinnedRows = await prisma.lensProduct.findMany({
        where: { id: { in: pinned }, isActive: true },
        select: {
          id: true,
          variants: {
            where: { isActive: true },
            select: { id: true, _count: { select: { powers: true } } },
          },
        },
      });
      for (const row of pinnedRows) byId.set(row.id, row);
    }
    const finalMatched = [...byId.values()];

    const variantCount = finalMatched.reduce((n, p) => n + p.variants.length, 0);
    const powerCount = finalMatched.reduce(
      (n, p) => n + p.variants.reduce((m, v) => m + v._count.powers, 0),
      0
    );

    summaries.push({
      familyCode: card.family.code,
      cardId: card.id,
      cardName: card.name,
      productCount: finalMatched.length,
      variantCount,
      powerCount,
    });
  }
  return summaries;
}

function renderMarkdown(report: {
  generatedAt: string;
  legacyFacetCount: number;
  catalogCardCount: number;
  catalogProductCount: number;
  catalogVariantCount: number;
  catalogPowerCount: number;
  unmatchedLegacy: Array<{
    familyCode: string;
    brand: string;
    category: string | null;
    item: string | null;
    coating: string;
    lensCount: number;
  }>;
  emptyCards: CatalogCardSummary[];
  matchedByBrandHint: number;
}): string {
  const lines: string[] = [
    "# WHOLESALE — Legacy → Catalog map",
    "",
    `**Generated:** ${report.generatedAt}`,
    "**Script:** `npx tsx scripts/compare-wholesale-legacy-to-catalog.ts --write-md`",
    "",
    "## Summary",
    "",
    `| Metric | Count |`,
    `| --- | ---: |`,
    `| Legacy wholesale facets (SV/KT/Progressive, enabled) | ${report.legacyFacetCount} |`,
    `| Storefront cards (SV/KT/V2) | ${report.catalogCardCount} |`,
    `| Catalog products (cutover families) | ${report.catalogProductCount} |`,
    `| Active variants | ${report.catalogVariantCount} |`,
    `| Power leaves | ${report.catalogPowerCount} |`,
    `| Legacy facets with brand-name hint match to a card | ${report.matchedByBrandHint} |`,
    `| Legacy facets with no brand-name card hint | ${report.unmatchedLegacy.length} |`,
    `| Cards with zero matched products | ${report.emptyCards.length} |`,
    "",
    "## Mapping notes",
    "",
    "- Cutover wholesale buy path is **catalog-native** (`lensProductPowerId` / power matrix).",
    "- Legacy `lensId` remains only for historical cart lines and non-cutover fallbacks.",
    "- Brand/card name match is a **hint**, not a hard FK — open mismatches need catalog ops review.",
    "",
    "## Open mismatches — legacy facets without card name hint",
    "",
  ];

  if (report.unmatchedLegacy.length === 0) {
    lines.push("_None — every legacy facet brand normalized to at least one storefront card name._", "");
  } else {
    lines.push(
      "| Family | Brand | Category | Item | Coating | Lens rows |",
      "| --- | --- | --- | --- | --- | ---: |"
    );
    for (const row of report.unmatchedLegacy.slice(0, 200)) {
      lines.push(
        `| ${row.familyCode} | ${row.brand} | ${row.category ?? ""} | ${row.item ?? ""} | ${row.coating} | ${row.lensCount} |`
      );
    }
    if (report.unmatchedLegacy.length > 200) {
      lines.push("", `_…and ${report.unmatchedLegacy.length - 200} more (see script JSON stdout)._`);
    }
    lines.push("");
  }

  lines.push("## Cards with zero products", "");
  if (report.emptyCards.length === 0) {
    lines.push("_None._", "");
  } else {
    lines.push("| Family | Card | Products | Variants | Powers |", "| --- | --- | ---: | ---: | ---: |");
    for (const card of report.emptyCards) {
      lines.push(
        `| ${card.familyCode} | ${card.cardName} | ${card.productCount} | ${card.variantCount} | ${card.powerCount} |`
      );
    }
    lines.push("");
  }

  lines.push(
    "## How to re-run",
    "",
    "```bash",
    "npx tsx scripts/compare-wholesale-legacy-to-catalog.ts --write-md",
    "```",
    ""
  );
  return lines.join("\n");
}

async function main() {
  const writeMd = process.argv.includes("--write-md");

  const [sv, kt, prog, cards, productAgg, variantAgg, powerAgg] = await Promise.all([
    loadLegacyFacets(LensType.SINGLE_VISION),
    loadLegacyFacets(LensType.KRYPTOK),
    loadLegacyFacets(LensType.PROGRESSIVE),
    loadCatalogCards(),
    prisma.lensProduct.count({
      where: { isActive: true, family: { code: { in: [...CUTOVER_FAMILY_CODES] } } },
    }),
    prisma.lensProductVariant.count({
      where: {
        isActive: true,
        product: { isActive: true, family: { code: { in: [...CUTOVER_FAMILY_CODES] } } },
      },
    }),
    prisma.lensProductPower.count({
      where: {
        lensProductVariant: {
          isActive: true,
          product: { isActive: true, family: { code: { in: [...CUTOVER_FAMILY_CODES] } } },
        },
      },
    }),
  ]);

  const legacyFacets = [...sv, ...kt, ...prog];
  const cardNamesByFamily = new Map<string, Set<string>>();
  for (const card of cards) {
    const set = cardNamesByFamily.get(card.familyCode) ?? new Set<string>();
    set.add(normalizeLabel(card.cardName));
    cardNamesByFamily.set(card.familyCode, set);
  }

  const unmatchedLegacy: Array<{
    familyCode: string;
    brand: string;
    category: string | null;
    item: string | null;
    coating: string;
    lensCount: number;
  }> = [];
  let matchedByBrandHint = 0;

  for (const facet of legacyFacets) {
    const familyCode = legacyTypeToFamilyCode(facet.lensType);
    if (!familyCode) continue;
    const names = cardNamesByFamily.get(familyCode) ?? new Set();
    const brandNorm = normalizeLabel(facet.brand);
    const hit =
      names.has(brandNorm) ||
      [...names].some(
        (n) => n.includes(brandNorm) || brandNorm.includes(n)
      );
    if (hit) {
      matchedByBrandHint += 1;
    } else {
      unmatchedLegacy.push({
        familyCode,
        brand: facet.brand,
        category: facet.category,
        item: facet.item,
        coating: facet.coating,
        lensCount: facet.lensCount,
      });
    }
  }

  const emptyCards = cards.filter((c) => c.productCount === 0);
  const generatedAt = new Date().toISOString();

  const report = {
    generatedAt,
    legacyFacetCount: legacyFacets.length,
    catalogCardCount: cards.length,
    catalogProductCount: productAgg,
    catalogVariantCount: variantAgg,
    catalogPowerCount: powerAgg,
    matchedByBrandHint,
    unmatchedLegacyCount: unmatchedLegacy.length,
    emptyCardCount: emptyCards.length,
    unmatchedLegacy: unmatchedLegacy.slice(0, 500),
    emptyCards,
    sampleCards: cards.slice(0, 40),
  };

  console.log(JSON.stringify(report, null, 2));

  if (writeMd) {
    const md = renderMarkdown({
      generatedAt,
      legacyFacetCount: legacyFacets.length,
      catalogCardCount: cards.length,
      catalogProductCount: productAgg,
      catalogVariantCount: variantAgg,
      catalogPowerCount: powerAgg,
      unmatchedLegacy,
      emptyCards,
      matchedByBrandHint,
    });
    const outDir = path.join(process.cwd(), "docs", "orders");
    mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, "WHOLESALE-LEGACY-MAP.md");
    writeFileSync(outPath, md, "utf8");
    console.error(`Wrote ${outPath}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => undefined);
  });
