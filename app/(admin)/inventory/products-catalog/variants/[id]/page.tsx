"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { catalogHubHref } from "@/components/catalog/catalog-hub-tabs";
import { SkuChip } from "@/components/catalog/sku-chip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useGetLensProductVariant } from "@/app/lib/modules/lens-catalog/query/use-get-lens-product-variant";

const CATALOG_HREF = "/inventory/products-catalog";

const errorBannerClass =
  "rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";

function formatMoney(n: number) {
  return n.toFixed(2);
}

export default function LensProductVariantDetailPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";
  const { data, loading, error } = useGetLensProductVariant(id);
  const variant = data?.variant ?? null;

  if (loading) {
    return (
      <AdminPage title="Range" subtitle="Loading catalog">
        <DetailSkeleton />
      </AdminPage>
    );
  }

  if (!variant) {
    return (
      <AdminPage title="Range" subtitle="Not found">
        <div className={errorBannerClass}>
          {error?.message || "Failed to load range."}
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

  const parentHref = catalogHubHref(variant.productId, "ranges");
  const attributes = variant.product;
  const card = variant.rangeCard;
  const displaySku = card?.displaySku ?? variant.skuCode;
  const displayName = card?.displayName ?? variant.name;
  const purchasePrice = card?.purchasePrice ?? variant.purchasePrice;
  const sellingPrice = card?.sellingPrice ?? variant.sellingPrice;
  const isActive = card?.isActive ?? variant.isActive;
  const childCount = card?.childCount ?? 1;

  return (
    <AdminPage title={displayName} subtitle={variant.rangeLabel}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" className="h-9 gap-1.5 px-2">
          <Link href={parentHref}>
            <ArrowLeft className="size-4" />
            Ranges
          </Link>
        </Button>
        <SkuChip sku={displaySku} />
        <Badge
          variant="outline"
          className={
            isActive
              ? "border-emerald-500/40 text-emerald-300"
              : "border-(--brand-card-border) text-(--brand-text-muted)"
          }
        >
          {isActive ? "Active" : "Inactive"}
        </Badge>
        <Button asChild variant="outline" size="sm" className="h-8 rounded-lg">
          <Link href={`${CATALOG_HREF}/variants/${variant.id}/edit`}>
            <Pencil className="size-3.5" />
            Edit
          </Link>
        </Button>
      </div>

      {error ? (
        <div className={`${errorBannerClass} mb-4`}>{error.message}</div>
      ) : null}

      {card?.priceMismatch || card?.statusMixed ? (
        <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {card.priceMismatch
            ? "Child SKUs have different prices. Edit this range to write one price to every sibling. "
            : null}
          {card.statusMixed
            ? "Child SKUs have mixed status. Edit this range to write one status to every sibling."
            : null}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
          <h2 className="mb-3 text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
            Range
          </h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-(--brand-label)">SKU</dt>
              <dd className="font-semibold">{displaySku}</dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Name</dt>
              <dd className="font-semibold">{displayName}</dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Purchase price (₹)</dt>
              <dd className="font-semibold tabular-nums">
                {formatMoney(purchasePrice)}
              </dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Selling price (₹)</dt>
              <dd className="font-semibold tabular-nums">
                {formatMoney(sellingPrice)}
              </dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Range</dt>
              <dd className="font-semibold">{variant.rangeLabel}</dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Axis</dt>
              <dd className="font-semibold">
                {variant.axisRef?.name ??
                  (variant.axis != null ? String(variant.axis) : "—")}
              </dd>
            </div>
            {variant.skuGroupId ? (
              <div className="sm:col-span-2">
                <dt className="text-(--brand-label)">Group</dt>
                <dd className="font-semibold">
                  <Link
                    href={`${CATALOG_HREF}/groups/${variant.skuGroupId}`}
                    className="text-(--brand-primary) hover:underline"
                  >
                    {variant.skuGroupLabel ?? "Open group"}
                  </Link>
                </dd>
              </div>
            ) : null}
            <div>
              <dt className="text-(--brand-label)">Child SKUs</dt>
              <dd className="font-semibold tabular-nums">{childCount}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
          <h2 className="mb-3 text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
            Product
          </h2>
          <p className="mb-3 text-sm text-(--brand-text-muted)">
            <Link
              href={parentHref}
              className="font-semibold text-(--brand-text) hover:underline"
            >
              {attributes.attributeSummary}
            </Link>
          </p>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-(--brand-label)">Family</dt>
              <dd className="font-semibold">{attributes.family.code}</dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Base</dt>
              <dd className="font-semibold">{attributes.base.code}</dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Material</dt>
              <dd className="font-semibold">
                {attributes.material?.code ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Index</dt>
              <dd className="font-semibold">{attributes.index?.code ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Coating</dt>
              <dd className="font-semibold">
                {attributes.coating?.name || attributes.coating?.code || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Color</dt>
              <dd className="font-semibold">
                {attributes.color?.name || attributes.color?.code || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-(--brand-label)">Diameter</dt>
              <dd className="font-semibold">
                {attributes.diameter?.name || attributes.diameter?.code || "—"}
              </dd>
            </div>
            {attributes.family.supportsProgressiveType ||
            attributes.progressiveType ? (
              <div>
                <dt className="text-(--brand-label)">Progressive type</dt>
                <dd className="font-semibold">
                  {attributes.progressiveType?.name ||
                    attributes.progressiveType?.code ||
                    "—"}
                </dd>
              </div>
            ) : null}
          </dl>
        </section>
      </div>
    </AdminPage>
  );
}
