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
  downloadStockCheckCountExport,
  fetchPowerWiseVariantMatrix,
  findSheetSession,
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
  const [sheetSession, setSheetSession] =
    useState<CatalogStockCheckSession | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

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
          : "Failed to load check matrix."
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [productId, variantId]);

  const loadSheetSession = useCallback(async () => {
    if (!productId || !variantId) return;
    try {
      const res = await fetchCatalogStockCheckSessions({
        activeOnly: true,
        limit: 100,
      });
      const match =
        findSheetSession(res.items, productId, {
          groupKey: data?.groupKey ?? "",
          variantIds: [variantId, ...(data?.variants.map((v) => v.id) ?? [])],
        }) ?? null;
      setSheetSession(match);
    } catch {
      setSheetSession(null);
    }
  }, [productId, variantId, data]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadSheetSession();
  }, [loadSheetSession]);

  async function onExport(format: "xlsx" | "pdf") {
    if (!productId || !variantId) return;
    setExporting(format);
    setExportError(null);
    try {
      await downloadStockCheckCountExport(productId, variantId, format);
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
        {sheetSession ? (
          <Badge className="bg-(--brand-primary)/15 text-(--brand-primary)">
            {sheetSession.status} · {sheetSession.publicId}
          </Badge>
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
            onClick={() => {
              void load();
              void loadSheetSession();
            }}
            disabled={loading}
          >
            <RefreshCw className="size-4" />
            Refresh
          </Button>
          {sheetSession ? (
            <>
              <Button asChild variant="outline" size="sm" className="h-9">
                <Link href="/inventory/stock-checks/freeze-cart">Freeze cart</Link>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-9"
                disabled={cancelBusy}
                onClick={() => {
                  setCancelBusy(true);
                  setExportError(null);
                  void cancelCatalogStockCheckRequest(sheetSession.id)
                    .then(() => Promise.all([load(), loadSheetSession()]))
                    .catch((err) =>
                      setExportError(
                        err instanceof AdminApiError
                          ? err.message
                          : "Failed to cancel freeze."
                      )
                    )
                    .finally(() => setCancelBusy(false));
                }}
              >
                {cancelBusy ? "Cancelling…" : "Cancel freeze"}
              </Button>
            </>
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
