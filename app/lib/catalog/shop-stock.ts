import { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { getCatalogReservedForPowers } from "@/app/lib/catalog/catalog-stock-position";
import { paginateAvailable } from "./shop-stock-pagination";
import { powerShapeWhere, type PowerShape } from "./power-shape";
import { parseRangeCardKey } from "./catalog-range-card";
import {
  findSkuGroupIdsByLabel,
  loadSkuGroupIdentityByVariant,
} from "./product-sku-group-identity";

export { paginateAvailable } from "./shop-stock-pagination";

export function buildVariantSearchFilters(q: string): Prisma.LensProductVariantWhereInput[] {
  const filters: Prisma.LensProductVariantWhereInput[] = [
    { skuCode: { contains: q, mode: "insensitive" } },
    { name: { contains: q, mode: "insensitive" } },
    { product: { base: { name: { contains: q, mode: "insensitive" } } } },
    { product: { material: { name: { contains: q, mode: "insensitive" } } } },
    { product: { coating: { name: { contains: q, mode: "insensitive" } } } },
    { product: { color: { name: { contains: q, mode: "insensitive" } } } },
    { product: { family: { name: { contains: q, mode: "insensitive" } } } },
  ];

  const eye = q.toUpperCase();
  if (eye === "LEFT" || eye === "RIGHT") {
    filters.push({ eye });
  }

  // Axis is Int — "150"
  if (/^\d{1,3}$/.test(q)) {
    filters.push({ axis: Number.parseInt(q, 10) });
  }

  // ADD / decimal — "2.25" matches addition value and SKU fragment ADD2P25
  if (/^\d+(\.\d+)?$/.test(q)) {
    const n = Number(q);
    if (Number.isFinite(n)) {
      filters.push({ addition: { value: n } });
      const skuFrag = String(q).replace(".", "P"); // 2.25 → 2P25
      if (skuFrag !== q) {
        filters.push({ skuCode: { contains: skuFrag, mode: "insensitive" } });
      }
    }
  }

  return filters;
}

export type ShopPowerRow = Prisma.LensProductPowerGetPayload<{
  select: {
    id: true;
    createdAt: true;
    sph: true;
    cyl: true;
    quantity: true;
    blockedQty: true;
    lensProductVariant: {
      select: {
        id: true;
        name: true;
        sellingPrice: true;
        axis: true;
        eye: true;
        addition: { select: { value: true } };
        product: {
          select: {
            id: true;
            family: { select: { code: true; name: true } };
            base: { select: { name: true } };
            coating: { select: { name: true } };
          };
        };
      };
    };
  };
}>;

export const SHOP_POWER_SELECT = {
  id: true,
  createdAt: true,
  sph: true,
  cyl: true,
  quantity: true,
  blockedQty: true,
  lensProductVariant: {
    select: {
      id: true,
      name: true,
      sellingPrice: true,
      axis: true,
      eye: true,
      addition: { select: { value: true } },
      product: {
        select: {
          id: true,
          family: { select: { code: true, name: true } },
          base: { select: { name: true } },
          coating: { select: { name: true } },
        },
      },
    },
  },
} satisfies Prisma.LensProductPowerSelect;

export type ShopPowerItem = {
  id: string;
  productId: string;
  createdAt: string;
  variantId: string;
  name: string;
  variantName: string;
  skuGroupId: string | null;
  family: string;
  familyCode: string;
  base: string;
  coating: string | null;
  sph: number;
  cyl: number;
  axis: number | null;
  addition: number | null;
  eye: string | null;
  price: number;
  available: number;
};

/** Shared row → DTO mapping for the public catalog (listing + related). */
export async function serializeShopPowerRows(
  rows: ShopPowerRow[]
): Promise<ShopPowerItem[]> {
  const [reserved, groups] = await Promise.all([
    getCatalogReservedForPowers(rows.map((row) => row.id)),
    loadSkuGroupIdentityByVariant(rows.map((row) => row.lensProductVariant.id)),
  ]);
  return rows
    .map((row) => {
      const group = groups.get(row.lensProductVariant.id);
      return {
      id: row.id,
      productId: row.lensProductVariant.product.id,
      createdAt: row.createdAt.toISOString(),
      variantId: row.lensProductVariant.id,
      name: group?.label ?? row.lensProductVariant.name,
      variantName: row.lensProductVariant.name,
      skuGroupId: group?.id ?? null,
      family: row.lensProductVariant.product.family.name,
      familyCode: row.lensProductVariant.product.family.code,
      base: row.lensProductVariant.product.base.name,
      coating: row.lensProductVariant.product.coating?.name ?? null,
      sph: Number(row.sph),
      cyl: Number(row.cyl),
      axis: row.lensProductVariant.axis,
      addition:
        row.lensProductVariant.addition?.value != null
          ? Number(row.lensProductVariant.addition.value)
          : null,
      eye: row.lensProductVariant.eye,
      price: group?.sellingPrice ?? Number(row.lensProductVariant.sellingPrice),
      available: Math.max(
        0,
        row.quantity - row.blockedQty - (reserved.get(row.id) ?? 0)
      ),
      };
    })
    .filter((row) => row.available > 0);
}

export async function listShopCatalogPowers(params: {
  q?: string;
  productId?: string;
  skuGroupId?: string;
  rangeKey?: string;
  family?: "SV" | "KT" | "V2";
  coating?: string;
  powerShape?: PowerShape;
  sort?: "newest" | "price_asc" | "price_desc" | "stock_first" | "sph_asc";
  page?: number;
  limit?: number;
}) {
  const page = Number.isFinite(params.page) ? Math.max(1, Math.floor(params.page!)) : 1;
  const limit = Number.isFinite(params.limit)
    ? Math.min(50, Math.max(1, Math.floor(params.limit!)))
    : 24;
  const q = params.q?.trim().slice(0, 100);
  const productId = params.productId?.trim() ?? "";
  const qFilters = q ? buildVariantSearchFilters(q) : undefined;
  if (q && qFilters) {
    const groupIds = await findSkuGroupIdsByLabel(q);
    if (groupIds.length > 0) {
      qFilters.push({ skuGroupMember: { groupId: { in: groupIds } } });
    }
  }
  const skuGroupId = params.skuGroupId?.trim();
  const range = params.rangeKey?.trim() ? parseRangeCardKey(params.rangeKey.trim()) : null;
  const powerPair = q?.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
  const singlePower = !powerPair && q && /^[+-]?\d+(?:\.\d+)?$/.test(q) ? Number(q) : null;
  const powerFilters: Prisma.LensProductPowerWhereInput[] = powerPair
    ? [{ sph: new Prisma.Decimal(powerPair[1]), cyl: new Prisma.Decimal(powerPair[2]) }]
    : singlePower !== null
      ? [{ sph: new Prisma.Decimal(singlePower) }, { cyl: new Prisma.Decimal(singlePower) }]
      : [];
  const sort = params.sort;
  const orderBy: Prisma.LensProductPowerOrderByWithRelationInput[] =
    sort === "price_asc" ? [{ lensProductVariant: { sellingPrice: "asc" } }, { id: "asc" }]
    : sort === "price_desc" ? [{ lensProductVariant: { sellingPrice: "desc" } }, { id: "asc" }]
    : sort === "newest" ? [{ createdAt: "desc" }, { id: "asc" }]
    : sort === "sph_asc" ? [{ sph: "asc" }, { cyl: "asc" }, { id: "asc" }]
    : [{ quantity: "desc" }, { lensProductVariant: { skuCode: "asc" } }, { sph: "asc" }, { cyl: "asc" }];

  // Customer shop is LIVE — never list zero on-hand leaves (search or PDP).
  const shapeWhere = powerShapeWhere(params.powerShape);
  const where: Prisma.LensProductPowerWhereInput = {
    quantity: { gt: 0 },
    lensProductVariant: {
      isActive: true,
      ...(skuGroupId
        ? { skuGroupMember: { groupId: skuGroupId, group: { isActive: true } } }
        : {}),
      ...(range ? { powerRangeId: range.powerRangeId, axisId: range.axisId } : {}),
      product: {
        isActive: true,
        family: { code: params.family ?? { in: ["SV", "KT", "V2"] } },
        ...(productId ? { id: productId } : {}),
        ...(params.coating
          ? { coating: { name: { equals: params.coating, mode: "insensitive" } } }
          : {}),
      },
      sellingPrice: { gt: 0 },
    },
    ...(qFilters ? { OR: [{ lensProductVariant: { OR: qFilters } }, ...powerFilters] } : {}),
    ...(shapeWhere ? { AND: [shapeWhere] } : {}),
  };

  const rows = await prisma.lensProductPower.findMany({
    where,
    orderBy,
    select: SHOP_POWER_SELECT,
  });

  const availableItems = await serializeShopPowerRows(rows);

  return { ...paginateAvailable(availableItems, page, limit), page, limit };
}
