import { adminFetch } from "@/app/lib/admin-api";

export type FinancePartyInvoice = {
  id: string;
  invoiceNumber: string;
  issuedAt: string | null;
  dueDate: string | null;
  amount: number;
  amountOutstanding: number;
  status: string;
  order: {
    productSkuGroupLabel: string | null;
    listUnitPrice: number | null;
    unitPrice: number;
    tierDiscountAmount: number;
    negotiatedDiscountAmount: number;
  } | null;
  lines: Array<{
    description: string;
    powerLabel: string | null;
    quantity: number;
    listUnitPrice: number | null;
    unitPrice: number;
    discountAmount: number;
    taxableAmount: number;
    lineTotal: number;
  }>;
};

export type FinancePartyPage = {
  customerId: string;
  outstanding: number;
  creditLimit: number | null;
  creditAllowed: boolean;
  /** creditLimit − outstanding (null when no limit is set). */
  availableCredit: number | null;
  /** Account is credit-suspended / not allowed right now. */
  onHold: boolean;
  invoices: FinancePartyInvoice[];
  payments: Array<{ id: string; paymentNumber: string; amount: number; paidAt: string; mode: string }>;
  claims: Array<{ id: string; amount: number; status: string; reference: string | null; createdAt: string }>;
  creditNotes: Array<{ id: string; creditNoteNumber: string; amount: number; createdAt: string }>;
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  recentLimit: number;
};

export function getFinanceParty(customerId: string, page: number) {
  return adminFetch<FinancePartyPage>(
    `/api/admin/clients/${encodeURIComponent(customerId)}/finance-party?page=${page}&limit=10`
  );
}
