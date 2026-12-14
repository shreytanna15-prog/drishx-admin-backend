import { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { getCatalogReservedForPowers } from "@/app/lib/catalog/catalog-stock-position";

function buildVariantSearchFilters(q: string): Prisma.LensProductVariantWhereInput[] {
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

export async function listShopCatalogPowers(params: {
  q?: string;
  productId?: string;
  family?: "SV" | "KT" | "V2";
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

  // On a product buy page, only surface leaves that have on-hand units.
  // (Customer shop is LIVE — zero-stock rows just create noise.)
  const where: Prisma.LensProductPowerWhereInput = {
    ...(productId ? { quantity: { gt: 0 } } : {}),
    lensProductVariant: {
      isActive: true,
      product: {
        isActive: true,
        family: { code: params.family ?? { in: ["SV", "KT", "V2"] } },
        ...(productId ? { id: productId } : {}),
      },
      sellingPrice: { gt: 0 },
    },
    ...(qFilters ? { OR: [{ lensProductVariant: { OR: qFilters } }, ...powerFilters] } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.lensProductPower.count({ where }),
    prisma.lensProductPower.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy,
      select: {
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
      },
    }),
  ]);

  const reserved = await getCatalogReservedForPowers(rows.map((row) => row.id));
  const items = rows
    .map((row) => ({
      id: row.id,
      productId: row.lensProductVariant.product.id,
      createdAt: row.createdAt.toISOString(),
      variantId: row.lensProductVariant.id,
      skuCode: row.lensProductVariant.skuCode,
      name: row.lensProductVariant.name,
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
      price: Number(row.lensProductVariant.sellingPrice),
      available: Math.max(
        0,
        row.quantity - row.blockedQty - (reserved.get(row.id) ?? 0)
      ),
    }))
    // Drop fully reserved rows on product pages so shop matches "in stock" UX.
    .filter((row) => (productId ? row.available > 0 : true));

  return {
    items,
    page,
    limit,
    total,
    hasMore: page * limit < total,
  };
}
