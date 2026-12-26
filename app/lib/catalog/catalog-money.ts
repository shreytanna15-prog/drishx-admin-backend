/** Catalog form money: blank → 0; plain decimals with at most 2 fractional digits. */

const PLAIN_MONEY = /^\d+(\.\d{1,2})?$/;

export function parseCatalogMoney(
  raw: string,
  field: string
): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: 0 };
  if (!PLAIN_MONEY.test(trimmed)) {
    return {
      ok: false,
      error: `${field} must be a number with at most 2 decimal places.`,
    };
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, error: `${field} must be zero or positive.` };
  }
  return { ok: true, value: n };
}
