import { BillingError } from "@/app/lib/billing/billing-error";

function text(value: unknown, label: string, max: number, required = false): string | null {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) {
    if (required) throw new BillingError(`${label} is required.`);
    return null;
  }
  if (v.length > max) throw new BillingError(`${label} must be ${max} characters or fewer.`);
  return v;
}

function num(value: unknown, fallback?: number): number {
  if (value === undefined || value === null || value === "") return fallback ?? NaN;
  return typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
}

function price(value: unknown, label: string, fallback?: number) {
  const n = num(value, fallback);
  if (!Number.isFinite(n) || n < 0 || n > 9_999_999_999) {
    throw new BillingError(`${label} must be a valid amount.`);
  }
  return Math.round(n * 100) / 100;
}

export function wholeNumber(value: unknown, label: string, fallback?: number) {
  const n = num(value, fallback);
  if (!Number.isInteger(n) || n < 0 || n > 10_000_000) {
    throw new BillingError(`${label} must be a whole number of 0 or more.`);
  }
  return n;
}

export function parseExtraItemInput(body: Record<string, unknown>) {
  const sellingPrice = price(body.sellingPrice, "Selling price");
  if (sellingPrice <= 0) throw new BillingError("Selling price must be greater than zero.");
  return {
    name: text(body.name, "Name", 120, true)!,
    sku: text(body.sku, "SKU", 60),
    description: text(body.description, "Description", 500),
    purchasePrice: price(body.purchasePrice, "Purchase price", 0),
    sellingPrice,
    minStock: wholeNumber(body.minStock, "Minimum stock", 0),
    unit: text(body.unit, "Unit", 20) ?? "pcs",
    gstProfileId: text(body.gstProfileId, "GST profile", 64, true)!,
  };
}

export function parseStockAdjustment(body: Record<string, unknown>) {
  const delta = num(body.delta);
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10_000_000) {
    throw new BillingError("Adjustment must be a non-zero whole number.");
  }
  return { delta, reason: text(body.reason, "Reason", 300, true)! };
}

export function isLowStock(available: number, minStock: number) {
  return available <= 0 || available <= minStock;
}
