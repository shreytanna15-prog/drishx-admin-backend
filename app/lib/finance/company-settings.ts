import type { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";

export async function getCompanyFinanceSettings() {
  const existing = await prisma.companyFinanceSettings.findUnique({
    where: { id: "default" },
  });
  if (existing) return existing;
  return prisma.companyFinanceSettings.create({
    data: { id: "default" },
  });
}

export type TaxRateResolved = {
  hsnCode: string;
  gstRatePercent: number;
  fromDefault: boolean;
};

const warnedTaxKeys = new Set<string>();

/**
 * Product-driven tax: exact line name first, then the catalog hierarchy
 * (base name / base code), then the company default with an explicit signal.
 */
async function findProductLineMapping(lensType: string, productName: string) {
  const exact = await prisma.catalogProductLine.findFirst({
    where: { lensType, name: { equals: productName, mode: "insensitive" }, isActive: true },
  });
  if (exact) return exact;

  const products = await prisma.lensProduct.findMany({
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
      const line = await prisma.catalogProductLine.findFirst({
        where: { lensType, isActive: true, name: { equals: candidate.trim(), mode: "insensitive" } },
      });
      if (line) return line;
    }
  }
  return null;
}

export async function resolveProductTax(input: {
  lensType?: string | null;
  productName?: string | null;
}): Promise<TaxRateResolved> {
  const settings = await getCompanyFinanceSettings();
  const defaultHsn = settings.defaultHsnCode || "9001";
  const defaultRate = Number(settings.defaultGstRatePercent) || 5;
  const productName = input.productName?.trim();

  if (input.lensType && productName) {
    const line = await findProductLineMapping(input.lensType, productName);
    if (line?.hsnCode || line?.gstRatePercent != null) {
      return {
        hsnCode: line.hsnCode || defaultHsn,
        gstRatePercent:
          line.gstRatePercent != null
            ? Number(line.gstRatePercent)
            : defaultRate,
        fromDefault: !(line.hsnCode && line.gstRatePercent != null),
      };
    }
    // Never silently pick a rate with no signal (I-22).
    const key = `${input.lensType}:${productName.toLowerCase()}`;
    if (!warnedTaxKeys.has(key)) {
      warnedTaxKeys.add(key);
      console.warn(
        `[tax] No HSN/GST mapping for ${key}; using company default ${defaultHsn}/${defaultRate}%.`
      );
    }
  }

  return {
    hsnCode: defaultHsn,
    gstRatePercent: defaultRate,
    fromDefault: true,
  };
}

export function decimal(n: number): Prisma.Decimal {
  // Prisma accepts number/string; callers use Decimal fields via create data
  return n as unknown as Prisma.Decimal;
}
