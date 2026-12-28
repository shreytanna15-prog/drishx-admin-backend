/**
 * Stock Adjustment L2 — import shared Stock Check Available/Counted workbook.
 */

import type { AuditActor, AuditRequestContext } from "@/app/lib/audit";
import {
  createCatalogStockAdjustment,
  CatalogStockAdjustmentError,
} from "@/app/lib/catalog/catalog-stock-adjustment";
import {
  getPowerWiseVariantMatrix,
  PowerWiseStockError,
} from "@/app/lib/catalog/power-wise-stock";
import {
  buildPowerWiseProductName,
  isSkuGroupSheetKey,
  powerWiseMatrixGroupKey,
} from "@/app/lib/catalog/power-wise-stock-core";
import { getLensProduct } from "@/app/lib/catalog/lens-product-service";
import {
  parseStockCheckCountWorkbook,
  parseStockCheckCountWorkbookMeta,
  planStockCheckCountAdjustments,
  StockMatrixWorkbookError,
  stockCheckWorkbookLayoutMatches,
} from "@/app/lib/catalog/stock-matrix-workbook";

export type StockCheckImportReportLine = {
  label: string;
  before: number;
  after: number;
  delta: number;
};

export type StockCheckImportResult = {
  applied: number;
  skipped: number;
  errors: Array<{ label: string; error: string }>;
  report: StockCheckImportReportLine[];
};

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function importStockCheckCountWorkbook(input: {
  buffer: ArrayBuffer | Buffer;
  productId: string;
  variantId: string;
  /** Required when sheet leaves are frozen — session must be RESOLVING. */
  allowFrozenSessionId?: string | null;
  actor: AuditActor;
  request?: AuditRequestContext | null;
}): Promise<StockCheckImportResult> {
  let data = await getPowerWiseVariantMatrix(
    input.productId,
    input.variantId
  );
  const product = await getLensProduct(input.productId);
  const productName = buildPowerWiseProductName([
    product.family.name,
    product.base.name,
    product.material?.name,
    product.index?.value != null
      ? Number(product.index.value).toFixed(2)
      : null,
    product.coating?.name,
    product.color?.name,
  ]);

  let meta;
  try {
    const sheetMeta = await parseStockCheckCountWorkbookMeta(input.buffer);
    meta = sheetMeta;
    if (data.skuGroupId) {
      const memberIds = new Set(data.variants.map((v) => v.id));
      const member = product.variants.find(
        (v) => v.id === sheetMeta.variantId && memberIds.has(v.id)
      );
      if (member && sheetMeta.groupKey === data.groupKey) {
        // Same group exported from another member seed.
        data = { ...data, skuCode: member.skuCode };
      } else if (
        member &&
        !isSkuGroupSheetKey(sheetMeta.groupKey) &&
        sheetMeta.groupKey === powerWiseMatrixGroupKey(member)
      ) {
        // Older range-level workbook for one member of this group.
        data = await getPowerWiseVariantMatrix(input.productId, member.id, undefined, {
          groupKey: sheetMeta.groupKey,
        });
      }
    }
  } catch (err) {
    if (err instanceof StockMatrixWorkbookError) {
      throw new PowerWiseStockError(err.message, 400, err.code);
    }
    throw err;
  }

  if (meta.productId !== input.productId) {
    throw new PowerWiseStockError(
      `Workbook productId (${meta.productId}) does not match this sheet.`,
      400,
      "PRODUCT_MISMATCH"
    );
  }
  if (meta.groupKey !== data.groupKey) {
    throw new PowerWiseStockError(
      `Workbook groupKey (${meta.groupKey}) does not match this sheet (${data.groupKey}).`,
      400,
      "GROUP_MISMATCH"
    );
  }
  // Seed variant may differ within the same sheet group — accept any seed in-group,
  // but prefer exact match; reject only when group already mismatched (above).
  if (normalizeName(meta.skuCode) !== normalizeName(data.skuCode)) {
    throw new PowerWiseStockError(
      `Workbook SKU (${meta.skuCode}) does not match sheet SKU (${data.skuCode}).`,
      400,
      "SKU_MISMATCH"
    );
  }
  if (normalizeName(meta.productName) !== normalizeName(productName)) {
    throw new PowerWiseStockError(
      `Workbook product name does not match current catalog name.`,
      400,
      "NAME_MISMATCH"
    );
  }

  if (!(await stockCheckWorkbookLayoutMatches(input.buffer, data.matrix, meta))) {
    throw new PowerWiseStockError(
      "This sheet's layout changed after the workbook was exported. Export a new file and enter the counts again.",
      409,
      "LAYOUT_CHANGED"
    );
  }

  let cells;
  try {
    ({ cells } = await parseStockCheckCountWorkbook(input.buffer, data.matrix));
  } catch (err) {
    if (err instanceof StockMatrixWorkbookError) {
      throw new PowerWiseStockError(err.message, 400, err.code);
    }
    throw err;
  }

  const { toApply, skipped: skippedPlan } = planStockCheckCountAdjustments(
    cells,
    data.leaves
  );

  const report: StockCheckImportReportLine[] = [];
  const errors: Array<{ label: string; error: string }> = [];
  let applied = 0;
  let skipped = skippedPlan;

  for (const item of toApply) {
    try {
      await createCatalogStockAdjustment({
        variantId: item.variantId,
        sph: item.sph,
        cyl: item.cyl,
        countedQty: item.counted,
        reasonCode: "physical_mismatch",
        actor: input.actor,
        request: input.request,
        allowFrozenSessionId: input.allowFrozenSessionId,
      });
      report.push({
        label: item.label,
        before: item.currentAvailable,
        after: item.counted,
        delta: item.counted - item.currentAvailable,
      });
      applied += 1;
    } catch (err) {
      if (
        err instanceof CatalogStockAdjustmentError &&
        err.code === "NO_CHANGE"
      ) {
        skipped += 1;
        continue;
      }
      const message =
        err instanceof CatalogStockAdjustmentError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Adjustment failed.";
      errors.push({ label: item.label, error: message });
    }
  }

  return { applied, skipped, errors, report };
}
