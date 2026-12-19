/**
 * Resolve ProductSkuGroup snapshot fields for order placement / bills.
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { formatOrderPowerParts } from "../order-catalog-display";
import { isProductSkuGroupingEnabled } from "./product-sku-group-feature-flags";

type Db = Prisma.TransactionClient | typeof prisma;

export type OrderSkuGroupSnapshot = {
  productSkuGroupId: string;
  productSkuGroupLabel: string;
  listPairPrice: number;
};

function productFallbackLabel(product: {
  base?: { name?: string | null } | null;
  coating?: { name?: string | null } | null;
}): string {
  return [product.base?.name, product.coating?.name]
    .map((p) => p?.trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * When grouping is enabled and the power’s variant sits in an active group,
 * return id + display label for order/invoice snapshots.
 */
export async function resolveOrderSkuGroupSnapshot(
  powerId: string,
  client: Db = prisma
): Promise<OrderSkuGroupSnapshot | null> {
  if (!isProductSkuGroupingEnabled()) return null;

  const power = await client.lensProductPower.findUnique({
    where: { id: powerId },
    select: {
      sph: true,
      cyl: true,
      lensProductVariant: {
        select: {
          axis: true,
          eye: true,
          addition: { select: { value: true } },
          product: {
            select: {
              base: { select: { name: true } },
              coating: { select: { name: true } },
            },
          },
          skuGroupMember: {
            select: {
              group: {
                select: {
                  id: true,
                  name: true,
                  isActive: true,
                  sellingPrice: true,
                  product: {
                    select: {
                      base: { select: { name: true } },
                      coating: { select: { name: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const group = power?.lensProductVariant.skuGroupMember?.group;
  if (!group?.isActive) return null;

  const groupTitle =
    group.name?.trim() ||
    productFallbackLabel(group.product) ||
    productFallbackLabel(power!.lensProductVariant.product) ||
    "Grouped product";

  const powers = formatOrderPowerParts({
    sph: power!.sph,
    cyl: power!.cyl,
    axis: power!.lensProductVariant.axis,
    add: power!.lensProductVariant.addition?.value ?? null,
    eye: power!.lensProductVariant.eye,
  });

  return {
    productSkuGroupId: group.id,
    listPairPrice: Number(group.sellingPrice),
    productSkuGroupLabel: powers
      ? `${groupTitle} · ${powers}`
      : groupTitle,
  };
}
