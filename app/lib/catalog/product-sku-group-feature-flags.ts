/**
 * Product SKU grouping kill-switch (opt-out).
 *
 * Default: **on** — if a product has an active group, shop/admin sell picker uses it;
 * if not, UI stays the normal power list. No staging flip required.
 *
 * Set PRODUCT_SKU_GROUPING=0|false|off to force legacy picker everywhere
 * (emergency only). Admin can still CRUD groups while the kill-switch is off.
 */

const FALSY = new Set(["0", "false", "off", "no"]);

export function isProductSkuGroupingEnabled(): boolean {
  const raw = (process.env.PRODUCT_SKU_GROUPING ?? "1").trim().toLowerCase();
  if (raw === "") return true;
  return !FALSY.has(raw);
}
