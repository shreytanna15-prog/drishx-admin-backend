import type { CompanyFinanceSettings, Invoice, InvoiceLine, User } from "@prisma/client";
import { roundMoney } from "@/app/lib/finance/tax-calc";
import { toBillDateString } from "./bill-dates";
import { bankDetailsText, companyParty, customerParty } from "./bill-parties";
import type { BillCompany, BillParty } from "./bill-types";

export type InvoiceDocumentLine = {
  id: string;
  lineNumber: number;
  itemName: string;
  description: string;
  hsnCode: string;
  gstRatePercent: number;
  quantity: number;
  unitLabel: string;
  unitPrice: number;
  listUnitPrice: number | null;
  discountAmount: number;
  discountPercent: number | null;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
};

export type InvoiceDocument = {
  id: string;
  invoiceNumber: string;
  status: string;
  isBill: boolean;
  orderId: string;
  orderNumber: number | null;
  billDate: string;
  dueDate: string | null;
  placeOfSupplyState: string;
  placeOfSupplyCode: string;
  isInterState: boolean;
  company: BillCompany & { state: string; stateCode: string };
  customer: BillParty;
  footerNotes: string;
  bankDetails: string;
  lines: InvoiceDocumentLine[];
  totals: {
    grossAmount: number;
    discountAmount: number;
    taxableAmount: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    roundingAdjustment: number;
    grandTotal: number;
  };
  amountPaid: number;
  amountOutstanding: number;
};

export function buildInvoiceDocument(
  invoice: Invoice & {
    lines: InvoiceLine[];
    user: User;
    order: { orderNumber: number | null; isBill: boolean } | null;
  },
  settings: CompanyFinanceSettings
): InvoiceDocument {
  const isBill = Boolean(invoice.order?.isBill);
  const company = companyParty(settings);
  const customer = customerParty(invoice.user);
  const pick = (snapshot: string | null, fallback: string) => snapshot ?? (isBill ? "" : fallback);
  const taxable = Number(invoice.taxableAmount);
  const discount = Number(invoice.discountAmount);
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    status: invoice.status,
    isBill,
    orderId: invoice.orderId,
    orderNumber: invoice.order?.orderNumber ?? null,
    billDate: toBillDateString(invoice.issuedAt ?? invoice.createdAt),
    dueDate: invoice.dueDate ? toBillDateString(invoice.dueDate) : null,
    placeOfSupplyState: invoice.placeOfSupplyState ?? "",
    placeOfSupplyCode: invoice.placeOfSupplyCode ?? "",
    isInterState: invoice.isInterState,
    company: {
      name: invoice.companyLegalName || company.name,
      tradeName: pick(invoice.companyTradeName, company.tradeName),
      gstin: pick(invoice.companyGstin, company.gstin),
      address: pick(invoice.companyAddress, company.address),
      phone: pick(invoice.companyPhone, company.phone),
      email: pick(invoice.companyEmail, company.email),
      state: invoice.companyState || settings.state,
      stateCode: invoice.companyStateCode || settings.stateCode,
    },
    customer: {
      name: invoice.customerLegalName || customer.name,
      gstin: pick(invoice.customerGstin, customer.gstin),
      address: pick(invoice.customerAddress, customer.address),
      phone: pick(invoice.customerPhone, customer.phone),
      email: pick(invoice.customerEmail, customer.email),
    },
    footerNotes: pick(invoice.footerNotes, settings.invoiceFooterNotes ?? ""),
    bankDetails: pick(invoice.bankDetails, bankDetailsText(settings)),
    lines: invoice.lines.map((l) => {
      const description = l.itemName
        ? [l.description, l.powerLabel && !l.description.includes(l.powerLabel) ? l.powerLabel : null]
            .filter(Boolean)
            .join(" · ")
        : (l.powerLabel ?? "");
      return {
        id: l.id,
        lineNumber: l.lineNumber,
        itemName: l.itemName || l.description,
        description,
        hsnCode: l.hsnCode ?? "",
        gstRatePercent: Number(l.gstRatePercent),
        quantity: Number(l.quantity),
        unitLabel: l.unitLabel ?? "pcs",
        unitPrice: Number(l.unitPrice),
        listUnitPrice: l.listUnitPrice == null ? null : Number(l.listUnitPrice),
        discountAmount: Number(l.discountAmount),
        discountPercent: l.discountPercent == null ? null : Number(l.discountPercent),
        taxableAmount: Number(l.taxableAmount),
        cgstAmount: Number(l.cgstAmount),
        sgstAmount: Number(l.sgstAmount),
        igstAmount: Number(l.igstAmount),
        lineTotal: Number(l.lineTotal),
      };
    }),
    totals: {
      grossAmount: Number(invoice.grossAmount) || roundMoney(taxable + discount),
      discountAmount: discount,
      taxableAmount: taxable,
      cgstAmount: Number(invoice.cgstAmount),
      sgstAmount: Number(invoice.sgstAmount),
      igstAmount: Number(invoice.igstAmount),
      roundingAdjustment: Number(invoice.roundingAdjustment),
      grandTotal: Number(invoice.amount),
    },
    amountPaid: Number(invoice.amountPaid),
    amountOutstanding: Number(invoice.amountOutstanding),
  };
}
