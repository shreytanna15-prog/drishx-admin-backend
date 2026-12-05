/**
 * Stock Check L3 export — Available/Counted shared workbook (+ PDF companion).
 */

import {
  getPowerWiseVariantMatrix,
  PowerWiseStockError,
} from "@/app/lib/catalog/power-wise-stock";
import { buildPowerWiseProductName } from "@/app/lib/catalog/power-wise-stock-core";
import { getLensProduct } from "@/app/lib/catalog/lens-product-service";
import { buildStockCheckCountWorkbook } from "@/app/lib/catalog/stock-matrix-workbook";
import { encodeStockLeafKey } from "@/app/lib/catalog/lens-product-stock-core";
import {
  A4_HEIGHT,
  A4_WIDTH,
  PdfDocument,
} from "@/app/lib/pdf/simple-pdf";

export async function exportStockCheckCountSheet(
  productId: string,
  variantId: string,
  format: "xlsx" | "pdf"
): Promise<{ buffer: Buffer; fileName: string; contentType: string }> {
  const data = await getPowerWiseVariantMatrix(productId, variantId);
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

  const doc = new PdfDocument();
  let page = doc.addPage();
  let y = 40;
  const left = 36;
  const writeLine = (text: string, opts?: { bold?: boolean; size?: number }) => {
    if (y > A4_HEIGHT - 48) {
      page = doc.addPage();
      y = 40;
    }
    page.text(left, y, text, {
      size: opts?.size ?? 9,
      bold: opts?.bold,
      maxWidth: A4_WIDTH - left * 2,
    });
    y += opts?.size ? opts.size + 4 : 12;
  };

  writeLine(productName, { bold: true, size: 14 });
  writeLine(data.skuCode, { bold: true, size: 11 });
  writeLine(
    `Range ${data.rangeLabel}${data.axis != null ? ` · Axis ${data.axis}` : ""}`
  );
  writeLine("Cells: available / _  (fill Counted in Excel for import)");
  y += 6;

  for (const sheet of data.matrix.sheets) {
    writeLine(sheet.title, { bold: true, size: 10 });
    for (const row of sheet.rows) {
      const stub = sheet.stubColumns
        .map((s) => `${s.label} ${row.stub[s.key] ?? "—"}`)
        .join(" ");
      const parts: string[] = [];
      for (const col of sheet.dataColumns) {
        const cell = row.cells[col.key];
        if (!cell || !cell.allowed) {
          parts.push(`${col.label}=×`);
          continue;
        }
        if (!cell.present || !cell.variantId) {
          parts.push(`${col.label}=0 / _`);
          continue;
        }
        const key = encodeStockLeafKey(
          cell.variantId,
          cell.cellKey.sph,
          cell.cellKey.cyl
        );
        const available = data.leaves[key]?.available ?? 0;
        parts.push(`${col.label}=${available} / _`);
      }
      if (parts.length > 0) writeLine(`${stub}  ${parts.join("  ")}`);
    }
    y += 4;
  }

  return {
    buffer: doc.toBuffer(),
    fileName: `${base}.pdf`,
    contentType: "application/pdf",
  };
}

export { PowerWiseStockError };
