"use client";

import { useState, type FormEvent } from "react";
import { PAYMENT_MODES } from "@/app/lib/admin-billing";
import { Button } from "@/components/ui/button";
import { BillingError, BillingField, billingInputClass, money } from "./billing-ui";

export type InvoicePaymentValues = { amount: number; mode: string; reference: string; notes: string };

export function InvoicePaymentForm({
  outstanding,
  pending,
  error,
  onSubmit,
}: {
  outstanding: number;
  pending: boolean;
  error: Error | null;
  onSubmit: (values: InvoicePaymentValues) => void;
}) {
  const [amount, setAmount] = useState(String(outstanding));
  const [mode, setMode] = useState("UPI");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const value = Math.round(Number(amount) * 100) / 100;
  const invalid =
    !(value > 0)
      ? "Enter an amount greater than zero."
      : value > outstanding
        ? `Amount cannot exceed the outstanding ${money(outstanding)}.`
        : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (invalid || pending) return;
    onSubmit({ amount: value, mode, reference: reference.trim(), notes: notes.trim() });
  }

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="invoice-payment-form">
      <BillingError error={error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <BillingField label="Amount">
          <input
            className={billingInputClass}
            type="number"
            min="0.01"
            max={outstanding}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </BillingField>
        <BillingField label="Payment mode">
          <select className={billingInputClass} value={mode} onChange={(e) => setMode(e.target.value)}>
            {PAYMENT_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </BillingField>
        <BillingField label="Reference">
          <input
            className={billingInputClass}
            placeholder="UTR, cheque no."
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </BillingField>
        <BillingField label="Notes">
          <input className={billingInputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </BillingField>
      </div>
      <p className="text-xs text-(--brand-text-muted)">
        {invalid ??
          (value < outstanding
            ? `Partial payment. ${money(outstanding - value)} will remain outstanding.`
            : "This settles the invoice in full.")}
      </p>
      <Button type="submit" disabled={pending || Boolean(invalid)}>
        {pending ? "Saving…" : "Save payment"}
      </Button>
    </form>
  );
}
