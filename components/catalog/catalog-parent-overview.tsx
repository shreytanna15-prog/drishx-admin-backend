"use client";

import type { LensProduct } from "@/app/lib/admin-lens-catalog";

export function CatalogParentOverview({ product }: { product: LensProduct }) {
  const coatingRequired =
    (product.base.code ?? "").trim().toUpperCase() === "BRC";

  return (
    <section className="rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
      <h2 className="mb-3 text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
        Attributes
      </h2>
      <dl className="grid grid-cols-1 gap-x-10 gap-y-3 text-sm sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-(--brand-label)">Family</dt>
          <dd className="mt-0.5 font-semibold">{product.family.code}</dd>
          <p className="mt-0.5 text-xs text-(--brand-text-muted)">Locked after create</p>
        </div>
        <div className="min-w-0">
          <dt className="text-(--brand-label)">Base</dt>
          <dd className="mt-0.5 font-semibold">{product.base.code}</dd>
          <p className="mt-0.5 text-xs text-(--brand-text-muted)">Locked after create</p>
        </div>
        <div className="min-w-0">
          <dt className="text-(--brand-label)">Material</dt>
          <dd className="mt-0.5 font-semibold">
            {product.material?.code ?? "—"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-(--brand-label)">Index</dt>
          <dd className="mt-0.5 font-semibold">{product.index?.code ?? "—"}</dd>
          <p className="mt-0.5 text-xs text-(--brand-text-muted)">Locked after create</p>
        </div>
        <div className="min-w-0">
          <dt className="text-(--brand-label)">Coating</dt>
          <dd className="mt-0.5 font-semibold">
            {product.coating?.name || product.coating?.code || "—"}
          </dd>
          {coatingRequired && !product.coatingId ? (
            <p className="mt-1 text-xs text-amber-500 dark:text-amber-400">
              Required for BRC
            </p>
          ) : null}
        </div>
        <div className="min-w-0">
          <dt className="text-(--brand-label)">Color</dt>
          <dd className="mt-0.5 font-semibold">
            {product.color?.name || product.color?.code || "—"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-(--brand-label)">Diameter</dt>
          <dd className="mt-0.5 font-semibold">
            {product.diameter?.name || product.diameter?.code || "—"}
          </dd>
        </div>
        {product.family.supportsProgressiveType || product.progressiveType ? (
          <div className="min-w-0">
            <dt className="text-(--brand-label)">Progressive type</dt>
            <dd className="mt-0.5 font-semibold">
              {product.progressiveType?.name ||
                product.progressiveType?.code ||
                "—"}
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
