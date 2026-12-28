import { ProductSkuGroupError } from "./product-sku-group-errors";

type Child = { id: string; addition: number | null; eye: string | null };

/** Choose the ADD × eye child of a range card. */
export function pickRangeChild<T extends Child>(
  children: T[],
  opts: {
    representativeId: string;
    addition: number | null;
    /** Select the child that has no ADD value. */
    noAddition?: boolean;
    eye: string | null;
    strict: boolean;
  }
): T {
  let siblings = children;
  if (opts.noAddition) {
    if (opts.addition != null) {
      throw new ProductSkuGroupError(
        "Send either addition or noAddition, not both.",
        400,
        "VALIDATION"
      );
    }
    siblings = siblings.filter((c) => c.addition == null);
  } else if (opts.addition != null) {
    const wanted = opts.addition;
    siblings = siblings.filter(
      (c) => c.addition != null && Math.abs(c.addition - wanted) < 0.001
    );
  }
  if (opts.eye) {
    const wanted = opts.eye.toUpperCase();
    siblings = siblings.filter((c) => (c.eye ?? "").toUpperCase() === wanted);
  }
  if (siblings.length === 0) {
    throw new ProductSkuGroupError(
      "No matching ADD/eye child SKU for this range.",
      409,
      "ILLEGAL_SELECTION"
    );
  }
  if (siblings.length === 1) return siblings[0]!;

  if (opts.strict) {
    if (opts.addition == null && new Set(siblings.map((c) => c.addition)).size > 1) {
      throw new ProductSkuGroupError(
        "Select an ADD value for this power.",
        400,
        "ADDITION_REQUIRED"
      );
    }
    if (!opts.eye && new Set(siblings.map((c) => c.eye)).size > 1) {
      throw new ProductSkuGroupError(
        "Select an eye for this power.",
        400,
        "EYE_REQUIRED"
      );
    }
  }

  if (opts.addition == null && !opts.noAddition && !opts.eye) {
    return siblings.find((c) => c.id === opts.representativeId) ?? siblings[0]!;
  }
  return siblings[0]!;
}
