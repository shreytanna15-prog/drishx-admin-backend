import type { AdminExtraItem } from "@/app/lib/admin-extra-items";
import type { AdminCatalogPowerHit } from "@/app/lib/admin-orders";
import { priceBillLine, type BillLineKind, type BillPriceInput, type BillPriceLine } from "@/app/lib/billing/bill-pricing";
import type { BillLineInput, BillQuoteLine } from "@/app/lib/billing/bill-types";
import { isValidHsn, type GstProfileRef } from "@/app/lib/finance/gst-profile-rules";
import type { ResolvedPricingTier } from "@/app/lib/finance/pricing-tier-math";

export type LineMeta = {
  itemName: string;
  description: string;
  powerLabel: string | null;
  unitLabel: string;
  priceUnitLabel: string;
  listPrice: number;
  purchasePrice: number;
  available: number;
  gstProfileId: string | null;
  gstProfileName: string | null;
  hsnCode: string;
  gstRatePercent: number;
  /** False until the server has priced this line. */
  confirmed: boolean;
};

/** Null fields follow the server defaults for that item. */
export type DraftLine = {
  key: string;
  kind: BillLineKind;
  itemId: string;
  quantity: string;
  description: string | null;
  unitPrice: string | null;
  discountMode: "AMOUNT" | "PERCENT";
  discount: string;
  gstProfileId: string | null;
  hsnCode: string | null;
  gstRatePercent: string | null;
  fallback: LineMeta;
};

export type ResolvedLine = {
  draft: DraftLine;
  meta: LineMeta;
  quantity: number;
  description: string;
  gstProfileId: string | null;
  gstProfileName: string | null;
  hsnCode: string;
  gstRatePercent: number;
  input: BillLineInput;
  priceInput: BillPriceInput;
  price: BillPriceLine | null;
  error: string | null;
};

const blank = {
  description: null,
  unitPrice: null,
  discountMode: "PERCENT" as const,
  discount: "",
  gstProfileId: null,
  hsnCode: null,
  gstRatePercent: null,
};

export function draftFromPower(p: AdminCatalogPowerHit, qty: number, label: string, tax: GstProfileRef | undefined): DraftLine {
  const gstRatePercent = p.gstRatePercent ?? tax?.gstRatePercent ?? 0;
  return {
    ...blank,
    key: `LENS:${p.id}`,
    kind: "LENS",
    itemId: p.id,
    quantity: String(qty),
    fallback: {
      itemName: p.name || p.base,
      description: label,
      powerLabel: label,
      unitLabel: "pcs",
      priceUnitLabel: "pair",
      listPrice: p.price,
      purchasePrice: 0,
      available: p.available,
      gstProfileId: p.gstProfileId ?? tax?.id ?? null,
      gstProfileName: p.gstProfileName ?? tax?.name ?? null,
      hsnCode: p.hsnCode ?? tax?.hsnCode ?? "",
      gstRatePercent,
      confirmed: false,
    },
  };
}

export function draftFromExtra(item: AdminExtraItem): DraftLine {
  return {
    ...blank,
    key: `EXTRA:${item.id}`,
    kind: "EXTRA",
    itemId: item.id,
    quantity: "1",
    fallback: {
      itemName: item.name,
      description: item.description ?? "",
      powerLabel: null,
      unitLabel: item.unit,
      priceUnitLabel: item.unit,
      listPrice: item.sellingPrice,
      purchasePrice: item.purchasePrice,
      available: item.available,
      gstProfileId: item.gstProfile.id,
      gstProfileName: item.gstProfile.name,
      hsnCode: item.gstProfile.hsnCode,
      gstRatePercent: item.gstProfile.gstRatePercent,
      confirmed: false,
    },
  };
}

export function metaFromQuote(q: BillQuoteLine): LineMeta {
  return {
    itemName: q.itemName,
    description: q.description,
    powerLabel: q.powerLabel,
    unitLabel: q.unitLabel,
    priceUnitLabel: q.priceUnitLabel,
    listPrice: q.listPrice,
    purchasePrice: q.purchasePrice,
    available: q.available,
    gstProfileId: q.gstProfileId,
    gstProfileName: q.gstProfileName,
    hsnCode: q.hsnCode,
    gstRatePercent: q.gstRatePercent,
    confirmed: true,
  };
}

export function draftFromSaved(q: BillQuoteLine): DraftLine {
  const percent = q.discountPercent != null && q.discountPercent > 0;
  return {
    ...blank,
    key: `${q.kind}:${q.itemId}`,
    kind: q.kind,
    itemId: q.itemId,
    quantity: String(q.quantity),
    unitPrice: String(q.unitPrice),
    discountMode: percent || q.discountAmount === 0 ? "PERCENT" : "AMOUNT",
    discount: percent ? String(q.discountPercent) : q.discountAmount > 0 ? String(q.discountAmount) : "",
    fallback: metaFromQuote(q),
  };
}

export function addDraftLine(lines: DraftLine[], next: DraftLine): DraftLine[] {
  const existing = lines.find((l) => l.key === next.key);
  if (!existing) return [...lines, next];
  return lines.map((l) =>
    l.key === next.key ? { ...l, quantity: String((Number(l.quantity) || 0) + Number(next.quantity)) } : l
  );
}

export function resolveDraftLine(
  draft: DraftLine,
  meta: LineMeta,
  profiles: Map<string, GstProfileRef>,
  tier: ResolvedPricingTier
): ResolvedLine {
  const quantity = Number(draft.quantity);
  const profile =
    draft.gstProfileId && draft.gstProfileId !== meta.gstProfileId ? profiles.get(draft.gstProfileId) : undefined;
  const hsnCode = draft.hsnCode ?? profile?.hsnCode ?? meta.hsnCode;
  const rateText = draft.gstRatePercent ?? String(profile?.gstRatePercent ?? meta.gstRatePercent);
  const gstRatePercent = Number(rateText);
  const unitPrice = draft.unitPrice == null || draft.unitPrice.trim() === "" ? null : Number(draft.unitPrice);
  const discount = draft.discount.trim() === "" ? null : Number(draft.discount);
  const discountAmount = draft.discountMode === "AMOUNT" ? discount : null;
  const discountPercent = draft.discountMode === "PERCENT" ? discount : null;

  const priceInput: BillPriceInput = {
    kind: draft.kind,
    quantity,
    listPrice: meta.listPrice,
    unitPrice,
    discountAmount,
    discountPercent,
    gstRatePercent,
    purchasePrice: meta.purchasePrice,
  };
  let price: BillPriceLine | null = null;
  let error: string | null = null;
  try {
    price = priceBillLine(priceInput, tier);
  } catch (err) {
    error = err instanceof Error ? err.message : "Check this line.";
  }
  if (!error && draft.hsnCode != null && !isValidHsn(draft.hsnCode.trim())) error = "HSN must be 4, 6, or 8 digits.";
  if (!error && (rateText.trim() === "" || !(gstRatePercent >= 0 && gstRatePercent <= 100))) {
    error = "GST rate must be between 0 and 100.";
  }

  return {
    draft,
    meta,
    quantity,
    description: draft.description ?? meta.description,
    gstProfileId: profile?.id ?? meta.gstProfileId,
    gstProfileName: profile?.name ?? meta.gstProfileName,
    hsnCode,
    gstRatePercent,
    priceInput,
    price,
    error,
    input: {
      kind: draft.kind,
      itemId: draft.itemId,
      quantity,
      description: draft.description,
      unitPrice,
      discountAmount,
      discountPercent,
      gstProfileId: draft.gstProfileId,
      hsnCode: draft.hsnCode?.trim() || null,
      gstRatePercent: draft.gstRatePercent == null ? null : gstRatePercent,
    },
  };
}
