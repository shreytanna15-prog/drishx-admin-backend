"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { AdminConfirmDialog } from "@/components/admin-confirm-dialog";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { Button } from "@/components/ui/button";
import { AdminApiError } from "@/app/lib/admin-api";
import type { BillPayload, BillQuotePayload } from "@/app/lib/admin-billing";
import type { CreateOrderCustomerCandidate } from "@/app/lib/admin-create-order-eligibility";
import { addBillDays, parseBillDate } from "@/app/lib/billing/bill-dates";
import { priceBill } from "@/app/lib/billing/bill-pricing";
import type { BillCompany, BillContext, BillParty, SavedBill } from "@/app/lib/billing/bill-types";
import { INDIAN_STATES } from "@/app/lib/finance/place-of-supply";
import type { ResolvedPricingTier } from "@/app/lib/finance/pricing-tier-math";
import { useSaveBill } from "@/app/lib/modules/billing/mutation/use-billing-mutations";
import { useGetBillContext, useGetBillPowerQuickIndex, useGetBillQuote } from "@/app/lib/modules/billing/query/use-billing";
import { cn } from "@/lib/utils";
import { BillCustomerPanel } from "./bill-customer-panel";
import { BillHeader, BillSectionTitle, BillTotals, EMPTY_TOTALS } from "./bill-document";
import {
  addDraftLine,
  draftFromExtra,
  draftFromPower,
  draftFromSaved,
  metaFromQuote,
  resolveDraftLine,
  type DraftLine,
  type LineMeta,
} from "./bill-draft";
import { BillExtraItemPicker, BillLensPicker, BillQuickLensBar, powerHitLabel } from "./bill-item-pickers";
import { BillLineRow } from "./bill-line-row";
import { BillingError, BillingField, billingCardClass, billingInputClass } from "./billing-ui";

const BASE_TIER: ResolvedPricingTier = { id: "", code: "D", discountPercent: 0, isBase: true };
const textareaClass = cn(billingInputClass, "h-auto min-h-16 py-2");
const COLUMNS = ["#", "Item", "Description", "HSN", "GST", "Quantity", "Unit price", "Discount", "Total", ""];

export function BillEditor({ saved }: { saved?: SavedBill }) {
  const [customer, setCustomer] = useState<CreateOrderCustomerCandidate | null>(null);
  const [date, setDate] = useState<string | undefined>(undefined);
  const customerId = saved?.customerId ?? customer?.id ?? null;
  const context = useGetBillContext(customerId, date);

  if (!context.data) {
    return context.error ? (
      <BillingError error={context.error} onRetry={() => void context.refetch()} />
    ) : (
      <DetailSkeleton cards={3} />
    );
  }
  if (saved && !saved.canEdit) {
    return (
      <div className={cn(billingCardClass, "space-y-3 p-5")}>
        <p className="text-sm text-(--brand-text)">{saved.lockReason ?? "This bill cannot be edited."}</p>
        <Link href={`/finance/invoices/${saved.invoiceId}`} className="text-sm font-semibold text-(--brand-link) hover:underline">
          Back to bill
        </Link>
      </div>
    );
  }
  return (
    <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 2xl:order-2">
        <BillCustomerPanel
          customer={customer}
          onSelectCustomer={setCustomer}
          fixedCustomer={
            saved ? { id: saved.customerId, name: saved.customer.name, invoiceId: saved.invoiceId } : undefined
          }
        />
      </div>
      <div className="min-w-0">
        <BillingError error={context.error} onRetry={() => void context.refetch()} />
        <BillForm
          context={context.data}
          customerId={customerId}
          saved={saved}
          onDateChange={(d) => !saved && parseBillDate(d) && setDate(d)}
        />
      </div>
    </div>
  );
}

function PartyFields({
  prefix,
  party,
  onChange,
}: {
  prefix: string;
  party: BillParty;
  onChange: (patch: Partial<BillParty>) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <BillingField label="Name" className="sm:col-span-2">
        <input className={billingInputClass} aria-label={`${prefix} name`} value={party.name} onChange={(e) => onChange({ name: e.target.value })} />
      </BillingField>
      <BillingField label="Address" className="sm:col-span-2">
        <textarea className={textareaClass} aria-label={`${prefix} address`} value={party.address} onChange={(e) => onChange({ address: e.target.value })} />
      </BillingField>
      <BillingField label="GSTIN">
        <input className={billingInputClass} aria-label={`${prefix} GSTIN`} value={party.gstin} onChange={(e) => onChange({ gstin: e.target.value.toUpperCase() })} />
      </BillingField>
      <BillingField label="Phone">
        <input className={billingInputClass} aria-label={`${prefix} phone`} value={party.phone} onChange={(e) => onChange({ phone: e.target.value })} />
      </BillingField>
      <BillingField label="Email" className="sm:col-span-2">
        <input className={billingInputClass} aria-label={`${prefix} email`} value={party.email} onChange={(e) => onChange({ email: e.target.value })} />
      </BillingField>
    </div>
  );
}

function BillForm({
  context,
  customerId,
  saved,
  onDateChange,
}: {
  context: BillContext;
  customerId: string | null;
  saved?: SavedBill;
  onDateChange: (date: string) => void;
}) {
  const router = useRouter();
  const [requestId] = useState(() =>
    typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const [invoiceNumber, setInvoiceNumber] = useState<string | null>(null);
  const [billDate, setBillDate] = useState(saved?.billDate ?? context.billDate);
  const [dueDateEdit, setDueDateEdit] = useState<string | null>(saved?.dueDate ?? null);
  const [company, setCompany] = useState<BillCompany>(() => {
    if (saved) return saved.company;
    const { name, tradeName, gstin, address, phone, email } = context.company;
    return { name, tradeName, gstin, address, phone, email };
  });
  const [editCompany, setEditCompany] = useState(false);
  // Customer edits belong to one customer, so switching customers starts fresh.
  const [partyEdit, setPartyEdit] = useState<{ id: string; patch: Partial<BillParty> } | null>(null);
  const [posEdit, setPosEdit] = useState<{ id: string; code: string } | null>(
    saved ? { id: saved.customerId, code: saved.placeOfSupplyCode } : null
  );
  const [footerNotes, setFooterNotes] = useState(saved?.footerNotes ?? context.footerNotes);
  const [bankDetails, setBankDetails] = useState(saved?.bankDetails ?? context.bankDetails);
  const [notes, setNotes] = useState(saved?.notes ?? "");
  const [deliveryServiceId, setDeliveryServiceId] = useState(saved?.deliveryServiceId ?? "");
  const [stockMode, setStockMode] = useState<"LIVE" | "NON_LIVE">(saved?.stockMode ?? "LIVE");
  const [reason, setReason] = useState("");
  const [lines, setLines] = useState<DraftLine[]>(() => saved?.lines.map(draftFromSaved) ?? []);
  const [metas, setMetas] = useState<Record<string, LineMeta>>({});
  const [picker, setPicker] = useState<"LENS" | "EXTRA" | null>(null);
  const [confirmCost, setConfirmCost] = useState(false);

  const ctxCustomer = context.customer?.id === customerId ? context.customer : null;
  const baseParty = saved?.customer ?? ctxCustomer?.party ?? null;
  const party = baseParty ? { ...baseParty, ...(partyEdit?.id === customerId ? partyEdit.patch : {}) } : null;
  const dueDate = dueDateEdit ?? addBillDays(billDate, context.paymentTermsDays);
  const defaultNumber = saved?.invoiceNumber ?? context.nextInvoiceNumber;
  const numberValue = invoiceNumber ?? defaultNumber;
  const selectedPos = posEdit && posEdit.id === customerId ? posEdit.code : null;
  const tier = saved?.tier ?? ctxCustomer?.tier ?? BASE_TIER;
  const itemsLocked = Boolean(saved && !saved.canEditItems);

  const profiles = useMemo(() => new Map(context.gstProfiles.map((p) => [p.id, p])), [context.gstProfiles]);
  const resolved = useMemo(
    () =>
      lines.map((l) => {
        const live = metas[l.key];
        const meta = l.fallback.confirmed
          ? live
            ? { ...l.fallback, available: live.available }
            : l.fallback
          : (live ?? l.fallback);
        return resolveDraftLine(l, meta, profiles, tier);
      }),
    [lines, metas, profiles, tier]
  );
  const linesValid = resolved.length > 0 && resolved.every((l) => !l.error);
  const lineInputs = resolved.map((l) => l.input);

  const quotePayload: BillQuotePayload | null =
    customerId && linesValid
      ? {
          customerId,
          invoiceId: saved?.invoiceId ?? null,
          placeOfSupplyCode: selectedPos,
          customerGstin: party?.gstin || null,
          lines: lineInputs,
        }
      : null;
  const quoteKey = quotePayload ? JSON.stringify(quotePayload) : "";
  const structureKey = `${customerId ?? ""}:${selectedPos ?? ""}:${lines.map((l) => l.key).join(",")}`;
  const lastStructureRef = useRef("");
  const [debouncedKey, setDebouncedKey] = useState("");
  useEffect(() => {
    if (!quoteKey) {
      lastStructureRef.current = "";
      const t = window.setTimeout(() => setDebouncedKey(""), 0);
      return () => window.clearTimeout(t);
    }
    const immediate = structureKey !== lastStructureRef.current;
    if (immediate) lastStructureRef.current = structureKey;
    const t = window.setTimeout(() => setDebouncedKey(quoteKey), immediate ? 0 : 350);
    return () => window.clearTimeout(t);
  }, [quoteKey, structureKey]);
  const debouncedPayload = useMemo(
    () => (debouncedKey ? (JSON.parse(debouncedKey) as BillQuotePayload) : null),
    [debouncedKey]
  );
  const quote = useGetBillQuote(debouncedPayload, ({ payload, quote: q }) => {
    setMetas((prev) => {
      const next = { ...prev };
      q.lines.forEach((line, i) => {
        const key = `${line.kind}:${line.itemId}`;
        const sent = payload.lines[i]!;
        const base = prev[key];
        const meta = metaFromQuote(line);
        // Keep the item's own defaults when this quote echoed an override.
        if (base && sent.description != null) meta.description = base.description;
        if (base && (sent.gstProfileId || sent.hsnCode || sent.gstRatePercent != null)) {
          meta.gstProfileId = base.gstProfileId;
          meta.gstProfileName = base.gstProfileName;
          meta.hsnCode = base.hsnCode;
          meta.gstRatePercent = base.gstRatePercent;
        }
        next[key] = meta;
      });
      return next;
    });
  });
  const confirmed = quote.data && quote.data.key === quoteKey && !quote.error ? quote.data.quote : null;
  const lastQuote = quote.data?.payload.customerId === customerId ? quote.data?.quote : undefined;

  const posCode = selectedPos ?? lastQuote?.placeOfSupply.placeOfSupplyCode ?? ctxCustomer?.placeOfSupplyCode ?? "";
  const isInterState = confirmed
    ? confirmed.placeOfSupply.isInterState
    : saved && posCode === saved.placeOfSupplyCode
      ? saved.isInterState
      : Boolean(posCode && context.company.stateCode && posCode !== context.company.stateCode);

  const preview = useMemo(() => {
    if (!linesValid) return null;
    try {
      return priceBill(resolved.map((l) => l.priceInput), tier, isInterState);
    } catch {
      return null;
    }
  }, [linesValid, resolved, tier, isInterState]);
  const priced = confirmed?.totals ?? preview?.totals ?? null;
  const totals = priced ?? EMPTY_TOTALS;
  const belowCost = confirmed?.belowCost ?? preview?.belowCost ?? false;
  const adjusted = confirmed?.adjusted ?? preview?.adjusted ?? false;

  const save = useSaveBill({
    onSuccess: (result) => router.push(`/finance/invoices/${result.invoiceId}`),
    onError: (error) => {
      const code = error instanceof AdminApiError ? error.code : null;
      setConfirmCost(code === "BELOW_COST_CONFIRM_REQUIRED");
      if (code === "PRICE_CHANGED") void quote.refetch();
    },
  });

  function submit(belowCostConfirmed: boolean) {
    if (!customerId || !party) return;
    const custom = invoiceNumber?.trim();
    const payload: BillPayload = {
      customerId,
      requestId: saved ? null : requestId,
      invoiceNumber: custom && custom !== defaultNumber ? custom : null,
      billDate,
      dueDate,
      placeOfSupplyCode: selectedPos,
      company,
      customer: party,
      footerNotes,
      bankDetails,
      stockMode,
      notes: notes.trim() || null,
      deliveryServiceId: deliveryServiceId || null,
      adjustmentReason: reason.trim() || null,
      belowCostConfirmed,
      updatedAt: saved?.updatedAt ?? null,
      lines: resolved.map((l) => ({ ...l.input, expectedListPrice: l.meta.listPrice })),
    };
    void save.mutate({ invoiceId: saved?.invoiceId, payload });
  }

  const updateLine = (key: string, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = (line: DraftLine) => setLines((prev) => addDraftLine(prev, line));
  const defaultTax = context.gstProfiles.find((p) => p.isDefault);
  const quickIndex = useGetBillPowerQuickIndex(!itemsLocked);
  const dateError = dueDate < billDate ? "Due date cannot be before the bill date." : null;
  const eligibility = saved ? null : ctxCustomer?.eligibilityError;
  const canSave = Boolean(customerId && party && linesValid && confirmed && !dateError && !eligibility && !save.pending);
  const saveError = confirmCost ? null : save.error;

  return (
    <>
    <form
      className={cn(billingCardClass, "space-y-5 p-4 sm:p-6")}
      data-testid="bill-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        if (belowCost) setConfirmCost(true);
        else submit(false);
      }}
    >
      <BillHeader
        company={
          editCompany ? (
            <div className="space-y-2">
              <PartyFields prefix="Company" party={company} onChange={(p) => setCompany((c) => ({ ...c, ...p }))} />
              <BillingField label="Trade name">
                <input
                  className={billingInputClass}
                  value={company.tradeName}
                  onChange={(e) => setCompany((c) => ({ ...c, tradeName: e.target.value }))}
                />
              </BillingField>
              <Button type="button" size="sm" variant="outline" onClick={() => setEditCompany(false)}>
                Done
              </Button>
            </div>
          ) : (
            <div className="text-(--brand-text)">
              <p className="text-lg font-extrabold">{company.name}</p>
              {company.tradeName && company.tradeName !== company.name ? <p className="text-sm">{company.tradeName}</p> : null}
              <div className="mt-1 space-y-0.5 text-sm text-(--brand-text-muted)">
                {company.address ? <p className="whitespace-pre-line">{company.address}</p> : null}
                {company.phone ? <p>Phone: {company.phone}</p> : null}
                {company.email ? <p className="break-all">Email: {company.email}</p> : null}
                <p>GSTIN: {company.gstin || "—"}</p>
              </div>
              <button type="button" className="mt-1 text-xs font-semibold text-(--brand-link) hover:underline" onClick={() => setEditCompany(true)}>
                Edit company details for this bill
              </button>
            </div>
          )
        }
        meta={
          <div className="space-y-2">
            <BillingField label="Invoice number">
              <input className={billingInputClass} value={numberValue} maxLength={40} onChange={(e) => setInvoiceNumber(e.target.value)} />
            </BillingField>
            <BillingField label="Bill date">
              <input
                type="date"
                required
                className={billingInputClass}
                value={billDate}
                onChange={(e) => {
                  setBillDate(e.target.value);
                  onDateChange(e.target.value);
                }}
              />
            </BillingField>
            <BillingField label="Due date">
              <input type="date" required min={billDate} className={billingInputClass} value={dueDate} onChange={(e) => setDueDateEdit(e.target.value)} />
            </BillingField>
            {dateError ? <p className="text-xs text-red-400">{dateError}</p> : null}
          </div>
        }
      />

      <div className="grid gap-5 md:grid-cols-[1fr_minmax(0,18rem)]">
        <div className="min-w-0">
          <BillSectionTitle>Bill To</BillSectionTitle>
          {party && customerId ? (
            <PartyFields
              prefix="Customer"
              party={party}
              onChange={(patch) =>
                setPartyEdit((prev) => ({
                  id: customerId,
                  patch: { ...(prev?.id === customerId ? prev.patch : {}), ...patch },
                }))
              }
            />
          ) : (
            <p className="text-sm text-(--brand-text-muted)">
              {customerId ? "Loading customer…" : "Choose a customer in the customer panel."}
            </p>
          )}
          {eligibility ? <p className="mt-2 text-sm text-red-400">{eligibility}</p> : null}
        </div>
        <div className="space-y-2">
          <BillingField label="Place of supply">
            <select
              className={billingInputClass}
              value={posCode}
              disabled={!customerId}
              onChange={(e) => customerId && setPosEdit({ id: customerId, code: e.target.value })}
            >
              {posCode ? null : <option value="">Select state</option>}
              {INDIAN_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </BillingField>
          {posCode ? (
            <p className="text-xs text-(--brand-text-muted)">{isInterState ? "Inter-state (IGST)" : "Intra-state (CGST + SGST)"}</p>
          ) : null}
          <BillingField label="Lens stock mode">
            <select
              className={billingInputClass}
              value={stockMode}
              disabled={itemsLocked}
              onChange={(e) => setStockMode(e.target.value as "LIVE" | "NON_LIVE")}
            >
              <option value="LIVE">LIVE — available stock</option>
              <option value="NON_LIVE">NON_LIVE — procure shortage</option>
            </select>
          </BillingField>
          <BillingField label="Delivery service">
            <select className={billingInputClass} value={deliveryServiceId} onChange={(e) => setDeliveryServiceId(e.target.value)}>
              <option value="">None</option>
              {deliveryServiceId && !context.deliveryServices.some((s) => s.id === deliveryServiceId) ? (
                <option value={deliveryServiceId}>Current service</option>
              ) : null}
              {context.deliveryServices.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </BillingField>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={itemsLocked} onClick={() => setPicker("LENS")}>
            <Plus className="size-4" /> Add lens
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={itemsLocked} onClick={() => setPicker("EXTRA")}>
            <Plus className="size-4" /> Add extra item
          </Button>
          {itemsLocked ? (
            <span className="text-xs text-(--brand-text-muted)">
              Items and quantities are locked because fulfillment has started.
            </span>
          ) : null}
        </div>
        <BillQuickLensBar
          quickIndex={quickIndex}
          disabled={itemsLocked}
          onPick={(power, qty) => addLine(draftFromPower(power, qty, powerHitLabel(power), defaultTax))}
        />
        <div className="overflow-x-auto rounded-xl border border-(--brand-card-border)">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-(--brand-card-border) text-left text-xs text-(--brand-label)">
                {COLUMNS.map((c, i) => (
                  <th key={i} className={cn("px-2 py-2 font-semibold whitespace-nowrap", c === "Total" && "text-right")}>
                    {c || <span className="sr-only">Remove</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {resolved.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length} className="px-3 py-6 text-center text-(--brand-text-muted)">
                    Add a lens or an extra item to start this bill.
                  </td>
                </tr>
              ) : null}
              {resolved.map((line, i) => (
                <BillLineRow
                  key={line.draft.key}
                  index={i}
                  line={line}
                  total={priced?.lines[i]?.lineTotal ?? null}
                  profiles={context.gstProfiles}
                  tier={tier}
                  itemsLocked={itemsLocked}
                  stockMode={stockMode}
                  onChange={(patch) => updateLine(line.draft.key, patch)}
                  onRemove={() => setLines((prev) => prev.filter((l) => l.key !== line.draft.key))}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col gap-5 md:flex-row md:justify-between">
        <div className="min-w-0 flex-1 space-y-3">
          <BillingField label="Footer notes">
            <textarea className={textareaClass} value={footerNotes} maxLength={1000} onChange={(e) => setFooterNotes(e.target.value)} />
          </BillingField>
          <BillingField label="Bank details">
            <textarea className={textareaClass} value={bankDetails} maxLength={500} onChange={(e) => setBankDetails(e.target.value)} />
          </BillingField>
          <BillingField label="Order notes (optional)">
            <input className={billingInputClass} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
          </BillingField>
          {adjusted ? (
            <BillingField label="Price adjustment reason (optional)">
              <input
                className={billingInputClass}
                value={reason}
                maxLength={300}
                placeholder="Adjusted on bill"
                onChange={(e) => setReason(e.target.value)}
              />
            </BillingField>
          ) : null}
        </div>
        <div className="w-full md:max-w-xs">
          <BillTotals totals={totals} isInterState={isInterState} />
          <p className="mt-2 text-xs text-(--brand-text-muted)" data-testid="bill-quote-state">
            {!customerId
              ? "Choose a customer to confirm prices."
              : !linesValid
                ? ""
                : confirmed
                  ? "Prices confirmed."
                  : quote.error
                    ? ""
                    : "Confirming prices…"}
          </p>
        </div>
      </div>

      {belowCost ? (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          One or more prices are below purchase cost.
        </p>
      ) : null}
      <BillingError error={quote.error} onRetry={() => void quote.refetch()} />
      <BillingError error={saveError} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.push(saved ? `/finance/invoices/${saved.invoiceId}` : "/finance/invoices")}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canSave}>
          {save.pending ? "Saving…" : saved ? "Save changes" : "Save bill"}
        </Button>
      </div>
    </form>
      <BillLensPicker
        open={picker === "LENS"}
        onOpenChange={(o) => !o && setPicker(null)}
        quickIndex={quickIndex}
        onPick={(power, qty) => addLine(draftFromPower(power, qty, powerHitLabel(power), defaultTax))}
      />
      <BillExtraItemPicker
        open={picker === "EXTRA"}
        onOpenChange={(o) => !o && setPicker(null)}
        onPick={(item) => addLine(draftFromExtra(item))}
      />
      <AdminConfirmDialog
        open={confirmCost}
        title="Save below cost?"
        description="One or more prices on this bill are below purchase cost."
        confirmLabel="Save anyway"
        busy={save.pending}
        onConfirm={() => submit(true)}
        onCancel={() => setConfirmCost(false)}
      />
    </>
  );
}
