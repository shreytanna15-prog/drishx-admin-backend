"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AdminConfirmDialog } from "@/components/admin-confirm-dialog";
import { AdminModal } from "@/components/admin-modal";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { InvoiceDocumentView } from "@/components/billing/bill-document";
import { BillingError, BillingField, billingCardClass, billingInputClass, money } from "@/components/billing/billing-ui";
import { InvoicePaymentForm } from "@/components/billing/invoice-payment-form";
import { Button } from "@/components/ui/button";
import { AdminApiError } from "@/app/lib/admin-api";
import { openAdminInvoiceTaxPdf } from "@/app/lib/admin-invoices";
import { formatBillDate, toBillDateString } from "@/app/lib/billing/bill-dates";
import { useInvoiceActions } from "@/app/lib/modules/billing/mutation/use-billing-mutations";
import { useGetBill, useGetInvoice } from "@/app/lib/modules/billing/query/use-billing";
import { useGetOrder } from "@/app/lib/modules/orders/query/use-get-order";
import { cn } from "@/lib/utils";

const AdminCreateReturnPanel = dynamic(
  () => import("@/components/admin-create-return-panel").then((m) => m.AdminCreateReturnPanel),
  { ssr: false }
);

function BillReturn({ orderId }: { orderId: string }) {
  const router = useRouter();
  const order = useGetOrder(orderId);
  if (order.error) return <BillingError error={order.error} onRetry={() => void order.refetch()} />;
  if (!order.data) return <p className="text-sm text-(--brand-text-muted)">Loading items…</p>;
  return <AdminCreateReturnPanel seedOrder={order.data} compact onCreated={(rid) => router.push(`/returns/${rid}`)} />;
}

type Dialog = "pay" | "handover" | "cancel" | "return" | null;

export default function InvoiceDetailPage() {
  const id = String(useParams().id);
  const query = useGetInvoice(id);
  const invoice = query.data;
  const isBill = Boolean(invoice?.order?.isBill);
  const billQuery = useGetBill(isBill ? id : null);
  const bill = isBill ? billQuery.data : undefined;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");

  const actions = useInvoiceActions(() => {
    setDialog(null);
    void query.refetch();
    void billQuery.refetch();
  });
  const close = () => setDialog(null);

  async function openTaxInvoicePdf() {
    if (!invoice || pdfBusy) return;
    setPdfError("");
    setPdfBusy(true);
    // Open blank tab synchronously so popup blockers allow the later blob URL.
    const popup = window.open("about:blank", "_blank");
    try {
      await openAdminInvoiceTaxPdf(invoice.id, { popup });
    } catch (err) {
      setPdfError(err instanceof AdminApiError ? err.message : "Failed to open tax invoice.");
    } finally {
      setPdfBusy(false);
    }
  }

  const outstanding = Number(invoice?.amountOutstanding ?? 0);
  const closed = invoice?.status === "CANCELLED" || invoice?.status === "VOID";
  const canPay = outstanding > 0 && !closed;

  return (
    <AdminPage title={invoice?.invoiceNumber ?? "Invoice"} subtitle={isBill ? "Bill" : "Tax invoice detail"}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-4 text-sm">
          <Link href="/finance/invoices" className="text-(--brand-primary) hover:underline">
            ← Invoices
          </Link>
          {invoice?.order ? (
            <Link href={`/orders/${invoice.order.id}`} className="text-(--brand-link) hover:underline">
              Order {invoice.order.orderNumber ?? ""} · {invoice.order.status}
            </Link>
          ) : null}
        </div>
        {invoice ? (
          <div className="flex flex-wrap gap-2">
            {bill?.canEdit ? (
              <Button asChild size="sm" variant="outline">
                <Link href={`/finance/bills/${invoice.id}/edit`}>Edit</Link>
              </Button>
            ) : null}
            {canPay ? (
              <Button size="sm" onClick={() => setDialog("pay")}>
                Record payment
              </Button>
            ) : null}
            {bill?.canHandover ? (
              <Button size="sm" variant="outline" onClick={() => setDialog("handover")}>
                Hand over goods
              </Button>
            ) : null}
            {bill && bill.orderStatus !== "CANCELLED" ? (
              <Button size="sm" variant="outline" onClick={() => setDialog("return")}>
                Create return
              </Button>
            ) : null}
            {bill?.canCancel ? (
              <Button size="sm" variant="outline" onClick={() => setDialog("cancel")}>
                Cancel bill
              </Button>
            ) : null}
            <Button variant="outline" size="sm" disabled={pdfBusy} onClick={() => void openTaxInvoicePdf()}>
              {pdfBusy ? "Opening…" : "Open tax invoice PDF"}
            </Button>
          </div>
        ) : null}
      </div>
      <BillingError error={query.error} onRetry={() => void query.refetch()} />
      <BillingError error={billQuery.error} onRetry={() => void billQuery.refetch()} />
      <BillingError error={pdfError} />
      {!invoice ? (
        query.error ? null : <DetailSkeleton cards={2} />
      ) : (
        <div className="space-y-4">
          {bill?.lockReason ? (
            <p
              className="rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-3 py-2 text-sm text-(--brand-text-muted)"
              data-testid="bill-lock-reason"
            >
              {bill.lockReason}
            </p>
          ) : null}
          {invoice.taxIncomplete ? (
            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
              Tax used company defaults (HSN/GST). Configure GST profiles under Finance → Taxes.
            </p>
          ) : null}
          <InvoiceDocumentView doc={invoice.document} />
          {invoice.paymentAllocations.length > 0 ? (
            <section className={cn(billingCardClass, "p-4")}>
              <h3 className="mb-2 text-sm font-semibold text-(--brand-text)">Payments</h3>
              <ul className="space-y-1 text-sm text-(--brand-text-muted)">
                {invoice.paymentAllocations.map((a) => (
                  <li key={a.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {formatBillDate(toBillDateString(new Date(a.payment.paidAt)))} · {a.payment.mode}
                      {a.payment.reference ? ` · ${a.payment.reference}` : ""}
                    </span>
                    <span className="tabular-nums text-(--brand-text)">{money(a.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <AdminModal open={dialog === "pay"} onOpenChange={(o) => !o && close()} title="Record payment">
            <InvoicePaymentForm
              key={outstanding}
              outstanding={outstanding}
              pending={actions.pay.pending}
              error={actions.pay.error}
              onSubmit={(v) => void actions.pay.mutate({ ...v, customerId: invoice.userId, invoiceId: invoice.id })}
            />
          </AdminModal>
          <AdminModal open={dialog === "return"} onOpenChange={(o) => !o && close()} title="Create return" size="xl">
            {dialog === "return" ? <BillReturn orderId={invoice.orderId} /> : null}
          </AdminModal>
          <AdminConfirmDialog
            open={dialog === "handover"}
            title="Hand over goods?"
            description="This deducts stock for every item and completes the order."
            confirmLabel="Hand over"
            busy={actions.handover.pending}
            error={actions.handover.error?.message}
            onConfirm={() => void actions.handover.mutate(invoice.id)}
            onCancel={close}
          />
          <AdminConfirmDialog
            open={dialog === "cancel"}
            title="Cancel this bill?"
            description="The order is cancelled and reserved stock is released."
            confirmLabel="Cancel bill"
            cancelLabel="Keep bill"
            tone="destructive"
            busy={actions.cancel.pending}
            error={actions.cancel.error?.message}
            onConfirm={() => void actions.cancel.mutate({ orderId: invoice.orderId, reason: cancelReason.trim() })}
            onCancel={close}
          >
            <BillingField label="Reason">
              <input className={billingInputClass} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            </BillingField>
          </AdminConfirmDialog>
        </div>
      )}
    </AdminPage>
  );
}
