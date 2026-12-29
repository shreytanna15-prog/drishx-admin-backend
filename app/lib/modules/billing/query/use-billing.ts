"use client";

import {
  getAdminBill,
  getAdminBillContext,
  getAdminInvoiceDetail,
  quoteAdminBill,
  type BillQuotePayload,
} from "@/app/lib/admin-billing";
import {
  fetchAdminCatalogQuickIndex,
  searchAdminCatalogPowers,
} from "@/app/lib/admin-orders";
import type { BillQuote } from "@/app/lib/billing/bill-types";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";

export function useGetBillContext(customerId: string | null, date?: string) {
  return useApiQuery(QUERY_REGISTRY.getBillContext, () => getAdminBillContext(customerId, date), [customerId, date]);
}

/** Returns the quote with the request key so callers can ignore stale results. */
export function useGetBillQuote(
  payload: BillQuotePayload | null,
  onSuccess?: (result: { payload: BillQuotePayload; quote: BillQuote }) => void
) {
  const key = payload ? JSON.stringify(payload) : "";
  return useApiQuery(
    QUERY_REGISTRY.getBillQuote,
    async () => {
      const sent = JSON.parse(key) as BillQuotePayload;
      return { key, payload: sent, quote: await quoteAdminBill(sent) };
    },
    [key],
    { enabled: Boolean(key), onSuccess }
  );
}

export function useGetBill(invoiceId: string | null) {
  return useApiQuery(QUERY_REGISTRY.getBill, () => getAdminBill(invoiceId!), [invoiceId], {
    enabled: Boolean(invoiceId),
  });
}

export function useGetInvoice(id: string | null) {
  return useApiQuery(QUERY_REGISTRY.getInvoice, () => getAdminInvoiceDetail(id!), [id], {
    enabled: Boolean(id),
  });
}

export function useGetBillPowerSearch(q: string, enabled = true) {
  return useApiQuery(QUERY_REGISTRY.getBillPowerSearch, () => searchAdminCatalogPowers({ q }), [q], {
    enabled: enabled && q.trim().length >= 2,
  });
}

export function useGetBillPowerQuickIndex(enabled = true) {
  return useApiQuery(QUERY_REGISTRY.getBillPowerQuickIndex, fetchAdminCatalogQuickIndex, [], {
    enabled,
  });
}
