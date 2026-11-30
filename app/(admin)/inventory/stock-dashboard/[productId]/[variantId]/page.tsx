"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  RefreshCw,
} from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { StockDashboardMatrixPanel } from "@/components/catalog/stock-dashboard-matrix-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  fetchPowerWiseVariantMatrix,
  type PowerWiseVariantMatrix,
} from "@/app/lib/admin-power-wise-stock";

export default function StockDashboardMatrixPage() {
  const params = useParams();
  const productId =
    typeof params.productId === "string" ? params.productId : "";
  const variantId =
    typeof params.variantId === "string" ? params.variantId : "";

  const [data, setData] = useState<PowerWiseVariantMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
          : "Failed to load available matrix."
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [productId, variantId]);

  useEffect(() => {
    void load();
  }, [load]);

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

  // Build stock leaves map (available only) from the matrix data
  const stockLeaves: Record<string, { available: number }> = {};
  if (data) {
    for (const [key, leaf] of Object.entries(data.leaves)) {
      stockLeaves[key] = { available: leaf.available };
    }
  }

  return (
    <AdminPage
      title={data?.name || "Available matrix"}
      subtitle="Read-only Available stock only — same SPH×CYL sheets and ADD columns as Products / Stock by Product."
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm" className="h-9">
          <Link href={`/inventory/stock-dashboard/${productId}`}>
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
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className="size-4" />
            Refresh
          </Button>
        </div>
      </div>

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
              only.
            </p>
          </div>
          <StockDashboardMatrixPanel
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
