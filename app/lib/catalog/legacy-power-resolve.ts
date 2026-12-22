/**
 * Resolve a legacy lens id (old orders / cached payloads) onto the catalog.
 *   1. LensProductPower.legacyLensId bridge
 *   2. OrderPowerVersion of the given order (catalog identity on the order)
 */
import { prisma } from "@/app/lib/prisma";
import { legacyLensTypeToEnum } from "./related-powers-core";

export type ResolvedLegacyPower = {
  powerId: string;
  variantId: string;
  productId: string;
  source: "legacy-bridge" | "order-power-version";
};

export async function resolveLegacyPower(input: {
  lensId: string;
  lensType?: string | null;
  orderId?: string | null;
}): Promise<ResolvedLegacyPower | null> {
  const lensId = input.lensId.trim();
  if (!lensId) return null;
  const lensType = legacyLensTypeToEnum(input.lensType);

  const bridged = await prisma.lensProductPower.findFirst({
    where: {
      legacyLensId: lensId,
      ...(lensType ? { legacyLensType: lensType } : {}),
    },
    select: {
      id: true,
      lensProductVariantId: true,
      lensProductVariant: { select: { productId: true } },
    },
  });
  if (bridged) {
    return {
      powerId: bridged.id,
      variantId: bridged.lensProductVariantId,
      productId: bridged.lensProductVariant.productId,
      source: "legacy-bridge",
    };
  }

  const orderId = input.orderId?.trim();
  if (!orderId) return null;

  const version = await prisma.orderPowerVersion.findFirst({
    where: {
      orderId,
      lensProductPowerId: { not: null },
      ...(lensType ? { lensType } : {}),
    },
    orderBy: { versionNumber: "desc" },
    select: {
      lensProductPowerId: true,
      lensProductPower: {
        select: {
          lensProductVariantId: true,
          lensProductVariant: { select: { productId: true } },
        },
      },
    },
  });
  if (version?.lensProductPower && version.lensProductPowerId) {
    return {
      powerId: version.lensProductPowerId,
      variantId: version.lensProductPower.lensProductVariantId,
      productId: version.lensProductPower.lensProductVariant.productId,
      source: "order-power-version",
    };
  }

  return null;
}
