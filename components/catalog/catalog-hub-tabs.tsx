"use client";

import { cn } from "@/lib/utils";

export const CATALOG_HUB_TABS = [
  { id: "overview", label: "Overview" },
  { id: "ranges", label: "Ranges" },
  { id: "matrix", label: "Matrix" },
  { id: "add-range", label: "Add range" },
  { id: "grouping", label: "Grouping" },
] as const;

export type CatalogHubTab = (typeof CATALOG_HUB_TABS)[number]["id"];

export function isCatalogHubTab(value: string | null): value is CatalogHubTab {
  return CATALOG_HUB_TABS.some((tab) => tab.id === value);
}

/** Default Ranges. Missing tab + `axis` opens Matrix. Invalid tab → Ranges. */
export function resolveCatalogHubTab(params: {
  tab: string | null;
  axis: string | null;
}): CatalogHubTab {
  if (isCatalogHubTab(params.tab)) return params.tab;
  if (params.tab == null && params.axis != null && params.axis.trim() !== "") {
    return "matrix";
  }
  return "ranges";
}

export function catalogHubHref(
  productId: string,
  tab: CatalogHubTab = "ranges",
  extra?: URLSearchParams
) {
  const params = extra
    ? new URLSearchParams(extra.toString())
    : new URLSearchParams();
  params.set("tab", tab);
  return `/inventory/products-catalog/${productId}?${params.toString()}`;
}

export function CatalogHubTabs({
  tab,
  onSelect,
}: {
  tab: CatalogHubTab;
  onSelect: (next: CatalogHubTab) => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {CATALOG_HUB_TABS.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelect(item.id)}
          className={cn(
            "rounded-xl border px-4 py-2 text-sm font-bold transition",
            tab === item.id
              ? "border-(--brand-primary) bg-[rgba(240,161,50,0.14)] text-(--brand-primary)"
              : "border-(--brand-card-border) bg-(--brand-card) text-(--brand-text-muted) hover:bg-[rgba(240,161,50,0.06)]"
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
