"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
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
  fetchCatalogStockPowers,
  CATALOG_STOCK_ADJUSTMENT_REASONS,
  CATALOG_STOCK_ADJUSTMENT_REASON_LABELS,
  type CatalogStockAdjustment,
} from "@/app/lib/admin-stock";
import {
  fetchPowerWiseVariantMatrix,
  downloadStockAdjustmentVariantExport,
  type PowerWiseVariantMatrix,
} from "@/app/lib/admin-power-wise-stock";

export default function StockAdjustmentMatrixPage() {
  const params = useParams();
  const productId =
    typeof params.productId === "string" ? params.productId : "";
  const variantId =
    typeof params.variantId === "string" ? params.variantId : "";

  const [data, setData] = useState<PowerWiseVariantMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selection state (Stock Matrix–style bulk select)
  const [selectMode, setSelectMode] = useState(false);
  const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());
  const [cellQtys, setCellQtys] = useState<Record<string, string>>({});
  const [bulkQty, setBulkQty] = useState("");
  const [reasonCode, setReasonCode] = useState("opening_stock");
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
      const res = await fetchPowerWiseVariantMatrix(productId, variantId);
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
    setReasonCode("opening_stock");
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
      // Build adjustment payloads
      const lines: Array<{
        powerId?: string;
        variantId?: string;
        sph?: number;
        cyl?: number;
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
        // Find the leaf for this cell key
        const leafEntry = Object.entries(data?.leaves ?? {}).find(
          ([k]) => k === cellKey
        );
        const leaf = leafEntry?.[1];

        // Parse cell key to get variantId, sph, cyl
        const parts = cellKey.split(":");
        const vId = parts[0];
        const sph = parseFloat(parts[1]);
        const cyl = parseFloat(parts[2]);

        lines.push({
          powerId: leaf ? leafEntry![0].split(":")[0] : undefined,
          variantId: vId,
          sph,
          cyl,
          countedQty: qty,
          reasonCode,
          reasonText: reasonText.trim() || undefined,
        });
      }

      if (lines.length === 0) {
        setSaveError("No valid quantities to save.");
        return;
      }

      // Need powerId for each line — fetch powers
      // For simplicity, use the leaf key's powerId
      // Actually, the adjustment API needs powerId. Let me fetch powers.
      const powersRes = await fetchCatalogStockPowers({
        q: undefined,
        limit: 200,
      });

      // Match cell keys to power IDs
      const powerMap = new Map<string, string>();
      for (const p of powersRes.items) {
        const key = `${p.variantId}:${p.sph.toFixed(2)}:${p.cyl.toFixed(2)}`;
        powerMap.set(key, p.id);
      }

      const adjustments = lines.map((line) => {
        const cellKey = `${line.variantId}:${line.sph?.toFixed(2)}:${line.cyl?.toFixed(2)}`;
        const powerId = powerMap.get(cellKey);
        return {
          powerId: powerId ?? "",
          countedQty: line.countedQty,
          reasonCode: line.reasonCode,
          reasonText: line.reasonText,
        };
      });

      // Filter out lines without powerId (can't adjust non-existent leaves yet)
      const validAdjustments = adjustments.filter((a) => a.powerId);

      if (validAdjustments.length === 0) {
        setSaveError("No matching stock leaves found. Adjustments require existing leaves.");
        return;
      }

      if (validAdjustments.length === 1) {
        await createCatalogStockAdjustmentRequest(validAdjustments[0]);
      } else {
        await createBulkCatalogStockAdjustmentsRequest({ items: validAdjustments });
      }

      setSaveSuccess(`${validAdjustments.length} adjustment(s) applied.`);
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
    data,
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
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm" className="h-9">
          <Link href={`/inventory/stock-adjustments/${productId}`}>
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
          {/* Adjustment form — full-width bar, tight vertical 2×2 */}
          <div className="w-full rounded-lg border border-(--brand-card-border) bg-(--brand-card) px-4 py-2.5">
            <div className="grid grid-cols-1 items-center gap-x-8 gap-y-2 sm:grid-cols-2">
              {/* Row 1 Col 1 — bulk select */}
              <div className="flex items-center gap-2">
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
                {selectMode ? (
                  <span className="text-xs font-bold tabular-nums text-sky-600 dark:text-sky-400">
                    {selectedCells.size} selected
                  </span>
                ) : dirtyQtyKeys.length > 0 ? (
                  <span className="text-xs text-(--brand-text-muted)">
                    {dirtyQtyKeys.length} cell
                    {dirtyQtyKeys.length === 1 ? "" : "s"} with qty
                  </span>
                ) : null}
              </div>

              {/* Row 1 Col 2 — purpose */}
              <div className="flex items-center gap-2">
                <label className="shrink-0 text-xs font-semibold text-(--brand-text)">
                  Purpose
                </label>
                <AdminSelect
                  value={reasonCode}
                  onValueChange={setReasonCode}
                  options={CATALOG_STOCK_ADJUSTMENT_REASONS.map((r) => ({
                    value: r,
                    label: CATALOG_STOCK_ADJUSTMENT_REASON_LABELS[r],
                  }))}
                  triggerClassName="h-8 w-96"
                />
                {reasonCode === "other" ? (
                  <Input
                    className="h-8 w-40"
                    placeholder="Describe purpose"
                    value={reasonText}
                    onChange={(e) => setReasonText(e.target.value)}
                  />
                ) : null}
              </div>

              {/* Row 2 Col 1 — new quantity (always visible; disabled outside bulk) */}
              <div className="flex items-center gap-2">
                <label
                  htmlFor="adj-bulk-qty"
                  className="shrink-0 text-xs font-semibold text-(--brand-text)"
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

              {/* Row 2 Col 2 — save / reset */}
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  className="h-8"
                  disabled={saveTargetCount === 0 || saving}
                  onClick={() => void handleSave()}
                >
                  <Save className="size-3.5" />
                  {saving ? "Saving…" : "Save"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8"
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
