"use client";

import { useState } from "react";
import Link from "next/link";
import { AdminCreateOrderCustomerPicker } from "@/components/admin-create-order-customer-picker";
import { AdminModal } from "@/components/admin-modal";
import type { CreateOrderCustomerCandidate } from "@/app/lib/admin-create-order-eligibility";
import { formatBillDate, toBillDateString } from "@/app/lib/billing/bill-dates";
import { useGetInvoice } from "@/app/lib/modules/billing/query/use-billing";
import { useGetFinanceParty } from "@/app/lib/modules/finance/query/use-get-finance-party";
import { cn } from "@/lib/utils";
import { BillSectionTitle, InvoiceDocumentView } from "./bill-document";
import { BillingError, BillingPager, billingCardClass, money } from "./billing-ui";

function PreviousBillPreview({ id, onClose }: { id: string | null; onClose: () => void }) {
  const invoice = useGetInvoice(id);
  const doc = invoice.data?.id === id ? invoice.data?.document : undefined;
  return (
    <AdminModal
      open={Boolean(id)}
      onOpenChange={(open) => !open && onClose()}
      title={doc ? `Bill ${doc.invoiceNumber}` : "Previous bill"}
      description="Read-only preview. Your current draft stays as it is."
      size="xl"
      className="max-w-5xl"
    >
      <div className="space-y-3" data-testid="previous-bill-preview">
        <BillingError error={invoice.error} onRetry={() => void invoice.refetch()} />
        {id ? (
          <Link
            href={`/finance/invoices/${id}`}
            target="_blank"
            className="text-sm font-semibold text-(--brand-link) hover:underline"
          >
            Open full bill
          </Link>
        ) : null}
        {doc ? <InvoiceDocumentView doc={doc} /> : invoice.error ? null : <p className="text-sm text-(--brand-text-muted)">Loading…</p>}
      </div>
    </AdminModal>
  );
}

function CustomerHistory({ customerId, currentInvoiceId }: { customerId: string; currentInvoiceId?: string }) {
  const [page, setPage] = useState(1);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const party = useGetFinanceParty(customerId, page);
  const data = party.data?.customerId === customerId ? party.data : undefined;
  const invoices = (data?.invoices ?? []).filter((i) => i.id !== currentInvoiceId);
  return (
    <div className="space-y-4">
      <BillingError error={party.error} onRetry={() => void party.refetch()} />
      {!data && !party.error ? <p className="text-sm text-(--brand-text-muted)">Loading account…</p> : null}
      {data ? (
        <>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg border border-(--brand-card-border) p-2">
              <dt className="text-xs text-(--brand-label)">Outstanding</dt>
              <dd className="font-semibold text-(--brand-text)">{money(data.outstanding)}</dd>
            </div>
            <div className="rounded-lg border border-(--brand-card-border) p-2">
              <dt className="text-xs text-(--brand-label)">Credit limit</dt>
              <dd className="font-semibold text-(--brand-text)">
                {data.creditLimit == null ? "Not set" : money(data.creditLimit)}
              </dd>
            </div>
            {data.availableCredit != null ? (
              <div className="col-span-2 rounded-lg border border-(--brand-card-border) p-2">
                <dt className="text-xs text-(--brand-label)">Available credit</dt>
                <dd className="font-semibold text-(--brand-text)">{money(data.availableCredit)}</dd>
              </div>
            ) : null}
          </dl>
          {data.onHold ? <p className="text-sm text-amber-300">This account is on credit hold.</p> : null}
          <div>
            <BillSectionTitle>Previous bills ({data.total})</BillSectionTitle>
            {invoices.length === 0 ? <p className="text-sm text-(--brand-text-muted)">No previous bills.</p> : null}
            <ul className="space-y-1.5">
              {invoices.map((inv) => (
                <li key={inv.id}>
                  <button
                    type="button"
                    data-testid="previous-bill"
                    onClick={() => setPreviewId(inv.id)}
                    className="w-full rounded-lg border border-(--brand-card-border) px-3 py-2 text-left text-sm hover:border-(--brand-primary)"
                  >
                    <span className="flex justify-between gap-2 text-(--brand-text)">
                      <span className="truncate font-semibold">{inv.invoiceNumber}</span>
                      <span className="tabular-nums">{money(inv.amount)}</span>
                    </span>
                    <span className="flex justify-between gap-2 text-xs text-(--brand-text-muted)">
                      <span>{inv.issuedAt ? formatBillDate(toBillDateString(new Date(inv.issuedAt))) : "—"}</span>
                      <span>{inv.status}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <BillingPager page={page} hasMore={data.hasMore} onPage={setPage} />
          </div>
        </>
      ) : null}
      <PreviousBillPreview id={previewId} onClose={() => setPreviewId(null)} />
    </div>
  );
}

export function BillCustomerPanel({
  customer,
  onSelectCustomer,
  fixedCustomer,
}: {
  customer: CreateOrderCustomerCandidate | null;
  onSelectCustomer: (customer: CreateOrderCustomerCandidate | null) => void;
  fixedCustomer?: { id: string; name: string; invoiceId: string };
}) {
  const customerId = fixedCustomer?.id ?? customer?.id;
  return (
    <aside className={cn(billingCardClass, "min-w-0 space-y-4 p-4")} data-testid="bill-customer-panel">
      {fixedCustomer ? (
        <div>
          <BillSectionTitle>Customer</BillSectionTitle>
          <p className="font-semibold text-(--brand-text)">{fixedCustomer.name}</p>
          <p className="text-xs text-(--brand-text-muted)">The customer on a saved bill cannot change.</p>
        </div>
      ) : (
        <AdminCreateOrderCustomerPicker selectedCustomer={customer} onSelectCustomer={onSelectCustomer} />
      )}
      {customerId ? (
        <CustomerHistory key={customerId} customerId={customerId} currentInvoiceId={fixedCustomer?.invoiceId} />
      ) : null}
    </aside>
  );
}
