"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  LayoutList,
  Plus,
  Search,
} from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { TableSkeleton } from "@/components/admin-skeletons";
import { SkuChip } from "@/components/catalog/sku-chip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminSelect } from "@/components/admin-select";
import { AdminTable } from "@/components/admin-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { LensProduct, LensProductVariant } from "@/app/lib/admin-lens-catalog";
import { formatPowerRangeSpan } from "@/app/lib/catalog/catalog-power-select-options";
import { serializedVariantToRangeInput } from "@/app/lib/catalog/catalog-range-card";
import { collapseToSellProducts } from "@/app/lib/catalog/catalog-sell-product";
import { useGetLensAttributes } from "@/app/lib/modules/lens-catalog/query/use-get-lens-attributes";
import {
  useGetCatalogParents,
  useGetCatalogSellRows,
} from "@/app/lib/modules/lens-catalog/query/use-get-catalog-list";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type CatalogListView = "flat" | "grid";

const FLAT_GROUP_SIZE = 10;
const GRID_PAGE_SIZE = 12;

const labelClass =
  "text-[11px] font-bold uppercase tracking-wider text-(--brand-text-muted)";
const inputClass =
  "h-10 rounded-xl border-(--brand-input-border) bg-(--brand-input-bg) text-(--brand-text) placeholder:text-(--brand-placeholder)";
const errorBannerClass =
  "rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";

/** Catalog list only: SPH/CYL min–max span under compact name (+ tooltip). */
function flatPowerBoundsLabel(
  v: Pick<LensProductVariant, "sphMin" | "sphMax" | "cylMin" | "cylMax">
): string {
  return `${formatPowerRangeSpan(v.sphMin, v.sphMax)} / ${formatPowerRangeSpan(v.cylMin, v.cylMax)}`;
}

function attrChipsFromProduct(p: LensProduct): string[] {
  return [
    p.family.code,
    p.base.code,
    p.material?.code,
    p.index?.code,
    p.coating?.name || p.coating?.code,
    p.color?.name || p.color?.code,
    p.diameter?.code,
    p.progressiveType?.code,
  ].flatMap((x) => (x ? [x] : []));
}

/** Active groups plus ungrouped range × axis cards on a parent. */
function sellProductsFromParent(p: LensProduct): Array<{
  key: string;
  label: string;
  boundsLabel: string;
}> {
  return collapseToSellProducts(
    p.variants.map(serializedVariantToRangeInput),
    p.skuGroups ?? []
  ).map((item) => {
    if (item.kind === "group") {
      return {
        key: item.key,
        label: item.label,
        boundsLabel: `Group · ${item.cards.length} ranges · ₹${item.sellingPrice.toFixed(2)}`,
      };
    }
    const card = item.card;
    return {
      key: card.key,
      label: card.axis == null ? card.rangeLabel : `${card.rangeLabel} · ${card.axis}°`,
      boundsLabel: flatPowerBoundsLabel(card.representative),
    };
  });
}

export default function ProductsCatalogPage() {
  const [listView, setListView] = useState<CatalogListView>("flat");
  const [q, setQ] = useState("");
  const [qDraft, setQDraft] = useState("");
  const [familyId, setFamilyId] = useState("");
  const [baseId, setBaseId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [coatingId, setCoatingId] = useState("");
  const [activeFilter, setActiveFilter] = useState<"all" | "true" | "false">(
    "all"
  );
  const [expandedNameGroups, setExpandedNameGroups] = useState<Set<string>>(
    () => new Set()
  );
  const [page, setPage] = useState(1);

  const families = useGetLensAttributes({ type: "family", activeOnly: true }).data?.items ?? [];
  const bases = useGetLensAttributes({ type: "base", activeOnly: true }).data?.items ?? [];
  const materials = useGetLensAttributes({ type: "material", activeOnly: true }).data?.items ?? [];
  const coatings = useGetLensAttributes({ type: "coating", activeOnly: true }).data?.items ?? [];

  const filters = {
    q: q || undefined,
    familyId: familyId || undefined,
    baseId: baseId || undefined,
    materialId: materialId || undefined,
    coatingId: coatingId || undefined,
    isActive: activeFilter === "all" ? null : activeFilter === "true",
    page,
  };
  const sellQuery = useGetCatalogSellRows(
    { ...filters, limit: FLAT_GROUP_SIZE },
    { enabled: listView === "flat" }
  );
  const gridQuery = useGetCatalogParents(
    { ...filters, limit: GRID_PAGE_SIZE },
    { enabled: listView === "grid" }
  );
  const active = listView === "flat" ? sellQuery : gridQuery;
  const error = active.error?.message ?? "";
  const loading = active.loading || (!active.data && !error);
  const pageGroups = sellQuery.error ? [] : sellQuery.data?.items ?? [];
  const parents = gridQuery.error ? [] : gridQuery.data?.items ?? [];
  const totalFlatGroups = sellQuery.data?.total ?? pageGroups.length;
  const gridTotal = gridQuery.data?.total ?? parents.length;

  function applySearch() {
    setPage(1);
    setQ(qDraft.trim());
  }

  const flatGroupPages = Math.max(1, Math.ceil(totalFlatGroups / FLAT_GROUP_SIZE));
  const gridPages = Math.max(1, Math.ceil(gridTotal / GRID_PAGE_SIZE));

  type FlatRow =
    | {
        kind: "group";
        groupKey: string;
        label: string;
        boundsLabel: string;
        rangeCount: number;
        axisCount: number;
        allActive: boolean;
        anyActive: boolean;
        attributeSummary: string;
        rangeLabel: string;
      }
    | {
        kind: "skuGroup";
        groupKey: string;
        groupId: string;
        label: string;
        boundsLabel: string;
        rangeCount: number;
        sellingPrice: number;
        attributeSummary: string;
        rangeLabel: string;
        isActive: boolean;
      }
    | {
        kind: "axis";
        groupKey: string;
        axisKey: string;
        label: string;
        representativeId: string;
        displaySku: string;
        childCount: number;
        purchasePrice: number;
        sellingPrice: number;
        rangeSummary: string;
        isActive: boolean;
        priceMismatch: boolean;
      };

  const flatRows: FlatRow[] = [];
  for (const g of pageGroups) {
    if (g.kind === "group" && g.groupId) {
      flatRows.push({
        kind: "skuGroup",
        groupKey: g.key,
        groupId: g.groupId,
        label: g.label,
        boundsLabel: flatPowerBoundsLabel(g),
        rangeCount: g.cards.length,
        sellingPrice: g.sellingPrice ?? 0,
        attributeSummary: g.attributeSummary,
        rangeLabel: g.rangeLabel,
        isActive: g.isActive,
      });
      continue;
    }
    flatRows.push({
      kind: "group",
      groupKey: g.key,
      label: g.label,
      boundsLabel: flatPowerBoundsLabel(g),
      rangeCount: g.cards.length,
      axisCount: g.cards.length,
      allActive: g.isActive && !g.statusMixed,
      anyActive: g.isActive,
      attributeSummary: g.attributeSummary,
      rangeLabel: g.rangeLabel,
    });
    if (!expandedNameGroups.has(g.key)) continue;
    for (const ax of g.cards) {
      flatRows.push({
        kind: "axis",
        groupKey: g.key,
        axisKey: ax.key,
        label: ax.axis == null ? "No axis" : `Axis ${ax.axis}°`,
        representativeId: ax.representativeId,
        displaySku: ax.displaySku,
        childCount: ax.childCount,
        purchasePrice: ax.purchasePrice,
        sellingPrice: ax.sellingPrice,
        rangeSummary: ax.rangeLabel || "—",
        isActive: ax.isActive,
        priceMismatch: ax.priceMismatch,
      });
    }
  }

  const empty =
    listView === "flat" ? pageGroups.length === 0 : parents.length === 0;
  const showPager =
    listView === "flat" ? totalFlatGroups > 0 : gridTotal > 0;
  const pageLabel =
    listView === "flat"
      ? `Page ${Math.min(page, flatGroupPages)} of ${flatGroupPages} groups`
      : `Page ${Math.min(page, gridPages)} of ${gridPages} parents`;
  const canPrev = page > 1;
  const canNext =
    listView === "flat" ? page < flatGroupPages : page < gridPages;

  return (
    <AdminPage
      title="Products & catalog"
      subtitle="Flat: SKU drill-down. Grid: parent card list → open matrix."
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex min-w-55 flex-1 flex-wrap items-end gap-2">
            <label className="flex min-w-50 flex-1 flex-col gap-1">
              <span className={labelClass}>Search</span>
              <div className="flex h-10 items-center gap-2">
                <Input
                  className={cn(inputClass, "h-10")}
                  value={qDraft}
                  onChange={(e) => setQDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") applySearch();
                  }}
                  placeholder="SKU, name, attributes…"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="size-10 shrink-0 rounded-xl"
                  onClick={applySearch}
                  aria-label="Search catalog"
                >
                  <Search className="size-4" />
                </Button>
              </div>
            </label>
            <label className="flex w-36 flex-col gap-1">
              <span className={labelClass}>Family</span>
              <AdminSelect
                value={familyId}
                onValueChange={(v) => {
                  setFamilyId(v);
                  setPage(1);
                }}
                options={[
                  { value: "", label: "All" },
                  ...families.map((f) => ({ value: f.id, label: f.code })),
                ]}
                placeholder="All"
                size="default"
                triggerClassName="h-10 rounded-xl min-w-0"
              />
            </label>
            <label className="flex w-36 flex-col gap-1">
              <span className={labelClass}>Base</span>
              <AdminSelect
                value={baseId}
                onValueChange={(v) => {
                  setBaseId(v);
                  setPage(1);
                }}
                options={[
                  { value: "", label: "All" },
                  ...bases.map((b) => ({ value: b.id, label: b.code })),
                ]}
                placeholder="All"
                size="default"
                triggerClassName="h-10 rounded-xl min-w-0"
              />
            </label>
            <label className="flex w-40 flex-col gap-1">
              <span className={labelClass}>Material</span>
              <AdminSelect
                value={materialId}
                onValueChange={(v) => {
                  setMaterialId(v);
                  setPage(1);
                }}
                options={[
                  { value: "", label: "All" },
                  ...materials.map((m) => ({ value: m.id, label: m.code })),
                ]}
                placeholder="All"
                size="default"
                triggerClassName="h-10 rounded-xl min-w-0"
              />
            </label>
            <label className="flex w-40 flex-col gap-1">
              <span className={labelClass}>Coating</span>
              <AdminSelect
                value={coatingId}
                onValueChange={(v) => {
                  setCoatingId(v);
                  setPage(1);
                }}
                options={[
                  { value: "", label: "All" },
                  ...coatings.map((c) => ({ value: c.id, label: c.code })),
                ]}
                placeholder="All"
                size="default"
                triggerClassName="h-10 rounded-xl min-w-0"
              />
            </label>
            <label className="flex w-36 flex-col gap-1">
              <span className={labelClass}>Status</span>
              <AdminSelect
                value={activeFilter}
                onValueChange={(v) => {
                  setActiveFilter(v as "all" | "true" | "false");
                  setPage(1);
                }}
                options={[
                  { value: "all", label: "All" },
                  { value: "true", label: "Active" },
                  { value: "false", label: "Inactive" },
                ]}
                placeholder="All"
                size="default"
                triggerClassName="h-10 rounded-xl min-w-0"
              />
            </label>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-(--brand-card-border) p-1">
              <button
                type="button"
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-bold",
                  listView === "flat"
                    ? "bg-(--brand-primary) text-black"
                    : "text-(--brand-text-muted)"
                )}
                onClick={() => {
                  setListView("flat");
                  setPage(1);
                }}
              >
                <LayoutList className="inline size-4" /> Flat
              </button>
              <button
                type="button"
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-bold",
                  listView === "grid"
                    ? "bg-(--brand-primary) text-black"
                    : "text-(--brand-text-muted)"
                )}
                onClick={() => {
                  setListView("grid");
                  setPage(1);
                }}
              >
                <LayoutGrid className="inline size-4" /> Grid
              </button>
            </div>
            <Button
              asChild
              className="h-10 rounded-xl bg-(--brand-primary) px-4 font-bold text-black hover:bg-(--brand-primary)/90"
            >
              <Link href="/inventory/products-catalog/new">
                <Plus className="mr-1 size-4" />
                Create product
              </Link>
            </Button>
          </div>
        </div>

        {error ? <div className={errorBannerClass}>{error}</div> : null}

        {loading ? (
          <TableSkeleton rows={8} />
        ) : empty ? (
          <div className="rounded-2xl border border-dashed border-(--brand-card-border) px-6 py-16 text-center">
            <p className="text-sm font-bold text-(--brand-text)">
              No catalog products yet
            </p>
            <p className="mt-1 text-sm text-(--brand-text-muted)">
              Create a parent from attributes and attach one or more power
              ranges as variants.
            </p>
            <Button
              asChild
              className="mt-4 h-10 rounded-xl bg-(--brand-primary) px-4 font-bold text-black"
            >
              <Link href="/inventory/products-catalog/new">Create product</Link>
            </Button>
          </div>
        ) : listView === "flat" ? (
          <div className={cn(active.refreshing && "opacity-60")}>
          <AdminTable>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>Name</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Attributes</TableHead>
                  <TableHead>Range</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {flatRows.map((row) => {
                  if (row.kind === "skuGroup") {
                    return (
                      <TableRow key={row.groupKey} data-testid="catalog-group-row">
                        <TableCell className="w-10 pr-0" />
                        <TableCell>
                          <Link
                            href={`/inventory/products-catalog/groups/${row.groupId}`}
                            className="font-semibold text-(--brand-text) hover:underline"
                          >
                            {row.label}
                          </Link>
                          <div className="text-[11px] text-(--brand-text-muted)">
                            {row.boundsLabel}
                          </div>
                          <div className="mt-1 text-[11px] text-(--brand-text-muted)">
                            Group of {row.rangeCount} ranges · ₹
                            {row.sellingPrice.toFixed(2)}
                          </div>
                        </TableCell>
                        <TableCell className="text-(--brand-text-muted)">
                          Group
                        </TableCell>
                        <TableCell className="max-w-55 truncate text-sm text-(--brand-text-muted)">
                          {row.attributeSummary || "—"}
                        </TableCell>
                        <TableCell>{row.rangeLabel}</TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              row.isActive
                                ? "border-emerald-500/40 text-emerald-700"
                                : "border-zinc-400/40 text-zinc-500"
                            }
                          >
                            {row.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  }
                  if (row.kind === "group") {
                    const open = expandedNameGroups.has(row.groupKey);
                    return (
                      <TableRow key={`group-${row.groupKey}`}>
                        <TableCell className="w-10 pr-0">
                          <button
                            type="button"
                            className="inline-flex size-8 items-center justify-center rounded-lg text-(--brand-text-muted) hover:bg-(--brand-input-bg) hover:text-(--brand-text)"
                            aria-expanded={open}
                            aria-label={
                              open ? "Collapse axes" : "Expand axes"
                            }
                            onClick={() => {
                              setExpandedNameGroups((prev) => {
                                const next = new Set(prev);
                                if (next.has(row.groupKey)) {
                                  next.delete(row.groupKey);
                                } else {
                                  next.add(row.groupKey);
                                }
                                return next;
                              });
                            }}
                          >
                            {open ? (
                              <ChevronDown className="size-4" />
                            ) : (
                              <ChevronRight className="size-4" />
                            )}
                          </button>
                        </TableCell>
                        <TableCell>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <div>
                                <div className="font-semibold text-(--brand-text)">
                                  {row.label}
                                </div>
                                <div className="text-[11px] text-(--brand-text-muted)">
                                  {row.boundsLabel}
                                </div>
                              </div>
                            </TooltipTrigger>
                            <TooltipContent side="top">
                              {row.boundsLabel}
                            </TooltipContent>
                          </Tooltip>
                          <div className="mt-1 text-[11px] text-(--brand-text-muted)">
                            {row.rangeCount} range
                            {row.rangeCount === 1 ? "" : "s"}
                          </div>
                        </TableCell>
                        <TableCell className="text-(--brand-text-muted)">
                          —
                        </TableCell>
                        <TableCell className="max-w-55 truncate text-sm text-(--brand-text-muted)">
                          {row.attributeSummary || "—"}
                        </TableCell>
                        <TableCell>{row.rangeLabel}</TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              row.allActive
                                ? "border-emerald-500/40 text-emerald-700"
                                : row.anyActive
                                  ? "border-amber-500/40 text-amber-700"
                                  : "border-zinc-400/40 text-zinc-500"
                            }
                          >
                            {row.allActive
                              ? "Active"
                              : row.anyActive
                                ? "Mixed"
                                : "Inactive"}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  }
                  return (
                    <TableRow
                      key={`axis-${row.groupKey}::${row.axisKey}`}
                      className="bg-(--brand-input-bg)/20"
                    >
                      <TableCell className="w-10" />
                      <TableCell className="pl-6">
                        <Link
                          href={`/inventory/products-catalog/variants/${row.representativeId}`}
                          className="font-semibold text-(--brand-text) hover:underline"
                        >
                          {row.label}
                        </Link>
                        <div className="text-[11px] text-(--brand-text-muted)">
                          {row.childCount} child SKU
                          {row.childCount === 1 ? "" : "s"}
                          {row.priceMismatch ? " · price mismatch" : ""}
                        </div>
                      </TableCell>
                      <TableCell>
                        <SkuChip sku={row.displaySku} />
                      </TableCell>
                      <TableCell className="tabular-nums text-sm text-(--brand-text-muted)">
                        ₹{row.purchasePrice.toFixed(2)} / ₹
                        {row.sellingPrice.toFixed(2)}
                      </TableCell>
                      <TableCell>{row.rangeSummary}</TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            row.isActive
                              ? "border-emerald-500/40 text-emerald-700"
                              : "border-zinc-400/40 text-zinc-500"
                          }
                        >
                          {row.isActive ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </AdminTable>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {parents.map((p) => {
              const chips = attrChipsFromProduct(p);
              const ranges = sellProductsFromParent(p);
              return (
                <Link
                  key={p.id}
                  href={`/inventory/products-catalog/${p.id}`}
                  className="block rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-4 shadow-(--brand-card-shadow) transition hover:border-(--brand-primary)/50 hover:shadow-md sm:px-5 sm:py-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-extrabold tracking-tight text-(--brand-text)">
                          {p.family.code}
                          <span className="font-semibold text-(--brand-text-muted)">
                            {" "}
                            · {p.base.code}
                          </span>
                        </h3>
                        <Badge
                          variant="outline"
                          className={
                            p.isActive
                              ? "border-emerald-500/40 text-emerald-700"
                              : "border-zinc-400/40 text-zinc-500"
                          }
                        >
                          {p.isActive ? "Active" : "Inactive"}
                        </Badge>
                        <span className="text-sm font-bold text-(--brand-text-muted)">
                          {p.skuGroups?.length
                            ? `${ranges.length} product${ranges.length === 1 ? "" : "s"}`
                            : `${ranges.length} range${ranges.length === 1 ? "" : "s"}`}
                        </span>
                      </div>
                      <p className="mt-0.5 text-sm text-(--brand-text-muted)">
                        {p.attributeSummary || "Parent product"}
                      </p>
                    </div>
                    <span className="inline-flex h-9 shrink-0 items-center rounded-xl border border-(--brand-card-border) bg-(--brand-input-bg)/40 px-3 text-sm font-bold text-(--brand-text)">
                      Open parent →
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {chips.map((chip) => (
                      <Badge
                        key={chip}
                        variant="secondary"
                        className="text-[11px]"
                      >
                        {chip}
                      </Badge>
                    ))}
                  </div>

                  {ranges.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {ranges.map((r) => (
                        <div
                          key={r.key}
                          className="min-w-38 rounded-xl border border-(--brand-card-border)/70 bg-(--brand-input-bg)/25 px-3 py-2"
                        >
                          <div className="text-sm font-semibold text-(--brand-text)">
                            {r.label}
                          </div>
                          <div className="mt-0.5 text-[11px] leading-snug text-(--brand-text-muted)">
                            {r.boundsLabel}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-(--brand-text-muted)">
                      No power ranges yet
                    </p>
                  )}
                </Link>
              );
            })}
          </div>
        )}

        {!loading && showPager ? (
          <div className="flex items-center justify-between gap-3 text-sm text-(--brand-text-muted)">
            <span>{pageLabel}</span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-xl"
                disabled={!canPrev}
                aria-label="Previous page"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-xl"
                disabled={!canNext}
                aria-label="Next page"
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </AdminPage>
  );
}
