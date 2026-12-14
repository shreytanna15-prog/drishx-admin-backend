import type { CartReservation } from "@prisma/client";

export type WholesaleGroupingFailure = {
  cartLineKey: string;
  message: string;
};

export type WholesaleBatchGrouping = {
  groups: Array<{ productId: string; rows: CartReservation[] }>;
  failures: WholesaleGroupingFailure[];
};

/**
 * Group catalog wholesale cart rows into one batch per product, preserving
 * cart order inside each batch. Rows without a resolvable product report a
 * failure instead of silently dropping stock intent.
 */
export function groupCatalogWholesaleRows(
  rows: readonly CartReservation[],
  productByPower: ReadonlyMap<string, string>
): WholesaleBatchGrouping {
  const groups = new Map<string, CartReservation[]>();
  const failures: WholesaleGroupingFailure[] = [];

  for (const row of rows) {
    const powerId = row.lensProductPowerId;
    const productId = powerId ? productByPower.get(powerId) : undefined;
    if (!productId) {
      failures.push({
        cartLineKey: row.cartLineKey,
        message: "A wholesale power in your cart no longer exists.",
      });
      continue;
    }
    const group = groups.get(productId) ?? [];
    group.push(row);
    groups.set(productId, group);
  }

  return {
    groups: [...groups].map(([productId, groupRows]) => ({ productId, rows: groupRows })),
    failures,
  };
}
