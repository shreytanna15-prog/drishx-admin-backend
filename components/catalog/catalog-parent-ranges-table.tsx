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
import {
  collapseVariantsToRangeCards,
  serializedVariantToRangeInput,
} from "@/app/lib/catalog/catalog-range-card";

const CATALOG_HREF = "/inventory/products-catalog";

function formatMoney(n: number) {
  return n.toFixed(2);
}

export function CatalogParentRangesTable({
  variants,
}: {
  variants: LensProductVariant[];
}) {
  const cards = collapseVariantsToRangeCards(
    variants.map(serializedVariantToRangeInput)
  );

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
              <TableHead className="text-right">Purchase</TableHead>
              <TableHead className="text-right">Selling</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Open</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cards.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="text-center text-(--brand-text-muted)"
                >
                  No ranges yet.
                </TableCell>
              </TableRow>
            ) : (
              cards.map((card) => {
                const representative = variants.find(
                  (v) => v.id === card.representative.id
                );
                const axisLabel =
                  representative?.axisRef?.name ??
                  (card.axis != null ? String(card.axis) : "—");
                return (
                  <TableRow key={card.key}>
                    <TableCell>
                      <SkuChip sku={card.displaySku} />
                    </TableCell>
                    <TableCell className="max-w-[16rem] whitespace-normal">
                      <Link
                        href={`${CATALOG_HREF}/variants/${card.representative.id}`}
                        className="font-semibold text-(--brand-text) hover:underline"
                      >
                        {card.displayName}
                      </Link>
                      {card.childVariantIds.length > 1 ? (
                        <div className="text-[11px] text-(--brand-text-muted)">
                          {card.childVariantIds.length} child SKUs
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell>{card.rangeLabel}</TableCell>
                    <TableCell>{axisLabel}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {card.priceMismatch
                        ? "Mismatch"
                        : formatMoney(card.purchasePrice)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {card.priceMismatch
                        ? "Mismatch"
                        : formatMoney(card.sellingPrice)}
                    </TableCell>
                    <TableCell>
                      {card.statusMixed
                        ? "Mixed"
                        : card.isActive
                          ? "Active"
                          : "Inactive"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg"
                      >
                        <Link
                          href={`${CATALOG_HREF}/variants/${card.representative.id}`}
                        >
                          Open
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </AdminTable>
    </section>
  );
}
