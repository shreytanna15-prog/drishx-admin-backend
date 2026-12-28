/**
 * Materialize matrix-allowed SPH×CYL stock leaves for one L2 sheet (qty/thresholds 0).
 * Used when freeze fails with NO_LEAVES — separate from freeze start.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import {
  type AuditActor,
  type AuditRequestContext,
  AuditAction,
  AuditModule,
  recordAuditEvent,
} from "@/app/lib/audit";
import {
  buildCatalogMatrix,
  toCatalogMatrixVariants,
  type CatalogMatrixFamilyCaps,
} from "@/app/lib/catalog/catalog-matrix";
import {
  chunkArray,
  collectAllowedLeafKeysFromMatrix,
  diffMissingLeafKeys,
  ENSURE_LEAF_CHUNK_SIZE,
  MAX_ENSURE_LEAF_KEYS,
  type AllowedSheetLeafKey,
} from "@/app/lib/catalog/catalog-sheet-leaves-core";
import {
  getLensProduct,
  LensProductServiceError,
} from "@/app/lib/catalog/lens-product-service";
import {
  encodeStockLeafKey,
  normalizeStockPower,
} from "@/app/lib/catalog/lens-product-stock-core";
import { resolveStockSheet } from "@/app/lib/catalog/power-wise-stock-core";

export {
  chunkArray,
  collectAllowedLeafKeysFromMatrix,
  diffMissingLeafKeys,
  ENSURE_LEAF_CHUNK_SIZE,
  MAX_ENSURE_LEAF_KEYS,
  type AllowedSheetLeafKey,
} from "@/app/lib/catalog/catalog-sheet-leaves-core";

export class CatalogSheetLeavesError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  constructor(
    message: string,
    status = 400,
    code = "SHEET_LEAVES_ERROR",
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "CatalogSheetLeavesError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function dec(value: number): Prisma.Decimal {
  return new Prisma.Decimal(normalizeStockPower(value).toFixed(2));
}

export type ListAllowedSheetLeafKeysResult = {
  productId: string;
  seedVariantId: string;
  groupKey: string;
  keys: AllowedSheetLeafKey[];
  sheetVariantIds: string[];
};

/** Enumerate matrix-allowed SPH×CYL leaves for one L2 sheet (no DB leaf writes). */
export async function listAllowedSheetLeafKeys(
  productId: string,
  seedVariantId: string
): Promise<ListAllowedSheetLeafKeysResult> {
  let product;
  try {
    product = await getLensProduct(productId);
  } catch (err) {
    if (err instanceof LensProductServiceError) {
      throw new CatalogSheetLeavesError(err.message, err.status, err.code);
    }
    throw err;
  }

  const seed = product.variants.find((v) => v.id === seedVariantId);
  if (!seed) {
    throw new CatalogSheetLeavesError(
      "Variant not found on this product.",
      404,
      "NOT_FOUND"
    );
  }

  const { groupKey, variants: sheetVariants } = resolveStockSheet(
    product.variants,
    seed
  );
  const sheetVariantIds = sheetVariants.map((v) => v.id);
  const sheetVariantIdSet = new Set(sheetVariantIds);

  const family: CatalogMatrixFamilyCaps = {
    code: product.family.code,
    supportsAdd: product.family.supportsAdd,
    supportsAxis: product.family.supportsAxis,
    supportsEye: product.family.supportsEye,
  };

  const matrix = buildCatalogMatrix(
    toCatalogMatrixVariants(
      sheetVariants.map((v) => ({
        id: v.id,
        sphMin: v.sphMin,
        sphMax: v.sphMax,
        cylMin: v.cylMin,
        cylMax: v.cylMax,
        axis: v.axis,
        eye: v.eye,
        addition: v.addition,
        addMin: v.addMin,
        skuGroupId: v.skuGroupId,
        skuGroupLabel: v.skuGroupLabel,
      }))
    ),
    family,
    { familyLabel: product.family.name }
  );

  const keys = collectAllowedLeafKeysFromMatrix(matrix, sheetVariantIdSet);
  if (keys.length === 0) {
    throw new CatalogSheetLeavesError(
      "This sheet has no allowed matrix cells to create.",
      400,
      "NO_ALLOWED_CELLS"
    );
  }
  if (keys.length > MAX_ENSURE_LEAF_KEYS) {
    throw new CatalogSheetLeavesError(
      `Too many allowed cells (${keys.length}; max ${MAX_ENSURE_LEAF_KEYS}).`,
      400,
      "TOO_MANY_CELLS",
      { allowed: keys.length }
    );
  }

  return {
    productId: product.id,
    seedVariantId: seed.id,
    groupKey,
    keys,
    sheetVariantIds,
  };
}

export type EnsureSheetLeavesPreview = {
  productId: string;
  seedVariantId: string;
  groupKey: string;
  allowed: number;
  alreadyExisted: number;
  missing: number;
};

export type EnsureSheetLeavesResult = {
  productId: string;
  seedVariantId: string;
  groupKey: string;
  allowed: number;
  created: number;
  alreadyExisted: number;
};

async function loadExistingLeafKeySet(
  sheetVariantIds: string[]
): Promise<Set<string>> {
  const rows = await prisma.lensProductPower.findMany({
    where: { lensProductVariantId: { in: sheetVariantIds } },
    select: { lensProductVariantId: true, sph: true, cyl: true },
  });
  const existing = new Set<string>();
  for (const row of rows) {
    existing.add(
      encodeStockLeafKey(
        row.lensProductVariantId,
        Number(row.sph),
        Number(row.cyl)
      )
    );
  }
  return existing;
}

/** Preview counts only — no writes. */
export async function previewCatalogSheetLeaves(input: {
  productId: string;
  seedVariantId: string;
}): Promise<EnsureSheetLeavesPreview> {
  const listed = await listAllowedSheetLeafKeys(
    input.productId,
    input.seedVariantId
  );
  const existing = await loadExistingLeafKeySet(listed.sheetVariantIds);
  const missing = diffMissingLeafKeys(listed.keys, existing);
  return {
    productId: listed.productId,
    seedVariantId: listed.seedVariantId,
    groupKey: listed.groupKey,
    allowed: listed.keys.length,
    alreadyExisted: listed.keys.length - missing.length,
    missing: missing.length,
  };
}

/**
 * Create missing matrix-allowed leaves at quantity/blocked/min/target = 0.
 * Never updates existing leaves. Chunked createMany with skipDuplicates.
 */
export async function ensureCatalogSheetLeaves(input: {
  productId: string;
  seedVariantId: string;
  actor: AuditActor;
  request?: AuditRequestContext | null;
}): Promise<EnsureSheetLeavesResult> {
  const listed = await listAllowedSheetLeafKeys(
    input.productId,
    input.seedVariantId
  );
  const existing = await loadExistingLeafKeySet(listed.sheetVariantIds);
  const toCreate = diffMissingLeafKeys(listed.keys, existing);
  const alreadyExisted = listed.keys.length - toCreate.length;

  let created = 0;
  const chunks = chunkArray(toCreate, ENSURE_LEAF_CHUNK_SIZE);
  for (const chunk of chunks) {
    const result = await prisma.lensProductPower.createMany({
      data: chunk.map((leaf) => ({
        lensProductVariantId: leaf.variantId,
        sph: dec(leaf.sph),
        cyl: dec(leaf.cyl),
        quantity: 0,
        blockedQty: 0,
        minStock: 0,
        targetStock: 0,
      })),
      skipDuplicates: true,
    });
    created += result.count;
  }

  await recordAuditEvent(prisma, {
    action: AuditAction.STOCK_LEAVES_ENSURED,
    module: AuditModule.INVENTORY,
    entityType: "LensProduct",
    entityId: listed.productId,
    actor: input.actor,
    request: input.request ?? null,
    context: {
      productId: listed.productId,
      seedVariantId: listed.seedVariantId,
      groupKey: listed.groupKey,
      allowed: String(listed.keys.length),
      created: String(created),
      alreadyExisted: String(alreadyExisted),
    },
    activityMessage: `Ensured stock leaves for sheet (${created} created, ${alreadyExisted} already existed, ${listed.keys.length} allowed)`,
  });

  return {
    productId: listed.productId,
    seedVariantId: listed.seedVariantId,
    groupKey: listed.groupKey,
    allowed: listed.keys.length,
    created,
    alreadyExisted,
  };
}
