import { adminFetch } from "@/app/lib/admin-api";
import { recordFinancePayment } from "@/app/lib/admin-finance-payments";
import { getAdminInvoice } from "@/app/lib/admin-invoices";
import { putAdminOrder, type AdminOrder } from "@/app/lib/admin-orders";
import type { BillContext, BillInput, BillLineInput, BillQuote, SavedBill } from "@/app/lib/billing/bill-types";
import type { InvoiceDocument } from "@/app/lib/billing/invoice-document";

export type BillPayload = Partial<BillInput> &
  Pick<BillInput, "customerId" | "billDate" | "dueDate" | "lines">;

export type BillQuotePayload = {
  customerId: string;
  invoiceId?: string | null;
  placeOfSupplyCode?: string | null;
  customerGstin?: string | null;
  lines: BillLineInput[];
};

export type BillSaveResult = { invoiceId: string; orderId: string; invoiceNumber: string };

export type AdminInvoiceDetail = {
  id: string;
  invoiceNumber: string;
  status: string;
  userId: string;
  orderId: string;
  taxIncomplete: boolean;
  amount: number | string;
  amountPaid: number | string;
  amountOutstanding: number | string;
  order: { id: string; orderNumber: number | null; status: string; isBill: boolean } | null;
  document: InvoiceDocument;
  paymentAllocations: Array<{
    id: string;
    amount: number | string;
    payment: { mode: string; reference: string | null; paidAt: string };
  }>;
};

export const PAYMENT_MODES = [
  { value: "CASH", label: "Cash" },
  { value: "UPI", label: "UPI" },
  { value: "BANK", label: "Bank" },
  { value: "CARD", label: "Card" },
  { value: "CHEQUE", label: "Cheque" },
  { value: "OTHER", label: "Other" },
] as const;

export function getAdminBillContext(customerId: string | null, date?: string) {
  const sp = new URLSearchParams();
  if (customerId) sp.set("customerId", customerId);
  if (date) sp.set("date", date);
  const qs = sp.toString();
  return adminFetch<BillContext>(`/api/finance/bills/context${qs ? `?${qs}` : ""}`);
}

export function quoteAdminBill(payload: BillQuotePayload) {
  return adminFetch<BillQuote>("/api/finance/bills/quote", { method: "POST", body: JSON.stringify(payload) });
}

export function getAdminBill(invoiceId: string) {
  return adminFetch<SavedBill>(`/api/finance/bills/${encodeURIComponent(invoiceId)}`);
}

export function saveAdminBill(input: { invoiceId?: string | null; payload: BillPayload }) {
  return adminFetch<BillSaveResult>(
    input.invoiceId ? `/api/finance/bills/${encodeURIComponent(input.invoiceId)}` : "/api/finance/bills",
    { method: input.invoiceId ? "PUT" : "POST", body: JSON.stringify(input.payload) }
  );
}

export function handoverAdminBill(invoiceId: string) {
  return adminFetch<{ orderId: string; status: string }>(
    `/api/finance/bills/${encodeURIComponent(invoiceId)}/handover`,
    { method: "POST" }
  );
}

export function cancelAdminBill(input: { orderId: string; reason: string }) {
  return putAdminOrder(input.orderId, { status: "CANCELLED", cancelReason: input.reason, force: true });
}

export function getAdminInvoiceDetail(id: string) {
  return getAdminInvoice<AdminInvoiceDetail>(id);
}

export async function recordAdminInvoicePayment(input: {
  customerId: string;
  invoiceId: string;
  amount: number;
  mode: string;
  reference: string;
  notes: string;
}) {
  await recordFinancePayment({
    customerId: input.customerId,
    amount: input.amount,
    mode: input.mode,
    reference: input.reference,
    notes: input.notes || undefined,
    allocations: [{ invoiceId: input.invoiceId, amount: input.amount }],
  });
  return true;
}

export function pickAdminExtraItemLine(input: { orderId: string; lineId: string; pickedQuantity: number }) {
  return adminFetch<AdminOrder>(
    `/api/orders/${encodeURIComponent(input.orderId)}/extra-item-lines/${encodeURIComponent(input.lineId)}/pick`,
    { method: "PUT", body: JSON.stringify({ pickedQuantity: input.pickedQuantity }) }
  );
}
