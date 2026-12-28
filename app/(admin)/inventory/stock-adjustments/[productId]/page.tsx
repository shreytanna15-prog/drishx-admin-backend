"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  Search,
  Snowflake,
  Upload,
} from "lucide-react";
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
  importStockCheckCountWorkbookRequest,
  type CatalogStockCheckSession,
  type StockCheckCountImportResult,
} from "@/app/lib/admin-stock";
import {
  fetchPowerWiseVariants,
  findSheetSession,
  powerWiseAxisLabel,
  type PowerWiseVariantRow,
} from "@/app/lib/admin-power-wise-stock";
import {
  addToFreezeCart,
  FREEZE_CART_EVENT,
  isInFreezeCart,
  removeFromFreezeCart,
} from "@/app/lib/freeze-cart-storage";

function formatAdditions(adds: number[]) {
  if (adds.length === 0) return "—";
  return adds.map((n) => n.toFixed(2)).join(", ");
}

function formatEyes(eyes: string[]) {
  if (eyes.length === 0) return "—";
  return eyes.join(", ");
}

function sheetFrozen(
  sessions: CatalogStockCheckSession[],
  productId: string,
  row: PowerWiseVariantRow
) {
  return findSheetSession(sessions, productId, row);
}

export default function StockAdjustmentsVariantsPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const productId =
    typeof params.productId === "string" ? params.productId : "";
  const freezeSessionId = searchParams.get("freezeSession");
  const importVariantId = searchParams.get("importVariant");

  const [productName, setProductName] = useState("");
  const [familyCode, setFamilyCode] = useState("");
  const [variants, setVariants] = useState<PowerWiseVariantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [axisFilter, setAxisFilter] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [cartTick, setCartTick] = useState(0);
  const [activeSessions, setActiveSessions] = useState<
    CatalogStockCheckSession[]
  >([]);

  const [importingId, setImportingId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] =
    useState<StockCheckCountImportResult | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const loadActive = useCallback(async () => {
    try {
      const res = await fetchCatalogStockCheckSessions({
        activeOnly: true,
        limit: 100,
      });
      setActiveSessions(
        res.items.filter((s) => s.productId === productId)
      );
    } catch {
      // Non-critical
    }
  }, [productId]);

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
    void loadActive();
  }, [load, loadActive]);

  useEffect(() => {
    const bump = () => setCartTick((n) => n + 1);
    window.addEventListener(FREEZE_CART_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(FREEZE_CART_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);

  useEffect(() => {
    if (!importVariantId || !freezeSessionId) return;
    const row = variants.find((v) => v.variantIds.includes(importVariantId));
    const input = fileInputRefs.current[row?.id ?? importVariantId];
    if (input) {
      // Hint: focus the import for the deep-linked sheet
      input.scrollIntoView?.({ block: "center" });
    }
  }, [importVariantId, freezeSessionId, variants]);

  async function onImportFile(row: PowerWiseVariantRow, file: File) {
    if (!productId) return;
    setImportingId(row.id);
    setImportError(null);
    setImportResult(null);
    try {
      const result = await importStockCheckCountWorkbookRequest({
        file,
        productId,
        variantId: row.id,
        freezeSessionId: freezeSessionId || undefined,
      });
      setImportResult(result);
      void load();
      void loadActive();
    } catch (err) {
      setImportError(
        err instanceof AdminApiError ? err.message : "Import failed."
      );
    } finally {
      setImportingId(null);
      const input = fileInputRefs.current[row.id];
      if (input) input.value = "";
    }
  }

  return (
    <AdminPage
      title={productName || "Adjustment matrix"}
      subtitle="One row per power range + axis. Open a sheet to edit, or import a filled Stock Check Excel on a row."
    >
      {freezeSessionId ? (
        <div className="mb-4 rounded-lg border border-(--brand-primary)/40 bg-(--brand-primary)/10 px-4 py-3 text-sm text-(--brand-text)">
          Sheet frozen (resolving) — import diffs for this freeze, then{" "}
          <Link
            href="/inventory/stock-checks/freeze-cart"
            className="font-semibold underline"
          >
            Complete freeze
          </Link>{" "}
          on the freeze cart.
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm" className="h-9">
          <Link href="/inventory/stock-adjustments">
            <ArrowLeft className="size-4" />
            Products
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm" className="h-9">
          <Link href="/inventory/stock-checks/freeze-cart">
            <Snowflake className="size-4" />
            Freeze cart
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

      {importError ? (
        <p className="mb-3 text-sm text-red-600">{importError}</p>
      ) : null}

      {importResult ? (
        <div className="mb-4 rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-4 py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-(--brand-text)">
              Import report
            </p>
            <p className="text-xs text-(--brand-text-muted)">
              {importResult.applied} applied · {importResult.skipped} skipped ·{" "}
              {importResult.errors.length} error
              {importResult.errors.length === 1 ? "" : "s"}
            </p>
          </div>
          {importResult.report.length === 0 &&
          importResult.errors.length === 0 ? (
            <p className="text-xs text-(--brand-text-muted)">
              No Counted cells differed from current Available.
            </p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-y-auto font-mono text-xs">
              {importResult.report.map((line) => (
                <li key={`${line.label}-${line.after}`}>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    M
                  </span>{" "}
                  {line.label}: {line.before} → {line.after} (Δ{" "}
                  {line.delta > 0 ? `+${line.delta}` : line.delta})
                </li>
              ))}
              {importResult.errors.map((err) => (
                <li key={`${err.label}-${err.error}`} className="text-red-600">
                  E {err.label}: {err.error}
                </li>
              ))}
            </ul>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 h-7"
            onClick={() => setImportResult(null)}
          >
            Dismiss
          </Button>
        </div>
      ) : null}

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
              {variants.map((row) => {
                void cartTick;
                const frozen = sheetFrozen(activeSessions, productId, row);
                const inCart = isInFreezeCart(productId, row.groupKey);
                const highlightImport =
                  !!importVariantId &&
                  row.variantIds.includes(importVariantId) &&
                  !!freezeSessionId;
                const openId = frozen?.seedVariantId ?? row.id;
                return (
                  <TableRow
                    key={row.groupKey}
                    data-testid={row.skuGroupId ? "stock-group-row" : undefined}
                    className={
                      highlightImport
                        ? "bg-(--brand-primary)/8"
                        : undefined
                    }
                  >
                    <TableCell className="font-medium">
                      <div className="flex flex-wrap items-center gap-2">
                        {row.rangeLabel}
                        {!row.isActive ? (
                          <Badge variant="outline" className="text-[10px]">
                            Inactive
                          </Badge>
                        ) : null}
                        {frozen ? (
                          <Badge className="bg-(--brand-primary)/15 text-(--brand-primary) text-[10px]">
                            {frozen.status}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>{powerWiseAxisLabel(row)}</TableCell>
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
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {frozen ? null : inCart ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              removeFromFreezeCart(productId, row.groupKey);
                              setCartTick((n) => n + 1);
                            }}
                          >
                            Remove from cart
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              addToFreezeCart({
                                productId,
                                variantId: row.id,
                                groupKey: row.groupKey,
                                rangeLabel: row.rangeLabel,
                                axis: row.axis,
                                productName: productName || row.name,
                              });
                              setCartTick((n) => n + 1);
                            }}
                          >
                            <Snowflake className="size-3.5" />
                            Add to cart
                          </Button>
                        )}
                        <input
                          ref={(el) => {
                            fileInputRefs.current[row.id] = el;
                          }}
                          type="file"
                          accept=".xlsx,.xls"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void onImportFile(row, file);
                          }}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={importingId != null}
                          onClick={() => fileInputRefs.current[row.id]?.click()}
                        >
                          <Upload className="size-3.5" />
                          {importingId === row.id ? "Importing…" : "Import"}
                        </Button>
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={
                              freezeSessionId
                                ? `/inventory/stock-adjustments/${productId}/${openId}?freezeSession=${freezeSessionId}`
                                : `/inventory/stock-adjustments/${productId}/${openId}`
                            }
                          >
                            Open matrix
                            <ArrowRight className="size-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </AdminPage>
  );
}
