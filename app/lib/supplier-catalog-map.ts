/**
 * Additive supplier → catalog mapping (titles + phrases).
 * Catalog remains SoT — never rename/create products from Excel here.
 */

import {
  Prisma,
  SupplierPhraseTargetType,
  SupplierProductAliasStatus,
  type SupplierPhraseMap,
  type SupplierPhraseMapTarget,
  type SupplierProductAlias,
} from "@prisma/client";
import { prisma, withDbRetry } from "./prisma";
import {
  AuditAction,
  AuditModule,
  recordAuditEvent,
  type AuditActor,
  type AuditRequestContext,
} from "./audit";
import {
  CatalogStockAdjustmentError,
  resolveCatalogStockPower,
} from "./catalog/catalog-stock-adjustment";
import { PLANO_NOT_ALLOWED } from "./catalog/sv-plano-rule";
import { normalizeStockPower } from "./catalog/lens-product-stock-core";

/** Supabase pooler often hits Prisma’s default 5s interactive-txn wait (P2028). */
const CATALOG_MAP_TX = { maxWait: 10_000, timeout: 60_000 } as const;

export class SupplierCatalogMapError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "SUPPLIER_MAP_ERROR") {
    super(message);
    this.name = "SupplierCatalogMapError";
    this.status = status;
    this.code = code;
  }
}

const GLOBAL_SCOPE = "";

/** Normalize supplier free text for exact alias / phrase lookup. */
export function normalizeExternalKey(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

const aliasInclude = {
  supplier: { select: { id: true, name: true } },
  lensProductVariant: {
    select: {
      id: true,
      skuCode: true,
      name: true,
      productId: true,
      product: {
        select: {
          id: true,
          family: { select: { name: true } },
          base: { select: { name: true } },
        },
      },
    },
  },
  lensProduct: {
    select: {
      id: true,
      baseCode: true,
      family: { select: { name: true } },
      base: { select: { name: true } },
    },
  },
} satisfies Prisma.SupplierProductAliasInclude;

type AliasRow = Prisma.SupplierProductAliasGetPayload<{ include: typeof aliasInclude }>;

export function serializeProductAlias(row: AliasRow) {
  return {
    id: row.id,
    supplierId: row.supplierId,
    supplier: row.supplier
      ? { id: row.supplier.id, name: row.supplier.name }
      : { id: row.supplierId, name: "—" },
    externalName: row.externalName,
    externalKey: row.externalKey,
    status: row.status,
    notes: row.notes,
    lensProductId: row.lensProductId,
    lensProductVariantId: row.lensProductVariantId,
    variant: row.lensProductVariant
      ? {
          id: row.lensProductVariant.id,
          skuCode: row.lensProductVariant.skuCode,
          name: row.lensProductVariant.name,
          productId: row.lensProductVariant.productId,
          productLabel: [
            row.lensProductVariant.product.family.name,
            row.lensProductVariant.product.base.name,
          ]
            .filter(Boolean)
            .join(" · "),
        }
      : null,
    product: row.lensProduct
      ? {
          id: row.lensProduct.id,
          baseCode: row.lensProduct.baseCode,
          label: [row.lensProduct.family.name, row.lensProduct.base.name]
            .filter(Boolean)
            .join(" · "),
        }
      : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type SerializedProductAlias = ReturnType<typeof serializeProductAlias>;

async function assertSupplier(supplierId: string) {
  const s = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true, name: true },
  });
  if (!s) {
    throw new SupplierCatalogMapError("Supplier not found.", 404, "SUPPLIER_NOT_FOUND");
  }
  return s;
}

export async function listProductAliases(opts: {
  /** Omit or null to list across all suppliers (central Catalog maps page). */
  supplierId?: string | null;
  status?: SupplierProductAliasStatus | null;
  q?: string | null;
  page?: number;
  pageSize?: number;
}) {
  if (opts.supplierId) {
    await assertSupplier(opts.supplierId);
  }
  const pageSize = Math.min(Math.max(opts.pageSize ?? 50, 1), 200);
  const page = Math.max(opts.page ?? 1, 1);
  const q = opts.q?.trim() || null;
  const where: Prisma.SupplierProductAliasWhereInput = {
    ...(opts.supplierId ? { supplierId: opts.supplierId } : {}),
    ...(opts.status ? { status: opts.status } : {}),
    ...(q
      ? {
          OR: [
            { externalName: { contains: q, mode: "insensitive" } },
            { externalKey: { contains: normalizeExternalKey(q), mode: "insensitive" } },
            { supplier: { name: { contains: q, mode: "insensitive" } } },
            {
              lensProductVariant: {
                OR: [
                  { skuCode: { contains: q, mode: "insensitive" } },
                  { name: { contains: q, mode: "insensitive" } },
                ],
              },
            },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.supplierProductAlias.count({ where }),
    prisma.supplierProductAlias.findMany({
      where,
      include: aliasInclude,
      orderBy: [{ status: "asc" }, { externalName: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: rows.map(serializeProductAlias),
    page,
    pageSize,
    total,
    hasMore: page * pageSize < total,
  };
}

export async function upsertAliasesFromTitles(input: {
  supplierId: string;
  titles: string[];
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const supplier = await assertSupplier(input.supplierId);
  const cleaned = input.titles
    .map((t) => String(t ?? "").trim())
    .filter(Boolean);
  if (!cleaned.length) {
    throw new SupplierCatalogMapError("Provide at least one product title.", 400, "VALIDATION");
  }
  if (cleaned.length > 2000) {
    throw new SupplierCatalogMapError("Too many titles in one import (max 2000).", 400, "VALIDATION");
  }

  const byKey = new Map<string, string>();
  for (const name of cleaned) {
    const key = normalizeExternalKey(name);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, name);
  }

  let created = 0;
  let skipped = 0;
  const actorId = input.actor?.actorUserId ?? null;

  await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      for (const [externalKey, externalName] of byKey) {
        const existing = await tx.supplierProductAlias.findUnique({
          where: {
            supplierId_externalKey: {
              supplierId: input.supplierId,
              externalKey,
            },
          },
          select: { id: true },
        });
        if (existing) {
          skipped += 1;
          continue;
        }
        await tx.supplierProductAlias.create({
          data: {
            supplierId: input.supplierId,
            externalName,
            externalKey,
            status: SupplierProductAliasStatus.UNMAPPED,
            createdById: actorId,
            updatedById: actorId,
          },
        });
        created += 1;
      }

      if (created > 0 && input.actor) {
        await recordAuditEvent(tx, {
          action: AuditAction.SUPPLIER_PRODUCT_ALIAS_UPDATED,
          module: AuditModule.INVENTORY,
          entityType: "Supplier",
          entityId: input.supplierId,
          actor: input.actor,
          request: input.request ?? null,
          context: {
            op: "bulk_import_titles",
            created,
            skipped,
            supplierName: supplier.name,
          },
          activityMessage: `Supplier product aliases imported — ${supplier.name} (+${created})`,
        });
      }
    }, CATALOG_MAP_TX)
  );

  return { created, skipped, totalSubmitted: byKey.size };
}

export async function mapProductAlias(input: {
  supplierId: string;
  aliasId: string;
  lensProductVariantId: string;
  lensProductId?: string | null;
  notes?: string | null;
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  await assertSupplier(input.supplierId);
  const variant = await prisma.lensProductVariant.findUnique({
    where: { id: input.lensProductVariantId },
    select: { id: true, productId: true, skuCode: true, name: true },
  });
  if (!variant) {
    throw new SupplierCatalogMapError("Variant not found.", 404, "VARIANT_NOT_FOUND");
  }
  const parentId = input.lensProductId?.trim() || variant.productId;
  if (parentId !== variant.productId) {
    throw new SupplierCatalogMapError(
      "Parent product must match the selected variant.",
      400,
      "VALIDATION"
    );
  }

  const actorId = input.actor?.actorUserId ?? null;
  const updated = await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      const existing = await tx.supplierProductAlias.findFirst({
        where: { id: input.aliasId, supplierId: input.supplierId },
      });
      if (!existing) {
        throw new SupplierCatalogMapError("Alias not found.", 404, "ALIAS_NOT_FOUND");
      }
      const row = await tx.supplierProductAlias.update({
        where: { id: existing.id },
        data: {
          lensProductVariantId: variant.id,
          lensProductId: parentId,
          status: SupplierProductAliasStatus.MAPPED,
          notes: input.notes?.trim() || existing.notes,
          updatedById: actorId,
        },
        include: aliasInclude,
      });
      if (input.actor) {
        await recordAuditEvent(tx, {
          action: AuditAction.SUPPLIER_PRODUCT_ALIAS_UPDATED,
          module: AuditModule.INVENTORY,
          entityType: "SupplierProductAlias",
          entityId: row.id,
          actor: input.actor,
          request: input.request ?? null,
          context: {
            op: "map",
            supplierId: input.supplierId,
            externalName: row.externalName,
            skuCode: variant.skuCode,
          },
          activityMessage: `Mapped supplier title → ${variant.skuCode}`,
        });
      }
      return row;
    }, CATALOG_MAP_TX)
  );

  return serializeProductAlias(updated);
}

export async function ignoreProductAlias(input: {
  supplierId: string;
  aliasId: string;
  notes?: string | null;
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  await assertSupplier(input.supplierId);
  const actorId = input.actor?.actorUserId ?? null;
  const updated = await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      const existing = await tx.supplierProductAlias.findFirst({
        where: { id: input.aliasId, supplierId: input.supplierId },
      });
      if (!existing) {
        throw new SupplierCatalogMapError("Alias not found.", 404, "ALIAS_NOT_FOUND");
      }
      const row = await tx.supplierProductAlias.update({
        where: { id: existing.id },
        data: {
          status: SupplierProductAliasStatus.IGNORED,
          lensProductVariantId: null,
          notes: input.notes?.trim() || existing.notes,
          updatedById: actorId,
        },
        include: aliasInclude,
      });
      if (input.actor) {
        await recordAuditEvent(tx, {
          action: AuditAction.SUPPLIER_PRODUCT_ALIAS_UPDATED,
          module: AuditModule.INVENTORY,
          entityType: "SupplierProductAlias",
          entityId: row.id,
          actor: input.actor,
          request: input.request ?? null,
          context: { op: "ignore", supplierId: input.supplierId, externalName: row.externalName },
          activityMessage: `Ignored supplier title — ${row.externalName}`,
        });
      }
      return row;
    }, CATALOG_MAP_TX)
  );
  return serializeProductAlias(updated);
}

export async function unmapProductAlias(input: {
  supplierId: string;
  aliasId: string;
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  await assertSupplier(input.supplierId);
  const actorId = input.actor?.actorUserId ?? null;
  const updated = await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      const existing = await tx.supplierProductAlias.findFirst({
        where: { id: input.aliasId, supplierId: input.supplierId },
      });
      if (!existing) {
        throw new SupplierCatalogMapError("Alias not found.", 404, "ALIAS_NOT_FOUND");
      }
      const row = await tx.supplierProductAlias.update({
        where: { id: existing.id },
        data: {
          status: SupplierProductAliasStatus.UNMAPPED,
          lensProductVariantId: null,
          lensProductId: null,
          updatedById: actorId,
        },
        include: aliasInclude,
      });
      if (input.actor) {
        await recordAuditEvent(tx, {
          action: AuditAction.SUPPLIER_PRODUCT_ALIAS_UPDATED,
          module: AuditModule.INVENTORY,
          entityType: "SupplierProductAlias",
          entityId: row.id,
          actor: input.actor,
          request: input.request ?? null,
          context: { op: "unmap", supplierId: input.supplierId, externalName: row.externalName },
          activityMessage: `Unmapped supplier title — ${row.externalName}`,
        });
      }
      return row;
    }, CATALOG_MAP_TX)
  );
  return serializeProductAlias(updated);
}

export async function resolveAlias(
  supplierId: string,
  externalName: string
): Promise<SupplierProductAlias | null> {
  const key = normalizeExternalKey(externalName);
  if (!key) return null;
  return prisma.supplierProductAlias.findUnique({
    where: {
      supplierId_externalKey: { supplierId, externalKey: key },
    },
  });
}

/**
 * Apply the same Excel title → variant map to one or more suppliers
 * (creates one alias row per supplier; receive still resolves per PO supplier).
 */
export async function applyMapAcrossSuppliers(input: {
  supplierIds: string[];
  externalName: string;
  lensProductVariantId: string;
  lensProductId?: string | null;
  notes?: string | null;
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const ids = [...new Set(input.supplierIds.map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) {
    throw new SupplierCatalogMapError("Select at least one supplier.", 400, "VALIDATION");
  }
  const aliases = [];
  for (const supplierId of ids) {
    aliases.push(
      await ensureAndMapAliasByTitle({
        supplierId,
        externalName: input.externalName,
        lensProductVariantId: input.lensProductVariantId,
        lensProductId: input.lensProductId,
        notes: input.notes,
        actor: input.actor,
        request: input.request,
      })
    );
  }
  return { mapped: aliases.length, aliases };
}

/** Import the same title list onto multiple suppliers as UNMAPPED aliases. */
export async function importTitlesAcrossSuppliers(input: {
  supplierIds: string[];
  titles: string[];
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const ids = [...new Set(input.supplierIds.map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) {
    throw new SupplierCatalogMapError("Select at least one supplier.", 400, "VALIDATION");
  }
  let created = 0;
  let skipped = 0;
  for (const supplierId of ids) {
    const res = await upsertAliasesFromTitles({
      supplierId,
      titles: input.titles,
      actor: input.actor,
      request: input.request,
    });
    created += res.created;
    skipped += res.skipped;
  }
  return {
    created,
    skipped,
    suppliers: ids.length,
    totalSubmitted: input.titles.length,
  };
}

/** Find-or-create UNMAPPED alias for a raw Excel title, then map to a variant. */
export async function ensureAndMapAliasByTitle(input: {
  supplierId: string;
  externalName: string;
  lensProductVariantId: string;
  lensProductId?: string | null;
  notes?: string | null;
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const name = input.externalName.trim();
  if (!name) {
    throw new SupplierCatalogMapError("externalName is required.", 400, "VALIDATION");
  }
  const key = normalizeExternalKey(name);
  if (!key) {
    throw new SupplierCatalogMapError("externalName is invalid.", 400, "VALIDATION");
  }
  const actorId = input.actor?.actorUserId ?? null;
  const alias = await prisma.supplierProductAlias.upsert({
    where: {
      supplierId_externalKey: {
        supplierId: input.supplierId,
        externalKey: key,
      },
    },
    create: {
      supplierId: input.supplierId,
      externalName: name,
      externalKey: key,
      status: SupplierProductAliasStatus.UNMAPPED,
      createdById: actorId,
      updatedById: actorId,
    },
    update: { updatedById: actorId },
    select: { id: true },
  });
  return mapProductAlias({
    supplierId: input.supplierId,
    aliasId: alias.id,
    lensProductVariantId: input.lensProductVariantId,
    lensProductId: input.lensProductId,
    notes: input.notes,
    actor: input.actor,
    request: input.request,
  });
}

/** Find-or-create alias for a title, then mark IGNORED (excluded from stock post). */
export async function ensureAndIgnoreAliasByTitle(input: {
  supplierId: string;
  externalName: string;
  notes?: string | null;
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const name = input.externalName.trim();
  if (!name) {
    throw new SupplierCatalogMapError("externalName is required.", 400, "VALIDATION");
  }
  const key = normalizeExternalKey(name);
  if (!key) {
    throw new SupplierCatalogMapError("externalName is invalid.", 400, "VALIDATION");
  }
  const actorId = input.actor?.actorUserId ?? null;
  const alias = await prisma.supplierProductAlias.upsert({
    where: {
      supplierId_externalKey: {
        supplierId: input.supplierId,
        externalKey: key,
      },
    },
    create: {
      supplierId: input.supplierId,
      externalName: name,
      externalKey: key,
      status: SupplierProductAliasStatus.UNMAPPED,
      createdById: actorId,
      updatedById: actorId,
    },
    update: { updatedById: actorId },
    select: { id: true },
  });
  return ignoreProductAlias({
    supplierId: input.supplierId,
    aliasId: alias.id,
    notes: input.notes,
    actor: input.actor,
    request: input.request,
  });
}

export type ResolveReceiveRowInput = {
  supplierId: string;
  productLabel?: string | null;
  lensProductPowerId?: string | null;
  skuCode?: string | null;
  sph?: number | null;
  cyl?: number | null;
  /** When true, create missing LensProductPower leaf (receive path). */
  ensurePower?: boolean;
};

export type AttributeResolveCandidate = {
  lensProductVariantId: string;
  productId: string;
  productLabel: string;
  variantName: string;
  skuCode: string;
  score: number;
  matchedPhrases: string[];
};

export type ResolveTitleByAttributesResult = {
  candidates: AttributeResolveCandidate[];
  unknownTokens: string[];
  matchedPhrases: Array<{
    phrase: string;
    targetType: SupplierPhraseTargetType;
    targetId: string;
    tagCode?: string | null;
  }>;
  hits: Array<{ phrase: string; scope: string; targetCount: number }>;
  mappedAliasVariantId: string | null;
};

export type ResolveReceiveRowResult =
  | {
      resolved: true;
      lensProductPowerId: string;
      lensProductVariantId: string;
      sph: number;
      cyl: number;
      source: "power_id" | "sku" | "alias";
      externalName: string | null;
    }
  | {
      resolved: false;
      unresolved: true;
      externalName: string | null;
      reason: string;
      ignored?: boolean;
      candidates?: AttributeResolveCandidate[];
      unknownTokens?: string[];
      matchedPhrases?: ResolveTitleByAttributesResult["matchedPhrases"];
    };

export async function resolveReceiveRow(
  input: ResolveReceiveRowInput
): Promise<ResolveReceiveRowResult> {
  try {
    return await resolveReceiveRowInner(input);
  } catch (error) {
    if (error instanceof CatalogStockAdjustmentError && error.code === PLANO_NOT_ALLOWED) {
      return {
        resolved: false,
        unresolved: true,
        externalName: input.productLabel?.trim() || null,
        reason: error.message,
      };
    }
    throw error;
  }
}

async function resolveReceiveRowInner(
  input: ResolveReceiveRowInput
): Promise<ResolveReceiveRowResult> {
  const ensure = input.ensurePower !== false;
  const externalName = input.productLabel?.trim() || null;

  if (input.lensProductPowerId?.trim()) {
    const power = await prisma.lensProductPower.findUnique({
      where: { id: input.lensProductPowerId.trim() },
      select: {
        id: true,
        lensProductVariantId: true,
        sph: true,
        cyl: true,
      },
    });
    if (!power) {
      return {
        resolved: false,
        unresolved: true,
        externalName,
        reason: "lensProductPowerId not found.",
      };
    }
    return {
      resolved: true,
      lensProductPowerId: power.id,
      lensProductVariantId: power.lensProductVariantId,
      sph: normalizeStockPower(Number(power.sph)),
      cyl: normalizeStockPower(Number(power.cyl)),
      source: "power_id",
      externalName,
    };
  }

  if (input.skuCode?.trim() && input.sph != null && input.cyl != null) {
    const variant = await prisma.lensProductVariant.findUnique({
      where: { skuCode: input.skuCode.trim() },
      select: { id: true },
    });
    if (!variant) {
      return {
        resolved: false,
        unresolved: true,
        externalName,
        reason: `SKU "${input.skuCode.trim()}" not found.`,
      };
    }
    const leaf = ensure
      ? await resolveCatalogStockPower({
          variantId: variant.id,
          sph: input.sph,
          cyl: input.cyl,
        })
      : await findPowerOnly(variant.id, input.sph, input.cyl);
    if (!leaf) {
      return {
        resolved: false,
        unresolved: true,
        externalName,
        reason: "Power leaf not found for SKU + sph/cyl.",
      };
    }
    return {
      resolved: true,
      lensProductPowerId: leaf.id,
      lensProductVariantId: variant.id,
      sph: normalizeStockPower(Number(input.sph)),
      cyl: normalizeStockPower(Number(input.cyl)),
      source: "sku",
      externalName,
    };
  }

  if (externalName && input.sph != null && input.cyl != null) {
    const alias = await resolveAlias(input.supplierId, externalName);
    if (alias?.status === SupplierProductAliasStatus.IGNORED) {
      return {
        resolved: false,
        unresolved: true,
        externalName,
        reason: "Title is marked IGNORED.",
        ignored: true,
      };
    }
    if (
      alias?.status === SupplierProductAliasStatus.MAPPED &&
      alias.lensProductVariantId
    ) {
      const leaf = ensure
        ? await resolveCatalogStockPower({
            variantId: alias.lensProductVariantId,
            sph: input.sph,
            cyl: input.cyl,
          })
        : await findPowerOnly(alias.lensProductVariantId, input.sph, input.cyl);
      if (!leaf) {
        return {
          resolved: false,
          unresolved: true,
          externalName,
          reason: "Power leaf not found for mapped variant + sph/cyl.",
        };
      }
      return {
        resolved: true,
        lensProductPowerId: leaf.id,
        lensProductVariantId: alias.lensProductVariantId,
        sph: normalizeStockPower(Number(input.sph)),
        cyl: normalizeStockPower(Number(input.cyl)),
        source: "alias",
        externalName,
      };
    }

    // Unmapped / missing alias: attribute candidates for admin confirm (never auto-post).
    const attr = await resolveTitleByAttributes({
      supplierId: input.supplierId,
      title: externalName,
      limit: 5,
    });
    return {
      resolved: false,
      unresolved: true,
      externalName,
      reason: alias
        ? "Title is not mapped to a catalog variant. Confirm a candidate in Catalog maps."
        : "No supplier product alias for this title. Confirm a candidate in Catalog maps.",
      candidates: attr.candidates,
      unknownTokens: attr.unknownTokens,
      matchedPhrases: attr.matchedPhrases,
    };
  }

  return {
    resolved: false,
    unresolved: true,
    externalName,
    reason:
      "Provide lensProductPowerId, skuCode+sph+cyl, or mapped product title + sph+cyl.",
  };
}

async function findPowerOnly(variantId: string, sph: number, cyl: number) {
  const s = normalizeStockPower(sph);
  const c = normalizeStockPower(cyl);
  return prisma.lensProductPower.findUnique({
    where: {
      lensProductVariantId_sph_cyl: {
        lensProductVariantId: variantId,
        sph: new Prisma.Decimal(s.toFixed(2)),
        cyl: new Prisma.Decimal(c.toFixed(2)),
      },
    },
    select: { id: true },
  });
}

export async function resolvePreview(input: {
  supplierId: string;
  titles: string[];
}) {
  await assertSupplier(input.supplierId);
  const unique = [...new Set(input.titles.map((t) => t.trim()).filter(Boolean))];
  let mapped = 0;
  let unmapped = 0;
  let ignored = 0;
  let missing = 0;
  const samples: Array<{
    title: string;
    status: string;
    skuCode: string | null;
  }> = [];

  for (const title of unique.slice(0, 500)) {
    const alias = await resolveAlias(input.supplierId, title);
    if (!alias) {
      missing += 1;
      if (samples.length < 20) {
        samples.push({ title, status: "MISSING", skuCode: null });
      }
      continue;
    }
    if (alias.status === SupplierProductAliasStatus.MAPPED) mapped += 1;
    else if (alias.status === SupplierProductAliasStatus.IGNORED) ignored += 1;
    else unmapped += 1;
    if (samples.length < 20) {
      let skuCode: string | null = null;
      if (alias.lensProductVariantId) {
        const v = await prisma.lensProductVariant.findUnique({
          where: { id: alias.lensProductVariantId },
          select: { skuCode: true },
        });
        skuCode = v?.skuCode ?? null;
      }
      samples.push({ title, status: alias.status, skuCode });
    }
  }

  return {
    total: unique.length,
    mapped,
    unmapped,
    ignored,
    missing,
    samples,
  };
}

export async function searchVariantsForMap(opts: {
  q?: string | null;
  page?: number;
  pageSize?: number;
}) {
  const pageSize = Math.min(Math.max(opts.pageSize ?? 20, 1), 50);
  const page = Math.max(opts.page ?? 1, 1);
  const q = opts.q?.trim() || "";
  const where: Prisma.LensProductVariantWhereInput = {
    isActive: true,
    ...(q
      ? {
          OR: [
            { skuCode: { contains: q, mode: "insensitive" } },
            { name: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.lensProductVariant.count({ where }),
    prisma.lensProductVariant.findMany({
      where,
      select: {
        id: true,
        skuCode: true,
        name: true,
        productId: true,
        product: {
          select: {
            family: { select: { name: true } },
            base: { select: { name: true } },
          },
        },
      },
      orderBy: { skuCode: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    items: rows.map((r) => ({
      id: r.id,
      skuCode: r.skuCode,
      name: r.name,
      productId: r.productId,
      productLabel: [r.product.family.name, r.product.base.name].join(" · "),
    })),
    page,
    pageSize,
    total,
    hasMore: page * pageSize < total,
  };
}

// ---------------------------------------------------------------------------
// Phase 2 — phrase maps (suggest only)
// ---------------------------------------------------------------------------

const phraseInclude = {
  targets: true,
} satisfies Prisma.SupplierPhraseMapInclude;

type PhraseRow = Prisma.SupplierPhraseMapGetPayload<{ include: typeof phraseInclude }>;

type PhraseTargetDisplay = { label: string; kind: string };

function formatMasterName(r: { name: string; code: string }) {
  return r.code ? `${r.name} (${r.code})` : r.name;
}

/** Batch-resolve catalog master names + kind for phrase-map target rows (UI). */
async function loadPhraseTargetLabels(
  targets: Array<{
    targetType: SupplierPhraseTargetType;
    targetId: string | null;
    tagCode: string | null;
  }>
): Promise<Map<string, PhraseTargetDisplay>> {
  const labels = new Map<string, PhraseTargetDisplay>();
  const familyIds = new Set<string>();
  const axisIds = new Set<string>();
  const powerRangeIds = new Set<string>();
  const attrIds = new Set<string>();

  for (const t of targets) {
    if (t.targetType === SupplierPhraseTargetType.TAG && t.tagCode) {
      labels.set(`TAG:${t.tagCode}`, { kind: "Tag", label: t.tagCode });
      continue;
    }
    if (!t.targetId) continue;
    if (t.targetType === SupplierPhraseTargetType.FAMILY) familyIds.add(t.targetId);
    else if (t.targetType === SupplierPhraseTargetType.AXIS) axisIds.add(t.targetId);
    else if (t.targetType === SupplierPhraseTargetType.POWER_RANGE) {
      powerRangeIds.add(t.targetId);
    } else if (t.targetType === SupplierPhraseTargetType.ATTRIBUTE_VALUE) {
      attrIds.add(t.targetId);
    }
  }

  const attrIdList = [...attrIds];
  const [
    families,
    axes,
    powerRanges,
    bases,
    materials,
    indexes,
    coatings,
    colors,
    diameters,
    progressiveTypes,
    additions,
  ] = await Promise.all([
    familyIds.size
      ? prisma.lensFamily.findMany({
          where: { id: { in: [...familyIds] } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    axisIds.size
      ? prisma.lensAxis.findMany({
          where: { id: { in: [...axisIds] } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    powerRangeIds.size
      ? prisma.lensPowerRange.findMany({
          where: { id: { in: [...powerRangeIds] } },
          select: {
            id: true,
            sphMin: true,
            sphMax: true,
            cylMin: true,
            cylMax: true,
          },
        })
      : Promise.resolve([]),
    attrIdList.length
      ? prisma.lensBase.findMany({
          where: { id: { in: attrIdList } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    attrIdList.length
      ? prisma.lensMaterial.findMany({
          where: { id: { in: attrIdList } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    attrIdList.length
      ? prisma.lensIndex.findMany({
          where: { id: { in: attrIdList } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    attrIdList.length
      ? prisma.lensCoating.findMany({
          where: { id: { in: attrIdList } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    attrIdList.length
      ? prisma.lensColor.findMany({
          where: { id: { in: attrIdList } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    attrIdList.length
      ? prisma.lensDiameter.findMany({
          where: { id: { in: attrIdList } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    attrIdList.length
      ? prisma.lensProgressiveType.findMany({
          where: { id: { in: attrIdList } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    attrIdList.length
      ? prisma.lensAddition.findMany({
          where: { id: { in: attrIdList } },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
  ]);

  const putNamed = (
    mapKeyPrefix: string,
    kind: string,
    rows: Array<{ id: string; name: string; code: string }>
  ) => {
    for (const r of rows) {
      labels.set(`${mapKeyPrefix}:${r.id}`, {
        kind,
        label: formatMasterName(r),
      });
    }
  };
  putNamed("FAMILY", "Family", families);
  putNamed("AXIS", "Axis", axes);
  putNamed("ATTRIBUTE_VALUE", "Base", bases);
  putNamed("ATTRIBUTE_VALUE", "Material", materials);
  putNamed("ATTRIBUTE_VALUE", "Index", indexes);
  putNamed("ATTRIBUTE_VALUE", "Coating", coatings);
  putNamed("ATTRIBUTE_VALUE", "Color", colors);
  putNamed("ATTRIBUTE_VALUE", "Diameter", diameters);
  putNamed("ATTRIBUTE_VALUE", "Progressive type", progressiveTypes);
  putNamed("ATTRIBUTE_VALUE", "Addition", additions);

  const fmt = (n: { toString(): string }) => Number(n).toFixed(2);
  for (const r of powerRanges) {
    labels.set(`POWER_RANGE:${r.id}`, {
      kind: "Power range",
      label: `SPH ${fmt(r.sphMin)}/${fmt(r.sphMax)} · CYL ${fmt(r.cylMin)}/${fmt(r.cylMax)}`,
    });
  }
  return labels;
}

function targetLabelKey(t: {
  targetType: SupplierPhraseTargetType | string;
  targetId: string | null;
  tagCode: string | null;
}) {
  if (t.targetType === "TAG") return `TAG:${t.tagCode ?? ""}`;
  return `${t.targetType}:${t.targetId ?? ""}`;
}

export function serializePhraseMap(
  row: PhraseRow,
  labels?: Map<string, PhraseTargetDisplay>
) {
  return {
    id: row.id,
    supplierId: row.supplierId,
    scopeKey: row.scopeKey,
    externalPhrase: row.externalPhrase,
    externalKey: row.externalKey,
    active: row.active,
    targets: row.targets.map((t: SupplierPhraseMapTarget) => {
      const key = targetLabelKey(t);
      const resolved = labels?.get(key);
      const kind =
        resolved?.kind ??
        (t.targetType === SupplierPhraseTargetType.TAG
          ? "Tag"
          : t.targetType === SupplierPhraseTargetType.FAMILY
            ? "Family"
            : t.targetType === SupplierPhraseTargetType.AXIS
              ? "Axis"
              : t.targetType === SupplierPhraseTargetType.POWER_RANGE
                ? "Power range"
                : t.targetType === SupplierPhraseTargetType.ATTRIBUTE_VALUE
                  ? "Attribute"
                  : t.targetType);
      const label =
        resolved?.label ??
        (t.targetType === SupplierPhraseTargetType.TAG && t.tagCode
          ? t.tagCode
          : null);
      return {
        id: t.id,
        targetType: t.targetType,
        targetId: t.targetId,
        tagCode: t.tagCode,
        kind,
        label,
        /** Ready-to-show: "Index · 1.56 (IDX156)" */
        display: label ? `${kind} · ${label}` : kind,
      };
    }),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listPhraseMaps(opts: {
  supplierId?: string | null;
  includeGlobal?: boolean;
  q?: string | null;
  page?: number;
  pageSize?: number;
}) {
  const pageSize = Math.min(Math.max(opts.pageSize ?? 50, 1), 200);
  const page = Math.max(opts.page ?? 1, 1);
  const q = opts.q?.trim() || null;
  const orScopes: Prisma.SupplierPhraseMapWhereInput[] = [];
  if (opts.supplierId) {
    orScopes.push({ supplierId: opts.supplierId });
  }
  if (opts.includeGlobal || !opts.supplierId) {
    orScopes.push({ supplierId: null });
  }
  const andClauses: Prisma.SupplierPhraseMapWhereInput[] = [];
  if (orScopes.length) {
    andClauses.push({ OR: orScopes });
  }
  if (q) {
    andClauses.push({
      OR: [
        { externalPhrase: { contains: q, mode: "insensitive" } },
        {
          externalKey: {
            contains: normalizeExternalKey(q),
            mode: "insensitive",
          },
        },
      ],
    });
  }
  const where: Prisma.SupplierPhraseMapWhereInput = andClauses.length
    ? { AND: andClauses }
    : {};
  const [total, rows] = await Promise.all([
    prisma.supplierPhraseMap.count({ where }),
    prisma.supplierPhraseMap.findMany({
      where,
      include: phraseInclude,
      orderBy: [{ externalPhrase: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  const labels = await loadPhraseTargetLabels(rows.flatMap((r) => r.targets));
  return {
    items: rows.map((row) => serializePhraseMap(row, labels)),
    page,
    pageSize,
    total,
    hasMore: page * pageSize < total,
  };
}

export type PhraseTargetInput = {
  targetType: SupplierPhraseTargetType;
  targetId?: string | null;
  tagCode?: string | null;
};

export async function upsertPhraseMap(input: {
  supplierId?: string | null;
  externalPhrase: string;
  targets: PhraseTargetInput[];
  active?: boolean;
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const phrase = input.externalPhrase.trim();
  if (!phrase) {
    throw new SupplierCatalogMapError("Phrase is required.", 400, "VALIDATION");
  }
  if (!input.targets.length) {
    throw new SupplierCatalogMapError("Provide at least one target.", 400, "VALIDATION");
  }
  for (const t of input.targets) {
    if (t.targetType === SupplierPhraseTargetType.TAG) {
      if (!t.tagCode?.trim()) {
        throw new SupplierCatalogMapError("TAG targets require tagCode.", 400, "VALIDATION");
      }
    } else if (!t.targetId?.trim()) {
      throw new SupplierCatalogMapError(
        `${t.targetType} targets require targetId.`,
        400,
        "VALIDATION"
      );
    }
  }

  const supplierId = input.supplierId?.trim() || null;
  if (supplierId) await assertSupplier(supplierId);
  const scopeKey = supplierId ?? GLOBAL_SCOPE;
  const externalKey = normalizeExternalKey(phrase);
  const actorId = input.actor?.actorUserId ?? null;

  const row = await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      const existing = await tx.supplierPhraseMap.findUnique({
        where: { scopeKey_externalKey: { scopeKey, externalKey } },
        select: { id: true },
      });

      let phraseMap: SupplierPhraseMap;
      if (existing) {
        phraseMap = await tx.supplierPhraseMap.update({
          where: { id: existing.id },
          data: {
            externalPhrase: phrase,
            active: input.active ?? true,
            updatedById: actorId,
          },
        });
        await tx.supplierPhraseMapTarget.deleteMany({ where: { phraseMapId: phraseMap.id } });
      } else {
        phraseMap = await tx.supplierPhraseMap.create({
          data: {
            supplierId,
            scopeKey,
            externalPhrase: phrase,
            externalKey,
            active: input.active ?? true,
            createdById: actorId,
            updatedById: actorId,
          },
        });
      }

      await tx.supplierPhraseMapTarget.createMany({
        data: input.targets.map((t) => ({
          phraseMapId: phraseMap.id,
          targetType: t.targetType,
          targetId:
            t.targetType === SupplierPhraseTargetType.TAG ? null : t.targetId!.trim(),
          tagCode:
            t.targetType === SupplierPhraseTargetType.TAG ? t.tagCode!.trim() : null,
        })),
      });

      if (input.actor) {
        await recordAuditEvent(tx, {
          action: AuditAction.SUPPLIER_PHRASE_MAP_UPDATED,
          module: AuditModule.INVENTORY,
          entityType: "SupplierPhraseMap",
          entityId: phraseMap.id,
          actor: input.actor,
          request: input.request ?? null,
          context: {
            op: existing ? "update" : "create",
            supplierId,
            externalPhrase: phrase,
            targetCount: input.targets.length,
          },
          activityMessage: `Supplier phrase map ${existing ? "updated" : "created"} — ${phrase}`,
        });
      }

      return tx.supplierPhraseMap.findUniqueOrThrow({
        where: { id: phraseMap.id },
        include: phraseInclude,
      });
    }, CATALOG_MAP_TX)
  );

  const labels = await loadPhraseTargetLabels(row.targets);
  return serializePhraseMap(row, labels);
}

export async function deletePhraseMap(input: {
  phraseMapId: string;
  supplierId?: string | null;
  actor?: AuditActor;
  request?: AuditRequestContext | null;
}) {
  const row = await prisma.supplierPhraseMap.findUnique({
    where: { id: input.phraseMapId },
  });
  if (!row) {
    throw new SupplierCatalogMapError("Phrase map not found.", 404, "PHRASE_NOT_FOUND");
  }
  if (input.supplierId && row.supplierId && row.supplierId !== input.supplierId) {
    throw new SupplierCatalogMapError("Phrase map not found.", 404, "PHRASE_NOT_FOUND");
  }

  await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      await tx.supplierPhraseMap.delete({ where: { id: row.id } });
      if (input.actor) {
        await recordAuditEvent(tx, {
          action: AuditAction.SUPPLIER_PHRASE_MAP_UPDATED,
          module: AuditModule.INVENTORY,
          entityType: "SupplierPhraseMap",
          entityId: row.id,
          actor: input.actor,
          request: input.request ?? null,
          context: { op: "delete", externalPhrase: row.externalPhrase },
          activityMessage: `Supplier phrase map deleted — ${row.externalPhrase}`,
        });
      }
    }, CATALOG_MAP_TX)
  );
}

function productLabelFromAttrs(p: {
  family: { name: string };
  base: { name: string };
  material?: { name: string } | null;
  coating?: { name: string } | null;
  color?: { name: string } | null;
  index?: { name: string } | null;
}): string {
  return [
    p.family.name,
    p.base.name,
    p.index?.name,
    p.material?.name,
    p.coating?.name,
    p.color?.name,
  ]
    .filter(Boolean)
    .join(" · ");
}

const variantResolveSelect = {
  id: true,
  skuCode: true,
  name: true,
  productId: true,
  powerRangeId: true,
  axisId: true,
  product: {
    select: {
      familyId: true,
      coatingId: true,
      colorId: true,
      indexId: true,
      materialId: true,
      diameterId: true,
      progressiveTypeId: true,
      baseId: true,
      family: { select: { name: true } },
      base: { select: { name: true } },
      material: { select: { name: true } },
      coating: { select: { name: true } },
      color: { select: { name: true } },
      index: { select: { name: true } },
    },
  },
} satisfies Prisma.LensProductVariantSelect;

/**
 * Attribute-first title resolve: tokenize → phrase maps → AND-match catalog.
 * Never writes aliases or stock. Confirm via ensureAndMapAliasByTitle.
 */
export async function resolveTitleByAttributes(input: {
  supplierId: string;
  title: string;
  limit?: number;
}): Promise<ResolveTitleByAttributesResult> {
  await assertSupplier(input.supplierId);
  const title = input.title.trim();
  const empty: ResolveTitleByAttributesResult = {
    candidates: [],
    unknownTokens: [],
    matchedPhrases: [],
    hits: [],
    mappedAliasVariantId: null,
  };
  if (!title) return empty;

  const limit = Math.min(Math.max(input.limit ?? 8, 1), 20);

  // Fast path: already confirmed alias.
  const existing = await resolveAlias(input.supplierId, title);
  if (
    existing?.status === SupplierProductAliasStatus.MAPPED &&
    existing.lensProductVariantId
  ) {
    const v = await prisma.lensProductVariant.findUnique({
      where: { id: existing.lensProductVariantId },
      select: variantResolveSelect,
    });
    if (v) {
      return {
        candidates: [
          {
            lensProductVariantId: v.id,
            productId: v.productId,
            productLabel: productLabelFromAttrs(v.product),
            variantName: v.name,
            skuCode: v.skuCode,
            score: 1000,
            matchedPhrases: ["mapped_alias"],
          },
        ],
        unknownTokens: [],
        matchedPhrases: [],
        hits: [],
        mappedAliasVariantId: v.id,
      };
    }
  }

  const phrases = await prisma.supplierPhraseMap.findMany({
    where: {
      active: true,
      OR: [{ supplierId: input.supplierId }, { supplierId: null }],
    },
    include: { targets: true },
    orderBy: { externalKey: "desc" },
  });

  const byKey = new Map<string, PhraseRow>();
  for (const p of phrases) {
    if (p.supplierId == null && byKey.has(p.externalKey)) continue;
    byKey.set(p.externalKey, p);
  }

  const upper = normalizeExternalKey(title);
  const hits: PhraseRow[] = [];
  const sortedKeys = [...byKey.keys()].sort((a, b) => b.length - a.length);
  let remaining = ` ${upper} `;
  for (const key of sortedKeys) {
    const padded = ` ${key} `;
    if (remaining.includes(padded) || remaining.includes(key)) {
      const phrase = byKey.get(key)!;
      hits.push(phrase);
      remaining = remaining.split(padded).join(" ").split(key).join(" ");
    }
  }

  const unknownTokens = remaining
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const matchedPhrases: ResolveTitleByAttributesResult["matchedPhrases"] = [];
  for (const hit of hits) {
    for (const t of hit.targets) {
      matchedPhrases.push({
        phrase: hit.externalPhrase,
        targetType: t.targetType,
        targetId: t.targetId ?? t.tagCode ?? "",
        tagCode: t.tagCode,
      });
    }
  }

  const hitMeta = hits.map((h) => ({
    phrase: h.externalPhrase,
    scope: h.supplierId ? "supplier" : "global",
    targetCount: h.targets.length,
  }));

  // Latest wins per type for AND composition (admin teaches one meaning per token).
  let familyId: string | undefined;
  let axisId: string | undefined;
  let powerRangeId: string | undefined;
  const attributeValueIds: string[] = [];
  const tags: string[] = [];
  const phraseLabels: string[] = [];

  for (const hit of hits) {
    phraseLabels.push(hit.externalPhrase);
    for (const t of hit.targets) {
      if (t.targetType === SupplierPhraseTargetType.FAMILY && t.targetId) {
        familyId = t.targetId;
      } else if (t.targetType === SupplierPhraseTargetType.AXIS && t.targetId) {
        axisId = t.targetId;
      } else if (
        t.targetType === SupplierPhraseTargetType.POWER_RANGE &&
        t.targetId
      ) {
        powerRangeId = t.targetId;
      } else if (
        t.targetType === SupplierPhraseTargetType.ATTRIBUTE_VALUE &&
        t.targetId
      ) {
        if (!attributeValueIds.includes(t.targetId)) {
          attributeValueIds.push(t.targetId);
        }
      } else if (t.targetType === SupplierPhraseTargetType.TAG && t.tagCode) {
        if (!tags.includes(t.tagCode)) tags.push(t.tagCode);
      }
    }
  }

  const hasHardFilter =
    Boolean(familyId) ||
    Boolean(axisId) ||
    Boolean(powerRangeId) ||
    attributeValueIds.length > 0;

  if (!hasHardFilter && tags.length === 0) {
    return { ...empty, unknownTokens, matchedPhrases, hits: hitMeta };
  }

  // AND of known parent attrs + variant attrs.
  const productAnd: Prisma.LensProductWhereInput[] = [];
  if (familyId) productAnd.push({ familyId });
  for (const attrId of attributeValueIds) {
    productAnd.push({
      OR: [
        { baseId: attrId },
        { coatingId: attrId },
        { colorId: attrId },
        { indexId: attrId },
        { materialId: attrId },
        { diameterId: attrId },
        { progressiveTypeId: attrId },
      ],
    });
  }

  const andVariant: Prisma.LensProductVariantWhereInput[] = [{ isActive: true }];
  if (productAnd.length) {
    andVariant.push({ product: { AND: productAnd } });
  }
  if (powerRangeId) andVariant.push({ powerRangeId });
  if (axisId) andVariant.push({ axisId });

  let rows =
    hasHardFilter
      ? await prisma.lensProductVariant.findMany({
          where: { AND: andVariant },
          select: variantResolveSelect,
          take: 120,
        })
      : [];

  // Soften: drop axis/power-range if AND was empty.
  if (rows.length === 0 && hasHardFilter && (axisId || powerRangeId)) {
    const softAnd: Prisma.LensProductVariantWhereInput[] = [{ isActive: true }];
    if (productAnd.length) softAnd.push({ product: { AND: productAnd } });
    rows = await prisma.lensProductVariant.findMany({
      where: { AND: softAnd },
      select: variantResolveSelect,
      take: 120,
    });
  }

  // Tag-only / tag fallback.
  if (rows.length === 0 && tags.length > 0) {
    const or: Prisma.LensProductVariantWhereInput[] = tags.flatMap((tag) => [
      { skuCode: { contains: tag, mode: "insensitive" as const } },
      { name: { contains: tag, mode: "insensitive" as const } },
    ]);
    rows = await prisma.lensProductVariant.findMany({
      where: { isActive: true, OR: or },
      select: variantResolveSelect,
      take: 80,
    });
  }

  const attrIdSet = new Set(attributeValueIds);
  const candidates: AttributeResolveCandidate[] = [];
  for (const v of rows) {
    let score = 0;
    if (familyId && v.product.familyId === familyId) score += 10;
    if (powerRangeId && v.powerRangeId === powerRangeId) score += 8;
    if (axisId && v.axisId === axisId) score += 6;
    const productAttrIds = [
      v.product.baseId,
      v.product.coatingId,
      v.product.colorId,
      v.product.indexId,
      v.product.materialId,
      v.product.diameterId,
      v.product.progressiveTypeId,
    ];
    for (const id of productAttrIds) {
      if (id && attrIdSet.has(id)) score += 5;
    }
    for (const tag of tags) {
      const t = tag.toLowerCase();
      if (
        v.skuCode.toLowerCase().includes(t) ||
        v.name.toLowerCase().includes(t)
      ) {
        score += 2;
      }
    }
    if (score <= 0 && hasHardFilter) score = 1;
    if (score > 0) {
      candidates.push({
        lensProductVariantId: v.id,
        productId: v.productId,
        productLabel: productLabelFromAttrs(v.product),
        variantName: v.name,
        skuCode: v.skuCode,
        score,
        matchedPhrases: phraseLabels,
      });
    }
  }

  candidates.sort(
    (a, b) => b.score - a.score || a.skuCode.localeCompare(b.skuCode)
  );

  return {
    candidates: candidates.slice(0, limit),
    unknownTokens,
    matchedPhrases,
    hits: hitMeta,
    mappedAliasVariantId: null,
  };
}

/** Suggest wrappers for older API callers — prefer resolveTitleByAttributes. */
export async function suggestVariantsForTitle(input: {
  supplierId: string;
  title: string;
  limit?: number;
}) {
  const result = await resolveTitleByAttributes({
    ...input,
    limit: input.limit ?? 8,
  });
  return {
    suggestions: result.candidates.map((c) => ({
      id: c.lensProductVariantId,
      skuCode: c.skuCode,
      name: c.variantName,
      productId: c.productId,
      productLabel: c.productLabel,
      score: c.score,
      matchedPhrases: c.matchedPhrases,
    })),
    unknownTokens: result.unknownTokens,
    hits: result.hits,
    mappedAliasVariantId: result.mappedAliasVariantId,
    matchedPhrases: result.matchedPhrases,
  };
}

/**
 * Search catalog masters for phrase-map target pickers.
 * kind: family | axis | power-range | base | material | index | coating | color | diameter | progressive-type
 */
export async function searchPhraseTargetOptions(input: {
  kind: string;
  q?: string | null;
  limit?: number;
}): Promise<Array<{ id: string; label: string; code?: string; kind: string }>> {
  const kind = input.kind.trim().toLowerCase();
  const q = input.q?.trim() || "";
  const limit = Math.min(Math.max(input.limit ?? 40, 1), 100);
  const contains = q
    ? { contains: q, mode: "insensitive" as const }
    : undefined;

  if (kind === "power-range" || kind === "power_range") {
    const rows = await prisma.lensPowerRange.findMany({
      where: { isActive: true },
      orderBy: [
        { sortOrder: "asc" },
        { sphMin: "asc" },
        { sphMax: "asc" },
        { cylMin: "asc" },
        { cylMax: "asc" },
      ],
      take: 200,
      select: {
        id: true,
        sphMin: true,
        sphMax: true,
        cylMin: true,
        cylMax: true,
      },
    });
    const fmt = (n: { toString(): string }) => Number(n).toFixed(2);
    const mapped = rows.map((r) => {
      const sph = `${fmt(r.sphMin)}/${fmt(r.sphMax)}`;
      const cyl = `${fmt(r.cylMin)}/${fmt(r.cylMax)}`;
      return {
        id: r.id,
        label: `SPH ${sph} · CYL ${cyl}`,
        kind: "power-range",
      };
    });
    const qLower = q.toLowerCase();
    return (qLower
      ? mapped.filter((r) => r.label.toLowerCase().includes(qLower))
      : mapped
    ).slice(0, limit);
  }

  const attrKind = kind === "progressive_type" ? "progressive-type" : kind;
  type AttrModel =
    | "lensFamily"
    | "lensBase"
    | "lensMaterial"
    | "lensIndex"
    | "lensCoating"
    | "lensColor"
    | "lensAxis"
    | "lensDiameter"
    | "lensProgressiveType"
    | "lensAddition";
  const modelByKind: Record<string, AttrModel> = {
    family: "lensFamily",
    base: "lensBase",
    material: "lensMaterial",
    index: "lensIndex",
    coating: "lensCoating",
    color: "lensColor",
    axis: "lensAxis",
    diameter: "lensDiameter",
    "progressive-type": "lensProgressiveType",
    addition: "lensAddition",
  };
  const model = modelByKind[attrKind];
  if (!model) {
    throw new SupplierCatalogMapError(
      `Unknown target kind "${input.kind}".`,
      400,
      "VALIDATION"
    );
  }

  const where = {
    isActive: true,
    ...(q
      ? {
          OR: [{ name: contains! }, { code: contains! }],
        }
      : {}),
  };
  const orderBy = [{ sortOrder: "asc" as const }, { name: "asc" as const }];
  const select = { id: true, name: true, code: true };

  let rows: Array<{ id: string; name: string; code: string }> = [];
  switch (model) {
    case "lensFamily":
      rows = await prisma.lensFamily.findMany({ where, orderBy, take: limit, select });
      break;
    case "lensBase":
      rows = await prisma.lensBase.findMany({ where, orderBy, take: limit, select });
      break;
    case "lensMaterial":
      rows = await prisma.lensMaterial.findMany({ where, orderBy, take: limit, select });
      break;
    case "lensIndex":
      rows = await prisma.lensIndex.findMany({ where, orderBy, take: limit, select });
      break;
    case "lensCoating":
      rows = await prisma.lensCoating.findMany({ where, orderBy, take: limit, select });
      break;
    case "lensColor":
      rows = await prisma.lensColor.findMany({ where, orderBy, take: limit, select });
      break;
    case "lensAxis":
      rows = await prisma.lensAxis.findMany({ where, orderBy, take: limit, select });
      break;
    case "lensDiameter":
      rows = await prisma.lensDiameter.findMany({ where, orderBy, take: limit, select });
      break;
    case "lensProgressiveType":
      rows = await prisma.lensProgressiveType.findMany({
        where,
        orderBy,
        take: limit,
        select,
      });
      break;
    case "lensAddition":
      rows = await prisma.lensAddition.findMany({ where, orderBy, take: limit, select });
      break;
  }

  return rows.map((r) => ({
    id: r.id,
    label: r.name,
    code: r.code,
    kind: attrKind,
  }));
}

/** Frequency of tokens in UNMAPPED titles that are not yet in phrase maps. */
export async function unknownPhrasesForSupplier(supplierId: string, limit = 40) {
  await assertSupplier(supplierId);
  const aliases = await prisma.supplierProductAlias.findMany({
    where: { supplierId, status: SupplierProductAliasStatus.UNMAPPED },
    select: { externalName: true },
    take: 2000,
  });
  const known = await prisma.supplierPhraseMap.findMany({
    where: {
      active: true,
      OR: [{ supplierId }, { supplierId: null }],
    },
    select: { externalKey: true },
  });
  const knownKeys = new Set(known.map((k) => k.externalKey));
  const freq = new Map<string, number>();
  for (const a of aliases) {
    const parts = normalizeExternalKey(a.externalName).split(" ");
    for (const p of parts) {
      if (p.length < 2) continue;
      if (knownKeys.has(p)) continue;
      // skip pure numbers / power-looking tokens lightly
      if (/^[+-]?\d+(\.\d+)?$/.test(p)) continue;
      freq.set(p, (freq.get(p) ?? 0) + 1);
    }
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([token, count]) => ({ token, count }));
}
