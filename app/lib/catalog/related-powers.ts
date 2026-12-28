/**
 * Related catalog powers for the product detail carousel.
 * DB wrapper around the pure picker in related-powers-core.ts.
 */
import { prisma } from "@/app/lib/prisma";
import {
  sellableShopPowerRows,
  serializeShopPowerRows,
  SHOP_POWER_SELECT,
  type ShopPowerItem,
} from "./shop-stock";
import { pickRelatedPowers, legacyLensTypeToEnum } from "./related-powers-core";

export { pickRelatedPowers, legacyLensTypeToEnum } from "./related-powers-core";

export class RelatedPowersError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 404, code = "NOT_FOUND") {
    super(message);
    this.name = "RelatedPowersError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Related powers for a stock leaf. Accepts a legacy lens id as a fallback so
 * old cached shop payloads keep working: legacy id → mapped LensProductPower.
 */
export async function listRelatedCatalogPowers(input: {
  powerId?: string;
  legacyLensId?: string;
  legacyLensType?: string;
  limit?: number;
}): Promise<{ items: ShopPowerItem[] }> {
  const limit = Math.min(Math.max(input.limit ?? 5, 1), 20);

  let powerId = input.powerId?.trim() ?? "";
  if (!powerId && input.legacyLensId?.trim()) {
    const legacyLensType = legacyLensTypeToEnum(input.legacyLensType);
    const mapped = await prisma.lensProductPower.findFirst({
      where: {
        legacyLensId: input.legacyLensId.trim(),
        ...(legacyLensType ? { legacyLensType } : {}),
      },
      select: { id: true },
    });
    if (mapped) powerId = mapped.id;
  }
  if (!powerId) {
    throw new RelatedPowersError("Lens product power not found.", 404, "NOT_FOUND");
  }

  const current = await prisma.lensProductPower.findUnique({
    where: { id: powerId },
    select: {
      id: true,
      sph: true,
      cyl: true,
      lensProductVariant: { select: { productId: true } },
    },
  });
  if (!current) {
    throw new RelatedPowersError("Lens product power not found.", 404, "NOT_FOUND");
  }

  const rows = await prisma.lensProductPower.findMany({
    where: {
      lensProductVariant: {
        productId: current.lensProductVariant.productId,
        isActive: true,
        product: { isActive: true },
      },
      quantity: { gt: 0 },
    },
    select: SHOP_POWER_SELECT,
  });

  const picked = pickRelatedPowers(sellableShopPowerRows(rows), current, limit);
  return { items: await serializeShopPowerRows(picked) };
}
