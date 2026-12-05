/**
 * Migrate legacy Stock Overview CatalogProductLine cards → StorefrontCard.
 *
 * Default: dry-run only (no writes).
 * Apply requires BOTH --apply and STOREFRONT_CARD_MIGRATE_ALLOW_WRITE=1, and
 * still refuses NODE_ENV=production unless ALLOW_PRODUCTION_STOREFRONT_CARD_MIGRATE=1.
 *
 * Usage:
 *   npx tsx scripts/migrate-storefront-cards-from-legacy.ts
 *   npx tsx scripts/migrate-storefront-cards-from-legacy.ts --dry-run
 *   npx tsx scripts/migrate-storefront-cards-from-legacy.ts --dry-run --update-existing
 *   STOREFRONT_CARD_MIGRATE_ALLOW_WRITE=1 npx tsx scripts/migrate-storefront-cards-from-legacy.ts --apply
 *
 * Empty Level 3 product lists after migrate mean LensProduct parents do not yet
 * match the card filters — that is catalog readiness, not a script bug.
 *
 * Do NOT run --apply against production without explicit approval.
 */
import "dotenv/config";
import process from "node:process";
import {
  applyStorefrontCardMigrate,
  runStorefrontCardMigrateDryRun,
} from "../app/lib/storefront/migrate-from-catalog-product-lines";

const wantApply = process.argv.includes("--apply");
const updateExisting = process.argv.includes("--update-existing");
const dryRunFlag = process.argv.includes("--dry-run") || !wantApply;

async function main() {
  if (wantApply && !dryRunFlag) {
    console.error(
      "APPLY MODE requested. Refusing unless STOREFRONT_CARD_MIGRATE_ALLOW_WRITE=1."
    );
    const result = await applyStorefrontCardMigrate({
      allowWrite: true,
      updateExisting,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.error(
    "Dry-run only — no StorefrontCard writes. Empty matchedParentCount is OK if catalog parents are missing."
  );
  const report = await runStorefrontCardMigrateDryRun({ updateExisting });
  const summary = {
    mode: report.mode,
    updateExisting: report.updateExisting,
    source: report.source,
    lineCount: report.lineCount,
    wouldCreate: report.wouldCreate,
    wouldUpdate: report.wouldUpdate,
    skipped: report.skipped,
    blocked: report.blocked,
    blockedReasons: report.rows
      .filter((r) => r.action === "blocked")
      .map((r) => ({ name: r.name, reason: r.reason })),
    sample: report.rows.slice(0, 30).map((r) => ({
      name: r.name,
      familyCode: r.familyCode,
      recipeMode: r.recipeMode,
      action: r.action,
      matchedParentCount: r.matchedParentCount,
      filterCodes: r.filterCodes,
      reason: r.reason,
    })),
  };
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Process exit disconnects; avoid mutating DB here.
  });
