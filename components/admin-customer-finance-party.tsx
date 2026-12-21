"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { TableSkeleton } from "@/components/admin-skeletons";
import { useGetFinanceParty } from "@/app/lib/modules/finance/query/use-get-finance-party";
import { formatInvoiceMoney, formatInvoicePieceRate } from "@/app/lib/admin-invoices";

export function AdminCustomerFinanceParty({ customerId }: { customerId: string }) {
  const [page, setPage] = useState(1);
  const { data, loading, refreshing, error, refetch } = useGetFinanceParty(customerId, page);
  return (
    <section className="space-y-5 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5 shadow-(--brand-card-shadow) lg:col-span-12">
      <div>
        <h2 className="text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">Billing & ledger (party history)</h2>
        <p className="mt-1 text-xs text-(--brand-text-muted)">Prior deals are shown for reference. New orders always start from the current catalog list price.</p>
      </div>
      {loading && !data ? <TableSkeleton compact columns={5} rows={4} /> : null}
      {error ? <p role="alert" className="text-sm text-(--brand-danger)">{error.message} <button type="button" onClick={() => void refetch()} className="underline">Retry</button></p> : null}
      {data ? <>
        {(() => {
          const limit = data.creditLimit;
          const avail = data.availableCredit;
          const over = avail != null && avail < 0;
          const low = !over && limit != null && avail != null && avail <= limit * 0.2;
          const tone = over
            ? "text-(--brand-danger)"
            : low
              ? "text-amber-600 dark:text-amber-400"
              : "text-(--brand-text)";
          return (
            <p className={`text-sm font-semibold ${tone}`}>
              Limit {limit == null ? "No limit" : formatInvoiceMoney(limit)} · Used{" "}
              {formatInvoiceMoney(data.outstanding)} · Available{" "}
              {avail == null ? "—" : formatInvoiceMoney(avail)}
              {data.onHold ? " · On hold" : ""}
              {refreshing ? " · Updating…" : ""}
            </p>
          );
        })()}
        <div className="space-y-3">
          <h3 className="font-bold text-(--brand-text)">Invoices ({data.total})</h3>
          {data.invoices.length === 0 ? <p className="text-sm text-(--brand-text-muted)">No invoices yet.</p> : data.invoices.map((invoice) => (
            <article key={invoice.id} className="rounded-xl border border-(--brand-card-border) p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/finance/invoices/${invoice.id}`} className="font-semibold text-(--brand-link) hover:underline">{invoice.invoiceNumber}</Link>
                <span className="text-(--brand-text)">{invoice.status} · {invoice.issuedAt ? new Date(invoice.issuedAt).toLocaleDateString("en-IN") : "—"}{invoice.dueDate ? ` → ${new Date(invoice.dueDate).toLocaleDateString("en-IN")}` : ""} · {formatInvoiceMoney(invoice.amount)}</span>
              </div>
              {invoice.order && (invoice.order.negotiatedDiscountAmount > 0 || invoice.order.tierDiscountAmount > 0) ? (
                <p className="mt-1 text-xs text-(--brand-text-muted)">
                  Negotiated off {formatInvoiceMoney(invoice.order.negotiatedDiscountAmount)} · Tier off {formatInvoiceMoney(invoice.order.tierDiscountAmount)}
                </p>
              ) : null}
              {invoice.lines.map((line, index) => <p key={index} className="mt-1 text-xs text-(--brand-text-muted)">
                {line.description} {line.powerLabel ? `· ${line.powerLabel}` : ""} · {line.quantity} pcs · List {line.listUnitPrice == null ? "—" : formatInvoicePieceRate(line.listUnitPrice)} /pc → Unit {formatInvoicePieceRate(line.unitPrice)} /pc · Discount {formatInvoiceMoney(line.discountAmount)} · Total {formatInvoiceMoney(line.lineTotal)}
              </p>)}
            </article>
          ))}
          <div className="flex items-center gap-3 text-sm">
            <Button type="button" variant="outline" disabled={page === 1 || refreshing} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            Page {page}
            <Button type="button" variant="outline" disabled={!data.hasMore || refreshing} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <div><h3 className="font-bold">Recent payments</h3>{data.payments.length ? data.payments.map((p) => <p key={p.id} className="text-xs">{p.paymentNumber} · {formatInvoiceMoney(p.amount)}</p>) : <p className="text-xs text-(--brand-text-muted)">None yet.</p>}</div>
          <div><h3 className="font-bold">Recent claims</h3>{data.claims.length ? data.claims.map((c) => <p key={c.id} className="text-xs">{c.status} · {formatInvoiceMoney(c.amount)}</p>) : <p className="text-xs text-(--brand-text-muted)">None yet.</p>}</div>
          <div><h3 className="font-bold">Recent credit notes</h3>{data.creditNotes.length ? data.creditNotes.map((c) => <p key={c.id} className="text-xs">{c.creditNoteNumber} · {formatInvoiceMoney(c.amount)}</p>) : <p className="text-xs text-(--brand-text-muted)">None yet.</p>}</div>
        </div>
        <p className="text-xs text-(--brand-text-muted)">Showing the latest {data.recentLimit} payments, claims and credit notes.</p>
      </> : null}
    </section>
  );
}
