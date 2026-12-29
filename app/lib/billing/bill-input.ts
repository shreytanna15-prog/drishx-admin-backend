import { isValidGstin } from "@/app/lib/validation/gst-pan";
import { parseGstRate, parseHsn } from "@/app/lib/finance/gst-profile-rules";
import { stateFromCode } from "@/app/lib/finance/place-of-supply";
import { BillingError } from "./billing-error";
import { parseBillDate } from "./bill-dates";
import type { BillCompany, BillInput, BillLineInput, BillParty } from "./bill-types";

export const MAX_BILL_LINES = 100;

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown, label: string, max: number): string | null {
  if (value == null) return null;
  if (typeof value !== "string") throw new BillingError(`${label} must be text.`);
  const v = value.trim();
  if (v.length > max) throw new BillingError(`${label} must be ${max} characters or fewer.`);
  return v || null;
}

function num(value: unknown, label: string): number | null {
  if (value == null || value === "") return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new BillingError(`${label} must be a number.`);
  }
  return value;
}

function date(value: unknown, label: string): string {
  if (typeof value !== "string" || !parseBillDate(value)) {
    throw new BillingError(`${label} is not a valid date.`, 400, "INVALID_DATE");
  }
  return value;
}

function party(value: unknown, label: string, known: ReadonlySet<string>): Partial<BillParty> {
  const src = obj(value);
  const out: Partial<BillParty> = {};
  const fields: Array<[keyof BillParty, number]> = [
    ["name", 160],
    ["gstin", 20],
    ["address", 500],
    ["phone", 40],
    ["email", 160],
  ];
  for (const [key, max] of fields) {
    if (src[key] === undefined) continue;
    out[key] = str(src[key], `${label} ${key}`, max) ?? "";
  }
  if (out.gstin) {
    out.gstin = out.gstin.toUpperCase();
    if (!isValidGstin(out.gstin) && !known.has(out.gstin)) {
      throw new BillingError(`${label} GSTIN is not valid.`, 400, "INVALID_GSTIN");
    }
  }
  return out;
}

function parseLine(raw: unknown, index: number): BillLineInput {
  const line = obj(raw);
  const label = `Line ${index + 1}`;
  const kind = line.kind;
  if (kind !== "LENS" && kind !== "EXTRA") throw new BillingError(`${label} has an unknown item type.`);
  const itemId = str(line.itemId, `${label} item`, 64);
  if (!itemId) throw new BillingError(`${label} needs an item.`);
  const quantity = line.quantity;
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity <= 0 || quantity > 1_000_000) {
    throw new BillingError(`${label} quantity must be a positive whole number.`, 400, "INVALID_QUANTITY");
  }
  const hsn = str(line.hsnCode, `${label} HSN`, 8);
  return {
    kind,
    itemId,
    quantity,
    description:
      line.description == null ? null : (str(line.description, `${label} description`, 300) ?? ""),
    unitPrice: num(line.unitPrice, `${label} unit price`),
    discountAmount: num(line.discountAmount, `${label} discount`),
    discountPercent: num(line.discountPercent, `${label} discount percent`),
    gstProfileId: str(line.gstProfileId, `${label} GST profile`, 64),
    hsnCode: hsn ? parseHsn(hsn) : null,
    gstRatePercent: line.gstRatePercent == null ? null : parseGstRate(line.gstRatePercent),
    expectedListPrice: num(line.expectedListPrice, `${label} list price`),
  };
}

function parseLines(value: unknown): BillLineInput[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_BILL_LINES) {
    throw new BillingError(`A bill needs between 1 and ${MAX_BILL_LINES} items.`, 400, "INVALID_LINES");
  }
  const seen = new Set<string>();
  return value.map((raw, i) => {
    const line = parseLine(raw, i);
    const key = `${line.kind}:${line.itemId}`;
    if (seen.has(key)) throw new BillingError("The same item appears twice on this bill.", 400, "DUPLICATE_LINE");
    seen.add(key);
    return line;
  });
}

function placeCode(value: unknown): string | null {
  const code = str(value, "Place of supply", 2);
  if (code && !stateFromCode(code)) throw new BillingError("Choose a valid place of supply.");
  return code;
}

function stockMode(value: unknown): "LIVE" | "NON_LIVE" {
  if (value == null || value === "LIVE") return "LIVE";
  if (value === "NON_LIVE") return "NON_LIVE";
  throw new BillingError("Stock mode must be LIVE or NON_LIVE.");
}

export function parseBillQuoteInput(body: Record<string, unknown>) {
  const customerId = str(body.customerId, "Customer", 64);
  if (!customerId) throw new BillingError("Choose a customer.");
  const customerGstin = str(body.customerGstin, "Customer GSTIN", 20)?.toUpperCase() ?? null;
  return {
    customerId,
    invoiceId: str(body.invoiceId, "Invoice", 64),
    placeOfSupplyCode: placeCode(body.placeOfSupplyCode),
    customerGstin: customerGstin && isValidGstin(customerGstin) ? customerGstin : null,
    lines: parseLines(body.lines),
  };
}

/** `knownGstins` lets an unchanged GSTIN already stored on the company or customer pass through. */
export function parseBillInput(body: Record<string, unknown>, knownGstins: ReadonlySet<string> = new Set()): BillInput {
  const customerId = str(body.customerId, "Customer", 64);
  if (!customerId) throw new BillingError("Choose a customer.");
  const billDate = date(body.billDate, "Bill date");
  const dueDate = date(body.dueDate, "Due date");
  if (dueDate < billDate) {
    throw new BillingError("Due date cannot be before the bill date.", 400, "INVALID_DATE");
  }
  const companySrc = obj(body.company);
  const company: Partial<BillCompany> = party(companySrc, "Company", knownGstins);
  if (companySrc.tradeName !== undefined) {
    company.tradeName = str(companySrc.tradeName, "Company trade name", 160) ?? "";
  }
  return {
    customerId,
    requestId: str(body.requestId, "Request id", 80),
    invoiceNumber: str(body.invoiceNumber, "Invoice number", 40),
    billDate,
    dueDate,
    placeOfSupplyCode: placeCode(body.placeOfSupplyCode),
    company,
    customer: party(body.customer, "Customer", knownGstins),
    footerNotes: body.footerNotes === undefined ? undefined : (str(body.footerNotes, "Footer notes", 1000) ?? ""),
    bankDetails: body.bankDetails === undefined ? undefined : (str(body.bankDetails, "Bank details", 500) ?? ""),
    stockMode: stockMode(body.stockMode),
    notes: str(body.notes, "Notes", 1000),
    deliveryServiceId: str(body.deliveryServiceId, "Delivery service", 64),
    adjustmentReason: str(body.adjustmentReason, "Adjustment reason", 300),
    belowCostConfirmed: body.belowCostConfirmed === true,
    updatedAt: str(body.updatedAt, "Version", 40),
    lines: parseLines(body.lines),
  };
}
