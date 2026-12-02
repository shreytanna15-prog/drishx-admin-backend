"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  RefreshCw,
} from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { StockCheckMatrixPanel } from "@/components/catalog/stock-check-matrix-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  fetchCatalogStockCheckSessions,
  cancelCatalogStockCheckRequest,
  type CatalogStockCheckSession,
} from "@/app/lib/admin-stock";
import {
  downloadPowerWiseVariantExport,
  fetchPowerWiseVariantMatrix,
  type PowerWiseVariantMatrix,
} from "@/app/lib/admin-power-wise-stock";

export default function StockCheckMatrixPage() {
  const params = useParams();
  const productId =
    typeof params.productId === "string" ? params.productId : "";
  const variantId =
    typeof params.variantId === "string" ? params.variantId : "";

  const [data, setData] = useState<PowerWiseVariantMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"xlsx" | "pdf" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [frozenSessions, setFrozenSessions] = useState<CatalogStockCheckSession[]>([]);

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
          : "Failed to load check matrix."
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [productId, variantId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!productId) return;
    fetchCatalogStockCheckSessions({ status: "OPEN", limit: 100 })
      .then((res) => setFrozenSessions(res.items.filter((s) => s.productId === productId)))
      .catch(() => {});
  }, [productId]);

  async function onExport(format: "xlsx" | "pdf") {
    if (!productId || !variantId) return;
    setExporting(format);
    setExportError(null);
    try {
      await downloadPowerWiseVariantExport(productId, variantId, format);
    } catch (err) {
      setExportError(
        err instanceof AdminApiError
          ? err.message
          : `Failed to download ${format.toUpperCase()}.`
      );
    } finally {
      setExporting(null);
    }
  }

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

  const stockLeaves: Record<string, { available: number }> = {};
  if (data) {
    for (const [key, leaf] of Object.entries(data.leaves)) {
      stockLeaves[key] = { available: leaf.available };
    }
  }

  return (
    <AdminPage
      title={data?.name || "Check matrix"}
      subtitle="Read-only Available (live) / blank actual — same SPH×CYL sheets and ADD columns as Products / Stock by Product."
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm" className="h-9">
          <Link href={`/inventory/stock-checks/${productId}`}>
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
        {frozenSessions.length > 0 ? (
          <span className="ml-2 flex items-center gap-1 rounded bg-sky-100 text-sky-900 px-2 py-0.5 text-xs font-medium">
            Frozen
          </span>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!data || exporting != null}
            onClick={() => void onExport("xlsx")}
          >
            <FileSpreadsheet className="size-4" />
            {exporting === "xlsx" ? "Downloading…" : "Excel"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!data || exporting != null}
            onClick={() => void onExport("pdf")}
          >
            <Download className="size-4" />
            {exporting === "pdf" ? "Downloading…" : "PDF"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className="size-4" />
            Refresh
          </Button>
          {frozenSessions.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => {
                if (frozenSessions[0]) cancelCatalogStockCheckRequest(frozenSessions[0].id);
                void load();
              }}
              disabled={loading}
            >
              Unfreeze
            </Button>
          ) : null}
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
        <div className="space-y-3">
          <div className="rounded-lg border border-(--brand-card-border) bg-(--brand-card) px-4 py-3">
            <p className="text-sm font-semibold text-(--brand-text)">
              {data.name}
            </p>
            <p className="text-xs text-(--brand-text-muted)">
              Catalog matrix sheets for this range
              {data.axis != null ? ` + axis ${data.axis}` : ""}. Cells: Available
              (live) / blank actual.
            </p>
          </div>
          <StockCheckMatrixPanel
            variants={data.variants}
            family={data.family}
            familyLabel={data.family.name}
            stockLeaves={stockLeaves}
          />
        </div>
      )}
    </AdminPage>
  );
}
