"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Snowflake } from "lucide-react";
import {
  FREEZE_CART_EVENT,
  readFreezeCart,
} from "@/app/lib/freeze-cart-storage";
import { fetchCatalogStockCheckSessions } from "@/app/lib/admin-stock";

/**
 * Accent floating entry to the freeze cart page.
 * Hidden when staging and active server freezes are both empty.
 */
export function FreezeCartBubble() {
  const [stagingCount, setStagingCount] = useState(0);
  const [frozenCount, setFrozenCount] = useState(0);

  const refreshStaging = useCallback(() => {
    setStagingCount(readFreezeCart().length);
  }, []);

  const refreshFrozen = useCallback(async () => {
    try {
      const res = await fetchCatalogStockCheckSessions({
        activeOnly: true,
        limit: 100,
      });
      setFrozenCount(res.total ?? res.items.length);
    } catch {
      // Non-critical for bubble
    }
  }, []);

  useEffect(() => {
    refreshStaging();
    void refreshFrozen();
    const onCart = () => refreshStaging();
    const onFocus = () => {
      refreshStaging();
      void refreshFrozen();
    };
    window.addEventListener(FREEZE_CART_EVENT, onCart);
    window.addEventListener("storage", onCart);
    window.addEventListener("focus", onFocus);
    const id = window.setInterval(() => void refreshFrozen(), 30_000);
    return () => {
      window.removeEventListener(FREEZE_CART_EVENT, onCart);
      window.removeEventListener("storage", onCart);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(id);
    };
  }, [refreshStaging, refreshFrozen]);

  if (stagingCount === 0 && frozenCount === 0) return null;

  return (
    <Link
      href="/inventory/stock-checks/freeze-cart"
      className="fixed right-5 bottom-5 z-50 flex items-center gap-3 rounded-full border border-(--brand-primary)/40 bg-(--brand-card) px-4 py-3 text-sm font-semibold text-(--brand-text) shadow-[0_0_24px_color-mix(in_oklab,var(--brand-primary)_35%,transparent)] transition hover:border-(--brand-primary) hover:shadow-[0_0_28px_color-mix(in_oklab,var(--brand-primary)_50%,transparent)]"
      aria-label={`Freeze cart: ${stagingCount} in cart, ${frozenCount} frozen`}
    >
      <span className="flex size-9 items-center justify-center rounded-full bg-(--brand-primary)/20 text-(--brand-primary)">
        <Snowflake className="size-4" />
      </span>
      <span className="pr-1 leading-tight">
        <span className="block text-(--brand-primary)">Freeze cart</span>
        <span className="block text-xs font-medium text-(--brand-text-muted)">
          {stagingCount} cart · {frozenCount} frozen
        </span>
      </span>
    </Link>
  );
}
