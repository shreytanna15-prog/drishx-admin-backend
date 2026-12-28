"use client";

import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  activateProductSkuGroupByIdRequest,
  createProductSkuGroupRequest,
  deactivateProductSkuGroupByIdRequest,
  deleteProductSkuGroupByIdRequest,
  previewProductSkuGroupByIdRequest,
  previewProductSkuGroupRequest,
  updateProductSkuGroupByIdRequest,
  type LensProductVariant,
  type ProductSkuGroup,
  type SkuGroupPreview,
} from "@/app/lib/admin-lens-catalog";
import {
  collapseVariantsToRangeCards,
  rangeCardKey,
  serializedVariantToRangeInput,
} from "@/app/lib/catalog/catalog-range-card";
import {
  buildSkuGroupName,
  storedSkuGroupName,
} from "@/app/lib/catalog/product-sku-group-name";
import { useGetProductSkuGroups } from "@/app/lib/modules/lens-catalog/query/use-get-product-sku-groups";
import { TableSkeleton } from "@/components/admin-skeletons";
import { SkuChip } from "@/components/catalog/sku-chip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { catalogLabelClass } from "@/components/catalog/catalog-field";

const errorBannerClass =
  "rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";

const inputClass =
  "h-10 rounded-xl border-(--brand-input-border) bg-(--brand-input-bg)";

function formatMoney(n: number) {
  return n.toFixed(2);
}

function apiMessages(err: unknown): string[] {
  if (err instanceof AdminApiError) {
    const msgs = err.details.messages;
    if (Array.isArray(msgs) && msgs.every((m) => typeof m === "string")) {
      return msgs as string[];
    }
    return [err.message];
  }
  return ["Something went wrong."];
}

type Props = {
  productId: string;
  productName: string;
  variants: LensProductVariant[];
  onChanged?: () => void | Promise<void>;
};

type RangeCard = ReturnType<typeof collapseVariantsToRangeCards>[number];

function cardLabel(card: { rangeLabel: string; axis: number | null }) {
  return card.axis == null
    ? card.rangeLabel
    : `${card.rangeLabel} · Axis ${card.axis}°`;
}

function initialMemberKeys(
  group: ProductSkuGroup | null,
  variants: LensProductVariant[]
) {
  if (!group) return [];
  return [
    ...new Set(
      group.members.flatMap((m) => {
        const variant = variants.find((v) => v.id === m.variantId);
        return variant
          ? [rangeCardKey(variant.powerRangeId, variant.axisId)]
          : [];
      })
    ),
  ];
}

function initialPrimaryKey(
  group: ProductSkuGroup | null,
  variants: LensProductVariant[],
  keys: string[]
) {
  if (!group) return null;
  const primary = group.primaryVariantId
    ? variants.find((v) => v.id === group.primaryVariantId)
    : null;
  return primary
    ? rangeCardKey(primary.powerRangeId, primary.axisId)
    : (keys[0] ?? null);
}

function GroupEditor({
  productId,
  productName,
  variants,
  cards,
  selectedId,
  selectedGroup,
  takenByOtherGroup,
  onReload,
  onSelectedId,
  onChanged,
}: {
  productId: string;
  productName: string;
  variants: LensProductVariant[];
  cards: RangeCard[];
  selectedId: string | "new";
  selectedGroup: ProductSkuGroup | null;
  takenByOtherGroup: Map<string, string>;
  onReload: () => Promise<void>;
  onSelectedId: (id: string | "new" | null) => void;
  onChanged?: () => void | Promise<void>;
}) {
  const initialKeys = initialMemberKeys(selectedGroup, variants);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorLines, setErrorLines] = useState<string[]>([]);
  const [customName, setCustomName] = useState<string | null>(
    selectedGroup?.name ?? null
  );
  const [sellingPrice, setSellingPrice] = useState(
    selectedId === "new" ? "" : String(selectedGroup?.sellingPrice ?? "")
  );
  const [memberCardKeys, setMemberCardKeys] = useState<string[]>(
    selectedId === "new" ? [] : initialKeys
  );
  const [primaryCardKey, setPrimaryCardKey] = useState<string | null>(
    selectedId === "new"
      ? null
      : initialPrimaryKey(selectedGroup, variants, initialKeys)
  );
  const [preview, setPreview] = useState<SkuGroupPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewAxisKey, setPreviewAxisKey] = useState<string | null>(null);
  const memberSet = useMemo(() => new Set(memberCardKeys), [memberCardKeys]);
  const generatedName = useMemo(() => {
    const ranges = cards.filter((c) => memberSet.has(c.key)).map((c) => c.representative);
    const product = variants[0]?.product;
    return product ? buildSkuGroupName(product, ranges) : productName;
  }, [cards, memberSet, variants, productName]);
  const name = customName ?? generatedName;
  const storedName = storedSkuGroupName(customName, generatedName);
  const dirty =
    !selectedGroup ||
    storedName !== (selectedGroup.name ?? null) ||
    Number(sellingPrice) !== selectedGroup.sellingPrice ||
    memberCardKeys.length !== initialKeys.length ||
    memberCardKeys.some((k, i) => k !== initialKeys[i]) ||
    primaryCardKey !== initialPrimaryKey(selectedGroup, variants, initialKeys);

  function childIdsForKeys(keys: string[]) {
    return keys.flatMap((key) => {
      const card = cards.find((c) => c.key === key);
      return card?.childVariantIds ?? [];
    });
  }

  function toggleCard(key: string) {
    setMemberCardKeys((prev) => {
      if (prev.includes(key)) {
        const next = prev.filter((k) => k !== key);
        if (primaryCardKey === key) setPrimaryCardKey(next[0] ?? null);
        return next;
      }
      const next = [...prev, key];
      if (!primaryCardKey) setPrimaryCardKey(key);
      if (!sellingPrice.trim()) {
        const card = cards.find((c) => c.key === key);
        if (card) setSellingPrice(String(card.sellingPrice));
      }
      return next;
    });
  }

  async function save(): Promise<boolean> {
    setBusy(true);
    setError("");
    setErrorLines([]);
    try {
      const price = Number(sellingPrice);
      if (!(price > 0)) {
        setError("Group selling price must be greater than zero.");
        return false;
      }
      if (memberCardKeys.length < 2) {
        setError("Select at least two range cards.");
        return false;
      }
      const mismatch = memberCardKeys.some((key) => {
        const card = cards.find((c) => c.key === key);
        return Boolean(card?.priceMismatch);
      });
      if (mismatch) {
        setError(
          "A selected range has mismatched child prices. Save the range prices first."
        );
        return false;
      }
      const primaryCard = cards.find((c) => c.key === primaryCardKey);
      const payload = {
        name: storedName,
        sellingPrice: price,
        primaryVariantId: primaryCard?.representative.id ?? null,
        memberVariantIds: childIdsForKeys(memberCardKeys),
      };
      const res =
        selectedId !== "new"
          ? await updateProductSkuGroupByIdRequest(selectedId, payload)
          : await createProductSkuGroupRequest(productId, payload);
      await onReload();
      onSelectedId(res.group.id);
      await onChanged?.();
      return true;
    } catch (err) {
      const lines = apiMessages(err);
      setError(lines[0] ?? "Save failed.");
      setErrorLines(lines.slice(1));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function activate() {
    if (!selectedGroup) return;
    if (dirty && !(await save())) return;
    setBusy(true);
    setError("");
    setErrorLines([]);
    try {
      await activateProductSkuGroupByIdRequest(selectedGroup.id);
      await onReload();
      await onChanged?.();
    } catch (err) {
      const lines = apiMessages(err);
      setError("Cannot activate");
      setErrorLines(lines);
    } finally {
      setBusy(false);
    }
  }

  async function deactivate() {
    if (!selectedGroup) return;
    setBusy(true);
    setError("");
    setErrorLines([]);
    try {
      await deactivateProductSkuGroupByIdRequest(selectedGroup.id);
      await onReload();
      await onChanged?.();
    } catch (err) {
      setError(apiMessages(err)[0] ?? "Deactivate failed.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selectedGroup) return;
    if (!window.confirm("Delete this SKU group? Ranges stay on the product.")) {
      return;
    }
    setBusy(true);
    setError("");
    setErrorLines([]);
    try {
      await deleteProductSkuGroupByIdRequest(selectedGroup.id);
      onSelectedId(null);
      setPreview(null);
      await onReload();
      await onChanged?.();
    } catch (err) {
      setError(apiMessages(err)[0] ?? "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  async function runPreview() {
    setPreviewBusy(true);
    setError("");
    try {
      const ids = childIdsForKeys(memberCardKeys);
      const res =
        selectedId !== "new"
          ? await previewProductSkuGroupByIdRequest(
              selectedId,
              ids.length > 0 ? ids : undefined
            )
          : await previewProductSkuGroupRequest(
              productId,
              ids.length > 0 ? ids : undefined
            );
      setPreview(res);
    } catch (err) {
      setError(apiMessages(err)[0] ?? "Preview failed.");
    } finally {
      setPreviewBusy(false);
    }
  }

  const colorByVariant = new Map(
    (preview?.legend ?? []).map((l) => [l.variantId, l.color])
  );

  return (
    <>
      {(error || errorLines.length > 0) && (
        <div className={`${errorBannerClass} mb-4`}>
          <p className="font-semibold">{error || "Cannot activate"}</p>
          {errorLines.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {errorLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 sm:col-span-2">
          <span className={catalogLabelClass}>Name</span>
          <Input
            value={name}
            onChange={(e) => setCustomName(e.target.value)}
            className={inputClass}
            placeholder={generatedName}
          />
          <span className="text-xs text-(--brand-text-muted)">
            {storedName ? (
              <button
                type="button"
                className="underline"
                onClick={() => setCustomName(null)}
              >
                Use generated name
              </button>
            ) : (
              "Generated from the selected ranges. Type to use a custom name."
            )}
          </span>
        </label>
        <label className="grid gap-1.5">
          <span className={catalogLabelClass}>Group selling price (₹)</span>
          <Input
            value={sellingPrice}
            onChange={(e) => setSellingPrice(e.target.value)}
            className={inputClass}
            inputMode="decimal"
          />
          {selectedGroup?.isActive &&
          Number(sellingPrice) > 0 &&
          Number(sellingPrice) !== selectedGroup.sellingPrice ? (
            <span className="text-xs text-(--brand-text-muted)">
              Saving updates the selling price of every member range.
            </span>
          ) : null}
        </label>
      </div>

      <div className="mt-5">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-(--brand-label)">
          Range cards
        </h3>
        <ul className="divide-y divide-(--brand-card-border) rounded-xl border border-(--brand-card-border)">
          {cards.length === 0 ? (
            <li className="px-3 py-3 text-sm text-(--brand-text-muted)">
              No ranges on this product.
            </li>
          ) : (
            cards.map((card) => {
              const taken = takenByOtherGroup.get(card.key);
              const checked = memberSet.has(card.key);
              const isPrimary = primaryCardKey === card.key;
              return (
                <li
                  key={card.key}
                  className="flex flex-wrap items-center gap-3 px-3 py-2.5"
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={Boolean(taken) || (!card.isActive && !checked)}
                      onChange={() => toggleCard(card.key)}
                      className="size-4 accent-(--brand-primary)"
                    />
                    <SkuChip sku={card.displaySku} />
                    <span className="truncate text-sm">{cardLabel(card)}</span>
                  </label>
                  <span className="text-xs tabular-nums text-(--brand-text-muted)">
                    sell {formatMoney(card.sellingPrice)} · buy{" "}
                    {formatMoney(card.purchasePrice)}
                    {!card.isActive ? " · inactive" : ""}
                    {card.statusMixed ? " · mixed status (active SKUs only)" : ""}
                    {card.priceMismatch ? " · price mismatch" : ""}
                    {taken ? ` · in ${taken}` : ""}
                  </span>
                  {checked ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={isPrimary ? "default" : "outline"}
                      className="h-8 rounded-lg"
                      onClick={() => setPrimaryCardKey(card.key)}
                    >
                      {isPrimary ? "Primary" : "Set primary"}
                    </Button>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          className="h-9 rounded-xl bg-(--brand-primary) px-3 font-bold text-black"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Save group
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-9 rounded-xl"
          disabled={previewBusy || memberCardKeys.length === 0}
          onClick={() => void runPreview()}
        >
          {previewBusy ? <Loader2 className="size-4 animate-spin" /> : null}
          Preview matrix
        </Button>
        {selectedGroup && !selectedGroup.isActive ? (
          <Button
            type="button"
            className="h-9 rounded-xl bg-(--brand-primary) px-3 font-bold text-black"
            disabled={busy || memberCardKeys.length < 2}
            onClick={() => void activate()}
          >
            Activate
          </Button>
        ) : null}
        {selectedGroup?.isActive ? (
          <Button
            type="button"
            variant="outline"
            className="h-9 rounded-xl"
            disabled={busy}
            onClick={() => void deactivate()}
          >
            Deactivate
          </Button>
        ) : null}
        {selectedGroup ? (
          <Button
            type="button"
            variant="outline"
            className="h-9 rounded-xl text-red-700 dark:text-red-300"
            disabled={busy || selectedGroup.isActive}
            onClick={() => void remove()}
          >
            Delete group
          </Button>
        ) : null}
      </div>

      {preview && preview.sphValues.length > 0 ? (
        <div className="mt-5 overflow-x-auto rounded-xl border border-(--brand-card-border) p-3">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-(--brand-label)">
            Preview — legal cells by range card
          </h3>
          {preview.axes.length > 1 ? (
            <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-(--brand-text-muted)">Axis:</span>
              {preview.axes.map((a) => {
                const active =
                  (previewAxisKey ?? preview.axes[0]!.axisKey) === a.axisKey;
                return (
                  <button
                    key={a.axisKey}
                    type="button"
                    onClick={() => setPreviewAxisKey(a.axisKey)}
                    className={`rounded-full border px-2.5 py-0.5 font-semibold ${
                      active
                        ? "border-(--brand-primary) bg-(--brand-primary) text-(--brand-primary-text)"
                        : "border-(--brand-card-border) text-(--brand-text-muted)"
                    }`}
                  >
                    {a.axis === null ? "No axis" : `${a.axis}°`}
                  </button>
                );
              })}
            </div>
          ) : null}
          <div className="mb-3 flex flex-wrap gap-3 text-xs">
            {preview.legend.map((l) => (
              <span key={l.variantId} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block size-3 rounded-sm border border-black/10"
                  style={{ background: l.color }}
                />
                {l.skuCode}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-3 rounded-sm bg-red-400/80" />
              collision
            </span>
          </div>
          <table className="border-collapse text-[10px] tabular-nums">
            <thead>
              <tr>
                <th className="sticky left-0 bg-(--brand-card) p-1 text-left">
                  SPH↓ / CYL→
                </th>
                {preview.cylValues.map((c) => (
                  <th
                    key={c}
                    className="p-1 font-normal text-(--brand-text-muted)"
                  >
                    {c.toFixed(2)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.sphValues.map((sph) => (
                <tr key={sph}>
                  <th className="sticky left-0 bg-(--brand-card) p-1 text-left font-normal text-(--brand-text-muted)">
                    {sph.toFixed(2)}
                  </th>
                  {preview.cylValues.map((cyl) => {
                    const activeAxisKey =
                      previewAxisKey ?? preview.axes[0]?.axisKey ?? "NA";
                    const cell = preview.cells.find(
                      (c) =>
                        c.sph === sph &&
                        c.cyl === cyl &&
                        (c.axis === null ? "NA" : String(c.axis)) ===
                          activeAxisKey
                    );
                    let bg = "transparent";
                    if (cell?.status === "collision") bg = "rgba(248,113,113,0.7)";
                    else if (cell?.status === "ok" && cell.variantId) {
                      bg = colorByVariant.get(cell.variantId) ?? "#E5E7EB";
                    }
                    return (
                      <td
                        key={`${sph}-${cyl}`}
                        className="h-4 w-4 border border-black/5 p-0"
                        style={{ background: bg }}
                        title={
                          cell?.status === "collision"
                            ? `Collision: ${(cell.skuCodes ?? []).join(", ")}`
                            : cell?.status === "ok"
                              ? (cell.variantId ?? "")
                              : "empty"
                        }
                      />
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {preview.collisions.length > 0 ? (
            <ul className="mt-3 list-disc pl-5 text-xs text-red-700 dark:text-red-300">
              {preview.collisions.slice(0, 12).map((c) => (
                <li key={c.key}>
                  SPH {c.sph.toFixed(2)} / CYL {c.cyl.toFixed(2)} —{" "}
                  {c.skuCodes.join(" & ")}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-xs text-(--brand-text-muted)">
              Collisions: none
            </p>
          )}
        </div>
      ) : null}
    </>
  );
}

export function ProductSkuGroupSection({
  productId,
  productName,
  variants,
  onChanged,
}: Props) {
  const { data, loading, error, refetch } = useGetProductSkuGroups(productId);
  const groups = useMemo(() => data?.groups ?? [], [data?.groups]);
  const [selectedId, setSelectedId] = useState<string | "new" | null>(null);
  const cards = useMemo(
    () =>
      collapseVariantsToRangeCards(variants.map(serializedVariantToRangeInput)),
    [variants]
  );
  const effectiveId =
    selectedId ?? (groups.length > 0 ? groups[0]!.id : null);
  const selectedGroup =
    effectiveId && effectiveId !== "new"
      ? (groups.find((g) => g.id === effectiveId) ?? null)
      : null;

  const takenByOtherGroup = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of groups) {
      if (group.id === selectedGroup?.id) continue;
      for (const member of group.members) {
        const variant = variants.find((v) => v.id === member.variantId);
        if (!variant) continue;
        map.set(
          rangeCardKey(variant.powerRangeId, variant.axisId),
          group.label || group.id
        );
      }
    }
    return map;
  }, [groups, selectedGroup?.id, variants]);

  if (loading) {
    return (
      <section className="mb-6 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
        <TableSkeleton compact rows={4} columns={3} />
      </section>
    );
  }

  return (
    <section className="mb-6 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
          SKU groups
        </h2>
        <Button
          type="button"
          className="h-9 rounded-xl bg-(--brand-primary) px-3 font-bold text-black"
          onClick={() => setSelectedId("new")}
        >
          Create group
        </Button>
      </div>
      <p className="mb-4 text-sm text-(--brand-text-muted)">
        A group is two or more same-price range cards on this product. Leftover
        ranges stay sellable on their own.
      </p>

      {error ? (
        <div className={`${errorBannerClass} mb-4`}>{error.message}</div>
      ) : null}

      {groups.length > 0 ? (
        <ul className="mb-4 divide-y divide-(--brand-card-border) rounded-xl border border-(--brand-card-border)">
          {groups.map((group) => {
            const labels = [
              ...new Set(
                group.members.flatMap((m) => {
                  const variant = variants.find((v) => v.id === m.variantId);
                  if (!variant) return [];
                  const card = cards.find(
                    (c) =>
                      c.key ===
                      rangeCardKey(variant.powerRangeId, variant.axisId)
                  );
                  return card ? [cardLabel(card)] : [];
                })
              ),
            ];
            return (
              <li key={group.id}>
                <button
                  type="button"
                  className={`flex w-full flex-wrap items-center gap-2 px-3 py-2.5 text-left ${
                    effectiveId === group.id ? "bg-(--brand-primary)/10" : ""
                  }`}
                  onClick={() => setSelectedId(group.id)}
                >
                  <span className="font-semibold">
                    {group.label || "Untitled group"}
                  </span>
                  <Badge variant={group.isActive ? "default" : "secondary"}>
                    {group.isActive ? "Active" : "Inactive"}
                  </Badge>
                  <span className="text-xs tabular-nums text-(--brand-text-muted)">
                    ₹{formatMoney(group.sellingPrice)}
                  </span>
                  <span className="text-xs text-(--brand-text-muted)">
                    {labels.join(" · ") || "No ranges"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mb-4 text-sm text-(--brand-text-muted)">
          No SKU groups on this product yet.
        </p>
      )}

      {effectiveId === "new" || selectedGroup ? (
        <GroupEditor
          key={`${effectiveId}:${selectedGroup?.id ?? "new"}:${groups.map((g) => g.id).join(",")}`}
          productId={productId}
          productName={productName}
          variants={variants}
          cards={cards}
          selectedId={effectiveId === "new" ? "new" : selectedGroup!.id}
          selectedGroup={selectedGroup}
          takenByOtherGroup={takenByOtherGroup}
          onReload={async () => {
            await refetch();
          }}
          onSelectedId={setSelectedId}
          onChanged={onChanged}
        />
      ) : null}
    </section>
  );
}
