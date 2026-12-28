/**
 * Local staging cart for sheet-scoped stock freeze (not yet frozen on server).
 */

export const FREEZE_CART_STORAGE_KEY = "drishx:stock-freeze-cart:v2";
export const LEGACY_FREEZE_CART_STORAGE_KEY = "drishx:stock-freeze-cart:v1";
export const FREEZE_CART_EVENT = "drishx:freeze-cart-changed";

export type FreezeCartSheet = {
  productId: string;
  variantId: string;
  groupKey: string;
  rangeLabel: string;
  axis: number | null;
  productName: string;
};

type FreezeCartRef = Pick<FreezeCartSheet, "productId" | "groupKey">;

export function freezeCartSheetKey(item: FreezeCartRef) {
  return `${item.productId}:${item.groupKey}`;
}

function parseSheets(raw: string | null): FreezeCartSheet[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is FreezeCartSheet =>
        !!row &&
        typeof row === "object" &&
        typeof (row as FreezeCartSheet).productId === "string" &&
        typeof (row as FreezeCartSheet).variantId === "string" &&
        typeof (row as FreezeCartSheet).groupKey === "string"
    );
  } catch {
    return [];
  }
}

function dedupe(items: FreezeCartSheet[]): FreezeCartSheet[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = freezeCartSheetKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function readFreezeCart(): FreezeCartSheet[] {
  if (typeof window === "undefined") return [];
  try {
    const current = parseSheets(localStorage.getItem(FREEZE_CART_STORAGE_KEY));
    const legacy = localStorage.getItem(LEGACY_FREEZE_CART_STORAGE_KEY);
    if (legacy == null) return current;
    const merged = dedupe([...current, ...parseSheets(legacy)]);
    localStorage.setItem(FREEZE_CART_STORAGE_KEY, JSON.stringify(merged));
    localStorage.removeItem(LEGACY_FREEZE_CART_STORAGE_KEY);
    return merged;
  } catch {
    return [];
  }
}

export function writeFreezeCart(items: FreezeCartSheet[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(FREEZE_CART_STORAGE_KEY, JSON.stringify(dedupe(items)));
    localStorage.removeItem(LEGACY_FREEZE_CART_STORAGE_KEY);
    window.dispatchEvent(new Event(FREEZE_CART_EVENT));
  } catch {
    // quota / private mode
  }
}

export function isInFreezeCart(productId: string, groupKey: string): boolean {
  return readFreezeCart().some(
    (s) => s.productId === productId && s.groupKey === groupKey
  );
}

export function addToFreezeCart(item: FreezeCartSheet): FreezeCartSheet[] {
  const current = readFreezeCart();
  const key = freezeCartSheetKey(item);
  if (current.some((s) => freezeCartSheetKey(s) === key)) return current;
  const next = [...current, item];
  writeFreezeCart(next);
  return next;
}

export function removeFromFreezeCart(
  productId: string,
  groupKey: string
): FreezeCartSheet[] {
  const next = readFreezeCart().filter(
    (s) => !(s.productId === productId && s.groupKey === groupKey)
  );
  writeFreezeCart(next);
  return next;
}

export function clearFreezeCartSheets(sheets: FreezeCartRef[]): FreezeCartSheet[] {
  const drop = new Set(sheets.map(freezeCartSheetKey));
  const next = readFreezeCart().filter((s) => !drop.has(freezeCartSheetKey(s)));
  writeFreezeCart(next);
  return next;
}
