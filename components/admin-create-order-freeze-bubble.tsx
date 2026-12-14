"use client";

import { Snowflake, X } from "lucide-react";
import type { AdminCreateUiTab } from "@/app/lib/admin-create-order-session";
import type { AdminCatalogPowerHit } from "@/app/lib/admin-orders";

function powerShortLabel(power: AdminCatalogPowerHit): string {
  return [power.name || power.skuCode, `SPH ${power.sph.toFixed(2)}`, `CYL ${power.cyl.toFixed(2)}`]
    .filter(Boolean)
    .join(" · ");
}

type Props = {
  tab: AdminCreateUiTab;
  onDismissPower?: (powerId: string) => void;
};

/**
 * UI-only freeze bubble for powers staged in this admin create tab (not a DB hold).
 */
export function AdminCreateOrderFreezeBubble({ tab, onDismissPower }: Props) {
  const entries = Object.entries(tab.uiFreezeQty).filter(([, qty]) => qty > 0);
  if (entries.length === 0) return null;

  const powerById = new Map(tab.lines.map((l) => [l.powerId, l.power]));

  return (
    <aside
      className="fixed right-5 bottom-5 z-40 max-w-sm rounded-2xl border border-(--brand-primary)/40 bg-(--brand-card) p-4 shadow-[0_0_24px_color-mix(in_oklab,var(--brand-primary)_25%,transparent)]"
      aria-label="In-tab stock staging"
    >
      <div className="mb-2 flex items-center gap-2 text-sm font-bold text-(--brand-primary)">
        <Snowflake className="size-4" />
        In this tab (UI only)
      </div>
      <p className="mb-3 text-xs text-(--brand-text-muted)">
        Not reserved on the server until you place. Stock-check freeze can still block place.
      </p>
      <ul className="max-h-48 space-y-2 overflow-y-auto text-sm">
        {entries.map(([powerId, qty]) => {
          const power = powerById.get(powerId);
          const label = power ? powerShortLabel(power) : powerId;
          return (
            <li
              key={powerId}
              className="flex items-start justify-between gap-2 rounded-lg bg-(--brand-primary)/10 px-2 py-1.5"
            >
              <span className="text-(--brand-text)">
                <strong>{qty}</strong> × {label}
              </span>
              {onDismissPower ? (
                <button
                  type="button"
                  className="shrink-0 rounded-md p-0.5 text-(--brand-text-muted) hover:bg-(--brand-card) hover:text-(--brand-text)"
                  aria-label={`Clear staging for ${label}`}
                  onClick={() => onDismissPower(powerId)}
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}