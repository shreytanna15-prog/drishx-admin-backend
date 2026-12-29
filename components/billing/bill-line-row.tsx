"use client";

import { Trash2 } from "lucide-react";
import type { GstProfileRef } from "@/app/lib/finance/gst-profile-rules";
import type { ResolvedPricingTier } from "@/app/lib/finance/pricing-tier-math";
import { cn } from "@/lib/utils";
import type { DraftLine, ResolvedLine } from "./bill-draft";
import { billingInputClass, money } from "./billing-ui";

const cell = "px-2 py-2 align-top";
const hint = "mt-1 block text-[11px] leading-tight text-(--brand-text-muted)";

export function BillLineRow({
  index,
  line,
  total,
  profiles,
  tier,
  itemsLocked,
  stockMode,
  onChange,
  onRemove,
}: {
  index: number;
  line: ResolvedLine;
  total: number | null;
  profiles: GstProfileRef[];
  tier: ResolvedPricingTier;
  itemsLocked: boolean;
  stockMode: "LIVE" | "NON_LIVE";
  onChange: (patch: Partial<DraftLine>) => void;
  onRemove: () => void;
}) {
  const { draft, meta, price } = line;
  const n = index + 1;
  const shortage = Math.max(0, (line.quantity || 0) - meta.available);
  const knownProfile = profiles.some((p) => p.id === line.gstProfileId);
  const defaultPrice = price?.defaultPrice ?? null;
  return (
    <tr className="border-b border-(--brand-card-border) last:border-b-0" data-testid="bill-line">
      <td className={`${cell} pt-4 text-(--brand-text-muted)`}>{n}</td>
      <td className={`${cell} min-w-40`}>
        <span className="block font-semibold text-(--brand-text)">{meta.itemName}</span>
        {meta.powerLabel ? <span className={hint}>{meta.powerLabel}</span> : null}
        <span className={hint}>
          {meta.available} {meta.unitLabel} available
        </span>
        {shortage > 0 ? (
          <span className="mt-1 block text-[11px] text-amber-300">
            {draft.kind === "LENS" && stockMode === "NON_LIVE"
              ? `${shortage} will be procured`
              : `Short by ${shortage}`}
          </span>
        ) : null}
        {line.error ? (
          <span className="mt-1 block text-[11px] text-red-400" role="alert">
            {line.error}
          </span>
        ) : null}
      </td>
      <td className={`${cell} min-w-36`}>
        <input
          className={billingInputClass}
          aria-label={`Line ${n} description`}
          value={line.description}
          maxLength={300}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </td>
      <td className={`${cell} w-24 min-w-24`}>
        <input
          className={billingInputClass}
          aria-label={`Line ${n} HSN`}
          inputMode="numeric"
          maxLength={8}
          value={line.hsnCode}
          onChange={(e) => onChange({ hsnCode: e.target.value })}
        />
      </td>
      <td className={`${cell} w-32 min-w-32 space-y-1`}>
        <select
          className={billingInputClass}
          aria-label={`Line ${n} GST profile`}
          value={knownProfile ? (line.gstProfileId ?? "") : ""}
          onChange={(e) => onChange({ gstProfileId: e.target.value || null, hsnCode: null, gstRatePercent: null })}
        >
          {knownProfile ? null : <option value="">{line.gstProfileName ?? "Custom"}</option>}
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.gstRatePercent}%)
            </option>
          ))}
        </select>
        <input
          className={billingInputClass}
          aria-label={`Line ${n} GST rate`}
          type="number"
          min={0}
          max={100}
          step="0.01"
          value={draft.gstRatePercent ?? String(line.gstRatePercent)}
          onChange={(e) => onChange({ gstRatePercent: e.target.value })}
        />
      </td>
      <td className={`${cell} w-24 min-w-24`}>
        <input
          className={billingInputClass}
          aria-label={`Line ${n} quantity`}
          type="number"
          min={1}
          step={1}
          disabled={itemsLocked}
          value={draft.quantity}
          onChange={(e) => onChange({ quantity: e.target.value })}
        />
        <span className={hint}>{meta.unitLabel}</span>
      </td>
      <td className={`${cell} w-32 min-w-32`}>
        <input
          className={billingInputClass}
          aria-label={`Line ${n} unit price`}
          type="number"
          min={0.01}
          max={meta.listPrice}
          step="0.01"
          value={draft.unitPrice ?? (defaultPrice == null ? "" : String(defaultPrice))}
          onChange={(e) => onChange({ unitPrice: e.target.value })}
        />
        <span className={hint}>
          per {meta.priceUnitLabel} · List {money(meta.listPrice)}
        </span>
        {draft.kind === "LENS" && tier.discountPercent > 0 ? (
          <span className={hint}>
            Tier {tier.code} −{tier.discountPercent}%
            {defaultPrice != null ? ` (${money(defaultPrice)})` : ""}
          </span>
        ) : null}
        {price?.belowCost ? <span className="mt-1 block text-[11px] text-amber-300">Below cost</span> : null}
      </td>
      <td className={`${cell} w-36 min-w-36`}>
        <div className="flex gap-1">
          <input
            className={billingInputClass}
            aria-label={`Line ${n} discount`}
            type="number"
            min={0}
            step="0.01"
            placeholder="0"
            value={draft.discount}
            onChange={(e) => onChange({ discount: e.target.value })}
          />
          <select
            className={cn(billingInputClass, "w-12 shrink-0 px-1")}
            aria-label={`Line ${n} discount type`}
            value={draft.discountMode}
            onChange={(e) => onChange({ discountMode: e.target.value as DraftLine["discountMode"] })}
          >
            <option value="PERCENT">%</option>
            <option value="AMOUNT">₹</option>
          </select>
        </div>
        {price && price.discountAmount > 0 ? <span className={hint}>−{money(price.discountAmount)}</span> : null}
      </td>
      <td className={`${cell} pt-4 text-right font-semibold whitespace-nowrap tabular-nums text-(--brand-text)`}>
        {total == null ? "—" : money(total)}
      </td>
      <td className={cell}>
        <button
          type="button"
          aria-label={`Remove line ${n}`}
          disabled={itemsLocked}
          onClick={onRemove}
          className="rounded-lg p-2 text-(--brand-text-muted) hover:text-red-400 disabled:opacity-40"
        >
          <Trash2 className="size-4" />
        </button>
      </td>
    </tr>
  );
}
