import type { GstProfileRef } from "@/app/lib/finance/gst-profile-rules";
import type { ResolvedPricingTier } from "@/app/lib/finance/pricing-tier-math";
import type { TaxInvoiceTotals, TaxLineResult } from "@/app/lib/finance/tax-calc";
import type { BillLineKind } from "./bill-pricing";

export type BillParty = {
  name: string;
  gstin: string;
  address: string;
  phone: string;
  email: string;
};

export type BillCompany = BillParty & { tradeName: string };

export type BillLineInput = {
  kind: BillLineKind;
  /** LensProductPower id or ExtraItem id. */
  itemId: string;
  quantity: number;
  description?: string | null;
  unitPrice?: number | null;
  discountAmount?: number | null;
  discountPercent?: number | null;
  gstProfileId?: string | null;
  hsnCode?: string | null;
  gstRatePercent?: number | null;
  expectedListPrice?: number | null;
};

export type BillInput = {
  customerId: string;
  requestId: string | null;
  invoiceNumber: string | null;
  billDate: string;
  dueDate: string;
  placeOfSupplyCode: string | null;
  company: Partial<BillCompany>;
  customer: Partial<BillParty>;
  footerNotes: string | null | undefined;
  bankDetails: string | null | undefined;
  stockMode: "LIVE" | "NON_LIVE";
  notes: string | null;
  deliveryServiceId: string | null;
  adjustmentReason: string | null;
  belowCostConfirmed: boolean;
  updatedAt: string | null;
  lines: BillLineInput[];
};

export type BillQuoteLine = {
  kind: BillLineKind;
  itemId: string;
  itemName: string;
  description: string;
  powerLabel: string | null;
  sku: string | null;
  unitLabel: string;
  priceUnitLabel: string;
  quantity: number;
  listPrice: number;
  defaultPrice: number;
  unitPrice: number;
  purchasePrice: number;
  discountAmount: number;
  discountPercent: number | null;
  gstProfileId: string | null;
  gstProfileName: string | null;
  hsnCode: string;
  gstRatePercent: number;
  available: number;
  shortage: number;
  belowCost: boolean;
  adjusted: boolean;
  tax: TaxLineResult;
};

export type BillQuote = {
  lines: BillQuoteLine[];
  totals: TaxInvoiceTotals;
  tier: ResolvedPricingTier;
  placeOfSupply: { placeOfSupplyState: string; placeOfSupplyCode: string; isInterState: boolean };
  belowCost: boolean;
  adjusted: boolean;
};

export type BillContext = {
  company: BillCompany & { state: string; stateCode: string };
  footerNotes: string;
  bankDetails: string;
  paymentTermsDays: number;
  billDate: string;
  dueDate: string;
  nextInvoiceNumber: string;
  gstProfiles: Array<GstProfileRef & { isDefault: boolean }>;
  deliveryServices: Array<{ id: string; label: string }>;
  customer: null | {
    id: string;
    party: BillParty;
    state: string | null;
    tier: ResolvedPricingTier;
    placeOfSupplyCode: string;
    eligibilityError: string | null;
  };
};

export type SavedBill = {
  invoiceId: string;
  orderId: string;
  orderNumber: number | string | null;
  orderStatus: string;
  invoiceStatus: string;
  invoiceNumber: string;
  updatedAt: string;
  billDate: string;
  dueDate: string;
  placeOfSupplyCode: string;
  company: BillCompany;
  customer: BillParty;
  customerId: string;
  footerNotes: string;
  bankDetails: string;
  notes: string;
  deliveryServiceId: string | null;
  stockMode: "LIVE" | "NON_LIVE";
  tier: ResolvedPricingTier;
  lines: BillQuoteLine[];
  totals: TaxInvoiceTotals;
  isInterState: boolean;
  canEdit: boolean;
  canEditItems: boolean;
  lockReason: string | null;
  canHandover: boolean;
  canCancel: boolean;
};
