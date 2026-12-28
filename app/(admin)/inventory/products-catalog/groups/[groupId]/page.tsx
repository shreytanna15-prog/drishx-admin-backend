"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { AdminTable } from "@/components/admin-table";
import { catalogHubHref } from "@/components/catalog/catalog-hub-tabs";
import { CatalogMatrixPanel } from "@/components/catalog/catalog-matrix-panel";
import { SkuChip } from "@/components/catalog/sku-chip";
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
import { parseCatalogMoney } from "@/app/lib/catalog/catalog-money";
import {
  collapseVariantsToRangeCards,
  rangeCardKey,
  serializedVariantToRangeInput,
} from "@/app/lib/catalog/catalog-range-card";
import { useGetLensProduct } from "@/app/lib/modules/lens-catalog/query/use-get-lens-product";
import { useGetLensProductMatrixStock } from "@/app/lib/modules/lens-catalog/query/use-get-lens-product-matrix-stock";
import { useGetProductSkuGroup } from "@/app/lib/modules/lens-catalog/query/use-get-product-sku-group";
import { useUpdateProductSkuGroupPrice } from "@/app/lib/modules/lens-catalog/mutation/use-update-product-sku-group-price";

const CATALOG_HREF = "/inventory/products-catalog";
const errorBannerClass =
  "rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";
const headingClass =
  "mb-3 text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)";

export default function CatalogGroupDetailPage() {
  const params = useParams();
  const groupId = typeof params.groupId === "string" ? params.groupId : "";
  const groupQuery = useGetProductSkuGroup(groupId);
  const group = groupQuery.data?.group ?? null;
  const productQuery = useGetLensProduct(group?.productId);
  const product = productQuery.data?.product ?? null;
  const matrixQuery = useGetLensProductMatrixStock(group?.productId);
  const [priceDraft, setPriceDraft] = useState<string | null>(null);
  const [priceError, setPriceError] = useState("");
  const priceMutation = useUpdateProductSkuGroupPrice({
    onError: (err) => setPriceError(err.message),
  });

  const memberVariants = useMemo(() => {
    if (!group || !product) return [];
    const cards = new Set(
      group.members.flatMap((m) =>
        m.powerRangeId ? [rangeCardKey(m.powerRangeId, m.axisId)] : []
      )
    );
    return product.variants
      .filter((v) => cards.has(rangeCardKey(v.powerRangeId, v.axisId)))
      .map((v) => ({ ...v, skuGroupId: group.id, skuGroupLabel: group.label }));
  }, [group, product]);

  const cards = useMemo(
    () => collapseVariantsToRangeCards(memberVariants.map(serializedVariantToRangeInput)),
    [memberVariants]
  );

  const stockLeaves = useMemo(() => {
    const out: Record<string, { current: number; minStock: number; targetStock: number }> = {};
    for (const [key, leaf] of Object.entries(matrixQuery.data?.leaves ?? {})) {
      out[key] = {
        current: leaf.current,
        minStock: leaf.minStock,
        targetStock: leaf.targetStock,
      };
    }
    return out;
  }, [matrixQuery.data]);

  if (groupQuery.loading || (group && !product && !productQuery.error)) {
    return (
      <AdminPage title="Group" subtitle="Loading catalog">
        <DetailSkeleton />
      </AdminPage>
    );
  }

  if (!group || !product) {
    return (
      <AdminPage title="Group" subtitle="Not found">
        <div className={errorBannerClass}>
          {groupQuery.error?.message || productQuery.error?.message || "Failed to load group."}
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

  const priceValue = priceDraft ?? group.sellingPrice.toFixed(2);

  async function savePrice() {
    const parsed = parseCatalogMoney(priceValue, "Selling price");
    if (!parsed.ok) {
      setPriceError(parsed.error);
      return;
    }
    if (!(parsed.value > 0)) {
      setPriceError("Selling price must be greater than zero.");
      return;
    }
    setPriceError("");
    const res = await priceMutation.mutate({ groupId, sellingPrice: parsed.value });
    if (!res) return;
    setPriceDraft(null);
    await Promise.all([groupQuery.refetch(), productQuery.refetch()]);
  }

  return (
    <AdminPage
      title={group.label}
      subtitle={`${product.attributeSummary} · ${cards.length} range(s)`}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" className="h-9 gap-1.5 px-2">
          <Link href={catalogHubHref(product.id, "ranges")}>
            <ArrowLeft className="size-4" />
            Ranges
          </Link>
        </Button>
        <Badge variant="outline">{group.isActive ? "Active group" : "Draft group"}</Badge>
        <Button asChild variant="outline" size="sm" className="h-8 rounded-lg">
          <Link href={catalogHubHref(product.id, "grouping")}>Edit grouping</Link>
        </Button>
      </div>

      <section className="mb-6 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
        <h2 className={headingClass}>Selling price</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1.5 text-sm">
            <span className="text-(--brand-label)">Group selling price (₹)</span>
            <Input
              value={priceValue}
              onChange={(e) => setPriceDraft(e.target.value)}
              inputMode="decimal"
              className="h-10 w-40 rounded-xl border-(--brand-input-border) bg-(--brand-input-bg)"
            />
          </label>
          <Button
            type="button"
            className="h-10 rounded-xl bg-(--brand-primary) px-4 font-bold text-black"
            disabled={priceMutation.pending || priceDraft == null}
            onClick={() => void savePrice()}
          >
            {priceMutation.pending ? <Loader2 className="size-4 animate-spin" /> : null}
            Update price
          </Button>
        </div>
        <p className="mt-2 text-sm text-(--brand-text-muted)">
          Applies to every range in this group.
        </p>
        {priceError ? <div className={`${errorBannerClass} mt-3`}>{priceError}</div> : null}
      </section>

      <section className="mb-6">
        <h2 className={headingClass}>Member ranges</h2>
        <AdminTable>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>SKU</TableHead>
                <TableHead>Range</TableHead>
                <TableHead>Axis</TableHead>
                <TableHead className="text-right">Purchase</TableHead>
                <TableHead className="text-right">Selling</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cards.map((card) => (
                <TableRow key={card.key}>
                  <TableCell>
                    <SkuChip sku={card.displaySku} />
                  </TableCell>
                  <TableCell>
                    <Link
                      href={`${CATALOG_HREF}/variants/${card.representative.id}`}
                      className="font-semibold hover:underline"
                    >
                      {card.rangeLabel}
                    </Link>
                  </TableCell>
                  <TableCell>{card.axis != null ? `${card.axis}°` : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {card.purchasePrice.toFixed(2)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {card.sellingPrice.toFixed(2)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </AdminTable>
      </section>

      {matrixQuery.error ? (
        <div className={`${errorBannerClass} mb-4`}>{matrixQuery.error.message}</div>
      ) : null}
      <CatalogMatrixPanel
        variants={memberVariants}
        familyLabel={product.family.name}
        editable={false}
        stockLeaves={stockLeaves}
        family={{
          code: product.family.code,
          supportsAdd: product.family.supportsAdd,
          supportsAxis: product.family.supportsAxis,
          supportsEye: product.family.supportsEye,
        }}
      />
    </AdminPage>
  );
}
