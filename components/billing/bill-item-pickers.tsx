"use client";

import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { AdminModal } from "@/components/admin-modal";
import { AdminSelect } from "@/components/admin-select";
import { AdminCreateOrderShopBrowse } from "@/components/admin-create-order-shop-browse";
import type { AdminExtraItem } from "@/app/lib/admin-extra-items";
import type { AdminCatalogPowerHit, AdminCatalogQuickIndex } from "@/app/lib/admin-orders";
import { filterQuickPowers, quickProductKey } from "@/app/lib/catalog/catalog-power-match";
import type { UseApiQueryResult } from "@/app/lib/hooks/use-api-query";
import { useGetBillPowerSearch } from "@/app/lib/modules/billing/query/use-billing";
import { useGetExtraItems } from "@/app/lib/modules/extra-items/query/use-extra-items";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BillingError, BillingPager, billingInputClass, money, useDebounced } from "./billing-ui";

export function powerHitLabel(p: AdminCatalogPowerHit) {
  return [
    `SPH ${p.sph.toFixed(2)}`,
    `CYL ${p.cyl.toFixed(2)}`,
    p.axis != null ? `Axis ${p.axis}` : null,
    p.addition != null ? `ADD ${p.addition}` : null,
    p.eye,
  ]
    .filter(Boolean)
    .join(" · ");
}

const hitClass =
  "flex w-full items-center justify-between gap-4 rounded-lg border border-(--brand-card-border) bg-(--brand-input-bg) px-3.5 py-2.5 text-left text-sm text-(--brand-text) transition-colors hover:border-(--brand-primary) hover:bg-(--brand-primary)/8";

const selectTriggerClass =
  "h-9 min-w-0 w-full rounded-lg border border-(--brand-input-border) bg-(--brand-input-bg) px-2.5 text-sm data-[size=default]:h-9";

const selectContentClass = "z-[60] max-h-64 bg-(--popover) shadow-xl";

const statusSuccessClass =
  "rounded-lg border border-(--brand-success-border) bg-(--brand-success-bg) px-3 py-2 text-xs font-medium text-(--brand-success)";

const FAMILY_FILTERS = ["", "SV", "KT", "V2"] as const;

function formatSigned(n: number): string {
  return n >= 0 ? `+${n.toFixed(2)}` : n.toFixed(2);
}

function useQuickLensBrowser(
  quickIndex: UseApiQueryResult<AdminCatalogQuickIndex>,
  options: { alwaysShowResults: boolean; clearQueryOnPick?: boolean; onPick: (power: AdminCatalogPowerHit, qty: number) => void }
) {
  const [q, setQ] = useState("");
  const [familyCode, setFamilyCode] = useState("");
  const [productKey, setProductKey] = useState("");
  const [sph, setSph] = useState("");
  const [cyl, setCyl] = useState("");
  const [qty, setQty] = useState("2");
  const [added, setAdded] = useState("");

  const allItems = useMemo(() => quickIndex.data?.items ?? [], [quickIndex.data?.items]);
  const indexReady = Boolean(quickIndex.data && !quickIndex.data.truncated);
  const debouncedServerQ = useDebounced(q.trim(), 200);
  const useServerFallback = !indexReady && debouncedServerQ.length >= 2;
  const serverHits = useGetBillPowerSearch(debouncedServerQ, useServerFallback);

  const productOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of allItems) {
      if (familyCode && (item.familyCode ?? item.family) !== familyCode) continue;
      const key = quickProductKey(item);
      if (!map.has(key)) {
        map.set(key, `${item.name || item.base}${item.familyCode ? ` (${item.familyCode})` : ""}`);
      }
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [allItems, familyCode]);

  const { sphOptions, cylOptions } = useMemo(() => {
    const scoped = filterQuickPowers(allItems, { familyCode, productKey });
    const sphs = new Set<number>();
    const cyls = new Set<number>();
    const parsedSph = sph.trim() ? Number(sph.trim()) : null;
    for (const item of scoped) {
      sphs.add(item.sph);
      if (parsedSph === null || Math.abs(item.sph - parsedSph) < 0.001) {
        cyls.add(item.cyl);
      }
    }
    return {
      sphOptions: [...sphs].sort((a, b) => a - b),
      cylOptions: [...cyls].sort((a, b) => a - b),
    };
  }, [allItems, familyCode, productKey, sph]);

  const localItems = useMemo(() => {
    if (!indexReady) return [];
    const hasFilter = Boolean(q.trim() || familyCode || productKey || sph || cyl);
    if (!options.alwaysShowResults && !hasFilter) return [];
    return filterQuickPowers(allItems, { q, familyCode, productKey, sph, cyl }).slice(0, 40);
  }, [indexReady, options.alwaysShowResults, allItems, q, familyCode, productKey, sph, cyl]);

  const items = indexReady
    ? localItems
    : debouncedServerQ.length >= 2
      ? (serverHits.data?.items ?? [])
      : allItems.slice(0, 40);

  const parsedQty = Math.max(1, Math.round(Number(qty) || 2));

  const pick = (power: AdminCatalogPowerHit, pickQty = parsedQty) => {
    options.onPick(power, pickQty);
    setAdded(`Added ${pickQty} pcs of ${power.name || power.base} (${powerHitLabel(power)}).`);
    if (options.clearQueryOnPick) setQ("");
  };

  const resetFilters = () => {
    setQ("");
    setFamilyCode("");
    setProductKey("");
    setSph("");
    setCyl("");
  };

  const hasActiveFilter = Boolean(q.trim() || familyCode || productKey || sph || cyl);
  const loading = indexReady
    ? false
    : quickIndex.loading || (useServerFallback && (serverHits.loading || serverHits.refreshing));
  const error = indexReady ? null : (quickIndex.error ?? (useServerFallback ? serverHits.error : null));

  return {
    q,
    setQ,
    familyCode,
    setFamilyCode: (v: string) => {
      setFamilyCode(v);
      setProductKey("");
      setSph("");
      setCyl("");
    },
    productKey,
    setProductKey: (v: string) => {
      setProductKey(v);
      setSph("");
      setCyl("");
    },
    sph,
    setSph: (v: string) => {
      setSph(v);
      setCyl("");
    },
    cyl,
    setCyl,
    qty,
    setQty,
    parsedQty,
    added,
    items,
    productOptions,
    sphOptions,
    cylOptions,
    indexReady,
    totalLoaded: allItems.length,
    hasActiveFilter,
    loading,
    error,
    pick,
    resetFilters,
  };
}

type QuickBrowserState = ReturnType<typeof useQuickLensBrowser>;

function QuickLensFilterControls({
  browser,
  quickIndex,
  searchAriaLabel,
  searchPlaceholder,
  qtyAriaLabel,
  productAriaLabel,
  sphAriaLabel,
  cylAriaLabel,
  titleSlot,
  autoFocusSearch,
  clearOnEscape,
}: {
  browser: QuickBrowserState;
  quickIndex: UseApiQueryResult<AdminCatalogQuickIndex>;
  searchAriaLabel: string;
  searchPlaceholder: string;
  qtyAriaLabel: string;
  productAriaLabel: string;
  sphAriaLabel: string;
  cylAriaLabel: string;
  titleSlot?: React.ReactNode;
  autoFocusSearch?: boolean;
  clearOnEscape?: boolean;
}) {
  const productSelectOptions = useMemo(
    () => [
      { value: "", label: "All products" },
      ...browser.productOptions.map(([value, label]) => ({ value, label })),
    ],
    [browser.productOptions]
  );
  const sphSelectOptions = useMemo(
    () => [
      { value: "", label: "SPH: Any" },
      ...browser.sphOptions.map((v) => ({ value: String(v), label: `SPH ${formatSigned(v)}` })),
    ],
    [browser.sphOptions]
  );
  const cylSelectOptions = useMemo(
    () => [
      { value: "", label: "CYL: Any" },
      ...browser.cylOptions.map((v) => ({ value: String(v), label: `CYL ${formatSigned(v)}` })),
    ],
    [browser.cylOptions]
  );

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {titleSlot}
          {FAMILY_FILTERS.map((code) => (
            <Button
              key={code || "ALL"}
              type="button"
              size="sm"
              variant={browser.familyCode === code ? "default" : "outline"}
              className="h-8 rounded-lg px-3 text-xs"
              onClick={() => browser.setFamilyCode(code)}
            >
              {code || "All families"}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2.5 text-xs text-(--brand-text-muted)">
          <span className="tabular-nums">
            {quickIndex.loading
              ? "Loading catalog…"
              : `${browser.totalLoaded} in-stock`}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 rounded-lg px-3 text-xs"
            onClick={() => void quickIndex.refetch()}
            disabled={quickIndex.loading || quickIndex.refreshing}
            title="Refresh live catalog stock"
          >
            <RefreshCw className={cn("size-3.5", quickIndex.refreshing && "animate-spin")} />
            Refresh stock
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
        <div className="sm:col-span-9 md:col-span-10">
          <input
            className={billingInputClass}
            value={browser.q}
            onChange={(e) => browser.setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !browser.loading && browser.items.length > 0) {
                e.preventDefault();
                browser.pick(browser.items[0]!, browser.parsedQty);
              } else if (clearOnEscape && e.key === "Escape") {
                browser.resetFilters();
              }
            }}
            placeholder={searchPlaceholder}
            aria-label={searchAriaLabel}
            autoComplete="off"
            autoFocus={autoFocusSearch}
          />
        </div>
        <div className="flex items-center gap-1.5 sm:col-span-3 md:col-span-2">
          <span className="shrink-0 text-xs font-medium text-(--brand-label)">Qty</span>
          <input
            type="number"
            min={1}
            step={1}
            className={cn(billingInputClass, "text-center tabular-nums")}
            value={browser.qty}
            onChange={(e) => browser.setQty(e.target.value)}
            aria-label={qtyAriaLabel}
            title="Pieces to add"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
        <div className="sm:col-span-6">
          <AdminSelect
            value={browser.productKey}
            onValueChange={browser.setProductKey}
            options={productSelectOptions}
            aria-label={productAriaLabel}
            triggerClassName={selectTriggerClass}
            contentClassName={selectContentClass}
          />
        </div>
        <div className="sm:col-span-3">
          <AdminSelect
            value={browser.sph}
            onValueChange={browser.setSph}
            options={sphSelectOptions}
            aria-label={sphAriaLabel}
            triggerClassName={selectTriggerClass}
            contentClassName={selectContentClass}
          />
        </div>
        <div className="sm:col-span-3">
          <AdminSelect
            value={browser.cyl}
            onValueChange={browser.setCyl}
            options={cylSelectOptions}
            aria-label={cylAriaLabel}
            triggerClassName={selectTriggerClass}
            contentClassName={selectContentClass}
          />
        </div>
      </div>
    </div>
  );
}

function PowerHitRow({
  power,
  testId,
  onSelect,
}: {
  power: AdminCatalogPowerHit;
  testId: string;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={hitClass}
        data-testid={testId}
        data-power-id={power.id}
        onClick={onSelect}
      >
        <span className="min-w-0">
          <span className="block truncate font-semibold">{power.name || power.base}</span>
          <span className="block truncate text-xs text-(--brand-text-muted)">
            {power.skuCode} · {powerHitLabel(power)}
          </span>
        </span>
        <span className="shrink-0 text-right text-xs tabular-nums text-(--brand-text-muted)">
          <span className="block font-medium text-(--brand-text)">{money(power.price)} / pair</span>
          <span className="block">{power.available} pcs available</span>
        </span>
      </button>
    </li>
  );
}

/** Inline always-ready optical lens quick-add bar right above the bill items table. */
export function BillQuickLensBar({
  quickIndex,
  disabled,
  onPick,
}: {
  quickIndex: UseApiQueryResult<AdminCatalogQuickIndex>;
  disabled?: boolean;
  onPick: (power: AdminCatalogPowerHit, qty: number) => void;
}) {
  const browser = useQuickLensBrowser(quickIndex, {
    alwaysShowResults: false,
    clearQueryOnPick: true,
    onPick,
  });

  if (disabled) return null;

  return (
    <div className="space-y-2.5 rounded-xl border border-(--brand-card-border) bg-(--brand-card)/50 p-3">
      <QuickLensFilterControls
        browser={browser}
        quickIndex={quickIndex}
        searchAriaLabel="Quick add lens"
        searchPlaceholder="Type SKU, lens, or power (e.g. sv 1.56 -2.00 -0.50) — Enter adds top match"
        qtyAriaLabel="Quick add quantity"
        productAriaLabel="Filter product"
        sphAriaLabel="Filter SPH"
        cylAriaLabel="Filter CYL"
        titleSlot={<span className="mr-1 text-xs font-semibold text-(--brand-label)">Quick add lens</span>}
        clearOnEscape
      />

      {browser.added ? (
        <p className={statusSuccessClass} role="status">
          {browser.added}
        </p>
      ) : null}

      <BillingError error={browser.error} />

      {browser.hasActiveFilter ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-(--brand-text-muted)">
            <span>
              {browser.loading
                ? "Searching…"
                : `${browser.items.length} matching lens${browser.items.length === 1 ? "" : "es"}`}
            </span>
            <button
              type="button"
              className="underline hover:text-(--brand-text)"
              onClick={browser.resetFilters}
            >
              Clear
            </button>
          </div>
          {browser.items.length > 0 ? (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {browser.items.map((p) => (
                <PowerHitRow
                  key={p.id}
                  power={p}
                  testId="bill-quick-power-hit"
                  onSelect={() => browser.pick(p, browser.parsedQty)}
                />
              ))}
            </ul>
          ) : !browser.loading ? (
            <p className="text-xs text-(--brand-text-muted)">No in-stock lenses match that filter.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function BillLensPicker({
  open,
  onOpenChange,
  quickIndex,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quickIndex: UseApiQueryResult<AdminCatalogQuickIndex>;
  onPick: (power: AdminCatalogPowerHit, qty: number) => void;
}) {
  const browser = useQuickLensBrowser(quickIndex, {
    alwaysShowResults: true,
    onPick,
  });
  const [showLegacyWizard, setShowLegacyWizard] = useState(false);

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      title="Add lens"
      description="Filter instantly across all in-stock lenses or type multi-term power queries. Quantities are in pieces."
      size="xl"
      className="max-w-4xl"
    >
      <div className="space-y-3">
        {browser.added ? (
          <p className={cn(statusSuccessClass, "text-sm")} role="status">
            {browser.added}
          </p>
        ) : null}

        <QuickLensFilterControls
          browser={browser}
          quickIndex={quickIndex}
          searchAriaLabel="Search lens power"
          searchPlaceholder="Search SKU, product name, or power (e.g. sv -2.00 -0.50)"
          qtyAriaLabel="Lens quantity"
          productAriaLabel="Modal product filter"
          sphAriaLabel="Modal SPH filter"
          cylAriaLabel="Modal CYL filter"
          autoFocusSearch
        />

        <BillingError error={browser.error} />

        <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
          {browser.loading ? (
            <li className="text-sm text-(--brand-text-muted)">Loading catalog…</li>
          ) : browser.items.length === 0 ? (
            <li className="text-sm text-(--brand-text-muted)">No powers found.</li>
          ) : null}
          {browser.items.map((p) => (
            <PowerHitRow
              key={p.id}
              power={p}
              testId="bill-power-hit"
              onSelect={() => browser.pick(p, browser.parsedQty)}
            />
          ))}
        </ul>

        <div className="flex items-center justify-between border-t border-(--brand-card-border) pt-2.5">
          <button
            type="button"
            className="text-xs text-(--brand-text-muted) underline hover:text-(--brand-text)"
            onClick={() => setShowLegacyWizard((v) => !v)}
          >
            {showLegacyWizard ? "Hide shop browse wizard" : "Need card view? Browse shop step-by-step"}
          </button>
          {browser.hasActiveFilter ? (
            <button
              type="button"
              className="text-xs text-(--brand-text-muted) underline hover:text-(--brand-text)"
              onClick={browser.resetFilters}
            >
              Reset filters
            </button>
          ) : null}
        </div>
        {showLegacyWizard ? (
          <div className="pt-1">
            <AdminCreateOrderShopBrowse onPickPower={browser.pick} />
          </div>
        ) : null}
      </div>
    </AdminModal>
  );
}

export function BillExtraItemPicker({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (item: AdminExtraItem) => void;
}) {
  return (
    <AdminModal open={open} onOpenChange={onOpenChange} title="Add extra item" size="lg">
      <ExtraItemList onPick={onPick} />
    </AdminModal>
  );
}

function ExtraItemList({ onPick }: { onPick: (item: AdminExtraItem) => void }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [added, setAdded] = useState("");
  const search = useDebounced(q.trim());
  const list = useGetExtraItems({ q: search, page });
  const items = list.data?.items ?? [];
  return (
    <div className="space-y-3">
      <input
        className={billingInputClass}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
        }}
        placeholder="Search extra items"
        aria-label="Search extra items"
      />
      {added ? (
        <p className="text-sm text-emerald-200" role="status">
          {added}
        </p>
      ) : null}
      <BillingError error={list.error} onRetry={() => void list.refetch()} />
      {list.loading ? <p className="text-sm text-(--brand-text-muted)">Loading…</p> : null}
      {!list.loading && items.length === 0 ? (
        <p className="text-sm text-(--brand-text-muted)">No extra items found.</p>
      ) : null}
      <ul className="space-y-1">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={hitClass}
              data-testid="bill-extra-hit"
              onClick={() => {
                onPick(item);
                setAdded(`Added ${item.name}.`);
              }}
            >
              <span className="min-w-0">
                <span className="block font-semibold">{item.name}</span>
                <span className="block text-xs text-(--brand-text-muted)">
                  {[item.sku, `${item.available} ${item.unit} available`].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="shrink-0 text-sm">{money(item.sellingPrice)}</span>
            </button>
          </li>
        ))}
      </ul>
      <BillingPager page={page} hasMore={Boolean(list.data?.hasMore)} onPage={setPage} />
    </div>
  );
}
