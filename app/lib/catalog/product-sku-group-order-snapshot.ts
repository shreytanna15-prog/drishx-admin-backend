/**
 * Resolve ProductSkuGroup snapshot fields for order placement / bills.
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { formatOrderPowerParts } from "../order-catalog-display";
import { isProductSkuGroupingEnabled } from "./product-sku-group-feature-flags";
import { loadSkuGroupIdentityByVariant } from "./product-sku-group-identity";

type Db = Prisma.TransactionClient | typeof prisma;

export type OrderSkuGroupSnapshot = {
  productSkuGroupId: string;
  productSkuGroupLabel: string;
  groupLabel: string;
  listPairPrice: number;
};

/** Batch snapshot lookup keyed by power id. Ungrouped powers are absent. */
export async function resolveOrderSkuGroupSnapshots(
  powerIds: string[],
  client: Db = prisma
): Promise<Map<string, OrderSkuGroupSnapshot>> {
  const out = new Map<string, OrderSkuGroupSnapshot>();
  if (powerIds.length === 0 || !isProductSkuGroupingEnabled()) return out;

  const powers = await client.lensProductPower.findMany({
    where: {
      id: { in: [...new Set(powerIds)] },
      lensProductVariant: { product: { skuGroups: { some: { isActive: true } } } },
    },
    select: {
      id: true,
      sph: true,
      cyl: true,
      lensProductVariantId: true,
      lensProductVariant: {
        select: {
          axis: true,
          eye: true,
          addition: { select: { value: true } },
        },
      },
    },
  });
  if (powers.length === 0) return out;

  const groups = await loadSkuGroupIdentityByVariant(
    powers.map((p) => p.lensProductVariantId),
    client
  );
  for (const power of powers) {
    const group = groups.get(power.lensProductVariantId);
    if (!group) continue;
    const parts = formatOrderPowerParts({
      sph: power.sph,
      cyl: power.cyl,
      axis: power.lensProductVariant.axis,
      add: power.lensProductVariant.addition?.value ?? null,
      eye: power.lensProductVariant.eye,
    });
    out.set(power.id, {
      productSkuGroupId: group.id,
      groupLabel: group.label,
      listPairPrice: group.sellingPrice,
      productSkuGroupLabel: parts ? `${group.label} · ${parts}` : group.label,
    });
  }
  return out;
}

/**
 * When grouping is enabled and the power’s variant sits in an active group,
 * return id + display label for order/invoice snapshots.
 */
export async function resolveOrderSkuGroupSnapshot(
  powerId: string,
  client: Db = prisma
): Promise<OrderSkuGroupSnapshot | null> {
  const snapshots = await resolveOrderSkuGroupSnapshots([powerId], client);
  return snapshots.get(powerId) ?? null;
}
