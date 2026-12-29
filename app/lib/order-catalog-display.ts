/**
 * Dual-read order product labels: prefer catalog power leaf, else legacy lens FKs.
 * Pure helpers — safe for unit tests (no Prisma import).
 */

export type OrderCatalogPowerDisplay = {
  id?: string;
  /** Prisma Decimal on DB rows; serializers also pass plain numbers. */
  sph?: unknown;
  cyl?: unknown;
  lensProductVariant?: {
    name?: string | null;
    skuCode?: string | null;
      product?: {
        base?: { name?: string | null } | null;
      } | null;
  } | null;
};

export type OrderLegacyLensDisplay = {
  brand?: string | null;
  coating?: string | null;
  category?: string | null;
  item?: string | null;
};

export type OrderCatalogLabelInput = {
  isBill?: boolean | null;
  billSummary?: string | null;
  lensType?: string | null;
  sph?: number | null | unknown;
  cyl?: number | null | unknown;
  axis?: number | null;
  add?: number | null | unknown;
  eye?: string | null;
  lensProductPowerId?: string | null;
  /** Frozen at place when power belonged to an active ProductSkuGroup. */
  productSkuGroupId?: string | null;
  productSkuGroupLabel?: string | null;
  lensProductPower?: OrderCatalogPowerDisplay | null;
  singleVisionLens?: OrderLegacyLensDisplay | null;
  kryptokLens?: OrderLegacyLensDisplay | null;
  progressiveLens?: OrderLegacyLensDisplay | null;
};

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function fmtPower(n: number): string {
  return n >= 0 ? `+${n.toFixed(2)}` : n.toFixed(2);
}

/** Customer-facing power string from order snapshots (not SKU). */
export function formatOrderPowerParts(order: {
  sph?: number | null | unknown;
  cyl?: number | null | unknown;
  axis?: number | null;
  add?: number | null | unknown;
  eye?: string | null;
}): string | null {
  const parts: string[] = [];
  const sph = num(order.sph);
  const cyl = num(order.cyl);
  const add = num(order.add);
  if (sph != null) parts.push(`SPH ${fmtPower(sph)}`);
  if (cyl != null) parts.push(`CYL ${fmtPower(cyl)}`);
  if (order.axis != null) parts.push(`AXIS ${order.axis}`);
  if (add != null) parts.push(`ADD ${fmtPower(add)}`);
  if (order.eye?.trim()) parts.push(`Eye ${order.eye.trim()}`);
  return parts.length ? parts.join(" / ") : null;
}

function formatLensTypeFallback(lensType: string | null | undefined): string {
  switch (lensType) {
    case "SINGLE_VISION":
      return "Single Vision";
    case "KRYPTOK":
      return "Kryptok";
    case "PROGRESSIVE":
      return "Progressive";
    case "BIFOCAL":
      return "Bifocal";
    case "ORI_VISION":
      return "OriVision";
    case "MAGNUS":
      return "Magnus";
    default:
      return lensType?.trim() || "Lens";
  }
}

function legacyLensSummary(lens: OrderLegacyLensDisplay | null | undefined): string | null {
  if (!lens) return null;
  const parts = [lens.brand, lens.coating, lens.item, lens.category]
    .map((p) => p?.trim())
    .filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/**
 * Prefer catalog product/variant **names** when power id / nested power present.
 * Never primary-SKU for customer/admin list titles (SKU may appear in parentheses for staff).
 */
export function formatOrderCatalogLabel(
  order: OrderCatalogLabelInput,
  options?: { includeSku?: boolean }
): string {
  if (order.isBill) {
    const summary = order.billSummary?.trim();
    return summary ? `Bill · ${summary}` : "Bill";
  }
  const groupLabel = order.productSkuGroupLabel?.trim();
  if (groupLabel) {
    if (options?.includeSku) {
      const sku = order.lensProductPower?.lensProductVariant?.skuCode?.trim();
      if (sku) return `${groupLabel} [${sku}]`;
    }
    return groupLabel;
  }

  const power = order.lensProductPower;
  if (order.lensProductPowerId || power) {
    const variant = power?.lensProductVariant;
    const productName = variant?.product?.base?.name?.trim() || null;
    const variantName = variant?.name?.trim() || null;
    const title = [productName, variantName].filter(Boolean).join(" · ");
    const powers = formatOrderPowerParts({
      sph: power?.sph ?? order.sph,
      cyl: power?.cyl ?? order.cyl,
      axis: order.axis,
      add: order.add,
      eye: order.eye,
    });
    let label = title || formatLensTypeFallback(order.lensType);
    if (powers) label = `${label} (${powers})`;
    if (options?.includeSku && variant?.skuCode?.trim()) {
      label = `${label} [${variant.skuCode.trim()}]`;
    }
    return label;
  }

  const legacy =
    legacyLensSummary(order.progressiveLens) ||
    legacyLensSummary(order.kryptokLens) ||
    legacyLensSummary(order.singleVisionLens);
  if (legacy) return legacy;
  return formatLensTypeFallback(order.lensType);
}

/** Slim include shape for order list queries. */
export const ordersListCatalogPowerSelect = {
  id: true,
  sph: true,
  cyl: true,
  lensProductVariant: {
    select: {
      name: true,
      skuCode: true,
      product: {
        select: {
          base: { select: { name: true } },
        },
      },
    },
  },
} as const;

/** Wider include for order detail (matches invoice dual-read needs). */
export const orderDetailCatalogPowerSelect = {
  id: true,
  sph: true,
  cyl: true,
  lensProductVariant: {
    select: {
      name: true,
      skuCode: true,
      product: {
        select: {
          isActive: true,
          base: { select: { name: true } },
          family: { select: { code: true, name: true } },
        },
      },
    },
  },
} as const;
