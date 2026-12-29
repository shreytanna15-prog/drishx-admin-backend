import { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { getCatalogReservedForPowers } from "@/app/lib/catalog/catalog-stock-position";
import { paginateAvailable } from "./shop-stock-pagination";
import { powerShapeWhere, type PowerShape } from "./power-shape";
import { parseRangeCardKey } from "./catalog-range-card";
import { isBlockedSvPlanoLeaf } from "./sv-plano-rule";
import {
  findSkuGroupIdsByLabel,
  loadSkuGroupIdentityByCard,
  skuGroupCardWhere,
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
      skuCode: true,
      name: true,
      productId: true,
      powerRangeId: true,
      axisId: true,
      sellingPrice: true,
      sphMin: true,
      sphMax: true,
      cylMin: true,
      cylMax: true,
      axis: true,
      eye: true,
      addition: { select: { value: true } },
      product: {
        select: {
          id: true,
          family: { select: { code: true, name: true } },
          base: { select: { name: true } },
          coating: { select: { name: true } },
          gstProfile: {
            select: {
              id: true,
              name: true,
              hsnCode: true,
              gstRatePercent: true,
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.LensProductPowerSelect;

export type ShopPowerRow = Prisma.LensProductPowerGetPayload<{
  select: typeof SHOP_POWER_SELECT;
}>;

export type ShopPowerItem = {
  id: string;
  productId: string;
  createdAt: string;
  variantId: string;
  skuCode: string;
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
  gstProfileId: string | null;
  gstProfileName: string | null;
  hsnCode: string | null;
  gstRatePercent: number | null;
};

export function sellableShopPowerRows(rows: ShopPowerRow[]): ShopPowerRow[] {
  return rows.filter((row) => !isBlockedSvPlanoLeaf(row.lensProductVariant, row.sph, row.cyl));
}

/** Shared row → DTO mapping for the public catalog (listing + related). */
export async function serializeShopPowerRows(
  allRows: ShopPowerRow[]
): Promise<ShopPowerItem[]> {
  const rows = sellableShopPowerRows(allRows);
  if (rows.length === 0) return [];
  const [reserved, groups] = await Promise.all([
    getCatalogReservedForPowers(rows.map((row) => row.id)),
    loadSkuGroupIdentityByCard(rows.map((row) => row.lensProductVariant)),
  ]);
  return rows
    .map((row) => {
      const group = groups.get(row.lensProductVariant.id);
      const gst = row.lensProductVariant.product.gstProfile;
      return {
        id: row.id,
        productId: row.lensProductVariant.product.id,
        createdAt: row.createdAt.toISOString(),
        variantId: row.lensProductVariant.id,
        skuCode: row.lensProductVariant.skuCode,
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
        gstProfileId: gst?.id ?? null,
        gstProfileName: gst?.name ?? null,
        hsnCode: gst?.hsnCode ?? null,
        gstRatePercent: gst ? Number(gst.gstRatePercent) : null,
      };
    })
    .filter((row) => row.available > 0);
}

async function buildTokenSearchWhere(
  rawToken: string
): Promise<Prisma.LensProductPowerWhereInput> {
  const token = rawToken.trim();
  const filters = buildVariantSearchFilters(token);
  const groupIds = await findSkuGroupIdsByLabel(token);
  if (groupIds.length > 0) {
    filters.push(await skuGroupCardWhere(groupIds));
  }
  const pair = token.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
  const single =
    !pair && /^[+-]?\d+(?:\.\d+)?$/.test(token) ? Number(token) : null;
  const powerFilters: Prisma.LensProductPowerWhereInput[] = pair
    ? [{ sph: new Prisma.Decimal(pair[1]), cyl: new Prisma.Decimal(pair[2]) }]
    : single !== null && Number.isFinite(single)
      ? [{ sph: new Prisma.Decimal(single) }, { cyl: new Prisma.Decimal(single) }]
      : [];
  return { OR: [{ lensProductVariant: { OR: filters } }, ...powerFilters] };
}

export async function listQuickIndexCatalogPowers(
  maxRows = 3000
): Promise<{ items: ShopPowerItem[]; truncated: boolean }> {
  const rows = await prisma.lensProductPower.findMany({
    where: {
      quantity: { gt: 0 },
      lensProductVariant: {
        isActive: true,
        sellingPrice: { gt: 0 },
        product: {
          isActive: true,
          family: { code: { in: ["SV", "KT", "V2"] } },
        },
      },
    },
    orderBy: [
      { quantity: "desc" },
      { lensProductVariant: { name: "asc" } },
      { sph: "asc" },
      { cyl: "asc" },
      { id: "asc" },
    ],
    take: maxRows + 1,
    select: SHOP_POWER_SELECT,
  });
  const truncated = rows.length > maxRows;
  const bounded = truncated ? rows.slice(0, maxRows) : rows;
  const items = await serializeShopPowerRows(bounded);
  return { items, truncated };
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
  const skuGroupId = params.skuGroupId?.trim();
  const normalizedQ = q
    ? q.replace(/([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)/g, "$1/$2")
    : "";
  const tokens = normalizedQ ? normalizedQ.split(/\s+/).filter(Boolean).slice(0, 5) : [];

  const [tokenClauses, explicitGroupWhere] = await Promise.all([
    tokens.length > 0 ? Promise.all(tokens.map(buildTokenSearchWhere)) : Promise.resolve<Prisma.LensProductPowerWhereInput[]>([]),
    skuGroupId ? skuGroupCardWhere([skuGroupId]) : Promise.resolve(null),
  ]);
  const groupWhere = explicitGroupWhere;
  const range = params.rangeKey?.trim() ? parseRangeCardKey(params.rangeKey.trim()) : null;
  const sort = params.sort;
  const orderBy: Prisma.LensProductPowerOrderByWithRelationInput[] =
    sort === "price_asc" ? [{ lensProductVariant: { sellingPrice: "asc" } }, { id: "asc" }]
    : sort === "price_desc" ? [{ lensProductVariant: { sellingPrice: "desc" } }, { id: "asc" }]
    : sort === "newest" ? [{ createdAt: "desc" }, { id: "asc" }]
    : sort === "sph_asc" ? [{ sph: "asc" }, { cyl: "asc" }, { id: "asc" }]
    : [{ quantity: "desc" }, { lensProductVariant: { skuCode: "asc" } }, { sph: "asc" }, { cyl: "asc" }, { id: "asc" }];

  // Customer shop is LIVE — never list zero on-hand leaves (search or PDP).
  const shapeWhere = powerShapeWhere(params.powerShape);
  const searchWhere: Prisma.LensProductPowerWhereInput | undefined =
    tokenClauses.length === 1
      ? tokenClauses[0]
      : tokenClauses.length > 1
        ? { AND: tokenClauses }
        : undefined;
  const where: Prisma.LensProductPowerWhereInput = {
    quantity: { gt: 0 },
    lensProductVariant: {
      isActive: true,
      ...(groupWhere ? { AND: [groupWhere] } : {}),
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
    ...(searchWhere ? { AND: [searchWhere, ...(shapeWhere ? [shapeWhere] : [])] } : shapeWhere ? { AND: [shapeWhere] } : {}),
  };

  // Bounded chunked scan: stop once we collect enough available rows for (page, limit) + 1 lookahead,
  // avoiding pulling & serializing thousands of rows on broad searches.
  const offset = (page - 1) * limit;
  const neededEnd = offset + limit;
  const chunkSize = Math.min(200, Math.max(limit * 3, neededEnd + 1, 60));

  const availableItems: ShopPowerItem[] = [];
  let skip = 0;
  let scannedRawCount = 0;
  let exhaustedDb = false;
  let countPromise: Promise<number> | null = null;

  while (availableItems.length <= neededEnd) {
    const rows = await prisma.lensProductPower.findMany({
      where,
      orderBy,
      skip,
      take: chunkSize,
      select: SHOP_POWER_SELECT,
    });
    scannedRawCount += rows.length;
    if (rows.length === chunkSize && countPromise === null) {
      countPromise = prisma.lensProductPower.count({ where });
    }
    if (rows.length > 0) {
      const serialized = await serializeShopPowerRows(rows);
      availableItems.push(...serialized);
    }
    if (rows.length < chunkSize) {
      exhaustedDb = true;
      break;
    }
    skip += rows.length;
  }

  if (exhaustedDb) {
    return { ...paginateAvailable(availableItems, page, limit), page, limit };
  }

  const dbTotal = countPromise ? await countPromise : scannedRawCount;
  const filteredOut = scannedRawCount - availableItems.length;
  const total = Math.max(availableItems.length, dbTotal - filteredOut);
  const items = availableItems.slice(offset, neededEnd);
  return {
    items,
    total,
    hasMore: availableItems.length > neededEnd || neededEnd < total,
    page,
    limit,
  };
}
