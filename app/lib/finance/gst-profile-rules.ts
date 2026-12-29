import { BillingError } from "@/app/lib/billing/billing-error";

const HSN_REGEX = /^(?:\d{4}|\d{6}|\d{8})$/;

export function isValidHsn(value: string): boolean {
  return HSN_REGEX.test(value);
}

export function parseHsn(value: unknown): string {
  const hsn = typeof value === "string" ? value.trim() : "";
  if (!isValidHsn(hsn)) {
    throw new BillingError("HSN must be 4, 6, or 8 digits.", 400, "INVALID_HSN");
  }
  return hsn;
}

export function parseGstRate(value: unknown): number {
  const rate = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new BillingError("GST rate must be between 0 and 100.", 400, "INVALID_GST_RATE");
  }
  return Math.round(rate * 100) / 100;
}

export function parseGstProfileInput(body: Record<string, unknown>) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80) {
    throw new BillingError("Profile name is required and must be 80 characters or fewer.");
  }
  return {
    name,
    hsnCode: parseHsn(body.hsnCode),
    gstRatePercent: parseGstRate(body.gstRatePercent),
    isDefault: body.isDefault === true,
  };
}

export type GstProfileRef = {
  id: string;
  name: string;
  hsnCode: string;
  gstRatePercent: number;
};

export type ResolvedTax = {
  hsnCode: string;
  gstRatePercent: number;
  fromDefault: boolean;
  gstProfileId: string | null;
  gstProfileName: string | null;
};

/** Product override, then legacy mapping, then the default profile. */
export function chooseProductTax(input: {
  override?: GstProfileRef | null;
  legacy?: { hsnCode: string | null; gstRatePercent: number | null } | null;
  fallback: GstProfileRef | null;
  settings: { hsnCode: string; gstRatePercent: number };
}): ResolvedTax {
  const fromProfile = (p: GstProfileRef): ResolvedTax => ({
    hsnCode: p.hsnCode,
    gstRatePercent: p.gstRatePercent,
    fromDefault: false,
    gstProfileId: p.id,
    gstProfileName: p.name,
  });
  if (input.override) return fromProfile(input.override);
  const base = input.fallback ?? input.settings;
  if (input.legacy && (input.legacy.hsnCode || input.legacy.gstRatePercent != null)) {
    const complete = Boolean(input.legacy.hsnCode) && input.legacy.gstRatePercent != null;
    return {
      hsnCode: input.legacy.hsnCode || base.hsnCode,
      gstRatePercent: input.legacy.gstRatePercent ?? base.gstRatePercent,
      fromDefault: !complete && !input.fallback,
      gstProfileId: null,
      gstProfileName: null,
    };
  }
  if (input.fallback) return fromProfile(input.fallback);
  return {
    hsnCode: input.settings.hsnCode,
    gstRatePercent: input.settings.gstRatePercent,
    fromDefault: true,
    gstProfileId: null,
    gstProfileName: null,
  };
}
