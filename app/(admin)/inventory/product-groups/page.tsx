"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, Search } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { TableSkeleton } from "@/components/admin-skeletons";
import { catalogHubHref } from "@/components/catalog/catalog-hub-tabs";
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
import type { ProductSkuGroupListStatus } from "@/app/lib/admin-lens-catalog";
import { formatMoney } from "@/app/lib/admin-orders";
import { useGetAllProductSkuGroups } from "@/app/lib/modules/lens-catalog/query/use-get-all-product-sku-groups";

const PAGE_SIZE = 20;

const STATUS_FILTERS: Array<{ value: ProductSkuGroupListStatus; label: string }> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "draft", label: "Draft" },
];

function groupHref(id: string) {
  return `/inventory/products-catalog/groups/${id}`;
}

export default function ProductGroupsPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<ProductSkuGroupListStatus>("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const next = search.trim();
    if (next === q) return;
    const timer = setTimeout(() => {
      setQ(next);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, q]);

  const { data, loading, refreshing, error, refetch } = useGetAllProductSkuGroups({
    q: q || undefined,
    status,
    page,
    limit: PAGE_SIZE,
  });
  const items = data?.items ?? [];
  const total = data?.total ?? 0;

  return (
    <AdminPage
      title="Product Groups"
      subtitle="Every SKU group across the catalog."
      actions={
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          <RefreshCw className="size-4" />
          Refresh
        </Button>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-(--brand-text-muted)" />
          <Input
            className="pl-8"
            aria-label="Search product groups"
            placeholder="Search group or product…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Status">
          {STATUS_FILTERS.map((f) => (
            <Button
              key={f.value}
              size="sm"
              variant={status === f.value ? "default" : "outline"}
              aria-pressed={status === f.value}
              onClick={() => {
                setStatus(f.value);
                setPage(1);
              }}
            >
              {f.label}
            </Button>
          ))}
        </div>
        <Badge variant="secondary">
          {total} group{total === 1 ? "" : "s"}
        </Badge>
        {refreshing ? (
          <span className="text-xs text-(--brand-text-muted)">Refreshing…</span>
        ) : null}
      </div>

      {error ? (
        <div className="mb-3 flex items-center gap-3 text-sm text-red-600">
          <span>{error.message}</span>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : null}

      {loading ? (
        <TableSkeleton rows={8} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-(--brand-card-border)">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Group</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>Family</TableHead>
                <TableHead className="text-right">Selling price</TableHead>
                <TableHead className="text-right">Ranges</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-sm text-(--brand-text-muted)">
                    {q || status !== "all"
                      ? "No product groups match these filters."
                      : "No product groups yet. Create one from a product's Grouping tab."}
                  </TableCell>
                </TableRow>
              ) : (
                items.map((row) => (
                  <TableRow
                    key={row.id}
                    data-testid="product-group-row"
                    className="cursor-pointer"
                    onClick={() => router.push(groupHref(row.id))}
                  >
                    <TableCell className="font-medium">
                      <Link
                        href={groupHref(row.id)}
                        className="hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {row.label}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Link
                        href={catalogHubHref(row.productId, "grouping")}
                        className="text-(--brand-primary) hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {row.productName}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{row.family}</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(row.sellingPrice)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.rangeCount}</TableCell>
                    <TableCell>
                      <Badge variant={row.status === "active" ? "default" : "secondary"}>
                        {row.status === "active" ? "Active" : "Draft"}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-(--brand-text-muted)">
                      {new Date(row.updatedAt).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between text-sm">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
        >
          Previous
        </Button>
        <span className="text-(--brand-text-muted)">
          Page {page} of {Math.max(1, Math.ceil(total / PAGE_SIZE))}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={!data?.hasMore}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </Button>
      </div>
    </AdminPage>
  );
}
