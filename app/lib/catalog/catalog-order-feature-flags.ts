/**
 * Rollback flags for catalog order cutover.
 * Prefer env for instant kill-switch; optional AppSetting later.
 *
 * CATALOG_SELF_SERVE_ORDERS=0|false|off → block CUSTOMER/EMPLOYEE new catalog writes.
 * ADMIN place remains allowed (ops).
 * Existing catalog orders are never deleted.
 */

export function isCatalogSelfServeWriteEnabled(): boolean {
  const raw = (process.env.CATALOG_SELF_SERVE_ORDERS ?? "1").trim().toLowerCase();
  return !(raw === "0" || raw === "false" || raw === "off" || raw === "no");
}

export function assertCatalogSelfServeAllowed(actorRole: string): void {
  if (actorRole === "ADMIN") return;
  if (isCatalogSelfServeWriteEnabled()) return;
  const err = new Error(
    "Catalog self-serve ordering is temporarily disabled. Existing orders are unchanged."
  );
  Object.assign(err, { status: 503, code: "CATALOG_SELF_SERVE_DISABLED" });
  throw err;
}

/**
 * Legacy retail self-serve gate (after PHASE-C; tightened by D4, 2026-12-19).
 * Legacy ordering is retired for NEW orders: every role (ADMIN included) is
 * blocked unless LEGACY_SELF_SERVE_ORDERS=1 is set as an emergency rollback.
 * Legacy tables/rows and all READS stay untouched for reference.
 *
 * LEGACY_SELF_SERVE_ORDERS=1|true|on|yes → re-enable legacy writes
 * (rollback switch). Default: blocked.
 */

const LEGACY_SELF_SERVE_TRUTHY = new Set(["1", "true", "on", "yes"]);

export function isLegacySelfServeWriteEnabled(): boolean {
  const raw = (process.env.LEGACY_SELF_SERVE_ORDERS ?? "0").trim().toLowerCase();
  return LEGACY_SELF_SERVE_TRUTHY.has(raw);
}

export const LEGACY_SELF_SERVE_MESSAGES = {
  cart:
    "This item can't be added from this page anymore. Open the product from the Shop cards and pick a power.",
  order:
    "This item can't be ordered the old way anymore. Remove it from your cart, then add it again from Shop.",
} as const;

export function assertLegacySelfServeAllowed(
  actorRole: string,
  context: keyof typeof LEGACY_SELF_SERVE_MESSAGES = "order"
): void {
  // D4: legacy is retired for new orders for every role, ADMIN included.
  // actorRole stays in the signature for callers/audit; it no longer grants access.
  void actorRole;
  if (isLegacySelfServeWriteEnabled()) return;
  const err = new Error(LEGACY_SELF_SERVE_MESSAGES[context]);
  Object.assign(err, { status: 403, code: "LEGACY_SELF_SERVE_DISABLED" });
  throw err;
}
