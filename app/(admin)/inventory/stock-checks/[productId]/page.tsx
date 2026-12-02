"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ArrowRight, RefreshCw, Search } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { TableSkeleton } from "@/components/admin-skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  fetchCatalogStockCheckSessions,
  startCatalogStockCheckRequest,
  type CatalogStockCheckSession,
} from "@/app/lib/admin-stock";
import {
  fetchPowerWiseVariants,
  type PowerWiseVariantRow,
} from "@/app/lib/admin-power-wise-stock";

function formatAdditions(adds: number[]) {
  if (adds.length === 0) return "—";
  return adds.map((n) => n.toFixed(2)).join(", ");
}

function formatEyes(eyes: string[]) {
  if (eyes.length === 0) return "—";
  return eyes.join(", ");
}

export default function StockChecksVariantsPage() {
  const params = useParams();
  const productId =
    typeof params.productId === "string" ? params.productId : "";

  const [productName, setProductName] = useState("");
  const [familyCode, setFamilyCode] = useState("");
  const [variants, setVariants] = useState<PowerWiseVariantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [axisFilter, setAxisFilter] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);

  // Freeze-batch selection state (P0: UI only, API wired in P3)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [frozenSessions, setFrozenSessions] = useState<CatalogStockCheckSession[]>([]);
  const [freezeBusy, setFreezeBusy] = useState(false);

  const loadFrozenSessions = useCallback(async () => {
    try {
      const res = await fetchCatalogStockCheckSessions({ status: "OPEN", limit: 50 });
      setFrozenSessions(res.items.filter((s) => s.productId === productId));
    } catch {
      // Non-critical
    }
  }, [productId]);

  useEffect(() => {
    void loadFrozenSessions();
  }, [loadFrozenSessions]);

  const handleFreezeSelected = useCallback(async () => {
    if (selectedIds.size === 0) return;
    setFreezeBusy(true);
    try {
      await startCatalogStockCheckRequest({ productId, notes: "Freeze batch from Stock Checks" });
      setSelectedIds(new Set());
      await loadFrozenSessions();
    } catch {
      // Error handled by UI
    } finally {
      setFreezeBusy(false);
    }
  }, [selectedIds, productId, loadFrozenSessions]);

  const load = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    setError(null);
    try {
      const axis =
        axisFilter.trim() === "" ? undefined : Number(axisFilter.trim());
      const res = await fetchPowerWiseVariants(productId, {
        q: q.trim() || undefined,
        includeInactive,
        axis: axis != null && Number.isFinite(axis) ? axis : undefined,
      });
      setProductName(res.product.name);
      setFamilyCode(res.product.familyCode);
      setVariants(res.variants);
    } catch (err) {
      setError(
        err instanceof AdminApiError
          ? err.message
          : "Failed to load matrix sheets."
      );
      setVariants([]);
    } finally {
      setLoading(false);
    }
  }, [productId, q, axisFilter, includeInactive]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    if (selectedIds.size === variants.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(variants.map((v) => v.id)));
    }
  }, [variants, selectedIds.size]);

  return (
    <AdminPage
      title={productName || "Check matrix"}
      subtitle="One row per power range + axis. Select sheets to freeze, or open one for download."
    >
      {/* Freeze toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-(--brand-card-border) bg-(--brand-card) px-4 py-3">
        <span className="text-xs font-semibold text-(--brand-text-muted)">
          Freeze batch:
        </span>
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          disabled={selectedIds.size === 0 || freezeBusy}
          onClick={() => void handleFreezeSelected()}
        >
          {freezeBusy ? "Freezing…" : `Freeze selected (${selectedIds.size})`}
        </Button>
        {frozenSessions.length > 0 ? (
          <span className="text-xs text-(--brand-text-muted)">
            {frozenSessions.length} frozen batch{frozenSessions.length === 1 ? "" : "es"}
          </span>
        ) : null}
        {selectedIds.size > 0 ? (
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="ml-auto text-xs text-(--brand-text-muted) underline"
          >
            Clear selection
          </button>
        ) : null}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm" className="h-9">
          <Link href="/inventory/stock-checks">
            <ArrowLeft className="size-4" />
            Products
          </Link>
        </Button>
        {familyCode ? (
          <Badge variant="outline" className="text-[11px]">
            {familyCode}
          </Badge>
        ) : null}
        <div className="relative min-w-50 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-(--brand-text-muted)" />
          <Input
            className="h-9 pl-8"
            placeholder="Search range, axis, ADD…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Input
          className="h-9 w-24"
          placeholder="Axis"
          value={axisFilter}
          onChange={(e) => setAxisFilter(e.target.value)}
        />
        <label className="flex h-9 items-center gap-2 rounded-md border border-(--brand-card-border) bg-(--brand-card) px-3 text-xs font-medium text-(--brand-text)">
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(e) => setIncludeInactive(e.target.checked)}
          />
          Include inactive
        </label>
        <Button variant="outline" size="sm" className="h-9" onClick={() => void load()}>
          <RefreshCw className="size-4" />
          Refresh
        </Button>
      </div>

      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : loading ? (
        <TableSkeleton rows={8} />
      ) : variants.length === 0 ? (
        <div className="rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-6 py-12 text-center">
          <p className="text-sm text-(--brand-text-muted)">
            No power-range sheets match the current filters.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-(--brand-card-border) bg-(--brand-card)">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <input
                    type="checkbox"
                    checked={selectedIds.size === variants.length && variants.length > 0}
                    onChange={toggleSelectAll}
                    aria-label="Select all sheets"
                  />
                </TableHead>
                <TableHead>Power range</TableHead>
                <TableHead>Axis</TableHead>
                <TableHead>ADD columns</TableHead>
                <TableHead>Eye</TableHead>
                <TableHead>Variants</TableHead>
                <TableHead className="text-right">On-hand</TableHead>
                <TableHead className="text-right">Available</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {variants.map((row) => (
                <TableRow key={row.groupKey}>
                  <TableCell>
                    <input
                      type="checkbox"
                      checked={selectedIds.has(row.id)}
                      onChange={() => toggleSelect(row.id)}
                      aria-label={`Select ${row.rangeLabel}`}
                    />
                  </TableCell>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2">
                      {row.rangeLabel}
                      {!row.isActive ? (
                        <Badge variant="outline" className="text-[10px]">
                          Inactive
                        </Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>{row.axis ?? "—"}</TableCell>
                  <TableCell className="text-(--brand-text-muted)">
                    {formatAdditions(row.additions)}
                  </TableCell>
                  <TableCell className="text-(--brand-text-muted)">
                    {formatEyes(row.eyes)}
                  </TableCell>
                  <TableCell>{row.variantCount}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.totalOnHand}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                    {row.totalAvailable}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button asChild size="sm" variant="outline">
                      <Link
                        href={`/inventory/stock-checks/${productId}/${row.id}`}
                      >
                        Open matrix
                        <ArrowRight className="size-3.5" />
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </AdminPage>
  );
}
