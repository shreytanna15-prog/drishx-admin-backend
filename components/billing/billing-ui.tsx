"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const billingInputClass =
  "h-9 w-full rounded-lg border border-(--brand-input-border) bg-(--brand-input-bg) px-2.5 text-sm text-(--brand-text) outline-none placeholder:text-(--brand-placeholder) focus:border-(--brand-primary) disabled:opacity-60";

export const billingCardClass =
  "rounded-2xl border border-(--brand-card-border) bg-(--brand-card) shadow-(--brand-card-shadow)";

export function BillingField({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1 block text-xs font-semibold text-(--brand-label)">{label}</span>
      {children}
    </label>
  );
}

export function BillingError({
  error,
  onRetry,
}: {
  error: Error | string | null | undefined;
  onRetry?: () => void;
}) {
  if (!error) return null;
  return (
    <div className="auth-alert-error mb-3 flex flex-wrap items-center gap-3" role="alert">
      <span>{typeof error === "string" ? error : error.message}</span>
      {onRetry ? (
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}

export function BillingPager({
  page,
  hasMore,
  onPage,
}: {
  page: number;
  hasMore: boolean;
  onPage: (page: number) => void;
}) {
  if (page === 1 && !hasMore) return null;
  return (
    <div className="flex items-center justify-end gap-2 px-4 py-3 text-sm text-(--brand-text-muted)">
      <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span>Page {page}</span>
      <Button type="button" size="sm" variant="outline" disabled={!hasMore} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </div>
  );
}

export function useDebounced(value: string, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function money(value: number | string | null | undefined) {
  return inr.format(Number(value) || 0);
}
