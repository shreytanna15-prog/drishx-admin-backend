/**
 * Staff catalog powers (inventory / purchase-stock mobile screens).
 * Same filters as the legacy /api/lenses list, but reads LensProduct/Power and
 * includes cost, raw quantity, blocked quantity and inactive rows.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { normalizeFamilyCode } from "@/app/lib/storefront/storefront-catalog-core";
import { buildVariantSearchFilters } from "./shop-stock";
import { powerShapeWhere, type PowerShape } from "./power-shape";
import {
  findSkuGroupIdsByLabel,
  loadSkuGroupIdentityByCard,
  skuGroupCardWhere,
  type SkuGroupIdentity,
} from "./product-sku-group-identity";

export type StaffCatalogPowerItem = {
  id: string;
  lensProductPowerId: string;
  variantId: string;
  productId: string;
  /** Legacy enum names so the mobile mapApiLens adapter keeps working. */
  lensType: "SINGLE_VISION" | "KRYPTOK" | "PROGRESSIVE";
  costPrice: number;
  price: number;
  sph: number;
  cyl: number;
  crossPower: number | null;
  axis: number | null;
  add: number | null;
  eye: string | null;
  quantity: number;
  blockedQty: number;
  isActive: boolean;
  createdAt: string;
  brand: string | null;
  item: string | null;
  coating: string | null;
  index: number | null;
  imageUrl: null;
  selectableRange: null;
  legacyLensId: string | null;
  skuGroupId: string | null;
  skuGroupLabel: string | null;
  /** True when an active group owns the selling price. */
  sellingPriceLocked: boolean;
};

const FAMILY_TO_LEGACY: Record<string, StaffCatalogPowerItem["lensType"]> = {
  SV: "SINGLE_VISION",
  KT: "KRYPTOK",
  V2: "PROGRESSIVE",
};

const STAFF_POWER_SELECT = {
  id: true,
  createdAt: true,
  sph: true,
  cyl: true,
  quantity: true,
  blockedQty: true,
  weightedAverageCost: true,
  legacyLensId: true,
  lensProductVariant: {
    select: {
      id: true,
      name: true,
      productId: true,
      powerRangeId: true,
      axisId: true,
      purchasePrice: true,
      sellingPrice: true,
      axis: true,
      eye: true,
      isActive: true,
      addition: { select: { value: true } },
      product: {
        select: {
          id: true,
          isActive: true,
          family: { select: { code: true } },
          base: { select: { name: true } },
          coating: { select: { name: true } },
          index: { select: { value: true } },
        },
      },
    },
  },
} satisfies Prisma.LensProductPowerSelect;

type StaffPowerRow = Prisma.LensProductPowerGetPayload<{ select: typeof STAFF_POWER_SELECT }>;

export function mapStaffPowerRow(
  row: StaffPowerRow,
  group?: SkuGroupIdentity
): StaffCatalogPowerItem {
  const variant = row.lensProductVariant;
  const product = variant.product;
  const familyCode = product.family.code;
  const lensType = FAMILY_TO_LEGACY[familyCode] ?? "SINGLE_VISION";
  const sph = Number(row.sph);
  const cyl = Number(row.cyl);
  const cost = row.weightedAverageCost ?? variant.purchasePrice;
  return {
    id: row.id,
    lensProductPowerId: row.id,
    variantId: variant.id,
    productId: product.id,
    lensType,
    costPrice: Number(cost),
    price: group ? group.sellingPrice : Number(variant.sellingPrice),
    sph,
    cyl,
    crossPower: lensType === "SINGLE_VISION" ? sph + cyl : null,
    axis: variant.axis,
    add: variant.addition?.value != null ? Number(variant.addition.value) : null,
    eye: variant.eye,
    quantity: row.quantity,
    blockedQty: row.blockedQty,
    isActive: product.isActive && variant.isActive,
    createdAt: row.createdAt.toISOString(),
    brand: null,
    item: [product.base.name, product.coating?.name].filter(Boolean).join(" · ") || null,
    coating: product.coating?.name ?? null,
    index: product.index?.value != null ? Number(product.index.value) : null,
    imageUrl: null,
    selectableRange: null,
    legacyLensId: row.legacyLensId,
    skuGroupId: group?.id ?? null,
    skuGroupLabel: group?.label ?? null,
    sellingPriceLocked: Boolean(group),
  };
}

export async function listStaffCatalogPowers(params: {
  type?: string;
  search?: string;
  coating?: string;
  powerShape?: PowerShape;
  page?: number;
  limit?: number;
}): Promise<{
  items: StaffCatalogPowerItem[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}> {
  const page = Number.isFinite(params.page) ? Math.max(1, Math.floor(params.page!)) : 1;
  const limit = Number.isFinite(params.limit)
    ? Math.min(100, Math.max(1, Math.floor(params.limit!)))
    : 21;

  const rawType = params.type?.trim().toLowerCase();
  const family =
    rawType && rawType !== "all" ? normalizeFamilyCode(rawType) : null;
  if (rawType && rawType !== "all" && !family) {
    throw new Error("Unsupported catalog family.");
  }

  const q = params.search?.trim().slice(0, 100) ?? "";
  const qFilters = q ? buildVariantSearchFilters(q) : undefined;
  if (q && qFilters) {
    const groupIds = await findSkuGroupIdsByLabel(q);
    if (groupIds.length > 0) {
      qFilters.push(await skuGroupCardWhere(groupIds));
    }
  }
  const powerPair = q.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
  const singlePower = !powerPair && q && /^[+-]?\d+(?:\.\d+)?$/.test(q) ? Number(q) : null;
  const powerFilters: Prisma.LensProductPowerWhereInput[] = powerPair
    ? [{ sph: new Prisma.Decimal(powerPair[1]), cyl: new Prisma.Decimal(powerPair[2]) }]
    : singlePower !== null
      ? [{ sph: new Prisma.Decimal(singlePower) }, { cyl: new Prisma.Decimal(singlePower) }]
      : [];

  const shapeWhere = powerShapeWhere(params.powerShape);
  const productWhere: Prisma.LensProductWhereInput = {};
  if (family) productWhere.family = { code: family };
  if (params.coating) {
    productWhere.coating = { name: { equals: params.coating, mode: "insensitive" } };
  }
  const where: Prisma.LensProductPowerWhereInput = {
    ...(Object.keys(productWhere).length
      ? { lensProductVariant: { product: productWhere } }
      : {}),
    ...(qFilters
      ? { OR: [{ lensProductVariant: { OR: qFilters } }, ...powerFilters] }
      : {}),
    ...(shapeWhere ? { AND: [shapeWhere] } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.lensProductPower.findMany({
      where,
      orderBy: [
        { quantity: "desc" },
        { lensProductVariant: { skuCode: "asc" } },
        { sph: "asc" },
        { cyl: "asc" },
      ],
      skip: (page - 1) * limit,
      take: limit,
      select: STAFF_POWER_SELECT,
    }),
    prisma.lensProductPower.count({ where }),
  ]);

  const groups = await loadSkuGroupIdentityByCard(
    rows.map((row) => row.lensProductVariant)
  );

  return {
    items: rows.map((row) =>
      mapStaffPowerRow(row, groups.get(row.lensProductVariant.id))
    ),
    total,
    page,
    limit,
    hasMore: page * limit < total,
  };
}
