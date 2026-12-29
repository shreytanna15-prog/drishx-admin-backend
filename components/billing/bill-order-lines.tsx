"use client";

import { useState } from "react";
import Link from "next/link";
import { AdminWholesaleLinePick } from "@/components/admin-wholesale-line-pick";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AdminBillOrderLine, AdminOrder } from "@/app/lib/admin-orders";
import { usePickExtraItemLine } from "@/app/lib/modules/billing/mutation/use-billing-mutations";
import { billingCardClass, money } from "./billing-ui";

const PICKABLE = new Set(["PENDING", "PICKING", "PARTIALLY_FULFILLED", "AWAITING_PROCUREMENT"]);

function ExtraItemPick({
  orderId,
  line,
  disabled,
  onUpdated,
}: {
  orderId: string;
  line: AdminBillOrderLine;
  disabled: boolean;
  onUpdated: (order: AdminOrder) => void;
}) {
  const [value, setValue] = useState(String(line.pickedQuantity));
  const { mutate, pending, error } = usePickExtraItemLine(onUpdated);
  const target = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(target) && target >= 0 && target <= line.reservedQuantity;
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !disabled && !pending) void mutate({ orderId, lineId: line.id, pickedQuantity: target });
      }}
    >
      <input
        type="number"
        min={0}
        max={line.reservedQuantity}
        step={1}
        value={value}
        disabled={disabled || pending}
        onChange={(e) => setValue(e.target.value)}
        aria-label={`Picked quantity for ${line.name}`}
        className="w-16 rounded-md border border-(--brand-input-border) bg-(--brand-input-bg) px-2 py-1 text-sm text-(--brand-text)"
      />
      <button
        type="submit"
        disabled={!valid || disabled || pending || target === line.pickedQuantity}
        className="text-xs font-semibold text-(--brand-link) hover:underline disabled:opacity-50"
      >
        {pending ? "Saving…" : "Save"}
      </button>
      {error ? (
        <span role="alert" className="text-xs text-(--brand-danger)">
          {error.message}
        </span>
      ) : null}
    </form>
  );
}

export function BillOrderLines({ order, onUpdated }: { order: AdminOrder; onUpdated: (order: AdminOrder) => void }) {
  const disabled = !PICKABLE.has(order.status);
  return (
    <section className={`${billingCardClass} overflow-hidden`} data-testid="bill-order-lines">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--brand-card-border) px-5 py-4 sm:px-6">
        <h2 className="text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">Bill items</h2>
        {order.invoice ? (
          <Link
            href={`/finance/invoices/${order.invoice.id}`}
            className="text-sm font-semibold text-(--brand-link) hover:underline"
          >
            Open bill {order.invoice.invoiceNumber}
          </Link>
        ) : null}
      </div>
      <Table>
        <TableHeader>
          <TableRow className="border-(--brand-card-border) hover:bg-transparent">
            <TableHead className="text-(--brand-label)">Item</TableHead>
            <TableHead className="text-(--brand-label)">Qty</TableHead>
            <TableHead className="text-(--brand-label)">Reserved</TableHead>
            <TableHead className="text-(--brand-label)">Picked</TableHead>
            <TableHead className="text-(--brand-label)">Total incl. GST</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(order.billLines ?? []).map((line) => (
            <TableRow key={line.id} className="border-(--brand-card-border)">
              <TableCell className="whitespace-normal text-(--brand-text)">
                <div className="font-semibold">{line.name}</div>
                {line.powerLabel || line.description ? (
                  <div className="text-xs text-(--brand-text-muted)">{line.powerLabel || line.description}</div>
                ) : null}
                {line.needsProcurement && line.reservedQuantity < line.quantity ? (
                  <div className="mt-0.5 text-xs text-[#60a5fa]">Needs procurement</div>
                ) : null}
              </TableCell>
              <TableCell className="text-(--brand-text)">
                {line.quantity} {line.unitLabel}
              </TableCell>
              <TableCell className="text-(--brand-text)">{line.reservedQuantity}</TableCell>
              <TableCell className="text-(--brand-text)">
                {line.kind === "LENS" ? (
                  <AdminWholesaleLinePick
                    key={`${line.id}:${line.pickedQuantity}`}
                    orderId={order.id}
                    lineId={line.id}
                    pickedQuantity={line.pickedQuantity}
                    reservedQuantity={line.reservedQuantity}
                    disabled={disabled}
                    onUpdated={onUpdated}
                  />
                ) : (
                  <ExtraItemPick
                    key={`${line.id}:${line.pickedQuantity}`}
                    orderId={order.id}
                    line={line}
                    disabled={disabled}
                    onUpdated={onUpdated}
                  />
                )}
              </TableCell>
              <TableCell className="font-semibold text-(--brand-text)">{money(line.lineTotal)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
