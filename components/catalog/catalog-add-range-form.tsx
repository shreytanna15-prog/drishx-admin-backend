"use client";

import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  AdditionMultiSelect,
  AxisMultiSelect,
  PowerRangeMultiSelect,
  catalogLabelClass,
} from "@/components/catalog/catalog-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LensAttribute, LensProduct } from "@/app/lib/admin-lens-catalog";
import { parseCatalogMoney } from "@/app/lib/catalog/catalog-money";
import { rangeCardKey } from "@/app/lib/catalog/catalog-range-card";
import { useGetLensAttributes } from "@/app/lib/modules/lens-catalog/query/use-get-lens-attributes";
import { useGetPowerRanges } from "@/app/lib/modules/lens-catalog/query/use-get-power-ranges";
import { useAddLensProductVariants } from "@/app/lib/modules/lens-catalog/mutation/use-add-lens-product-variants";
import {
  formatPowerRangeCompact,
  formatPowerRangeSpan,
} from "@/app/lib/catalog/catalog-power-select-options";

const inputClass =
  "h-10 rounded-xl border-(--brand-input-border) bg-(--brand-input-bg)";

const errorBannerClass =
  "rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";

function powerRangeAllowsAxis(cylMin: number, cylMax: number): boolean {
  return Math.max(Math.abs(cylMin), Math.abs(cylMax)) !== 0;
}

function attrNumericOptions(items: LensAttribute[]) {
  return items
    .filter((a) => a.value != null && Number.isFinite(a.value))
    .map((a) => ({
      id: a.id,
      label: a.name?.trim() || a.code,
      value: Number(a.value),
    }));
}

export function CatalogAddRangeForm({
  product,
  onAdded,
}: {
  product: LensProduct;
  onAdded: () => void | Promise<void>;
}) {
  const [addIds, setAddIds] = useState<string[]>([]);
  const [addAxisIds, setAddAxisIds] = useState<string[]>([]);
  const [addAdditionIds, setAddAdditionIds] = useState<string[]>([]);
  const [addPurchasePrice, setAddPurchasePrice] = useState("");
  const [addSellingPrice, setAddSellingPrice] = useState("");
  const [formError, setFormError] = useState("");

  const {
    data: powerRangeData,
    error: powerRangeError,
  } = useGetPowerRanges({ activeOnly: true });
  const powerRanges = useMemo(
    () => powerRangeData?.items ?? [],
    [powerRangeData]
  );
  const { data: axisData, error: axisError } = useGetLensAttributes({
    type: "axis",
    activeOnly: true,
  });
  const { data: additionData, error: additionError } = useGetLensAttributes({
    type: "addition",
    activeOnly: true,
  });
  const axes = axisData?.items ?? [];
  const additions = additionData?.items ?? [];
  const loadError =
    powerRangeError?.message ||
    axisError?.message ||
    additionError?.message ||
    "";

  const { mutate, pending } = useAddLensProductVariants({
    onError: (err) => setFormError(err.message),
  });

  const supportsAxis = Boolean(product.family.supportsAxis);
  const supportsAdd = Boolean(product.family.supportsAdd);

  const addRangesAllowAxis = useMemo(() => {
    if (addIds.length === 0) return false;
    const byId = new Map(powerRanges.map((r) => [r.id, r]));
    return addIds.some((id) => {
      const r = byId.get(id);
      return r ? powerRangeAllowsAxis(r.cylMin, r.cylMax) : false;
    });
  }, [addIds, powerRanges]);

  const showAddAxisMulti = supportsAxis && addRangesAllowAxis;

  const inheritedCount = useMemo(() => {
    const existing = new Set(
      product.variants.map((v) => rangeCardKey(v.powerRangeId, v.axisId))
    );
    const byId = new Map(powerRanges.map((r) => [r.id, r]));
    let count = 0;
    for (const id of addIds) {
      const r = byId.get(id);
      const axisChoices: Array<string | null> =
        showAddAxisMulti &&
        addAxisIds.length > 0 &&
        r &&
        powerRangeAllowsAxis(r.cylMin, r.cylMax)
          ? addAxisIds
          : [null];
      for (const axisId of axisChoices) {
        if (existing.has(rangeCardKey(id, axisId))) count += 1;
      }
    }
    return count;
  }, [product.variants, powerRanges, addIds, addAxisIds, showAddAxisMulti]);

  async function addRanges() {
    if (addIds.length === 0) return;
    const purchase = parseCatalogMoney(addPurchasePrice, "Purchase price");
    if (!purchase.ok) {
      setFormError(purchase.error);
      return;
    }
    const selling = parseCatalogMoney(addSellingPrice, "Selling price");
    if (!selling.ok) {
      setFormError(selling.error);
      return;
    }
    setFormError("");
    const beforeIds = new Set(product.variants.map((v) => v.id));
    const result = await mutate({
      productId: product.id,
      payload: {
        powerRangeIds: addIds,
        axisIds: showAddAxisMulti ? addAxisIds : [],
        additionIds: supportsAdd ? addAdditionIds : [],
        purchasePrice: purchase.value,
        sellingPrice: selling.value,
      },
    });
    if (!result) return;
    const created = result.product.variants.filter((v) => !beforeIds.has(v.id));
    if (created.length === 0) {
      setFormError("Those combinations already exist.");
      return;
    }
    setAddIds([]);
    setAddAxisIds([]);
    setAddAdditionIds([]);
    setAddPurchasePrice("");
    setAddSellingPrice("");
    await onAdded();
  }

  return (
    <section className="rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
      <h2 className="mb-3 text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
        Add power range
      </h2>
      {loadError ? (
        <div className={`${errorBannerClass} mb-3`}>{loadError}</div>
      ) : null}
      {formError ? (
        <div className={`${errorBannerClass} mb-3`}>{formError}</div>
      ) : null}
      <PowerRangeMultiSelect
        options={powerRanges.map((r) => ({
          id: r.id,
          label: formatPowerRangeCompact(r.sphMin, r.sphMax, r.cylMin, r.cylMax),
          cylSummary: `${formatPowerRangeSpan(r.sphMin, r.sphMax)} / ${formatPowerRangeSpan(r.cylMin, r.cylMax)}`,
        }))}
        selectedIds={addIds}
        onChange={setAddIds}
      />

      {showAddAxisMulti ? (
        <AxisMultiSelect
          options={attrNumericOptions(axes)}
          selectedIds={addAxisIds}
          onChange={setAddAxisIds}
        />
      ) : null}

      {supportsAdd ? (
        <AdditionMultiSelect
          options={attrNumericOptions(additions)}
          selectedIds={addAdditionIds}
          onChange={setAddAdditionIds}
        />
      ) : null}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className={catalogLabelClass}>Purchase price (₹)</span>
          <Input
            value={addPurchasePrice}
            onChange={(e) => setAddPurchasePrice(e.target.value)}
            className={inputClass}
            inputMode="decimal"
            placeholder="Optional — 0 if blank"
          />
        </label>
        <label className="grid gap-1.5">
          <span className={catalogLabelClass}>Selling price (₹)</span>
          <Input
            value={addSellingPrice}
            onChange={(e) => setAddSellingPrice(e.target.value)}
            className={inputClass}
            inputMode="decimal"
            placeholder="Optional — 0 if blank"
          />
        </label>
      </div>

      {inheritedCount > 0 ? (
        <p className="mt-3 text-sm text-(--brand-text-muted)">
          {inheritedCount === 1
            ? "1 selected range already exists."
            : `${inheritedCount} selected ranges already exist.`}{" "}
          New options on an existing range keep that range&apos;s prices and
          status. The prices above apply only to new ranges.
        </p>
      ) : null}

      <Button
        type="button"
        className="mt-4 h-9 rounded-xl bg-(--brand-primary) px-3 font-bold text-black"
        disabled={pending || addIds.length === 0}
        onClick={() => void addRanges()}
      >
        {pending ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Adding…
          </>
        ) : (
          "Add selected ranges"
        )}
      </Button>
    </section>
  );
}
