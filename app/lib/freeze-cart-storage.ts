/**
 * Local staging cart for sheet-scoped stock freeze (not yet frozen on server).
 */

export const FREEZE_CART_STORAGE_KEY = "drishx:stock-freeze-cart:v1";
export const FREEZE_CART_EVENT = "drishx:freeze-cart-changed";

export type FreezeCartSheet = {
  productId: string;
  variantId: string;
  groupKey: string;
  rangeLabel: string;
  axis: number | null;
  productName: string;
};

function sheetKey(item: Pick<FreezeCartSheet, "productId" | "variantId">) {
  return `${item.productId}:${item.variantId}`;
}

export function readFreezeCart(): FreezeCartSheet[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(FREEZE_CART_STORAGE_KEY);
    if (!raw) return [];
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

export function writeFreezeCart(items: FreezeCartSheet[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(FREEZE_CART_STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event(FREEZE_CART_EVENT));
  } catch {
    // quota / private mode
  }
}

export function isInFreezeCart(
  productId: string,
  variantId: string
): boolean {
  return readFreezeCart().some(
    (s) => s.productId === productId && s.variantId === variantId
  );
}

export function addToFreezeCart(item: FreezeCartSheet): FreezeCartSheet[] {
  const current = readFreezeCart();
  const key = sheetKey(item);
  if (current.some((s) => sheetKey(s) === key)) return current;
  const next = [...current, item];
  writeFreezeCart(next);
  return next;
}

export function removeFromFreezeCart(
  productId: string,
  variantId: string
): FreezeCartSheet[] {
  const next = readFreezeCart().filter(
    (s) => !(s.productId === productId && s.variantId === variantId)
  );
  writeFreezeCart(next);
  return next;
}

export function clearFreezeCartSheets(
  sheets: Array<Pick<FreezeCartSheet, "productId" | "variantId">>
): FreezeCartSheet[] {
  const drop = new Set(sheets.map(sheetKey));
  const next = readFreezeCart().filter((s) => !drop.has(sheetKey(s)));
  writeFreezeCart(next);
  return next;
}
