"use client";

import Link from "next/link";
import { AdminTable } from "@/components/admin-table";
import { SkuChip } from "@/components/catalog/sku-chip";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { LensProductVariant } from "@/app/lib/admin-lens-catalog";

const CATALOG_HREF = "/inventory/products-catalog";

function formatMoney(n: number) {
  return n.toFixed(2);
}

export function CatalogParentRangesTable({
  variants,
}: {
  variants: LensProductVariant[];
}) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-extrabold uppercase tracking-[0.14em] text-(--brand-primary)">
        Ranges
      </h2>
      <AdminTable>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>SKU</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Range</TableHead>
              <TableHead>Axis</TableHead>
              <TableHead>ADD</TableHead>
              <TableHead>Eye</TableHead>
              <TableHead className="text-right">Purchase</TableHead>
              <TableHead className="text-right">Selling</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Open</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {variants.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={10}
                  className="text-center text-(--brand-text-muted)"
                >
                  No variants yet.
                </TableCell>
              </TableRow>
            ) : (
              variants.map((v) => (
                <TableRow key={v.id}>
                  <TableCell>
                    <SkuChip sku={v.skuCode} />
                  </TableCell>
                  <TableCell className="max-w-[16rem] whitespace-normal">
                    <Link
                      href={`${CATALOG_HREF}/variants/${v.id}`}
                      className="font-semibold text-(--brand-text) hover:underline"
                    >
                      {v.name}
                    </Link>
                  </TableCell>
                  <TableCell>{v.rangeLabel}</TableCell>
                  <TableCell>
                    {v.axisRef?.name ?? (v.axis != null ? String(v.axis) : "—")}
                  </TableCell>
                  <TableCell>{v.addition?.name ?? "—"}</TableCell>
                  <TableCell>{v.eye ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(v.purchasePrice)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(v.sellingPrice)}
                  </TableCell>
                  <TableCell>{v.isActive ? "Active" : "Inactive"}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg"
                    >
                      <Link href={`${CATALOG_HREF}/variants/${v.id}`}>Open</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </AdminTable>
    </section>
  );
}
