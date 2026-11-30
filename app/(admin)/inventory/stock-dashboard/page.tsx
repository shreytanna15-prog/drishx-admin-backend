"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, Search } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { CardGridSkeleton, TableSkeleton } from "@/components/admin-skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  fetchCatalogStockOverview,
  type CatalogStockOverview,
  type CatalogStockProductCard,
} from "@/app/lib/admin-stock";

type TabKey = "shortage" | "selling";

export default function StockDashboardPage() {
  const [overview, setOverview] = useState<CatalogStockOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("shortage");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCatalogStockOverview();
      setOverview(res.overview);
    } catch (err) {
      setError(
        err instanceof AdminApiError ? err.message : "Failed to load dashboard."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const cards = overview?.productCards ?? [];
  const filteredCards = q.trim()
    ? cards.filter((c) =>
        c.name.toLowerCase().includes(q.trim().toLowerCase())
      )
    : cards;
  const shortageRows = [...filteredCards]
    .filter((c) => c.activeShortagesCount > 0)
    .sort(
      (a, b) =>
        b.activeShortagesCount - a.activeShortagesCount ||
        a.totalAvailable - b.totalAvailable
    );

  return (
    <AdminPage
      title="Stock Dashboard"
      subtitle="KPIs + top shortage / top selling analytics. Drill into a product → variant → Available-only matrix."
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="size-4" />
            Refresh
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/inventory/stock-overview">Stock by Product</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/inventory/power-wise-stock">Power-wise</Link>
          </Button>
        </div>
      }
    >
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : loading || !overview ? (
        <CardGridSkeleton />
      ) : (
        <div className="space-y-6">
          {/* Stat cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total On-Hand" value={overview.onHandSum} />
            <StatCard label="Reserved" value={overview.reservedSum} />
            <StatCard label="Available" value={overview.availableSum} />
            <StatCard label="Blocked" value={overview.blockedSum} />
            <StatCard
              label="Active Shortages"
              value={overview.shortageCount}
              tone="warn"
            />
            <StatCard label="On Open PO" value={overview.openPoLeafCount} />
            <StatCard label="Stocked Leaves" value={overview.leafCount} />
            <StatCard
              label="Catalog Products"
              value={overview.productCards.length}
            />
          </div>

          {/* Tables with tabs */}
          <div className="rounded-lg border border-(--brand-card-border) bg-(--brand-card)">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--brand-card-border) px-4 py-3">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTab("shortage")}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    tab === "shortage"
                      ? "bg-(--brand-primary)/10 text-(--brand-primary)"
                      : "text-(--brand-text-muted) hover:text-(--brand-text)"
                  }`}
                >
                  Top shortage
                </button>
                <button
                  type="button"
                  disabled
                  title="Coming soon"
                  className="cursor-not-allowed rounded-md px-3 py-1.5 text-sm font-medium text-(--brand-text-muted)/40"
                >
                  Top selling
                </button>
              </div>
              <div className="relative min-w-50">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-(--brand-text-muted)" />
                <Input
                  className="h-8 pl-8"
                  placeholder="Search products…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </div>

            {tab === "shortage" ? (
              shortageRows.length === 0 ? (
                <p className="px-4 py-8 text-sm text-(--brand-text-muted)">
                  No products with active shortages.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead>Family</TableHead>
                      <TableHead className="text-right">Variants</TableHead>
                      <TableHead className="text-right">On-Hand</TableHead>
                      <TableHead className="text-right">Available</TableHead>
                      <TableHead className="text-right">Reserved</TableHead>
                      <TableHead className="text-right">Shortages</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shortageRows.map((row) => (
                      <TableRow key={row.productId}>
                        <TableCell>
                          <Link
                            href={`/inventory/stock-dashboard/${row.productId}`}
                            className="font-medium text-(--brand-text) hover:underline"
                          >
                            {row.name}
                          </Link>
                          <div className="text-xs text-(--brand-text-muted)">
                            {[row.baseName, row.materialName, row.coatingName, row.colorName]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </TableCell>
                        <TableCell>{row.familyCode}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.variantCount}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.totalOnHand}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                          {row.totalAvailable}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.totalReserved}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            <AlertTriangle className="size-3.5" />
                            {row.activeShortagesCount}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button asChild size="sm" variant="outline">
                            <Link
                              href={`/inventory/stock-dashboard/${row.productId}`}
                            >
                              Open variants
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )
            ) : null}
          </div>
        </div>
      )}
    </AdminPage>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "warn";
}) {
  return (
    <div className="rounded-lg border border-(--brand-card-border) bg-(--brand-card) p-4">
      <div className="text-xs text-(--brand-text-muted)">{label}</div>
      <div
        className={`mt-1 text-2xl font-bold tabular-nums ${
          tone === "warn" && value > 0
            ? "text-amber-700"
            : "text-(--brand-text)"
        }`}
      >
        {value}
      </div>
    </div>
  );
}
