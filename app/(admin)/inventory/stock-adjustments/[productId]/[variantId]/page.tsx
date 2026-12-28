"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, Save } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { StockAdjustmentMatrixPanel } from "@/components/catalog/stock-adjustment-matrix-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminSelect } from "@/components/admin-select";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  createCatalogStockAdjustmentRequest,
  createBulkCatalogStockAdjustmentsRequest,
  fetchCatalogStockAdjustments,
  CATALOG_STOCK_ADJUSTMENT_REASONS,
  CATALOG_STOCK_ADJUSTMENT_REASON_LABELS,
  type CatalogStockAdjustment,
  type CatalogStockAdjustmentReasonCode,
} from "@/app/lib/admin-stock";
import {
  fetchPowerWiseVariantMatrix,
  downloadStockAdjustmentVariantExport,
  type PowerWiseVariantMatrix,
} from "@/app/lib/admin-power-wise-stock";

export default function StockAdjustmentMatrixPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const productId =
    typeof params.productId === "string" ? params.productId : "";
  const variantId =
    typeof params.variantId === "string" ? params.variantId : "";
  const freezeSessionId = searchParams.get("freezeSession");

  const [data, setData] = useState<PowerWiseVariantMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selection state (Stock Matrix–style bulk select)
  const [selectMode, setSelectMode] = useState(false);
  const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());
  const [cellQtys, setCellQtys] = useState<Record<string, string>>({});
  const [bulkQty, setBulkQty] = useState("");
  const [reasonCode, setReasonCode] =
    useState<CatalogStockAdjustmentReasonCode>("counting_error");
  const [reasonText, setReasonText] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"xlsx" | "pdf" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // History
  const [history, setHistory] = useState<CatalogStockAdjustment[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const load = useCallback(async () => {
    if (!productId || !variantId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPowerWiseVariantMatrix(productId, variantId, {
        followOpenSession: true,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof AdminApiError
          ? err.message
          : "Failed to load adjustment matrix."
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [productId, variantId]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetchCatalogStockAdjustments({ limit: 20 });
      setHistory(res.items);
    } catch {
      // Non-critical
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadHistory();
  }, [load, loadHistory]);

  const stockLeaves: Record<string, { available: number }> = {};
  if (data) {
    for (const [key, leaf] of Object.entries(data.leaves)) {
      stockLeaves[key] = { available: leaf.available };
    }
  }

  const handleToggleCell = useCallback((cellKey: string) => {
    setSelectedCells((prev) => {
      const next = new Set(prev);
      if (next.has(cellKey)) next.delete(cellKey);
      else next.add(cellKey);
      return next;
    });
  }, []);

  const handleToggleBatch = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    setSelectedCells((prev) => {
      const next = new Set(prev);
      const allSelected = keys.every((k) => next.has(k));
      if (allSelected) {
        for (const k of keys) next.delete(k);
      } else {
        for (const k of keys) next.add(k);
      }
      return next;
    });
  }, []);

  const handleCellQtyChange = useCallback((cellKey: string, value: string) => {
    setCellQtys((prev) => ({ ...prev, [cellKey]: value }));
  }, []);

  const dirtyQtyKeys = Object.keys(cellQtys).filter(
    (k) => cellQtys[k]?.trim() !== ""
  );
  const saveTargetCount = selectMode
    ? selectedCells.size
    : dirtyQtyKeys.length;

  const handleDownload = useCallback(
    async (format: "xlsx" | "pdf") => {
      if (!productId || !variantId) return;
      setExporting(format);
      setExportError(null);
      try {
        await downloadStockAdjustmentVariantExport(productId, variantId, format);
      } catch (err) {
        setExportError(
          err instanceof AdminApiError
            ? err.message
            : `Failed to download ${format.toUpperCase()}.`
        );
      } finally {
        setExporting(null);
      }
    },
    [productId, variantId]
  );

  const handleReset = useCallback(() => {
    setSelectedCells(new Set());
    setCellQtys({});
    setBulkQty("");
    setReasonCode("counting_error");
    setReasonText("");
    setSaveError(null);
    setSaveSuccess(null);
  }, []);

  const handleSave = useCallback(async () => {
    const targetKeys = selectMode
      ? [...selectedCells]
      : Object.keys(cellQtys).filter((k) => cellQtys[k]?.trim() !== "");
    if (targetKeys.length === 0) return;
    if (reasonCode === "other" && !reasonText.trim()) {
      setSaveError("Reason text is required when purpose is Other.");
      return;
    }
    if (selectMode && bulkQty.trim() === "") {
      setSaveError("Enter a new quantity to apply to the selected cells.");
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      // Same identity as Excel import: variantId + sph + cyl → server upserts.
      const items: Array<{
        variantId: string;
        sph: number;
        cyl: number;
        countedQty: number;
        reasonCode: string;
        reasonText?: string;
      }> = [];

      for (const cellKey of targetKeys) {
        const qty =
          selectMode && bulkQty.trim() !== ""
            ? Number(bulkQty)
            : Number(cellQtys[cellKey] ?? "");
        if (!Number.isFinite(qty) || qty < 0) continue;

        const parts = cellKey.split(":");
        const variantId = parts[0]?.trim() ?? "";
        const sph = Number(parts[1]);
        const cyl = Number(parts[2]);
        if (!variantId || !Number.isFinite(sph) || !Number.isFinite(cyl)) continue;

        items.push({
          variantId,
          sph,
          cyl,
          countedQty: qty,
          reasonCode,
          reasonText: reasonText.trim() || undefined,
        });
      }

      if (items.length === 0) {
        setSaveError("No valid quantities to save.");
        return;
      }

      if (items.length === 1) {
        await createCatalogStockAdjustmentRequest({
          ...items[0]!,
          freezeSessionId: freezeSessionId || undefined,
        });
      } else {
        await createBulkCatalogStockAdjustmentsRequest({
          items,
          freezeSessionId: freezeSessionId || undefined,
        });
      }

      setSaveSuccess(`${items.length} adjustment(s) applied.`);
      await load();
      await loadHistory();
      handleReset();
    } catch (err) {
      setSaveError(
        err instanceof AdminApiError ? err.message : "Failed to save adjustments."
      );
    } finally {
      setSaving(false);
    }
  }, [
    selectMode,
    selectedCells,
    cellQtys,
    bulkQty,
    reasonCode,
    reasonText,
    freezeSessionId,
    load,
    loadHistory,
    handleReset,
  ]);

  const meta = data
    ? [
        data.rangeLabel,
        data.axis != null ? `Axis ${data.axis}` : null,
        data.additions.length > 0
          ? `ADD ${data.additions.map((n) => n.toFixed(2)).join(", ")}`
          : null,
        data.eyes.length > 0 ? `Eye ${data.eyes.join(", ")}` : null,
        `${data.variantCount} variant${data.variantCount === 1 ? "" : "s"}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <AdminPage
      title={data?.name || "Adjustment matrix"}
      subtitle="Edit on-hand quantities. Use Bulk select for row/column multi-select."
    >
      {freezeSessionId ? (
        <div className="mb-4 rounded-lg border border-(--brand-primary)/40 bg-(--brand-primary)/10 px-4 py-3 text-sm text-(--brand-text)">
          Sheet frozen (resolving) — finish adjustments, then{" "}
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
          <Link
            href={
              freezeSessionId
                ? `/inventory/stock-adjustments/${productId}?freezeSession=${freezeSessionId}`
                : `/inventory/stock-adjustments/${productId}`
            }
          >
            <ArrowLeft className="size-4" />
            Sheets
          </Link>
        </Button>
        {data ? (
          <Badge variant="outline" className="text-[11px]">
            {data.family.code}
          </Badge>
        ) : null}
        {meta ? (
          <span className="text-xs text-(--brand-text-muted)">{meta}</span>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!data || exporting != null}
            onClick={() => void handleDownload("xlsx")}
          >
            {exporting === "xlsx" ? "…" : "Excel"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!data || exporting != null}
            onClick={() => void handleDownload("pdf")}
          >
            {exporting === "pdf" ? "…" : "PDF"}
          </Button>
        </div>
      </div>
      {exportError ? (
        <p className="mb-3 text-sm text-red-600">{exportError}</p>
      ) : null}

      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : loading || !data ? (
        <DetailSkeleton />
      ) : (
        <div className="space-y-4">
          {/* Adjustment form — one line: bulk | purpose … Save/Reset */}
          <div className="w-full rounded-lg border border-(--brand-card-border) bg-(--brand-card) px-4 py-2.5">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
              {/* Left: bulk select + new qty */}
              <div className="flex flex-col gap-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-[11px] font-semibold text-(--brand-text)">
                    Bulk select
                  </span>
                  <span
                    className={
                      selectMode
                        ? "text-[11px] font-bold tabular-nums text-sky-600 dark:text-sky-400"
                        : "text-[11px] tabular-nums text-(--brand-text-muted)"
                    }
                  >
                    {selectMode ? selectedCells.size : 0} selected
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={selectMode ? "default" : "outline"}
                  className="h-8 w-36"
                  onClick={() => {
                    setSelectMode((v) => {
                      if (v) setSelectedCells(new Set());
                      return !v;
                    });
                  }}
                >
                  {selectMode ? "Done selecting" : "Bulk select"}
                </Button>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="adj-bulk-qty"
                  className="text-[11px] font-semibold text-(--brand-text)"
                >
                  New quantity
                </label>
                <Input
                  id="adj-bulk-qty"
                  className="h-8 w-28"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="0"
                  value={bulkQty}
                  disabled={!selectMode}
                  onChange={(e) => setBulkQty(e.target.value)}
                />
              </div>

              {/* Far right: purpose + Save / Reset */}
              <div className="ml-auto flex flex-wrap items-start gap-x-3 gap-y-2">
                <div
                  className="mt-5 hidden h-9 w-px shrink-0 bg-(--brand-card-border) sm:block"
                  aria-hidden
                />

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-(--brand-text)">
                    Purpose
                  </label>
                  <div className="flex h-9 items-center gap-2">
                    <AdminSelect
                      value={reasonCode}
                      onValueChange={(v) =>
                        setReasonCode(v as CatalogStockAdjustmentReasonCode)
                      }
                      options={CATALOG_STOCK_ADJUSTMENT_REASONS.map((r) => ({
                        value: r,
                        label: CATALOG_STOCK_ADJUSTMENT_REASON_LABELS[r],
                      }))}
                      triggerClassName="h-9 min-w-80 w-80"
                    />
                    {reasonCode === "other" ? (
                      <Input
                        className="h-9 w-44"
                        placeholder="Describe purpose"
                        value={reasonText}
                        onChange={(e) => setReasonText(e.target.value)}
                      />
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-transparent select-none">
                    Actions
                  </span>
                  <div className="flex h-9 items-center gap-2">
                    <Button
                      size="sm"
                      className="h-9"
                      disabled={saveTargetCount === 0 || saving}
                      onClick={() => void handleSave()}
                    >
                      <Save className="size-3.5" />
                      {saving ? "Saving…" : "Save"}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9"
                      disabled={
                        saving ||
                        (selectedCells.size === 0 &&
                          dirtyQtyKeys.length === 0 &&
                          bulkQty === "")
                      }
                      onClick={handleReset}
                    >
                      Reset
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {saveError ? (
            <p className="text-sm text-red-600">{saveError}</p>
          ) : null}
          {saveSuccess ? (
            <p className="text-sm text-emerald-700">{saveSuccess}</p>
          ) : null}

          {/* Matrix */}
          <div className="rounded-lg border border-(--brand-card-border) bg-(--brand-card) px-4 py-3">
            <p className="text-sm font-semibold text-(--brand-text)">
              {data.name}
            </p>
            <p className="text-xs text-(--brand-text-muted)">
              Catalog matrix sheets for this range
              {data.axis != null ? ` + axis ${data.axis}` : ""}. Cells: Available
              (muted) + editable on-hand.
            </p>
          </div>
          <StockAdjustmentMatrixPanel
            variants={data.variants}
            family={data.family}
            familyLabel={data.family.name}
            stockLeaves={stockLeaves}
            selectMode={selectMode}
            selectedCells={selectedCells}
            cellQtys={cellQtys}
            onToggleCell={handleToggleCell}
            onToggleBatch={handleToggleBatch}
            onCellQtyChange={handleCellQtyChange}
          />

          {/* History table */}
          <div className="mt-6">
            <h3 className="mb-2 text-sm font-semibold text-(--brand-text)">
              Adjustment history
            </h3>
            {historyLoading ? (
              <p className="text-xs text-(--brand-text-muted)">Loading…</p>
            ) : history.length === 0 ? (
              <p className="text-xs text-(--brand-text-muted)">No adjustments yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-(--brand-card-border)">
                <table className="min-w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-(--brand-input-bg)/40">
                      <th className="border border-(--brand-card-border) px-2 py-1.5 text-left font-semibold">
                        When
                      </th>
                      <th className="border border-(--brand-card-border) px-2 py-1.5 text-left font-semibold">
                        Leaf
                      </th>
                      <th className="border border-(--brand-card-border) px-2 py-1.5 text-right font-semibold">
                        Before
                      </th>
                      <th className="border border-(--brand-card-border) px-2 py-1.5 text-right font-semibold">
                        Δ
                      </th>
                      <th className="border border-(--brand-card-border) px-2 py-1.5 text-right font-semibold">
                        After
                      </th>
                      <th className="border border-(--brand-card-border) px-2 py-1.5 text-left font-semibold">
                        Reason
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={h.id} className="odd:bg-(--brand-input-bg)/20">
                        <td className="border border-(--brand-card-border) px-2 py-1 whitespace-nowrap">
                          {new Date(h.createdAt).toLocaleString()}
                        </td>
                        <td className="border border-(--brand-card-border) px-2 py-1">
                        {h.leaf?.skuCode ?? "—"}
                        {h.leaf?.sph != null && h.leaf?.cyl != null
                          ? ` · ${h.leaf.sph.toFixed(2)}/${h.leaf.cyl.toFixed(2)}`
                          : ""}
                        </td>
                        <td className="border border-(--brand-card-border) px-2 py-1 text-right tabular-nums">
                          {h.qtyBefore}
                        </td>
                        <td className="border border-(--brand-card-border) px-2 py-1 text-right tabular-nums">
                          {h.qtyDelta > 0 ? "+" : ""}
                          {h.qtyDelta}
                        </td>
                        <td className="border border-(--brand-card-border) px-2 py-1 text-right tabular-nums">
                          {h.qtyAfter}
                        </td>
                        <td className="border border-(--brand-card-border) px-2 py-1">
                          {h.reasonCode ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </AdminPage>
  );
}
