import { LensType, type CompanyFinanceSettings, type Prisma, type User } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { assertSellableCatalogPower, CatalogOrderStockError } from "@/app/lib/catalog/catalog-order-stock";
import { getCatalogReservedForPowers } from "@/app/lib/catalog/catalog-stock-position";
import {
  resolveOrderSkuGroupSnapshotsFromPowers,
  type OrderSkuGroupSnapshot,
} from "@/app/lib/catalog/product-sku-group-order-snapshot";
import { formatOrderPowerParts } from "@/app/lib/order-catalog-display";
import { resolveProductTaxesBatch, toGstProfileRef } from "@/app/lib/finance/company-settings";
import type { GstProfileRef } from "@/app/lib/finance/gst-profile-rules";
import type { ResolvedPricingTier } from "@/app/lib/finance/pricing-tier-math";
import { roundMoney } from "@/app/lib/finance/tax-calc";
import { extraItemAvailable, getExtraItemReserved } from "@/app/lib/extra-items/stock";
import { BillingError } from "./billing-error";
import { priceBill, type BillLineKind } from "./bill-pricing";
import { resolveBillPlaceOfSupply } from "./bill-parties";
import type { BillLineInput, BillQuote, BillQuoteLine } from "./bill-types";

type Db = Prisma.TransactionClient | typeof prisma;

export const FAMILY_LENS_TYPE: Record<string, LensType> = {
  SV: LensType.SINGLE_VISION,
  KT: LensType.KRYPTOK,
  V2: LensType.PROGRESSIVE,
};
const FAMILY_TAX_TYPE: Record<string, string> = { SV: "single-vision", KT: "kryptok", V2: "progressive" };

export const billPowerInclude = {
  lensProductVariant: {
    include: { product: { include: { family: true, base: true, gstProfile: true } }, addition: true },
  },
} satisfies Prisma.LensProductPowerInclude;

export type BillPower = Prisma.LensProductPowerGetPayload<{ include: typeof billPowerInclude }>;
export type BillExtraItem = Prisma.ExtraItemGetPayload<{ include: { gstProfile: true } }>;

/** Values frozen on a saved line and kept when that bill is edited. */
export type SavedLineSnapshot = {
  listPrice: number;
  itemName: string;
  description: string;
  powerLabel: string | null;
  sku: string | null;
  unitLabel: string;
  gstProfileId: string | null;
  gstProfileName: string | null;
  hsnCode: string;
  gstRatePercent: number;
  reserved: number;
  skuGroup: OrderSkuGroupSnapshot | null;
};

export const billLineKey = (kind: BillLineKind, itemId: string) => `${kind}:${itemId}`;

export function lensItemName(power: BillPower, group: OrderSkuGroupSnapshot | null) {
  if (group) return group.groupLabel;
  const variant = power.lensProductVariant;
  const base = variant.product.base.name.trim();
  const name = variant.name.trim();
  if (!base || name.toLowerCase().includes(base.toLowerCase())) return name || base;
  return `${base} · ${name}`;
}

export function lensPowerLabel(power: BillPower) {
  const v = power.lensProductVariant;
  return formatOrderPowerParts({
    sph: power.sph,
    cyl: power.cyl,
    axis: v.axis,
    add: v.addition?.value ?? null,
    eye: v.eye,
  });
}

export function buildBillSummary(names: string[]) {
  const unique = [...new Set(names)];
  if (unique.length === 0) return "";
  const first = unique[0]!.slice(0, 120);
  return unique.length > 1 ? `${first} +${unique.length - 1} more` : first;
}

export async function buildBill(input: {
  db: Db;
  settings: CompanyFinanceSettings;
  customer: User;
  tier: ResolvedPricingTier;
  lines: BillLineInput[];
  placeOfSupplyCode?: string | null;
  customerGstin?: string | null;
  saved?: Map<string, SavedLineSnapshot>;
  profiles?: Array<GstProfileRef & { isDefault: boolean }>;
  /** When true, a changed list price on a new line is rejected. */
  checkListPrice?: boolean;
}) {
  const { db, settings, customer, tier, lines, saved } = input;
  const powerIds = [...new Set(lines.filter((l) => l.kind === "LENS").map((l) => l.itemId))];
  const extraIds = [...new Set(lines.filter((l) => l.kind === "EXTRA").map((l) => l.itemId))];

  const loadPowers = () =>
    powerIds.length
      ? db.lensProductPower.findMany({ where: { id: { in: powerIds } }, include: billPowerInclude })
      : Promise.resolve([]);
  const loadExtras = () =>
    extraIds.length
      ? db.extraItem.findMany({ where: { id: { in: extraIds } }, include: { gstProfile: true } })
      : Promise.resolve([]);
  const loadPowerReserved = () =>
    powerIds.length ? getCatalogReservedForPowers(powerIds, db) : Promise.resolve(new Map<string, number>());
  const loadExtraReserved = () =>
    extraIds.length ? getExtraItemReserved(extraIds, db) : Promise.resolve(new Map<string, number>());
  const loadProfiles = () => (input.profiles ? Promise.resolve(null) : db.gstProfile.findMany());

  // Only parallelize across pooled connections (quoteBill); a Prisma tx shares one pg.Client.
  const [powers, extras, powerReserved, extraReserved, fetchedProfileRows] =
    db === prisma
      ? await Promise.all([loadPowers(), loadExtras(), loadPowerReserved(), loadExtraReserved(), loadProfiles()])
      : [
          await loadPowers(),
          await loadExtras(),
          await loadPowerReserved(),
          await loadExtraReserved(),
          await loadProfiles(),
        ];

  const powerById = new Map(powers.map((p) => [p.id, p]));
  const extraById = new Map(extras.map((e) => [e.id, e]));
  const profileRows =
    input.profiles ??
    (fetchedProfileRows ?? []).map((p) => ({ ...toGstProfileRef(p), isDefault: p.isDefault }));
  const profiles = new Map<string, GstProfileRef>(profileRows.map((p) => [p.id, p]));
  const defaultProfile = profileRows.find((p) => p.isDefault) ?? null;

  const productsToResolveTax = new Map<
    string,
    { id: string; lensType: string; productName: string; baseCode: string | null; gstProfile: BillPower["lensProductVariant"]["product"]["gstProfile"] }
  >();
  for (const power of powers) {
    if (saved?.has(billLineKey("LENS", power.id))) continue;
    const prod = power.lensProductVariant.product;
    const lensType = FAMILY_TAX_TYPE[prod.family.code];
    if (!lensType || productsToResolveTax.has(prod.id)) continue;
    productsToResolveTax.set(prod.id, {
      id: prod.id,
      lensType,
      productName: prod.base.name,
      baseCode: prod.baseCode,
      gstProfile: prod.gstProfile,
    });
  }

  const loadGroups = () => resolveOrderSkuGroupSnapshotsFromPowers(powers, db);
  const loadTaxes = () =>
    resolveProductTaxesBatch({
      products: [...productsToResolveTax.values()],
      settings,
      fallback: defaultProfile,
      db,
    });

  const [groups, productTax] =
    db === prisma
      ? await Promise.all([loadGroups(), loadTaxes()])
      : [await loadGroups(), await loadTaxes()];

  const prepared = [];
  for (const line of lines) {
    const prior = saved?.get(billLineKey(line.kind, line.itemId));
    let power: BillPower | null = null;
    let extra: BillExtraItem | null = null;
    let skuGroup: OrderSkuGroupSnapshot | null = null;
    let lensType: LensType | null = null;
    let listPrice: number;
    let purchasePrice: number;
    let available: number;
    let itemName: string;
    let powerLabel: string | null = null;
    let sku: string | null;
    let unitLabel: string;
    let defaultDescription: string;
    let tax: { gstProfileId: string | null; gstProfileName: string | null; hsnCode: string; gstRatePercent: number };

    if (line.kind === "LENS") {
      power = powerById.get(line.itemId) ?? null;
      if (!power) throw new CatalogOrderStockError("Catalog power not found.", 404, "POWER_NOT_FOUND");
      const variant = power.lensProductVariant;
      lensType = FAMILY_LENS_TYPE[variant.product.family.code] ?? null;
      if (!lensType) throw new CatalogOrderStockError("Unsupported catalog family.", 400, "FAMILY_UNSUPPORTED");
      if (!prior) {
        if (!variant.isActive || !variant.product.isActive) {
          throw new CatalogOrderStockError("Catalog variant is inactive.", 409, "VARIANT_INACTIVE");
        }
        assertSellableCatalogPower(power);
      }
      skuGroup = prior ? prior.skuGroup : (groups.get(power.id) ?? null);
      listPrice = prior?.listPrice ?? skuGroup?.listPairPrice ?? Number(variant.sellingPrice);
      if (!(listPrice > 0)) throw new CatalogOrderStockError("Catalog power is not priced.", 400, "POWER_NOT_PRICED");
      purchasePrice = Number(variant.purchasePrice);
      available = Math.max(0, power.quantity - power.blockedQty - (powerReserved.get(power.id) ?? 0));
      itemName = lensItemName(power, skuGroup);
      powerLabel = lensPowerLabel(power);
      sku = variant.skuCode;
      unitLabel = "pcs";
      defaultDescription = powerLabel ?? "";
      if (prior) {
        tax = prior;
      } else {
        const resolved = productTax.get(variant.product.id);
        if (!resolved) {
          throw new BillingError("Failed to resolve GST profile for lens product.", 500, "TAX_RESOLUTION_FAILED");
        }
        tax = resolved;
      }
    } else {
      extra = extraById.get(line.itemId) ?? null;
      if (!extra) throw new BillingError("Extra item not found.", 404, "EXTRA_ITEM_NOT_FOUND");
      if (extra.archivedAt && !prior) {
        throw new BillingError(`${extra.name} is archived.`, 409, "EXTRA_ITEM_ARCHIVED");
      }
      listPrice = prior?.listPrice ?? Number(extra.sellingPrice);
      purchasePrice = Number(extra.purchasePrice);
      available = extraItemAvailable(extra.quantity, extraReserved.get(extra.id) ?? 0);
      itemName = extra.name;
      sku = extra.sku;
      unitLabel = extra.unit;
      defaultDescription = extra.description ?? "";
      tax = prior ?? {
        gstProfileId: extra.gstProfile.id,
        gstProfileName: extra.gstProfile.name,
        hsnCode: extra.gstProfile.hsnCode,
        gstRatePercent: Number(extra.gstProfile.gstRatePercent),
      };
    }

    if (prior) {
      available += prior.reserved;
      itemName = prior.itemName;
      powerLabel = prior.powerLabel;
      sku = prior.sku;
      unitLabel = prior.unitLabel;
      defaultDescription = prior.description;
    } else if (
      input.checkListPrice &&
      line.expectedListPrice != null &&
      roundMoney(line.expectedListPrice) !== roundMoney(listPrice)
    ) {
      throw new BillingError(`The price of ${itemName} changed. Review the bill and retry.`, 409, "PRICE_CHANGED");
    }

    let gstProfileId = tax.gstProfileId;
    let gstProfileName = tax.gstProfileName;
    let hsnCode = tax.hsnCode;
    let gstRatePercent = tax.gstRatePercent;
    if (line.gstProfileId && line.gstProfileId !== gstProfileId) {
      const profile = profiles.get(line.gstProfileId);
      if (!profile) throw new BillingError("GST profile not found.", 404, "GST_PROFILE_NOT_FOUND");
      gstProfileId = profile.id;
      gstProfileName = profile.name;
      hsnCode = profile.hsnCode;
      gstRatePercent = profile.gstRatePercent;
    }
    if (line.hsnCode) hsnCode = line.hsnCode;
    if (line.gstRatePercent != null) gstRatePercent = line.gstRatePercent;

    prepared.push({
      input: line,
      power,
      extra,
      skuGroup,
      lensType,
      listPrice,
      purchasePrice,
      available,
      itemName,
      powerLabel,
      sku,
      unitLabel,
      description: line.description ?? defaultDescription,
      gstProfileId,
      gstProfileName,
      hsnCode,
      gstRatePercent,
    });
  }

  const placeOfSupply = resolveBillPlaceOfSupply({
    companyState: settings.state,
    companyStateCode: settings.stateCode,
    customer,
    customerGstin: input.customerGstin ?? customer.gstNumber,
    selectedCode: input.placeOfSupplyCode,
  });
  const pricing = priceBill(
    prepared.map((p) => ({
      kind: p.input.kind,
      quantity: p.input.quantity,
      listPrice: p.listPrice,
      unitPrice: p.input.unitPrice,
      discountAmount: p.input.discountAmount,
      discountPercent: p.input.discountPercent,
      gstRatePercent: p.gstRatePercent,
      purchasePrice: p.purchasePrice,
    })),
    tier,
    placeOfSupply.isInterState
  );

  const built = prepared.map((p, i) => ({ ...p, price: pricing.lines[i]!, tax: pricing.totals.lines[i]! }));
  const quoteLines: BillQuoteLine[] = built.map((b) => ({
    kind: b.input.kind,
    itemId: b.input.itemId,
    itemName: b.itemName,
    description: b.description,
    powerLabel: b.powerLabel,
    sku: b.sku,
    unitLabel: b.unitLabel,
    priceUnitLabel: b.input.kind === "LENS" ? "pair" : b.unitLabel,
    quantity: b.price.quantity,
    listPrice: b.price.listPrice,
    defaultPrice: b.price.defaultPrice,
    unitPrice: b.price.unitPrice,
    purchasePrice: b.purchasePrice,
    discountAmount: b.price.discountAmount,
    discountPercent: b.price.discountPercent,
    gstProfileId: b.gstProfileId,
    gstProfileName: b.gstProfileName,
    hsnCode: b.hsnCode,
    gstRatePercent: b.gstRatePercent,
    available: b.available,
    shortage: Math.max(0, b.price.quantity - b.available),
    belowCost: b.price.belowCost,
    adjusted: b.price.adjusted,
    tax: b.tax,
  }));
  const quote: BillQuote = {
    lines: quoteLines,
    totals: pricing.totals,
    tier,
    placeOfSupply,
    belowCost: pricing.belowCost,
    adjusted: pricing.adjusted,
  };
  return { lines: built, pricing, quote };
}

export type BuiltBill = Awaited<ReturnType<typeof buildBill>>;
export type BuiltBillLine = BuiltBill["lines"][number];
