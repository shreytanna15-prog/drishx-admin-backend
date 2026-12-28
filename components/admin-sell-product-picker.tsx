"use client";

import { useEffect, useMemo, useState } from "react";
import {
  formatMoney,
  resolveAdminPowerSelection,
  type AdminCatalogPowerHit,
  type AdminResolveSelectionResult,
} from "@/app/lib/admin-orders";
import type { SellPickerProduct } from "@/app/lib/catalog/product-sku-group-picker";
import { snapCylForSph } from "@/app/lib/product-sku-group-snap";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const selectClass =
  "mt-1 h-10 w-full rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-2";

function sphOptionsFor(item: SellPickerProduct, axisKey: string): number[] {
  const map = item.allowedCylBySphByAxis?.[axisKey] ?? {};
  return (item.sphValues ?? []).filter((s) => (map[s.toFixed(2)] ?? []).length > 0);
}

export function AdminSellProductPicker({
  productId,
  family,
  base,
  item,
  onPickPower,
}: {
  productId: string;
  family: string;
  base: string;
  item: SellPickerProduct;
  onPickPower: (power: AdminCatalogPowerHit, qty: number) => void;
}) {
  const [axisKey, setAxisKey] = useState(item.axisKeys[0] ?? "NA");
  const [sph, setSph] = useState(() => sphOptionsFor(item, item.axisKeys[0] ?? "NA")[0] ?? 0);
  const [cyl, setCyl] = useState(
    () => item.allowedCylBySphByAxis?.[item.axisKeys[0] ?? "NA"]?.[sph.toFixed(2)]?.[0] ?? 0
  );
  const [wantedAddition, setWantedAddition] = useState<number | "none" | null>(null);
  const [wantedEye, setWantedEye] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [resolved, setResolved] = useState<{
    key: string;
    result: AdminResolveSelectionResult | null;
    error: string | null;
  } | null>(null);

  const allowed = item.allowedCylBySphByAxis?.[axisKey] ?? {};
  const sphOptions = useMemo(() => sphOptionsFor(item, axisKey), [item, axisKey]);
  const cylOptions = allowed[sph.toFixed(2)] ?? [];

  const range = item.ranges.find(
    (r) =>
      r.axisKey === axisKey &&
      sph >= r.sphMin &&
      sph <= r.sphMax &&
      cyl >= r.cylMin &&
      cyl <= r.cylMax &&
      !(r.blocksPlano && (sph === 0 || cyl === 0))
  );
  const additions = range?.additions ?? [];
  const hasNoAddition =
    additions.length > 0 && (range?.combinations ?? []).some((c) => c.addition == null);
  const noAddition = hasNoAddition && wantedAddition === "none";
  const addition = noAddition
    ? null
    : typeof wantedAddition === "number" && additions.includes(wantedAddition)
      ? wantedAddition
      : (additions[0] ?? null);
  const eyes = [
    ...new Set(
      (range?.combinations ?? []).flatMap((c) =>
        c.eye && c.addition === addition ? [c.eye] : []
      )
    ),
  ].sort();
  const eye = wantedEye && eyes.includes(wantedEye) ? wantedEye : (eyes[0] ?? null);

  const selectionKey = [item.key, axisKey, sph, cyl, addition, noAddition, eye].join("|");
  const current = resolved?.key === selectionKey ? resolved : null;
  const result = current?.result ?? null;

  useEffect(() => {
    let cancelled = false;
    resolveAdminPowerSelection({
      productId,
      sph,
      cyl,
      axis: axisKey === "NA" ? null : Number(axisKey),
      groupId: item.groupId,
      rangeKey: item.rangeKey,
      addition,
      ...(noAddition ? { noAddition: true } : {}),
      eye,
    }).then(
      (res) => {
        if (!cancelled) setResolved({ key: selectionKey, result: res, error: null });
      },
      (err: unknown) => {
        if (!cancelled) {
          setResolved({
            key: selectionKey,
            result: null,
            error: err instanceof Error ? err.message : "Could not resolve that power.",
          });
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [productId, item.groupId, item.rangeKey, axisKey, sph, cyl, addition, noAddition, eye, selectionKey]);

  function changeAxis(next: string) {
    const map = item.allowedCylBySphByAxis?.[next] ?? {};
    const options = sphOptionsFor(item, next);
    const nextSph = options.includes(sph) ? sph : (options[0] ?? 0);
    setAxisKey(next);
    setSph(nextSph);
    setCyl(snapCylForSph(cyl, map[nextSph.toFixed(2)] ?? []));
  }

  return (
    <div
      className="space-y-3 rounded-xl border border-(--brand-card-border) p-3"
      data-testid="sell-product-picker"
    >
      <div>
        <p className="text-sm font-bold text-(--brand-text)">{item.label}</p>
        <p className="text-sm text-(--brand-text-muted)">
          {formatMoney(item.sellingPrice)} / pair
        </p>
      </div>
      {item.axisKeys.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {item.axisKeys.map((a) => (
            <button
              key={a}
              type="button"
              className={cn(
                "rounded-xl border px-3 py-1.5 text-sm",
                axisKey === a
                  ? "border-(--brand-primary) bg-(--brand-primary)/10"
                  : "border-(--brand-card-border)"
              )}
              onClick={() => changeAxis(a)}
            >
              {a === "NA" ? "No axis" : `Axis ${a}`}
            </button>
          ))}
        </div>
      ) : null}
      <label className="block text-xs font-semibold text-(--brand-label)">
        SPH
        <select
          className={selectClass}
          value={sph}
          onChange={(e) => {
            const next = Number(e.target.value);
            setSph(next);
            setCyl(snapCylForSph(cyl, allowed[next.toFixed(2)] ?? []));
          }}
        >
          {sphOptions.map((s) => (
            <option key={s} value={s}>
              {s.toFixed(2)}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-semibold text-(--brand-label)">
        CYL
        <select
          className={selectClass}
          value={cyl}
          onChange={(e) => setCyl(Number(e.target.value))}
        >
          {cylOptions.map((c) => (
            <option key={c} value={c}>
              {c.toFixed(2)}
            </option>
          ))}
        </select>
      </label>
      {additions.length > 1 || hasNoAddition ? (
        <label className="block text-xs font-semibold text-(--brand-label)">
          ADD
          <select
            className={selectClass}
            value={noAddition ? "none" : (addition ?? "")}
            onChange={(e) =>
              setWantedAddition(e.target.value === "none" ? "none" : Number(e.target.value))
            }
          >
            {hasNoAddition ? <option value="none">No ADD</option> : null}
            {additions.map((add) => (
              <option key={add} value={add}>
                {add}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {eyes.length > 1 ? (
        <label className="block text-xs font-semibold text-(--brand-label)">
          Eye
          <select
            className={selectClass}
            value={eye ?? ""}
            onChange={(e) => setWantedEye(e.target.value)}
          >
            {eyes.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <p className="text-xs text-(--brand-text-muted)">
        {current?.error ??
          (result ? `${result.available} available` : "Checking availability…")}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-semibold text-(--brand-label)">
          Qty
          <Input
            type="number"
            min={1}
            className="mt-1 h-10 w-24 rounded-xl"
            value={qty}
            onChange={(e) => setQty(Math.max(1, Math.round(Number(e.target.value) || 1)))}
          />
        </label>
        <Button
          type="button"
          className="h-10 rounded-xl bg-(--brand-primary) font-bold"
          disabled={!result?.lensProductPowerId || result.available <= 0}
          onClick={() => {
            if (!result?.lensProductPowerId) return;
            onPickPower(
              {
                id: result.lensProductPowerId,
                variantId: result.variantId,
                skuCode: result.skuCode,
                name: result.name,
                variantName: result.variantName,
                skuGroupId: result.groupId,
                family,
                base,
                sph: result.sph,
                cyl: result.cyl,
                axis: result.axis,
                addition: result.addition,
                eye: result.eye,
                price: result.sellingPrice,
                available: result.available,
              },
              qty
            );
            setQty(1);
          }}
        >
          Add to cart
        </Button>
      </div>
    </div>
  );
}
