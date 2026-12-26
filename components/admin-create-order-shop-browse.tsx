"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import {
  fetchAdminProductPowerPicker,
  resolveAdminPowerSelection,
  searchAdminCatalogPowers,
  formatMoney,
  type AdminCatalogPowerHit,
  type AdminGroupedPickerCard,
  type AdminGroupedPickerDto,
} from "@/app/lib/admin-orders";
import { snapCylForSph } from "@/app/lib/product-sku-group-snap";
import {
  fetchStorefrontCards,
  fetchStorefrontCardProducts,
  fetchStorefrontFamilies,
  type StorefrontCard,
  type StorefrontFamily,
  type StorefrontMembershipItem,
} from "@/app/lib/admin-storefront";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Step = "family" | "cards" | "products" | "powers";

type Props = {
  onPickPower: (power: AdminCatalogPowerHit, qty: number) => void;
};

function powerDisplay(power: AdminCatalogPowerHit): string {
  return [
    power.name || power.base,
    `SPH ${power.sph.toFixed(2)}`,
    `CYL ${power.cyl.toFixed(2)}`,
    power.axis != null ? `Axis ${power.axis}` : null,
    power.addition != null ? `ADD ${power.addition}` : null,
    power.eye,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Shop browse → detail → add power (admin-wrapped storefront). */
export function AdminCreateOrderShopBrowse({ onPickPower }: Props) {
  const [step, setStep] = useState<Step>("family");
  const [families, setFamilies] = useState<StorefrontFamily[]>([]);
  const [family, setFamily] = useState<StorefrontFamily | null>(null);
  const [cards, setCards] = useState<StorefrontCard[]>([]);
  const [card, setCard] = useState<StorefrontCard | null>(null);
  const [products, setProducts] = useState<StorefrontMembershipItem[]>([]);
  const [product, setProduct] = useState<StorefrontMembershipItem | null>(null);
  const [powers, setPowers] = useState<AdminCatalogPowerHit[]>([]);
  const [powerFilter, setPowerFilter] = useState("");
  const [powerQuery, setPowerQuery] = useState("");
  const [pickPower, setPickPower] = useState<AdminCatalogPowerHit | null>(null);
  const [picker, setPicker] = useState<AdminGroupedPickerDto | null>(null);
  const [groupSph, setGroupSph] = useState(0);
  const [groupCyl, setGroupCyl] = useState(0);
  const [groupAxis, setGroupAxis] = useState<number | null>(null);
  const [groupAddition, setGroupAddition] = useState<number | null>(null);
  const [groupEye, setGroupEye] = useState<string | null>(null);
  const [groupAvailable, setGroupAvailable] = useState<number | null>(null);
  const [selectedSellCard, setSelectedSellCard] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cardsMode = picker?.mode === "cards" ? picker : null;
  const selectedGroupCard =
    cardsMode?.cards.find(
      (c): c is Extract<AdminGroupedPickerCard, { kind: "group" }> =>
        c.kind === "group" && c.group.id === selectedSellCard
    ) ?? null;
  const selectedRangeCard =
    cardsMode?.cards.find(
      (c): c is Extract<AdminGroupedPickerCard, { kind: "range" }> =>
        c.kind === "range" && c.key === selectedSellCard
    ) ?? null;
  const grouped = useMemo(() => {
    if (picker?.mode === "grouped") return picker;
    if (!selectedGroupCard) return null;
    return {
      groupingEnabled: true as const,
      mode: "grouped" as const,
      group: selectedGroupCard.group,
      sphValues: selectedGroupCard.sphValues,
      allowedCylBySph: selectedGroupCard.allowedCylBySph,
      allowedCylBySphByAxis: selectedGroupCard.allowedCylBySphByAxis,
    };
  }, [picker, selectedGroupCard]);
  const groupAllowed = useMemo(() => {
    if (!grouped) return {} as Record<string, number[]>;
    if (groupAxis == null) return grouped.allowedCylBySph;
    return (
      grouped.allowedCylBySphByAxis?.[String(groupAxis)] ??
      grouped.allowedCylBySph
    );
  }, [grouped, groupAxis]);
  const groupSphOptions = useMemo(
    () =>
      grouped
        ? grouped.sphValues.filter(
            (s) => (groupAllowed[s.toFixed(2)] ?? []).length > 0
          )
        : [],
    [grouped, groupAllowed]
  );
  const groupCylOptions = groupAllowed[groupSph.toFixed(2)] ?? [];

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchStorefrontFamilies();
        if (!cancelled) {
          setFamilies(
            res.items.filter((f) => ["SV", "KT", "V2"].includes(f.code))
          );
        }
      } catch {
        if (!cancelled) setError("Could not load families.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadCards = useCallback(async (fam: StorefrontFamily) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchStorefrontCards({
        familyCode: fam.code,
        includeInactive: false,
      });
      setCards(res.items.filter((c) => c.isActive));
      setStep("cards");
    } catch {
      setError("Could not load storefront cards.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadProducts = useCallback(async (c: StorefrontCard) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchStorefrontCardProducts(c.id);
      setProducts(res.items.filter((p) => p.isActive && p.source !== "excluded"));
      setStep("products");
    } catch {
      setError("Could not load products.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPowers = useCallback(
    async (p: StorefrontMembershipItem, q?: string) => {
      setLoading(true);
      setError(null);
      setPickPower(null);
      setPicker(null);
      setGroupAvailable(null);
      setSelectedSellCard(null);
      setGroupAddition(null);
      setGroupEye(null);
      try {
        const pickerRes = await fetchAdminProductPowerPicker(p.productId);
        setPicker(pickerRes);
        if (pickerRes.mode === "grouped") {
          const axis = pickerRes.group.axes[0] ?? null;
          setGroupAxis(axis);
          setGroupAddition(pickerRes.group.additions?.[0] ?? null);
          setGroupEye(pickerRes.group.eyes?.[0] ?? null);
          const map =
            axis == null
              ? pickerRes.allowedCylBySph
              : pickerRes.allowedCylBySphByAxis?.[String(axis)] ??
                pickerRes.allowedCylBySph;
          const sphs = pickerRes.sphValues.filter(
            (s) => (map[s.toFixed(2)] ?? []).length > 0
          );
          const sph = sphs[0] ?? pickerRes.sphValues[0] ?? 0;
          const cyls = map[sph.toFixed(2)] ?? [];
          setGroupSph(sph);
          setGroupCyl(cyls[0] ?? 0);
          setPowers([]);
          setStep("powers");
          return;
        }
        if (pickerRes.mode === "cards") {
          setPowers([]);
          setStep("powers");
          return;
        }
        const res = await searchAdminCatalogPowers({
          productId: p.productId,
          q: q?.trim() || undefined,
          limit: 40,
        });
        setPowers(res.items);
        setStep("powers");
      } catch {
        setError("Could not load powers.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!grouped || !product) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await resolveAdminPowerSelection({
          productId: product.productId,
          sph: groupSph,
          cyl: groupCyl,
          axis: groupAxis,
          groupId: grouped.group.id,
          addition: groupAddition,
          eye: groupEye,
        });
        if (!cancelled) setGroupAvailable(res.available);
      } catch {
        if (!cancelled) setGroupAvailable(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [grouped, product, groupSph, groupCyl, groupAxis, groupAddition, groupEye]);

  async function openGroupCard(
    card: Extract<AdminGroupedPickerCard, { kind: "group" }>
  ) {
    setSelectedSellCard(card.group.id);
    const axis = card.group.axes[0] ?? null;
    setGroupAxis(axis);
    setGroupAddition(card.group.additions?.[0] ?? null);
    setGroupEye(card.group.eyes?.[0] ?? null);
    const map =
      axis == null
        ? card.allowedCylBySph
        : card.allowedCylBySphByAxis?.[String(axis)] ?? card.allowedCylBySph;
    const sphs = card.sphValues.filter(
      (s) => (map[s.toFixed(2)] ?? []).length > 0
    );
    const sph = sphs[0] ?? card.sphValues[0] ?? 0;
    const cyls = map[sph.toFixed(2)] ?? [];
    setGroupSph(sph);
    setGroupCyl(cyls[0] ?? 0);
    setPowers([]);
  }

  async function openRangeCard(
    card: Extract<AdminGroupedPickerCard, { kind: "range" }>,
    addition: number | null,
    eye: string | null
  ) {
    if (!product) return;
    setSelectedSellCard(card.key);
    setGroupAddition(addition ?? card.additions[0] ?? null);
    setGroupEye(eye ?? card.eyes[0] ?? null);
    setLoading(true);
    setError(null);
    setPickPower(null);
    try {
      const res = await searchAdminCatalogPowers({
        productId: product.productId,
        limit: 100,
      });
      const add = addition ?? card.additions[0] ?? null;
      const nextEye = eye ?? card.eyes[0] ?? null;
      const childIds = new Set(card.childVariantIds);
      setPowers(
        res.items.filter((hit) => {
          if (!childIds.has(hit.variantId)) return false;
          if (add != null && hit.addition != null && hit.addition !== add) {
            return false;
          }
          if (nextEye && hit.eye && hit.eye !== nextEye) return false;
          return true;
        })
      );
    } catch {
      setError("Could not load powers for that range.");
    } finally {
      setLoading(false);
    }
  }

  function goBack() {
    setError(null);
    setPickPower(null);
    if (step === "powers") {
      if (cardsMode && selectedSellCard) {
        setSelectedSellCard(null);
        setPowers([]);
        return;
      }
      setProduct(null);
      setPowers([]);
      setSelectedSellCard(null);
      setStep("products");
      return;
    }
    if (step === "products") {
      setCard(null);
      setProducts([]);
      setStep("cards");
      return;
    }
    if (step === "cards") {
      setFamily(null);
      setCards([]);
      setStep("family");
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-(--brand-text)">
            Browse shop
          </h3>
          <p className="text-xs text-(--brand-text-muted)">
            Family → card → product → power (same path as customer shop).
          </p>
        </div>
        {step !== "family" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-xl"
            onClick={goBack}
          >
            <ArrowLeft className="size-3.5" /> Back
          </Button>
        ) : null}
      </div>

      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-(--brand-text-muted)">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </p>
      ) : null}

      {step === "family" ? (
        <ul className="grid gap-2 sm:grid-cols-3">
          {families.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                className="w-full rounded-xl border border-(--brand-card-border) px-3 py-3 text-left hover:bg-(--brand-primary)/5"
                onClick={() => {
                  setFamily(f);
                  void loadCards(f);
                }}
              >
                <div className="font-bold text-(--brand-text)">{f.name}</div>
                <div className="text-xs text-(--brand-text-muted)">
                  {f.cardCount} cards
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {step === "cards" && family ? (
        <ul className="max-h-72 space-y-2 overflow-y-auto">
          {cards.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="w-full rounded-xl border border-(--brand-card-border) px-3 py-2 text-left text-sm hover:bg-(--brand-primary)/5"
                onClick={() => {
                  setCard(c);
                  void loadProducts(c);
                }}
              >
                <div className="font-semibold text-(--brand-text)">{c.name}</div>
                <div className="text-xs text-(--brand-text-muted)">
                  {c.productCount} products
                  {c.filterSummary ? ` · ${c.filterSummary}` : ""}
                </div>
              </button>
            </li>
          ))}
          {cards.length === 0 && !loading ? (
            <li className="text-sm text-(--brand-text-muted)">No cards.</li>
          ) : null}
        </ul>
      ) : null}

      {step === "products" && card ? (
        <ul className="max-h-72 space-y-2 overflow-y-auto">
          {products.map((p) => (
            <li key={p.productId}>
              <button
                type="button"
                className="w-full rounded-xl border border-(--brand-card-border) px-3 py-2 text-left text-sm hover:bg-(--brand-primary)/5"
                onClick={() => {
                  setProduct(p);
                  setPowerFilter("");
                  setPowerQuery("");
                  void loadPowers(p);
                }}
              >
                <div className="font-semibold text-(--brand-text)">
                  {p.summary || p.baseCode}
                </div>
                <div className="text-xs text-(--brand-text-muted)">
                  {[p.familyName, p.coatingName, `${p.variantCount} variants`]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </button>
            </li>
          ))}
          {products.length === 0 && !loading ? (
            <li className="text-sm text-(--brand-text-muted)">No products.</li>
          ) : null}
        </ul>
      ) : null}

      {step === "powers" && product ? (
        <div className="space-y-3">
          <div className="text-sm font-semibold text-(--brand-text)">
            {product.summary || product.baseCode}
          </div>

          {grouped ? (
            <div className="space-y-3 rounded-xl border border-(--brand-card-border) p-3">
              <p className="text-sm font-bold text-(--brand-text)">
                {formatMoney(grouped.group.sellingPrice)} / pair
              </p>
              {(grouped.group.additions?.length ?? 0) > 1 ? (
                <label className="block text-xs font-semibold text-(--brand-label)">
                  ADD
                  <select
                    className="mt-1 h-10 w-full rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-2"
                    value={groupAddition ?? ""}
                    onChange={(e) =>
                      setGroupAddition(
                        e.target.value === "" ? null : Number(e.target.value)
                      )
                    }
                  >
                    {(grouped.group.additions ?? []).map((add) => (
                      <option key={add} value={add}>
                        {add}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {(grouped.group.eyes?.length ?? 0) > 1 ? (
                <label className="block text-xs font-semibold text-(--brand-label)">
                  Eye
                  <select
                    className="mt-1 h-10 w-full rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-2"
                    value={groupEye ?? ""}
                    onChange={(e) =>
                      setGroupEye(e.target.value === "" ? null : e.target.value)
                    }
                  >
                    {(grouped.group.eyes ?? []).map((eye) => (
                      <option key={eye} value={eye}>
                        {eye}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {grouped.group.axes.length > 1 ? (
                <div className="flex flex-wrap gap-2">
                  {grouped.group.axes.map((a) => (
                    <button
                      key={a}
                      type="button"
                      className={cn(
                        "rounded-xl border px-3 py-1.5 text-sm",
                        groupAxis === a
                          ? "border-(--brand-primary) bg-(--brand-primary)/10"
                          : "border-(--brand-card-border)"
                      )}
                      onClick={() => {
                        setGroupAxis(a);
                        const map =
                          grouped.allowedCylBySphByAxis?.[String(a)] ??
                          grouped.allowedCylBySph;
                        setGroupCyl((prev) =>
                          snapCylForSph(prev, map[groupSph.toFixed(2)] ?? [])
                        );
                      }}
                    >
                      Axis {a}
                    </button>
                  ))}
                </div>
              ) : null}
              <label className="block text-xs font-semibold text-(--brand-label)">
                SPH
                <select
                  className="mt-1 h-10 w-full rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-2"
                  value={groupSph}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setGroupSph(next);
                    setGroupCyl(
                      snapCylForSph(groupCyl, groupAllowed[next.toFixed(2)] ?? [])
                    );
                  }}
                >
                  {groupSphOptions.map((s) => (
                    <option key={s} value={s}>
                      {s.toFixed(2)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-(--brand-label)">
                CYL
                <select
                  className="mt-1 h-10 w-full rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-2"
                  value={groupCyl}
                  onChange={(e) => setGroupCyl(Number(e.target.value))}
                >
                  {groupCylOptions.map((c) => (
                    <option key={c} value={c}>
                      {c.toFixed(2)}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs text-(--brand-text-muted)">
                {groupAvailable != null
                  ? `${groupAvailable} available`
                  : "Checking availability…"}
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-sm font-semibold text-(--brand-label)">
                  Qty
                  <Input
                    type="number"
                    min={1}
                    className="mt-1 h-10 w-24 rounded-xl"
                    value={qty}
                    onChange={(e) =>
                      setQty(Math.max(1, Math.round(Number(e.target.value) || 1)))
                    }
                  />
                </label>
                <Button
                  type="button"
                  className="h-10 rounded-xl bg-(--brand-primary) font-bold"
                  disabled={groupAvailable == null || groupAvailable <= 0}
                  onClick={() => {
                    void (async () => {
                      try {
                        const res = await resolveAdminPowerSelection({
                          productId: product.productId,
                          sph: groupSph,
                          cyl: groupCyl,
                          axis: groupAxis,
                          groupId: grouped.group.id,
                          addition: groupAddition,
                          eye: groupEye,
                        });
                        if (!res.lensProductPowerId) {
                          setError("This power is not stocked yet. Pick another power.");
                          return;
                        }
                        onPickPower(
                          {
                            id: res.lensProductPowerId,
                            variantId: res.variantId,
                            skuCode: "",
                            name: res.name,
                            family: product.familyName || "",
                            base: product.baseCode || "",
                            sph: res.sph,
                            cyl: res.cyl,
                            axis: res.axis,
                            addition: res.addition,
                            eye: res.eye,
                            price: res.sellingPrice,
                            available: res.available,
                          },
                          qty
                        );
                        setQty(1);
                      } catch {
                        setError("Could not resolve that power selection.");
                      }
                    })();
                  }}
                >
                  Add to cart
                </Button>
              </div>
            </div>
          ) : cardsMode && !selectedSellCard ? (
            <ul className="space-y-2">
              {cardsMode.cards.map((sellCard) => (
                <li key={sellCard.kind === "group" ? sellCard.group.id : sellCard.key}>
                  <button
                    type="button"
                    className="w-full rounded-xl border border-(--brand-card-border) px-3 py-2 text-left text-sm hover:bg-(--brand-primary)/5"
                    onClick={() => {
                      if (sellCard.kind === "group") {
                        void openGroupCard(sellCard);
                      } else {
                        void openRangeCard(
                          sellCard,
                          sellCard.additions[0] ?? null,
                          sellCard.eyes[0] ?? null
                        );
                      }
                    }}
                  >
                    <div className="font-semibold text-(--brand-text)">
                      {sellCard.kind === "group"
                        ? sellCard.group.label
                        : sellCard.displayName}
                    </div>
                    <div className="text-xs text-(--brand-text-muted)">
                      {sellCard.kind === "group"
                        ? `Group · ${formatMoney(sellCard.group.sellingPrice)} / pair`
                        : `${sellCard.rangeLabel}${
                            sellCard.axis != null ? ` · Axis ${sellCard.axis}°` : ""
                          } · ${formatMoney(sellCard.sellingPrice)} / pair`}
                    </div>
                  </button>
                </li>
              ))}
              {cardsMode.cards.length === 0 ? (
                <li className="text-sm text-(--brand-text-muted)">
                  No sell cards for this product.
                </li>
              ) : null}
            </ul>
          ) : (
            <>
          {selectedRangeCard ? (
            <div className="flex flex-wrap gap-3">
              {selectedRangeCard.additions.length > 1 ? (
                <label className="block text-xs font-semibold text-(--brand-label)">
                  ADD
                  <select
                    className="mt-1 h-10 rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-2"
                    value={groupAddition ?? ""}
                    onChange={(e) => {
                      const next =
                        e.target.value === "" ? null : Number(e.target.value);
                      void openRangeCard(selectedRangeCard, next, groupEye);
                    }}
                  >
                    {selectedRangeCard.additions.map((add) => (
                      <option key={add} value={add}>
                        {add}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {selectedRangeCard.eyes.length > 1 ? (
                <label className="block text-xs font-semibold text-(--brand-label)">
                  Eye
                  <select
                    className="mt-1 h-10 rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-2"
                    value={groupEye ?? ""}
                    onChange={(e) => {
                      const next = e.target.value === "" ? null : e.target.value;
                      void openRangeCard(selectedRangeCard, groupAddition, next);
                    }}
                  >
                    {selectedRangeCard.eyes.map((eye) => (
                      <option key={eye} value={eye}>
                        {eye}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          ) : null}
          <div className="flex gap-2">
            <Input
              value={powerFilter}
              onChange={(e) => setPowerFilter(e.target.value)}
              placeholder="Filter powers…"
              className="h-10 rounded-xl"
            />
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-xl"
              onClick={() => {
                const q = powerFilter.trim();
                setPowerQuery(q);
                if (selectedRangeCard) {
                  setPowers((prev) =>
                    q
                      ? prev.filter((hit) =>
                          powerDisplay(hit).toLowerCase().includes(q.toLowerCase())
                        )
                      : prev
                  );
                  if (!q) {
                    void openRangeCard(
                      selectedRangeCard,
                      groupAddition,
                      groupEye
                    );
                  }
                  return;
                }
                void loadPowers(product, q);
              }}
            >
              Apply
            </Button>
          </div>
          <ul className="max-h-56 space-y-2 overflow-y-auto">
            {powers.map((power) => (
              <li key={power.id}>
                <button
                  type="button"
                  onClick={() => setPickPower(power)}
                  className={cn(
                    "w-full rounded-xl border px-3 py-2 text-left text-sm",
                    pickPower?.id === power.id
                      ? "border-(--brand-primary) bg-(--brand-primary)/10"
                      : "border-(--brand-card-border) hover:bg-(--brand-primary)/5"
                  )}
                >
                  <div className="font-semibold text-(--brand-text)">
                    {powerDisplay(power)}
                  </div>
                  <div className="text-xs text-(--brand-text-muted)">
                    {formatMoney(power.price)} / pair · {power.available} available
                  </div>
                </button>
              </li>
            ))}
            {powers.length === 0 && !loading ? (
              <li className="text-sm text-(--brand-text-muted)">
                {powerQuery
                  ? "No powers match that filter."
                  : "No in-stock powers for this product."}
              </li>
            ) : null}
          </ul>
          {pickPower ? (
            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-(--brand-card-border) p-3">
              <label className="text-sm font-semibold text-(--brand-label)">
                Qty
                <Input
                  type="number"
                  min={1}
                  className="mt-1 h-10 w-24 rounded-xl"
                  value={qty}
                  onChange={(e) =>
                    setQty(Math.max(1, Math.round(Number(e.target.value) || 1)))
                  }
                />
              </label>
              <Button
                type="button"
                className="h-10 rounded-xl bg-(--brand-primary) font-bold"
                onClick={() => {
                  onPickPower(pickPower, qty);
                  setPickPower(null);
                  setQty(1);
                }}
              >
                Add to cart
              </Button>
            </div>
          ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
