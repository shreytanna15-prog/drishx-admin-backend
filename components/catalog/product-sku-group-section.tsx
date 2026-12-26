"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  activateProductSkuGroupRequest,
  deactivateProductSkuGroupRequest,
  deleteProductSkuGroupRequest,
  fetchProductSkuGroup,
  previewProductSkuGroupRequest,
  upsertProductSkuGroupRequest,
  type LensProductVariant,
  type ProductSkuGroup,
  type SkuGroupPreview,
} from "@/app/lib/admin-lens-catalog";
import { SkuChip } from "@/components/catalog/sku-chip";
import { moveMember } from "@/app/lib/catalog/move-member";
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

export function ProductSkuGroupSection({
  productId,
  productName,
  variants,
  onChanged,
}: Props) {
  const [group, setGroup] = useState<ProductSkuGroup | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorLines, setErrorLines] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [primaryId, setPrimaryId] = useState<string | null>(null);
  const [preview, setPreview] = useState<SkuGroupPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewAxisKey, setPreviewAxisKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setErrorLines([]);
    try {
      const res = await fetchProductSkuGroup(productId);
      const g = res.group;
      setGroup(g);
      if (g) {
        setName(g.name ?? "");
        setSellingPrice(String(g.sellingPrice));
        setMemberIds(g.members.map((m) => m.variantId));
        setPrimaryId(g.primaryVariantId);
      } else {
        const label = productName?.trim() || "SKU";
        setName(`${label} group`);
        setSellingPrice("");
        setMemberIds([]);
        setPrimaryId(null);
      }
    } catch (err) {
      setError(apiMessages(err)[0] ?? "Failed to load SKU group.");
    } finally {
      setLoading(false);
    }
  }, [productId, productName]);

  useEffect(() => {
    void load();
  }, [load]);

  const memberSet = useMemo(() => new Set(memberIds), [memberIds]);

  function toggleMember(variantId: string) {
    setMemberIds((prev) => {
      if (prev.includes(variantId)) {
        const next = prev.filter((id) => id !== variantId);
        if (primaryId === variantId) {
          setPrimaryId(next[0] ?? null);
        }
        return next;
      }
      const next = [...prev, variantId];
      if (!primaryId) setPrimaryId(variantId);
      return next;
    });
  }

  async function save() {
    setBusy(true);
    setError("");
    setErrorLines([]);
    try {
      const price = Number(sellingPrice);
      if (!(price > 0)) {
        setError("Group selling price must be greater than zero.");
        return;
      }
      if (memberIds.length === 0) {
        setError("Select at least one member SKU.");
        return;
      }
      const res = await upsertProductSkuGroupRequest(productId, {
        name: name.trim() || null,
        sellingPrice: price,
        primaryVariantId: primaryId,
        memberVariantIds: memberIds,
      });
      setGroup(res.group);
      setName(res.group.name ?? "");
      setSellingPrice(String(res.group.sellingPrice));
      setMemberIds(res.group.members.map((m) => m.variantId));
      setPrimaryId(res.group.primaryVariantId);
      await onChanged?.();
    } catch (err) {
      const lines = apiMessages(err);
      setError(lines[0] ?? "Save failed.");
      setErrorLines(lines.slice(1));
    } finally {
      setBusy(false);
    }
  }

  async function activate() {
    setBusy(true);
    setError("");
    setErrorLines([]);
    try {
      const res = await activateProductSkuGroupRequest(productId);
      setGroup(res.group);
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
    setBusy(true);
    setError("");
    setErrorLines([]);
    try {
      const res = await deactivateProductSkuGroupRequest(productId);
      setGroup(res.group);
      await onChanged?.();
    } catch (err) {
      setError(apiMessages(err)[0] ?? "Deactivate failed.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Delete this SKU group? Members stay as variants.")) {
      return;
    }
    setBusy(true);
    setError("");
    setErrorLines([]);
    try {
      await deleteProductSkuGroupRequest(productId);
      setGroup(null);
      setPreview(null);
      setMemberIds([]);
      setPrimaryId(null);
      setName(`${productName} group`);
      setSellingPrice("");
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
      const res = await previewProductSkuGroupRequest(
        productId,
        memberIds.length > 0 ? memberIds : undefined
      );
      setPreview(res);
    } catch (err) {
      setError(apiMessages(err)[0] ?? "Preview failed.");
    } finally {
      setPreviewBusy(false);
    }
  }

  function seedDraft() {
    const active = variants.filter((v) => v.isActive);
    const first = active[0] ?? variants[0];
    const label = productName?.trim() || "SKU";
    setName(`${label} group`);
    setSellingPrice(first ? String(first.sellingPrice) : "");
    setMemberIds([]);
    setPrimaryId(null);
    setGroup({
      id: "",
      productId,
      name: `${label} group`,
      sellingPrice: first?.sellingPrice ?? 0,
      isActive: false,
      primaryVariantId: null,
      members: [],
    });
  }

  if (loading) {
    return (
      <section className="mb-6 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
        <div className="flex items-center gap-2 text-sm text-(--brand-text-muted)">
          <Loader2 className="size-4 animate-spin" />
          Loading SKU group…
        </div>
      </section>
    );
  }

  if (!group) {
    return (
      <section className="mb-6 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
        <h2 className="mb-2 text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
          SKU group
        </h2>
        <p className="mb-4 text-sm text-(--brand-text-muted)">
          No SKU group on this product. Merge same-price ranges into one shop
          card (e.g. Dreamz +4, +3/+1, +2/+2).
        </p>
        {error ? <p className={`${errorBannerClass} mb-3`}>{error}</p> : null}
        <Button
          type="button"
          className="h-9 rounded-xl bg-(--brand-primary) px-3 font-bold text-black"
          onClick={seedDraft}
        >
          Create SKU group
        </Button>
      </section>
    );
  }

  const colorByVariant = new Map(
    (preview?.legend ?? []).map((l) => [l.variantId, l.color])
  );

  return (
    <section className="mb-6 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
          SKU group
        </h2>
        <Badge variant={group.isActive ? "default" : "secondary"}>
          {group.isActive ? "Active" : "Inactive"}
        </Badge>
      </div>
      <p className="mb-4 text-sm text-(--brand-text-muted)">
        Merge same-price ranges into one shop card. Golden example: Dreamz 1.60
        BR +4, +3/+1, +2/+2.
      </p>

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
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
            placeholder="Dreamz 1.60 BR +4, +3/+1, +2/+2"
          />
        </label>
        <label className="grid gap-1.5">
          <span className={catalogLabelClass}>Group selling price (₹)</span>
          <Input
            value={sellingPrice}
            onChange={(e) => setSellingPrice(e.target.value)}
            className={inputClass}
            inputMode="decimal"
          />
        </label>
      </div>

      <div className="mt-5">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-(--brand-label)">
          Members
        </h3>
        <ul className="divide-y divide-(--brand-card-border) rounded-xl border border-(--brand-card-border)">
          {variants.length === 0 ? (
            <li className="px-3 py-3 text-sm text-(--brand-text-muted)">
              No variants on this product.
            </li>
          ) : (
            variants.map((v) => {
              const checked = memberSet.has(v.id);
              const isPrimary = primaryId === v.id;
              return (
                <li
                  key={v.id}
                  className="flex flex-wrap items-center gap-3 px-3 py-2.5"
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMember(v.id)}
                      className="size-4 accent-(--brand-primary)"
                    />
                    <SkuChip sku={v.skuCode} />
                    <span className="truncate text-sm">{v.name}</span>
                  </label>
                  <span className="text-xs tabular-nums text-(--brand-text-muted)">
                    sell {formatMoney(v.sellingPrice)} · buy{" "}
                    {formatMoney(v.purchasePrice)}
                    {!v.isActive ? " · inactive" : ""}
                  </span>
                  {checked ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={isPrimary ? "default" : "outline"}
                      className="h-8 rounded-lg"
                      onClick={() => setPrimaryId(v.id)}
                    >
                      {isPrimary ? "Primary" : "Set primary"}
                    </Button>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>

        {memberIds.length > 1 ? (
          <div className="mt-4">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-(--brand-label)">
              Member order (saved as sortOrder)
            </h3>
            <ol className="divide-y divide-(--brand-card-border) rounded-xl border border-(--brand-card-border)">
              {memberIds.map((id, i) => {
                const v = variants.find((x) => x.id === id);
                const label = v?.skuCode ?? id;
                return (
                  <li key={id} className="flex items-center gap-2 px-3 py-1.5">
                    <span className="w-5 text-xs tabular-nums text-(--brand-text-muted)">{i + 1}.</span>
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {v ? (<><SkuChip sku={v.skuCode} /> {v.name}</>) : id}
                    </span>
                    <Button type="button" size="sm" variant="outline" className="h-7 w-7 rounded-md p-0"
                      aria-label={`Move ${label} up`} disabled={i === 0}
                      onClick={() => setMemberIds((prev) => moveMember(prev, i, -1))}>
                      ↑
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="h-7 w-7 rounded-md p-0"
                      aria-label={`Move ${label} down`} disabled={i === memberIds.length - 1}
                      onClick={() => setMemberIds((prev) => moveMember(prev, i, 1))}>
                      ↓
                    </Button>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : null}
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
          disabled={previewBusy || memberIds.length === 0}
          onClick={() => void runPreview()}
        >
          {previewBusy ? <Loader2 className="size-4 animate-spin" /> : null}
          Preview matrix
        </Button>
        {group.id && !group.isActive ? (
          <Button
            type="button"
            className="h-9 rounded-xl bg-(--brand-primary) px-3 font-bold text-black"
            disabled={busy || memberIds.length < 2}
            onClick={() => void activate()}
          >
            Activate
          </Button>
        ) : null}
        {group.isActive ? (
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
        {group.id ? (
          <Button
            type="button"
            variant="outline"
            className="h-9 rounded-xl text-red-700 dark:text-red-300"
            disabled={busy || group.isActive}
            onClick={() => void remove()}
          >
            Delete group
          </Button>
        ) : null}
      </div>

      {preview && preview.sphValues.length > 0 ? (
        <div className="mt-5 overflow-x-auto rounded-xl border border-(--brand-card-border) p-3">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-(--brand-label)">
            Preview — legal cells by member
          </h3>
          {preview.axes.length > 1 ? (
            <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-(--brand-text-muted)">Axis:</span>
              {preview.axes.map((a) => {
                const active = (previewAxisKey ?? preview.axes[0]!.axisKey) === a.axisKey;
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
                  <th key={c} className="p-1 font-normal text-(--brand-text-muted)">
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
                    const activeAxisKey = previewAxisKey ?? preview.axes[0]?.axisKey ?? "NA";
                    const cell = preview.cells.find(
                      (c) =>
                        c.sph === sph &&
                        c.cyl === cyl &&
                        (c.axis === null ? "NA" : String(c.axis)) === activeAxisKey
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
                              ? cell.variantId ?? ""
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
    </section>
  );
}
