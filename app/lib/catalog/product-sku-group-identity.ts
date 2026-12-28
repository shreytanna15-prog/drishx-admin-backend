/**
 * Batch lookup of the active SKU group that owns a variant or power leaf.
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { rangeCardKey } from "./catalog-range-card";
import { isProductSkuGroupingEnabled } from "./product-sku-group-feature-flags";
import {
  resolveSkuGroupLabel,
  type SkuGroupNameProduct,
} from "./product-sku-group-name";

type Db = Prisma.TransactionClient | typeof prisma;

export type SkuGroupIdentity = {
  id: string;
  productId: string;
  label: string;
  sellingPrice: number;
};

export const skuGroupNameProductSelect = {
  family: { select: { code: true } },
  base: { select: { code: true, name: true } },
  material: { select: { code: true } },
  index: { select: { code: true } },
  color: { select: { code: true, name: true } },
  coating: { select: { code: true, name: true } },
} satisfies Prisma.LensProductSelect;

type Bounds = {
  sphMin: unknown;
  sphMax: unknown;
  cylMin: unknown;
  cylMax: unknown;
  axis: number | null;
};

export function skuGroupLabelFor(
  name: string | null | undefined,
  product: SkuGroupNameProduct | null | undefined,
  members: Bounds[]
): string {
  return resolveSkuGroupLabel(
    name,
    product,
    members.map((m) => ({
      sphMin: Number(m.sphMin),
      sphMax: Number(m.sphMax),
      cylMin: Number(m.cylMin),
      cylMax: Number(m.cylMax),
      axis: m.axis,
    }))
  );
}

const identitySelect = {
  id: true,
  productId: true,
  name: true,
  sellingPrice: true,
  product: { select: skuGroupNameProductSelect },
  members: {
    select: {
      variantId: true,
      variant: {
        select: {
          sphMin: true,
          sphMax: true,
          cylMin: true,
          cylMax: true,
          axis: true,
        },
      },
    },
  },
} satisfies Prisma.ProductSkuGroupSelect;

function toIdentity(
  g: Prisma.ProductSkuGroupGetPayload<{ select: typeof identitySelect }>
): SkuGroupIdentity {
  return {
    id: g.id,
    productId: g.productId,
    label: skuGroupLabelFor(
      g.name,
      g.product,
      g.members.map((m) => m.variant)
    ),
    sellingPrice: Number(g.sellingPrice),
  };
}

export async function loadSkuGroupIdentityByVariant(
  variantIds: string[],
  client: Db = prisma
): Promise<Map<string, SkuGroupIdentity>> {
  const out = new Map<string, SkuGroupIdentity>();
  if (variantIds.length === 0 || !isProductSkuGroupingEnabled()) return out;
  const variants = await client.lensProductVariant.findMany({
    where: {
      id: { in: [...new Set(variantIds)] },
      product: { skuGroups: { some: { isActive: true } } },
    },
    select: { id: true, productId: true, powerRangeId: true, axisId: true },
  });
  return loadSkuGroupIdentityByCard(variants, client);
}

/** Variant filter covering every child of the range cards in these active groups. */
export async function skuGroupCardWhere(
  groupIds: string[],
  client: Db = prisma
): Promise<Prisma.LensProductVariantWhereInput> {
  if (groupIds.length === 0 || !isProductSkuGroupingEnabled()) {
    return { id: { in: [] } };
  }
  const members = await client.productSkuGroupMember.findMany({
    where: { groupId: { in: [...new Set(groupIds)] }, group: { isActive: true } },
    select: {
      variant: { select: { productId: true, powerRangeId: true, axisId: true } },
    },
  });
  const cards = new Map<string, Prisma.LensProductVariantWhereInput>();
  for (const { variant } of members) {
    cards.set(
      `${variant.productId}|${rangeCardKey(variant.powerRangeId, variant.axisId)}`,
      {
        productId: variant.productId,
        powerRangeId: variant.powerRangeId,
        axisId: variant.axisId,
      }
    );
  }
  return cards.size > 0 ? { OR: [...cards.values()] } : { id: { in: [] } };
}

/** Group identity for variants whose range card is already known. */
export async function loadSkuGroupIdentityByCard(
  variants: Array<{
    id: string;
    productId: string;
    powerRangeId: string;
    axisId: string | null;
  }>,
  client: Db = prisma
): Promise<Map<string, SkuGroupIdentity>> {
  const out = new Map<string, SkuGroupIdentity>();
  if (variants.length === 0 || !isProductSkuGroupingEnabled()) return out;
  const groups = await client.productSkuGroup.findMany({
    where: {
      isActive: true,
      productId: { in: [...new Set(variants.map((v) => v.productId))] },
    },
    select: {
      ...identitySelect,
      members: {
        select: {
          variantId: true,
          variant: {
            select: {
              ...identitySelect.members.select.variant.select,
              powerRangeId: true,
              axisId: true,
            },
          },
        },
      },
    },
  });
  const byCard = new Map<string, SkuGroupIdentity>();
  for (const g of groups) {
    const identity = toIdentity(g);
    for (const m of g.members) {
      byCard.set(
        `${g.productId}|${rangeCardKey(m.variant.powerRangeId, m.variant.axisId)}`,
        identity
      );
    }
  }
  for (const v of variants) {
    const identity = byCard.get(
      `${v.productId}|${rangeCardKey(v.powerRangeId, v.axisId)}`
    );
    if (identity) out.set(v.id, identity);
  }
  return out;
}

export async function loadSkuGroupIdentityByPower(
  powerIds: string[],
  client: Db = prisma
): Promise<Map<string, SkuGroupIdentity>> {
  const out = new Map<string, SkuGroupIdentity>();
  if (powerIds.length === 0 || !isProductSkuGroupingEnabled()) return out;
  const powers = await client.lensProductPower.findMany({
    where: {
      id: { in: [...new Set(powerIds)] },
      lensProductVariant: { product: { skuGroups: { some: { isActive: true } } } },
    },
    select: { id: true, lensProductVariantId: true },
  });
  if (powers.length === 0) return out;
  const byVariant = await loadSkuGroupIdentityByVariant(
    powers.map((p) => p.lensProductVariantId),
    client
  );
  for (const p of powers) {
    const identity = byVariant.get(p.lensProductVariantId);
    if (identity) out.set(p.id, identity);
  }
  return out;
}

/** Active sell products per parent: one per active group plus each ungrouped range card. */
export async function countSellProductsByProduct(
  productIds: string[],
  client: Db = prisma
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (productIds.length === 0) return out;
  const ids = [...new Set(productIds)];
  const [cards, groups] = await Promise.all([
    client.lensProductVariant.groupBy({
      by: ["productId", "powerRangeId", "axisId"],
      where: { productId: { in: ids }, isActive: true },
    }),
    isProductSkuGroupingEnabled()
      ? client.productSkuGroup.findMany({
          where: { productId: { in: ids }, isActive: true },
          select: {
            id: true,
            productId: true,
            members: {
              select: {
                variant: { select: { powerRangeId: true, axisId: true } },
              },
            },
          },
        })
      : [],
  ]);
  const groupByCard = new Map<string, string>();
  for (const g of groups) {
    for (const m of g.members) {
      groupByCard.set(
        `${g.productId}|${rangeCardKey(m.variant.powerRangeId, m.variant.axisId)}`,
        g.id
      );
    }
  }
  const seenGroups = new Set<string>();
  for (const card of cards) {
    const groupId = groupByCard.get(
      `${card.productId}|${rangeCardKey(card.powerRangeId, card.axisId)}`
    );
    if (groupId) {
      if (seenGroups.has(groupId)) continue;
      seenGroups.add(groupId);
    }
    out.set(card.productId, (out.get(card.productId) ?? 0) + 1);
  }
  return out;
}

/** Active group ids whose label contains `q`, for search filters. */
export async function findSkuGroupIdsByLabel(
  q: string,
  client: Db = prisma
): Promise<string[]> {
  const needle = q.trim().toLowerCase();
  if (!needle || !isProductSkuGroupingEnabled()) return [];
  const groups = await client.productSkuGroup.findMany({
    where: { isActive: true },
    select: identitySelect,
  });
  return groups.flatMap((g) =>
    toIdentity(g).label.toLowerCase().includes(needle) ? [g.id] : []
  );
}
