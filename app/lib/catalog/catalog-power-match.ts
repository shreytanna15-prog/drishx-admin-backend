import type { AdminCatalogPowerHit } from "@/app/lib/admin-orders";

export type QuickPowerFilters = {
  q?: string;
  familyCode?: string;
  productKey?: string;
  sph?: string;
  cyl?: string;
};

function parseSignedNumber(token: string): number | null {
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(token)) return null;
  const n = Number(token);
  return Number.isFinite(n) ? n : null;
}

function powerPairMatch(item: AdminCatalogPowerHit, sph: number, cyl: number): boolean {
  return Math.abs(item.sph - sph) < 0.001 && Math.abs(item.cyl - cyl) < 0.001;
}

function matchesEyeToken(item: AdminCatalogPowerHit, upper: string): boolean {
  if (!item.eye) return false;
  if (upper === "R" || upper === "RE" || upper === "RIGHT") return item.eye === "RIGHT";
  if (upper === "L" || upper === "LE" || upper === "LEFT") return item.eye === "LEFT";
  return false;
}

function matchesToken(item: AdminCatalogPowerHit, rawToken: string): boolean {
  const token = rawToken.trim();
  if (!token) return true;

  const pair = token.match(/^([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/);
  if (pair) {
    const s = Number(pair[1]);
    const c = Number(pair[2]);
    if (Number.isFinite(s) && Number.isFinite(c)) {
      return powerPairMatch(item, s, c);
    }
  }

  const upper = token.toUpperCase();
  if (matchesEyeToken(item, upper)) return true;

  const lower = token.toLowerCase();
  const num = parseSignedNumber(token);
  if (num !== null) {
    if (
      Math.abs(item.sph - num) < 0.001 ||
      Math.abs(item.cyl - num) < 0.001 ||
      (item.addition != null && Math.abs(item.addition - num) < 0.001) ||
      (item.axis != null && Number.isInteger(num) && item.axis === num)
    ) {
      return true;
    }
  }

  const fields = [
    item.skuCode,
    item.name,
    item.variantName,
    item.family,
    item.familyCode,
    item.base,
    item.coating,
    item.gstProfileName,
  ];
  for (const field of fields) {
    if (field && field.toLowerCase().includes(lower)) return true;
  }
  const sphStr = item.sph >= 0 ? `+${item.sph.toFixed(2)}` : item.sph.toFixed(2);
  const cylStr = item.cyl >= 0 ? `+${item.cyl.toFixed(2)}` : item.cyl.toFixed(2);
  return sphStr.includes(lower) || cylStr.includes(lower);
}

export function quickProductKey(item: AdminCatalogPowerHit): string {
  return `${item.familyCode ?? item.family}::${item.name || item.base}`;
}

/**
 * Pure client/shared multi-token filter for the billing quick lens picker.
 * Supports space-separated tokens like "sv 1.56 -2.00 -0.50" or "-2/-0.5".
 */
export function filterQuickPowers<T extends AdminCatalogPowerHit>(
  items: readonly T[],
  filters: QuickPowerFilters
): T[] {
  const familyCode = filters.familyCode?.trim();
  const productKey = filters.productKey?.trim();
  const sphFilter = filters.sph?.trim() ? parseSignedNumber(filters.sph.trim()) : null;
  const cylFilter = filters.cyl?.trim() ? parseSignedNumber(filters.cyl.trim()) : null;

  const qRaw = filters.q?.trim() ?? "";
  // Normalize spaced "SPH / CYL" (e.g. "-2.00 / -0.50") into "-2.00/-0.50" pair token
  const normalizedQ = qRaw.replace(
    /([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)/g,
    "$1/$2"
  );
  const tokens = normalizedQ ? normalizedQ.split(/\s+/).filter(Boolean) : [];

  return items.filter((item) => {
    if (familyCode && (item.familyCode ?? item.family) !== familyCode) return false;
    if (productKey && quickProductKey(item) !== productKey) return false;
    if (sphFilter !== null && Math.abs(item.sph - sphFilter) >= 0.001) return false;
    if (cylFilter !== null && Math.abs(item.cyl - cylFilter) >= 0.001) return false;
    for (const token of tokens) {
      if (!matchesToken(item, token)) return false;
    }
    return true;
  });
}
