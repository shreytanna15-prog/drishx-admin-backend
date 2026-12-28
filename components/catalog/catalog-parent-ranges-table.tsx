"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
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
import type {
  LensProductSkuGroup,
  LensProductVariant,
} from "@/app/lib/admin-lens-catalog";
import {
  serializedVariantToRangeInput,
  type CatalogRangeCard,
} from "@/app/lib/catalog/catalog-range-card";
import { collapseToSellProducts } from "@/app/lib/catalog/catalog-sell-product";
import { formatSkuGroupRanges } from "@/app/lib/catalog/product-sku-group-name";

const CATALOG_HREF = "/inventory/products-catalog";
const NO_GROUPS: LensProductSkuGroup[] = [];

function formatMoney(n: number) {
  return n.toFixed(2);
}

function RangeRow({
  card,
  axisLabel,
  nested,
}: {
  card: CatalogRangeCard;
  axisLabel: string;
  nested?: boolean;
}) {
  const href = `${CATALOG_HREF}/variants/${card.representative.id}`;
  return (
    <TableRow className={nested ? "bg-(--brand-input-bg)/20" : undefined}>
      <TableCell className={nested ? "pl-8" : undefined}>
        <SkuChip sku={card.displaySku} />
      </TableCell>
      <TableCell className="max-w-[16rem] whitespace-normal">
        <Link href={href} className="font-semibold text-(--brand-text) hover:underline">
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
        {card.priceMismatch ? "Mismatch" : formatMoney(card.purchasePrice)}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {card.priceMismatch ? "Mismatch" : formatMoney(card.sellingPrice)}
      </TableCell>
      <TableCell>
        {card.statusMixed ? "Mixed" : card.isActive ? "Active" : "Inactive"}
      </TableCell>
      <TableCell className="text-right">
        <Button asChild size="sm" variant="outline" className="h-8 rounded-lg">
          <Link href={href}>Open</Link>
        </Button>
      </TableCell>
    </TableRow>
  );
}

export function CatalogParentRangesTable({
  variants,
  skuGroups = NO_GROUPS,
}: {
  variants: LensProductVariant[];
  skuGroups?: LensProductSkuGroup[];
}) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const items = collapseToSellProducts(
    variants.map(serializedVariantToRangeInput),
    skuGroups
  );
  const byId = new Map(variants.map((v) => [v.id, v]));
  const axisLabel = (card: CatalogRangeCard) =>
    byId.get(card.representative.id)?.axisRef?.name ??
    (card.axis != null ? String(card.axis) : "—");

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
            {items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="text-center text-(--brand-text-muted)"
                >
                  No ranges yet.
                </TableCell>
              </TableRow>
            ) : (
              items.map((item) => {
                if (item.kind === "range") {
                  return (
                    <RangeRow
                      key={item.key}
                      card={item.card}
                      axisLabel={axisLabel(item.card)}
                    />
                  );
                }
                const expanded = open.has(item.key);
                const href = `${CATALOG_HREF}/groups/${item.groupId}`;
                const costs = item.cards.map((c) => c.purchasePrice);
                const lo = Math.min(...costs);
                const hi = Math.max(...costs);
                const axes = [...new Set(item.cards.map(axisLabel))].join(", ");
                return (
                  <Fragment key={item.key}>
                    <TableRow data-testid="hub-group-row">
                      <TableCell>
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-label={expanded ? "Collapse group ranges" : "Expand group ranges"}
                          className="inline-flex items-center gap-1 text-sm font-semibold text-(--brand-text)"
                          onClick={() =>
                            setOpen((prev) => {
                              const next = new Set(prev);
                              if (next.has(item.key)) next.delete(item.key);
                              else next.add(item.key);
                              return next;
                            })
                          }
                        >
                          {expanded ? (
                            <ChevronDown className="size-4" />
                          ) : (
                            <ChevronRight className="size-4" />
                          )}
                          Group
                        </button>
                      </TableCell>
                      <TableCell className="max-w-[16rem] whitespace-normal">
                        <Link
                          href={href}
                          className="font-semibold text-(--brand-text) hover:underline"
                        >
                          {item.label}
                        </Link>
                        <div className="text-[11px] text-(--brand-text-muted)">
                          {item.cards.length} ranges
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {formatSkuGroupRanges(item.cards.map((c) => c.representative))}
                      </TableCell>
                      <TableCell>{axes}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {lo === hi ? formatMoney(lo) : `${formatMoney(lo)}–${formatMoney(hi)}`}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(item.sellingPrice)}
                      </TableCell>
                      <TableCell>{item.isActive ? "Active" : "Inactive"}</TableCell>
                      <TableCell className="text-right">
                        <Button asChild size="sm" variant="outline" className="h-8 rounded-lg">
                          <Link href={href}>Open</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                    {expanded
                      ? item.cards.map((card) => (
                          <RangeRow
                            key={card.key}
                            card={card}
                            axisLabel={axisLabel(card)}
                            nested
                          />
                        ))
                      : null}
                  </Fragment>
                );
              })
            )}
          </TableBody>
        </Table>
      </AdminTable>
    </section>
  );
}
