"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { catalogLabelClass } from "@/components/catalog/catalog-field";
import { SkuChip } from "@/components/catalog/sku-chip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminApiError } from "@/app/lib/admin-api";
import type { LensProductVariant } from "@/app/lib/admin-lens-catalog";
import { parseCatalogMoney } from "@/app/lib/catalog/catalog-money";
import { useGetLensProductVariant } from "@/app/lib/modules/lens-catalog/query/use-get-lens-product-variant";
import { useUpdateLensProductVariant } from "@/app/lib/modules/lens-catalog/mutation/use-update-lens-product-variant";

const CATALOG_HREF = "/inventory/products-catalog";

const errorBannerClass =
  "rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";

const inputClass =
  "h-10 rounded-xl border-(--brand-input-border) bg-(--brand-input-bg)";

function lockErrorMessage(
  err: Error,
  skuCode: string,
  attemptedDeactivate: boolean
) {
  if (
    attemptedDeactivate &&
    err instanceof AdminApiError &&
    err.code === "ACTIVE_GROUP_LOCK"
  ) {
    return `Cannot deactivate SKU ${skuCode} while it is in an active group. Deactivate the group first.`;
  }
  return err.message;
}

function VariantEditForm({
  variant,
  saveError,
  onSaveError,
  onSaved,
}: {
  variant: LensProductVariant;
  saveError: string;
  onSaveError: (message: string) => void;
  onSaved: () => Promise<void>;
}) {
  const router = useRouter();
  const [purchasePrice, setPurchasePrice] = useState(
    String(variant.purchasePrice)
  );
  const [sellingPrice, setSellingPrice] = useState(String(variant.sellingPrice));
  const [isActive, setIsActive] = useState(variant.isActive);

  const viewHref = `${CATALOG_HREF}/variants/${variant.id}`;
  const statusUnsaved = isActive !== variant.isActive;

  const { mutate, pending } = useUpdateLensProductVariant({
    onError: (err, variables) => {
      onSaveError(
        lockErrorMessage(
          err,
          variant.skuCode,
          variables.payload.isActive === false &&
            variables.payload.sellingPrice === undefined
        )
      );
    },
  });

  async function finishSuccess() {
    onSaveError("");
    await onSaved();
    router.push(viewHref);
  }

  async function save() {
    const purchase = parseCatalogMoney(purchasePrice, "Purchase price");
    if (!purchase.ok) {
      onSaveError(purchase.error);
      return;
    }
    const selling = parseCatalogMoney(sellingPrice, "Selling price");
    if (!selling.ok) {
      onSaveError(selling.error);
      return;
    }
    onSaveError("");

    const purchaseChanged = purchase.value !== variant.purchasePrice;
    const sellingChanged = selling.value !== variant.sellingPrice;
    const activeChanged = isActive !== variant.isActive;
    const lockSensitive = sellingChanged || activeChanged;

    if (purchaseChanged && lockSensitive) {
      const purchaseResult = await mutate({
        id: variant.id,
        payload: { purchasePrice: purchase.value },
      });
      if (!purchaseResult) return;

      const rest: { sellingPrice?: number; isActive?: boolean } = {};
      if (sellingChanged) rest.sellingPrice = selling.value;
      if (activeChanged) rest.isActive = isActive;
      const restResult = await mutate({ id: variant.id, payload: rest });
      if (!restResult) {
        await onSaved();
        return;
      }
      await finishSuccess();
      return;
    }

    const payload: {
      purchasePrice: number;
      sellingPrice?: number;
      isActive?: boolean;
    } = { purchasePrice: purchase.value };

    if (sellingChanged) payload.sellingPrice = selling.value;
    if (activeChanged) payload.isActive = isActive;

    const result = await mutate({ id: variant.id, payload });
    if (!result) return;
    await finishSuccess();
  }

  return (
    <AdminPage title="Edit variant" subtitle={variant.rangeSummary}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" className="h-9 gap-1.5 px-2">
          <Link href={viewHref}>
            <ArrowLeft className="size-4" />
            Variant
          </Link>
        </Button>
        <SkuChip sku={variant.skuCode} />
        <Badge
          variant="outline"
          className={
            variant.isActive
              ? "border-emerald-500/40 text-emerald-300"
              : "border-(--brand-card-border) text-(--brand-text-muted)"
          }
        >
          {variant.isActive ? "Active" : "Inactive"}
        </Badge>
      </div>

      <section className="rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
        <h2 className="mb-3 text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
          Identity
        </h2>
        <dl className="mb-6 grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-(--brand-label)">SKU</dt>
            <dd className="font-semibold">{variant.skuCode}</dd>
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
          <div>
            <dt className="text-(--brand-label)">ADD</dt>
            <dd className="font-semibold">{variant.addition?.name ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-(--brand-label)">Eye</dt>
            <dd className="font-semibold">{variant.eye ?? "—"}</dd>
          </div>
        </dl>

        {saveError ? (
          <div className={`${errorBannerClass} mb-3`}>{saveError}</div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className={catalogLabelClass}>Purchase price (₹)</span>
            <Input
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
              className={inputClass}
              inputMode="decimal"
            />
          </label>
          <label className="grid gap-1.5">
            <span className={catalogLabelClass}>Selling price (₹)</span>
            <Input
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              className={inputClass}
              inputMode="decimal"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className={catalogLabelClass}>Status</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 rounded-lg"
            onClick={() => setIsActive((prev) => !prev)}
          >
            {isActive ? "Deactivate" : "Activate"}
          </Button>
          <Badge
            variant="outline"
            className={
              isActive
                ? "border-emerald-500/40 text-emerald-300"
                : "border-(--brand-card-border) text-(--brand-text-muted)"
            }
          >
            {isActive ? "Will save as Active" : "Will save as Inactive"}
          </Badge>
          {statusUnsaved ? (
            <Badge
              variant="outline"
              className="border-amber-500/40 text-amber-400"
            >
              Unsaved
            </Badge>
          ) : null}
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            type="button"
            className="h-10 min-w-24 rounded-xl"
            disabled={pending}
            onClick={() => void save()}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : "Save"}
          </Button>
          <Button asChild variant="outline" className="h-10 min-w-24 rounded-xl">
            <Link href={viewHref}>Cancel</Link>
          </Button>
        </div>
      </section>
    </AdminPage>
  );
}

export default function LensProductVariantEditPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";
  const { data, loading, error, refetch } = useGetLensProductVariant(id);
  const variant = data?.variant ?? null;
  const [saveError, setSaveError] = useState("");

  if (loading) {
    return (
      <AdminPage title="Edit variant" subtitle="Loading catalog">
        <DetailSkeleton />
      </AdminPage>
    );
  }

  if (!variant) {
    return (
      <AdminPage title="Edit variant" subtitle="Not found">
        <div className={errorBannerClass}>
          {error?.message || "Failed to load variant."}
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

  return (
    <VariantEditForm
      key={`${variant.id}:${variant.updatedAt}`}
      variant={variant}
      saveError={saveError}
      onSaveError={setSaveError}
      onSaved={refetch}
    />
  );
}
