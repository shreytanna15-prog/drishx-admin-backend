/**
 * Stock Check L3 export — Available/Counted shared workbook (+ PDF companion).
 * PDF mirrors the Excel matrix: stub cols + Available | Counted blanks for hand fill.
 */

import {
  getPowerWiseVariantMatrix,
  PowerWiseStockError,
} from "@/app/lib/catalog/power-wise-stock";
import { buildPowerWiseProductName } from "@/app/lib/catalog/power-wise-stock-core";
import { getLensProduct } from "@/app/lib/catalog/lens-product-service";
import { buildStockCheckCountWorkbook } from "@/app/lib/catalog/stock-matrix-workbook";
import { buildCatalogMatrixPdf } from "@/app/lib/catalog/stock-matrix-pdf";

export async function exportStockCheckCountSheet(
  productId: string,
  variantId: string,
  format: "xlsx" | "pdf"
): Promise<{ buffer: Buffer; fileName: string; contentType: string }> {
  const data = await getPowerWiseVariantMatrix(productId, variantId, undefined, {
    followOpenSession: true,
  });
  const product = await getLensProduct(productId);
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

  const stamp = new Date().toISOString().slice(0, 10);
  const safeSku = data.skuCode.replace(/[^\w.-]+/g, "_");
  const base = `stock-check-${safeSku}-${stamp}`;

  const leaves: Record<string, { available: number }> = {};
  for (const [key, leaf] of Object.entries(data.leaves)) {
    leaves[key] = { available: leaf.available };
  }

  if (format === "xlsx") {
    const buffer = await buildStockCheckCountWorkbook({
      productName,
      skuCode: data.skuCode,
      sheetMeta: {
        productId: data.productId,
        variantId: data.variantId,
        groupKey: data.groupKey,
        rangeLabel: data.rangeLabel,
        axis: data.axis,
      },
      matrix: data.matrix,
      leaves,
    });
    return {
      buffer,
      fileName: `${base}.xlsx`,
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }

  const buffer = buildCatalogMatrixPdf({
    productName,
    skuCode: data.skuCode,
    rangeLabel: data.rangeLabel,
    axis: data.axis,
    matrix: data.matrix,
    mode: { kind: "stock-check", leaves },
    title: `Stock check ${data.skuCode}`,
  });

  return {
    buffer,
    fileName: `${base}.pdf`,
    contentType: "application/pdf",
  };
}

export { PowerWiseStockError };
