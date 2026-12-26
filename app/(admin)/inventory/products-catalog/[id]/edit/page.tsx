"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { CatalogSelectField } from "@/components/catalog/catalog-field";
import { catalogHubHref } from "@/components/catalog/catalog-hub-tabs";
import { Button } from "@/components/ui/button";
import type { AdminSelectOption } from "@/components/admin-select";
import type { LensAttribute, LensProduct } from "@/app/lib/admin-lens-catalog";
import { useGetLensAttributes } from "@/app/lib/modules/lens-catalog/query/use-get-lens-attributes";
import { useGetLensProduct } from "@/app/lib/modules/lens-catalog/query/use-get-lens-product";
import { useUpdateLensProductParent } from "@/app/lib/modules/lens-catalog/mutation/use-update-lens-product-parent";

const CATALOG_HREF = "/inventory/products-catalog";

const errorBannerClass =
  "rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";

function coatingsWithCurrent(
  coatings: LensAttribute[],
  product: LensProduct
): LensAttribute[] {
  if (!product.coatingId || !product.coating) return coatings;
  if (coatings.some((c) => c.id === product.coatingId)) return coatings;
  return [
    ...coatings,
    {
      id: product.coating.id,
      code: product.coating.code,
      name: product.coating.name,
      isActive: false,
      sortOrder: 0,
      createdAt: "",
      updatedAt: "",
    },
  ];
}

function ParentCoatingEditForm({
  product,
  coatings,
}: {
  product: LensProduct;
  coatings: LensAttribute[];
}) {
  const router = useRouter();
  const [coatingDraft, setCoatingDraft] = useState(product.coatingId ?? "");
  const [coatingError, setCoatingError] = useState("");

  const coatingRequired =
    (product.base.code ?? "").trim().toUpperCase() === "BRC";

  const coatingOptions: AdminSelectOption[] = useMemo(() => {
    const opts = coatings.map((c) => ({
      value: c.id,
      label: `${c.code} — ${c.name}`,
    }));
    return coatingRequired
      ? opts
      : [{ value: "", label: "None (optional)" }, ...opts];
  }, [coatings, coatingRequired]);

  const overviewHref = catalogHubHref(product.id, "overview");

  const { mutate, pending } = useUpdateLensProductParent({
    onSuccess: () => {
      router.push(overviewHref);
    },
    onError: (err) => setCoatingError(err.message),
  });

  async function saveCoating() {
    if (coatingRequired && !coatingDraft) {
      setCoatingError("Coating is required when base is BRC.");
      return;
    }
    setCoatingError("");
    await mutate({
      productId: product.id,
      payload: { coatingId: coatingDraft.trim() ? coatingDraft : null },
    });
  }

  return (
    <AdminPage title="Edit product" subtitle={product.attributeSummary}>
      <div className="mb-4">
        <Button asChild variant="ghost" className="h-9 gap-1.5 px-2">
          <Link href={overviewHref}>
            <ArrowLeft className="size-4" />
            Overview
          </Link>
        </Button>
      </div>

      <section className="rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
        <h2 className="mb-3 text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
          Locked identity
        </h2>
        <dl className="mb-6 grid grid-cols-1 gap-x-10 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-(--brand-label)">Family</dt>
            <dd className="mt-0.5 font-semibold">{product.family.code}</dd>
          </div>
          <div>
            <dt className="text-(--brand-label)">Base</dt>
            <dd className="mt-0.5 font-semibold">{product.base.code}</dd>
          </div>
          <div>
            <dt className="text-(--brand-label)">Index</dt>
            <dd className="mt-0.5 font-semibold">{product.index?.code ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-(--brand-label)">Material</dt>
            <dd className="mt-0.5 font-semibold">
              {product.material?.code ?? "—"}
            </dd>
          </div>
        </dl>

        {coatingError ? (
          <div className={`${errorBannerClass} mb-3`}>{coatingError}</div>
        ) : null}

        <CatalogSelectField
          className="w-full max-w-md"
          label="Coating"
          required={coatingRequired}
          value={coatingDraft}
          onValueChange={setCoatingDraft}
          options={coatingOptions}
          placeholder={coatingRequired ? "Select coating…" : "Optional"}
          hint={
            coatingRequired
              ? "Required for BRC. Saving regenerates SKUs and names."
              : "Saving regenerates SKUs and names."
          }
        />

        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            type="button"
            className="h-10 min-w-24 rounded-xl"
            disabled={pending}
            onClick={() => void saveCoating()}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : "Save"}
          </Button>
          <Button
            asChild
            type="button"
            variant="outline"
            className="h-10 min-w-24 rounded-xl"
          >
            <Link href={overviewHref}>Cancel</Link>
          </Button>
        </div>
      </section>
    </AdminPage>
  );
}

export default function LensProductParentEditPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";

  const { data, loading, error } = useGetLensProduct(id);
  const {
    data: coatingData,
    loading: coatingsLoading,
    error: coatingsError,
    refetch: refetchCoatings,
  } = useGetLensAttributes({
    type: "coating",
    activeOnly: true,
  });
  const product = data?.product ?? null;

  if (loading || coatingsLoading) {
    return (
      <AdminPage title="Edit product" subtitle="Loading catalog">
        <DetailSkeleton />
      </AdminPage>
    );
  }

  if (!product) {
    return (
      <AdminPage title="Edit product" subtitle="Not found">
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

  if (coatingsError) {
    return (
      <AdminPage title="Edit product" subtitle={product.attributeSummary}>
        <div className={errorBannerClass}>
          {coatingsError.message || "Failed to load coatings."}
        </div>
        <Button
          type="button"
          variant="outline"
          className="mt-4 h-9 rounded-xl"
          onClick={() => void refetchCoatings()}
        >
          Retry
        </Button>
      </AdminPage>
    );
  }

  return (
    <ParentCoatingEditForm
      key={product.id}
      product={product}
      coatings={coatingsWithCurrent(coatingData?.items ?? [], product)}
    />
  );
}
