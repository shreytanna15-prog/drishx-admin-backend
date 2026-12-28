"use client";

import { Suspense, useMemo } from "react";
import Link from "next/link";
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { CatalogAddRangeForm } from "@/components/catalog/catalog-add-range-form";
import {
  CatalogHubTabs,
  catalogHubHref,
  resolveCatalogHubTab,
  type CatalogHubTab,
} from "@/components/catalog/catalog-hub-tabs";
import { CatalogParentOverview } from "@/components/catalog/catalog-parent-overview";
import { CatalogParentRangesTable } from "@/components/catalog/catalog-parent-ranges-table";
import { CatalogMatrixPanel } from "@/components/catalog/catalog-matrix-panel";
import { ProductSkuGroupSection } from "@/components/catalog/product-sku-group-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { serializedVariantToRangeInput } from "@/app/lib/catalog/catalog-range-card";
import { collapseToSellProducts } from "@/app/lib/catalog/catalog-sell-product";
import { useGetLensProduct } from "@/app/lib/modules/lens-catalog/query/use-get-lens-product";
import { useGetLensProductMatrixStock } from "@/app/lib/modules/lens-catalog/query/use-get-lens-product-matrix-stock";

const CATALOG_HREF = "/inventory/products-catalog";

const errorBannerClass =
  "rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";

function LensProductParentHub() {
  const params = useParams();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const id = typeof params.id === "string" ? params.id : "";

  const tab = resolveCatalogHubTab({
    tab: searchParams.get("tab"),
    axis: searchParams.get("axis"),
  });

  const highlightAxis = useMemo(() => {
    const raw = searchParams.get("axis");
    if (raw == null || raw.trim() === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }, [searchParams]);

  const {
    data: productData,
    loading,
    error,
    refetch,
  } = useGetLensProduct(id);
  const { data: matrixData, error: matrixError } =
    useGetLensProductMatrixStock(id);

  const product = productData?.product ?? null;

  const stockLeafViews = useMemo(() => {
    const leaves = matrixData?.leaves ?? {};
    const out: Record<
      string,
      { current: number; minStock: number; targetStock: number }
    > = {};
    for (const [key, leaf] of Object.entries(leaves)) {
      out[key] = {
        current: leaf.current,
        minStock: leaf.minStock,
        targetStock: leaf.targetStock,
      };
    }
    return out;
  }, [matrixData]);

  function selectTab(next: CatalogHubTab) {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("tab", next);
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  }

  function selectAxis(axis: number) {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("tab", "matrix");
    nextParams.set("axis", String(axis));
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  }

  async function afterRangesAdded() {
    await refetch();
    router.replace(catalogHubHref(id, "ranges", searchParams), {
      scroll: false,
    });
  }

  if (loading) {
    return (
      <AdminPage title="Product parent" subtitle="Loading catalog">
        <DetailSkeleton />
      </AdminPage>
    );
  }

  if (!product) {
    return (
      <AdminPage title="Product parent" subtitle="Not found">
        <div className={errorBannerClass}>
          {error?.message || "Failed to load product."}
        </div>
        <Button asChild variant="outline" className="mt-4 h-9 rounded-xl">
          <Link href={CATALOG_HREF}>
            <ArrowLeft className="size-4" />
            Back
          </Link>
        </Button>
      </AdminPage>
    );
  }

  const skuGroups = product.skuGroups ?? [];
  const ungroupedRanges =
    skuGroups.length > 0
      ? collapseToSellProducts(
          product.variants.map(serializedVariantToRangeInput),
          skuGroups
        ).filter((p) => p.kind === "range").length
      : 0;

  return (
    <AdminPage
      title={product.attributeSummary}
      subtitle={
        skuGroups.length > 0
          ? `Parent · ${skuGroups.length} group(s) · ${ungroupedRanges} ungrouped range(s)`
          : `Parent · ${product.rangeCount ?? product.variantCount} range(s)`
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" className="h-9 gap-1.5 px-2">
          <Link href={CATALOG_HREF}>
            <ArrowLeft className="size-4" />
            Catalog
          </Link>
        </Button>
        <Badge
          variant="outline"
          className={
            product.isActive
              ? "border-emerald-500/40 text-emerald-300"
              : "border-(--brand-card-border) text-(--brand-text-muted)"
          }
        >
          {product.isActive ? "Active" : "Inactive"}
        </Badge>
        <Button asChild variant="outline" size="sm" className="h-8 rounded-lg">
          <Link href={`${CATALOG_HREF}/${product.id}/edit`}>
            <Pencil className="size-3.5" />
            Edit product
          </Link>
        </Button>
        <Button
          asChild
          variant="outline"
          size="sm"
          className="ml-auto h-8 rounded-lg"
        >
          <Link href={`/inventory/stock-matrix/${product.id}`}>
            Manage Stock Matrix →
          </Link>
        </Button>
      </div>

      {error ? (
        <div className={`${errorBannerClass} mb-4`}>{error.message}</div>
      ) : null}

      <CatalogHubTabs tab={tab} onSelect={selectTab} />

      {tab === "overview" ? <CatalogParentOverview product={product} /> : null}

      {tab === "ranges" ? (
        <CatalogParentRangesTable variants={product.variants} skuGroups={skuGroups} />
      ) : null}

      {tab === "matrix" ? (
        <>
          {matrixError ? (
            <div className={`${errorBannerClass} mb-4`}>
              {matrixError.message || "Failed to load stock matrix."}
            </div>
          ) : null}
          <CatalogMatrixPanel
            variants={product.variants}
            familyLabel={product.family.name}
            highlightAxis={highlightAxis}
            editable={false}
            stockLeaves={stockLeafViews}
            onSelectAxis={selectAxis}
            family={{
              code: product.family.code,
              supportsAdd: product.family.supportsAdd,
              supportsAxis: product.family.supportsAxis,
              supportsEye: product.family.supportsEye,
            }}
          />
        </>
      ) : null}

      {tab === "add-range" ? (
        <CatalogAddRangeForm
          product={product}
          onAdded={() => afterRangesAdded()}
        />
      ) : null}

      {tab === "grouping" ? (
        <ProductSkuGroupSection
          productId={product.id}
          productName={product.attributeSummary || product.baseCode}
          variants={product.variants}
          onChanged={() => refetch()}
        />
      ) : null}
    </AdminPage>
  );
}

export default function LensProductParentDetailPage() {
  return (
    <Suspense
      fallback={
        <AdminPage title="Product parent" subtitle="Loading catalog">
          <DetailSkeleton />
        </AdminPage>
      }
    >
      <LensProductParentHub />
    </Suspense>
  );
}
