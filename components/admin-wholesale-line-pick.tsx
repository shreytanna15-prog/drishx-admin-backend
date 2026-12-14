"use client";

import { useState } from "react";
import { usePickWholesaleLine } from "@/app/lib/modules/orders/mutation/use-pick-wholesale-line";
import type { AdminOrder } from "@/app/lib/admin-orders";

export function AdminWholesaleLinePick({
  orderId,
  lineId,
  pickedQuantity,
  reservedQuantity,
  disabled,
  onUpdated,
}: {
  orderId: string;
  lineId: string;
  pickedQuantity: number;
  reservedQuantity: number;
  disabled: boolean;
  onUpdated: (order: AdminOrder) => void;
}) {
  const [value, setValue] = useState(String(pickedQuantity));
  const { mutate, pending, error } = usePickWholesaleLine({ onSuccess: onUpdated });
  const target = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(target) && target >= 0 && target <= reservedQuantity;

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !disabled && !pending) {
          void mutate({ orderId, lineId, pickedQuantity: target });
        }
      }}
    >
      <input
        type="number"
        min={0}
        max={reservedQuantity}
        step={1}
        required
        value={value}
        disabled={disabled || pending}
        onChange={(event) => setValue(event.target.value)}
        aria-label="Picked quantity for this power"
        className="w-16 rounded-md border border-(--brand-input-border) bg-(--brand-input-bg) px-2 py-1 text-sm text-(--brand-text)"
      />
      <button
        type="submit"
        disabled={!valid || disabled || pending || target === pickedQuantity}
        className="text-xs font-semibold text-(--brand-link) hover:underline disabled:opacity-50"
      >
        {pending ? "Saving…" : "Save"}
      </button>
      {error ? <span role="alert" className="text-xs text-(--brand-danger)">{error.message}</span> : null}
    </form>
  );
}
