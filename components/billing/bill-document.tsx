import type { ReactNode } from "react";
import { BrandMark } from "@/app/components/brand-logo";
import { formatBillDate } from "@/app/lib/billing/bill-dates";
import type { BillParty } from "@/app/lib/billing/bill-types";
import type { InvoiceDocument } from "@/app/lib/billing/invoice-document";
import { formatInvoicePieceRate } from "@/app/lib/admin-invoices";
import { cn } from "@/lib/utils";
import { billingCardClass, money } from "./billing-ui";

type Totals = InvoiceDocument["totals"];

export const EMPTY_TOTALS: Totals = {
  grossAmount: 0,
  discountAmount: 0,
  taxableAmount: 0,
  cgstAmount: 0,
  sgstAmount: 0,
  igstAmount: 0,
  roundingAdjustment: 0,
  grandTotal: 0,
};

export function BillSectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 text-xs font-extrabold uppercase tracking-[0.12em] text-(--brand-label)">{children}</h3>;
}

export function BillHeader({ company, meta }: { company: ReactNode; meta: ReactNode }) {
  return (
    <div className="grid gap-5 border-b border-(--brand-card-border) pb-5 md:grid-cols-[1fr_minmax(0,18rem)]">
      <div className="flex min-w-0 items-start gap-3">
        <BrandMark size="md" className="shrink-0" />
        <div className="min-w-0 flex-1">{company}</div>
      </div>
      <div className="min-w-0">
        <h2 className="mb-2 text-lg font-extrabold text-(--brand-text) md:text-right">Tax Invoice</h2>
        {meta}
      </div>
    </div>
  );
}

function TotalRow({ label, value, strong, testId }: { label: string; value: number; strong?: boolean; testId?: string }) {
  return (
    <div
      className={cn(
        "flex justify-between gap-4 py-1 text-sm",
        strong
          ? "mt-1 border-t border-(--brand-card-border) pt-2 text-base font-extrabold text-(--brand-text)"
          : "text-(--brand-text-muted)"
      )}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums" data-testid={testId}>
        {money(value)}
      </dd>
    </div>
  );
}

export function BillTotals({
  totals,
  isInterState,
  children,
}: {
  totals: Totals;
  isInterState: boolean;
  children?: ReactNode;
}) {
  return (
    <dl className="w-full md:max-w-xs" data-testid="bill-totals">
      <TotalRow label="Subtotal" value={totals.grossAmount} testId="bill-subtotal" />
      <TotalRow label="Discount" value={totals.discountAmount} testId="bill-discount" />
      <TotalRow label="Taxable amount" value={totals.taxableAmount} testId="bill-taxable" />
      {isInterState ? (
        <TotalRow label="IGST" value={totals.igstAmount} testId="bill-igst" />
      ) : (
        <>
          <TotalRow label="CGST" value={totals.cgstAmount} testId="bill-cgst" />
          <TotalRow label="SGST" value={totals.sgstAmount} testId="bill-sgst" />
        </>
      )}
      {totals.roundingAdjustment ? <TotalRow label="Rounding" value={totals.roundingAdjustment} /> : null}
      <TotalRow label="Grand total" value={totals.grandTotal} strong testId="bill-grand-total" />
      {children}
    </dl>
  );
}

function PartyLines({ party }: { party: BillParty }) {
  return (
    <div className="mt-1 space-y-0.5 text-sm text-(--brand-text-muted)">
      {party.address ? <p className="whitespace-pre-line">{party.address}</p> : null}
      {party.phone ? <p>Phone: {party.phone}</p> : null}
      {party.email ? <p className="break-all">Email: {party.email}</p> : null}
      <p>GSTIN: {party.gstin || "—"}</p>
    </div>
  );
}

export function InvoiceDocumentView({ doc }: { doc: InvoiceDocument }) {
  const th = "px-3 py-2 font-semibold whitespace-nowrap";
  const td = "px-3 py-2 align-top";
  const num = `${td} text-right tabular-nums whitespace-nowrap`;
  return (
    <article className={cn(billingCardClass, "space-y-5 p-4 text-(--brand-text) sm:p-6")} data-testid="invoice-document">
      <BillHeader
        company={
          <>
            <p className="text-lg font-extrabold">{doc.company.name}</p>
            {doc.company.tradeName && doc.company.tradeName !== doc.company.name ? (
              <p className="text-sm">{doc.company.tradeName}</p>
            ) : null}
            <PartyLines party={doc.company} />
          </>
        }
        meta={
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-(--brand-text-muted)">Invoice no.</dt>
            <dd className="text-right font-semibold">{doc.invoiceNumber}</dd>
            <dt className="text-(--brand-text-muted)">Date</dt>
            <dd className="text-right">{formatBillDate(doc.billDate)}</dd>
            <dt className="text-(--brand-text-muted)">Due date</dt>
            <dd className="text-right">{formatBillDate(doc.dueDate)}</dd>
            <dt className="text-(--brand-text-muted)">Status</dt>
            <dd className="text-right font-semibold" data-testid="invoice-status">
              {doc.status}
            </dd>
          </dl>
        }
      />
      <div className="grid gap-5 md:grid-cols-[1fr_minmax(0,18rem)]">
        <div className="min-w-0">
          <BillSectionTitle>Bill To</BillSectionTitle>
          <p className="font-semibold">{doc.customer.name}</p>
          <PartyLines party={doc.customer} />
        </div>
        <div>
          <BillSectionTitle>Place of supply</BillSectionTitle>
          <p className="text-sm">
            {doc.placeOfSupplyState || "—"}
            {doc.placeOfSupplyCode ? ` (${doc.placeOfSupplyCode})` : ""}
          </p>
          <p className="text-xs text-(--brand-text-muted)">
            {doc.isInterState ? "Inter-state (IGST)" : "Intra-state (CGST + SGST)"}
          </p>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-(--brand-card-border)">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-(--brand-card-border) text-left text-xs text-(--brand-label)">
              <th className={th}>#</th>
              <th className={th}>Item</th>
              <th className={th}>HSN</th>
              <th className={th}>GST</th>
              <th className={th}>Qty</th>
              <th className={`${th} text-right`}>List /pc</th>
              <th className={`${th} text-right`}>Unit price</th>
              <th className={`${th} text-right`}>Discount</th>
              <th className={`${th} text-right`}>Taxable</th>
              <th className={`${th} text-right`}>Total</th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-3 py-4 text-(--brand-text-muted)">
                  No lines on this invoice.
                </td>
              </tr>
            ) : null}
            {doc.lines.map((l) => (
              <tr key={l.id} className="border-b border-(--brand-card-border) last:border-b-0">
                <td className={td}>{l.lineNumber}</td>
                <td className={`${td} min-w-48`}>
                  <span className="font-semibold">{l.itemName}</span>
                  {l.description ? (
                    <span className="block text-xs text-(--brand-text-muted)">{l.description}</span>
                  ) : null}
                </td>
                <td className={td}>{l.hsnCode || "—"}</td>
                <td className={td}>{l.gstRatePercent}%</td>
                <td className={`${td} whitespace-nowrap`}>
                  {l.quantity} {l.unitLabel}
                </td>
                <td className={num}>{l.listUnitPrice == null ? "—" : formatInvoicePieceRate(l.listUnitPrice)}</td>
                <td className={num}>{formatInvoicePieceRate(l.unitPrice)}</td>
                <td className={num}>
                  {money(l.discountAmount)}
                  {l.discountPercent ? (
                    <span className="block text-xs text-(--brand-text-muted)">{l.discountPercent}%</span>
                  ) : null}
                </td>
                <td className={num}>{money(l.taxableAmount)}</td>
                <td className={`${num} font-semibold`}>{money(l.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-5 md:flex-row md:justify-between">
        <div className="min-w-0 flex-1 space-y-4">
          {doc.bankDetails ? (
            <div>
              <BillSectionTitle>Bank details</BillSectionTitle>
              <p className="whitespace-pre-line text-sm text-(--brand-text-muted)">{doc.bankDetails}</p>
            </div>
          ) : null}
          {doc.footerNotes ? (
            <div>
              <BillSectionTitle>Notes</BillSectionTitle>
              <p className="whitespace-pre-line text-sm text-(--brand-text-muted)">{doc.footerNotes}</p>
            </div>
          ) : null}
        </div>
        <BillTotals totals={doc.totals} isInterState={doc.isInterState}>
          <TotalRow label="Paid" value={doc.amountPaid} testId="invoice-paid" />
          <TotalRow label="Outstanding" value={doc.amountOutstanding} testId="invoice-outstanding" />
        </BillTotals>
      </div>
    </article>
  );
}
