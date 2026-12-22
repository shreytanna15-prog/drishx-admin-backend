/**
 * Storefront catalog audit — read-only.
 *
 * Compares the two "sources of truth" the client is confused about:
 *   A) Product catalog (LensProduct rows per family) — what actually exists.
 *   B) Storefront cards — what the shop actually shows per card, using the
 *      exact same resolver as the live storefront
 *      (app/lib/storefront/storefront-catalog.ts).
 *
 * For every card it reports: filters, matched products, pinned products,
 * excluded products, and flags cards whose membership is "automatic"
 * (empty filters = every product in the family flows in by itself).
 *
 * Usage: npx tsx --env-file=.env scripts/storefront-catalog-audit.ts
 */
import { prisma } from "../app/lib/prisma";
import { resolveStorefrontMembership } from "../app/lib/storefront/storefront-catalog";

async function main() {
  const families = await prisma.lensFamily.findMany({
    orderBy: { sortOrder: "asc" },
    select: { id: true, code: true, name: true, isActive: true },
  });

  console.log("============================================================");
  console.log("A) PRODUCT CATALOG (LensProduct) — what exists in the DB");
  console.log("============================================================");

  const catalogByFamily = new Map<
    string,
    { total: number; active: number; inactive: number }
  >();

  for (const f of families) {
    const [total, active] = await Promise.all([
      prisma.lensProduct.count({ where: { familyId: f.id } }),
      prisma.lensProduct.count({ where: { familyId: f.id, isActive: true } }),
    ]);
    catalogByFamily.set(f.id, { total, active, inactive: total - active });
    console.log(
      `${f.code.padEnd(6)} ${f.name.padEnd(24)} total=${total}  active=${active}  inactive=${total - active}${f.isActive ? "" : "  [FAMILY INACTIVE]"}`
    );
  }

  const allProducts = await prisma.lensProduct.count();
  const allActive = await prisma.lensProduct.count({ where: { isActive: true } });
  console.log(`\nALL FAMILIES: total=${allProducts} active=${allActive} inactive=${allProducts - allActive}`);

  console.log("\n============================================================");
  console.log("B) STOREFRONT CARDS — what the shop actually shows");
  console.log("============================================================");

  const cards = await prisma.storefrontCard.findMany({
    include: {
      family: { select: { code: true, name: true } },
      base: { select: { name: true } },
      material: { select: { name: true } },
      index: { select: { value: true } },
      coating: { select: { name: true } },
      color: { select: { name: true } },
      diameter: { select: { name: true } },
      progressiveType: { select: { name: true } },
    },
    orderBy: [{ familyId: "asc" }, { sortOrder: "asc" }],
  });

  let grandVisible = 0;

  for (const card of cards) {
    const filterParts = [
      card.baseId ? `base=${card.base?.name}` : null,
      card.materialId ? `material=${card.material?.name}` : null,
      card.indexId ? `index=${card.index?.value}` : null,
      card.coatingId ? `coating=${card.coating?.name}` : null,
      card.colorId ? `color=${card.color?.name}` : null,
      card.diameterId ? `diameter=${card.diameter?.name}` : null,
      card.progressiveTypeId ? `progType=${card.progressiveType?.name}` : null,
    ].filter(Boolean) as string[];

    const hasFilters = filterParts.length > 0;

    let matched: string[] = [];
    let pinned: string[] = [];
    let excluded: string[] = [];
    let error: string | null = null;

    try {
      const res = await resolveStorefrontMembership(card.id, {
        includeExcluded: true,
        includeInactiveProducts: true,
      });
      matched = res.items.filter((i) => i.source === "matched").map((i) => i.baseCode);
      pinned = res.items.filter((i) => i.source === "pinned").map((i) => i.baseCode);
      excluded = (res.excluded ?? []).map((i) => i.baseCode);
    } catch (e) {
      error = e instanceof Error ? e.message.split("\n")[0]! : String(e);
    }

    const visible = matched.length + pinned.length;
    if (card.isActive) grandVisible += visible;

    console.log(`\n--- ${card.family.code} / "${card.name}" ${card.isActive ? "" : "[INACTIVE — hidden from shop]"}`);
    console.log(`    filters: ${hasFilters ? filterParts.join(", ") : "NONE  ← 'All products in family' (automatic!)"}`);
    if (error) {
      console.log(`    ERROR resolving: ${error}`);
      continue;
    }
    console.log(`    visible=${visible}  (matched by filter=${matched.length}, manually pinned=${pinned.length})  excluded=${excluded.length}`);
    if (pinned.length) console.log(`    pinned:    ${pinned.join(", ")}`);
    if (excluded.length) console.log(`    excluded:  ${excluded.join(", ")}`);
    if (!hasFilters && visible > 0) {
      console.log(`    ⚠ AUTOMATIC CARD: no filters, so EVERY ${card.family.code} product in the catalog appears here without anyone adding it.`);
    }
  }

  console.log("\n============================================================");
  console.log("C) DIFF / WHY 70?");
  console.log("============================================================");
  console.log(`Total visible product slots across ACTIVE cards (with double-counting across cards): ${grandVisible}`);

  // Cards whose visible set equals "whole family, no filters" — the usual
  // source of "I never added these products" complaints.
  for (const card of cards) {
    if (!card.isActive) continue;
    const hasFilters = [
      card.baseId, card.materialId, card.indexId, card.coatingId,
      card.colorId, card.diameterId, card.progressiveTypeId,
    ].some(Boolean);
    if (hasFilters) continue;
    const cat = catalogByFamily.get(card.familyId);
    if (cat && cat.active >= 20) {
      console.log(`⚠ Card "${card.name}" (${card.family.code}) has NO filters and the family has ${cat.active} active products → all ${cat.active} show automatically.`);
    }
  }

  // Products on cards that are not active (shop hides them but admin sees them).
  const inactiveOnCards = await prisma.storefrontCardProductOverride.findMany({
    where: { kind: "PIN", lensProduct: { isActive: false } },
    include: {
      storefrontCard: { select: { name: true } },
      lensProduct: { select: { baseCode: true } },
    },
  });
  if (inactiveOnCards.length) {
    console.log(`\n⚠ Pinned but INACTIVE products (admin list shows them, shop does not):`);
    for (const o of inactiveOnCards) {
      console.log(`   ${o.lensProduct.baseCode} on card "${o.storefrontCard.name}"`);
    }
  }

  console.log("\nDone (read-only, nothing was changed).");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
