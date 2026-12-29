import type { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { chooseProductTax, type GstProfileRef, type ResolvedTax } from "./gst-profile-rules";

export async function getCompanyFinanceSettings() {
  const existing = await prisma.companyFinanceSettings.findUnique({
    where: { id: "default" },
  });
  if (existing) return existing;
  return prisma.companyFinanceSettings.create({
    data: { id: "default" },
  });
}

export type TaxRateResolved = ResolvedTax;

export function toGstProfileRef(profile: {
  id: string;
  name: string;
  hsnCode: string;
  gstRatePercent: unknown;
}): GstProfileRef {
  return {
    id: profile.id,
    name: profile.name,
    hsnCode: profile.hsnCode,
    gstRatePercent: Number(profile.gstRatePercent),
  };
}

export async function getDefaultGstProfile(
  db: Prisma.TransactionClient | typeof prisma = prisma
): Promise<GstProfileRef | null> {
  const profile = await db.gstProfile.findFirst({ where: { isDefault: true } });
  return profile ? toGstProfileRef(profile) : null;
}

const warnedTaxKeys = new Set<string>();

/**
 * Product-driven tax: exact line name first, then the catalog hierarchy
 * (base name / base code), then the company default with an explicit signal.
 */
async function findProductLineMapping(
  lensType: string,
  productName: string,
  db: Prisma.TransactionClient | typeof prisma = prisma
) {
  const exact = await db.catalogProductLine.findFirst({
    where: { lensType, name: { equals: productName, mode: "insensitive" }, isActive: true },
  });
  if (exact) return exact;

  const products = await db.lensProduct.findMany({
    where: {
      isActive: true,
      base: { name: { equals: productName, mode: "insensitive" } },
    },
    select: { baseCode: true, base: { select: { name: true } } },
    take: 20,
  });
  for (const product of products) {
    for (const candidate of [product.baseCode, product.base.name]) {
      if (!candidate?.trim()) continue;
      const line = await db.catalogProductLine.findFirst({
        where: { lensType, isActive: true, name: { equals: candidate.trim(), mode: "insensitive" } },
      });
      if (line) return line;
    }
  }
  return null;
}

export async function resolveProductTax(input: {
  lensProductId?: string | null;
  lensType?: string | null;
  productName?: string | null;
  db?: Prisma.TransactionClient;
}): Promise<TaxRateResolved> {
  const db = input.db ?? prisma;
  const [settings, fallback, product] = await Promise.all([
    input.db
      ? input.db.companyFinanceSettings.findUniqueOrThrow({ where: { id: "default" } })
      : getCompanyFinanceSettings(),
    getDefaultGstProfile(db),
    input.lensProductId
      ? db.lensProduct.findUnique({
          where: { id: input.lensProductId },
          select: { gstProfile: true },
        })
      : null,
  ]);
  const settingsRate = Number(settings.defaultGstRatePercent);
  const defaults = {
    hsnCode: settings.defaultHsnCode || "9001",
    gstRatePercent: Number.isFinite(settingsRate) ? settingsRate : 5,
  };
  if (product?.gstProfile) {
    return chooseProductTax({
      override: toGstProfileRef(product.gstProfile),
      fallback,
      settings: defaults,
    });
  }

  const productName = input.productName?.trim();
  const line =
    input.lensType && productName
      ? await findProductLineMapping(input.lensType, productName, db)
      : null;
  const resolved = chooseProductTax({
    legacy: line
      ? {
          hsnCode: line.hsnCode || null,
          gstRatePercent: line.gstRatePercent != null ? Number(line.gstRatePercent) : null,
        }
      : null,
    fallback,
    settings: defaults,
  });

  if (resolved.fromDefault && input.lensType && productName) {
    // Never silently pick a rate with no signal (I-22).
    const key = `${input.lensType}:${productName.toLowerCase()}`;
    if (!warnedTaxKeys.has(key)) {
      warnedTaxKeys.add(key);
      console.warn(
        `[tax] No HSN/GST mapping for ${key}; using company default ${resolved.hsnCode}/${resolved.gstRatePercent}%.`
      );
    }
  }
  return resolved;
}

export type BatchTaxProduct = {
  id: string;
  lensType: string;
  productName: string;
  baseCode?: string | null;
  gstProfile?: {
    id: string;
    name: string;
    hsnCode: string;
    gstRatePercent: unknown;
  } | null;
};

/**
 * Batch product tax resolution across many bill products: uses zero extra queries
 * when product.gstProfile and fallback are provided, and at most one catalogProductLine
 * lookup if any product lacks an explicit GST profile override.
 */
export async function resolveProductTaxesBatch(input: {
  products: BatchTaxProduct[];
  settings: { defaultHsnCode: string; defaultGstRatePercent: unknown };
  fallback?: GstProfileRef | null;
  db?: Prisma.TransactionClient | typeof prisma;
}): Promise<Map<string, TaxRateResolved>> {
  const out = new Map<string, TaxRateResolved>();
  if (input.products.length === 0) return out;

  const db = input.db ?? prisma;
  const settingsRate = Number(input.settings.defaultGstRatePercent);
  const defaults = {
    hsnCode: input.settings.defaultHsnCode || "9001",
    gstRatePercent: Number.isFinite(settingsRate) ? settingsRate : 5,
  };

  const fallback =
    input.fallback !== undefined ? input.fallback : await getDefaultGstProfile(db);

  const unresolved = input.products.filter((p) => !p.gstProfile);
  const linesByTypeAndName = new Map<string, { hsnCode: string | null; gstRatePercent: unknown }>();
  if (unresolved.length > 0) {
    const lensTypes = [...new Set(unresolved.map((p) => p.lensType).filter(Boolean))];
    if (lensTypes.length > 0) {
      const lines = await db.catalogProductLine.findMany({
        where: { isActive: true, lensType: { in: lensTypes } },
        select: { lensType: true, name: true, hsnCode: true, gstRatePercent: true },
      });
      for (const line of lines) {
        linesByTypeAndName.set(
          `${line.lensType}:${line.name.trim().toLowerCase()}`,
          line
        );
      }
    }
  }

  for (const product of input.products) {
    if (out.has(product.id)) continue;
    if (product.gstProfile) {
      out.set(
        product.id,
        chooseProductTax({
          override: toGstProfileRef(product.gstProfile),
          fallback,
          settings: defaults,
        })
      );
      continue;
    }

    const candidates = [product.productName, product.baseCode].filter(
      (c): c is string => Boolean(c && c.trim())
    );
    let legacy: { hsnCode: string | null; gstRatePercent: number | null } | null = null;
    for (const candidate of candidates) {
      const match = linesByTypeAndName.get(
        `${product.lensType}:${candidate.trim().toLowerCase()}`
      );
      if (match) {
        legacy = {
          hsnCode: match.hsnCode || null,
          gstRatePercent: match.gstRatePercent != null ? Number(match.gstRatePercent) : null,
        };
        break;
      }
    }
    const resolved = chooseProductTax({ legacy, fallback, settings: defaults });
    const trimmedName = product.productName.trim();
    if (resolved.fromDefault && product.lensType && trimmedName) {
      const key = `${product.lensType}:${trimmedName.toLowerCase()}`;
      if (!warnedTaxKeys.has(key)) {
        warnedTaxKeys.add(key);
        console.warn(
          `[tax] No HSN/GST mapping for ${key}; using company default ${resolved.hsnCode}/${resolved.gstRatePercent}%.`
        );
      }
    }
    out.set(product.id, resolved);
  }

  return out;
}

export function decimal(n: number): Prisma.Decimal {
  // Prisma accepts number/string; callers use Decimal fields via create data
  return n as unknown as Prisma.Decimal;
}
