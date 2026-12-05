/**
 * Shared landscape PDF matrix renderer — mirrors Excel shells for
 * Stock Check / Power-wise / Stock Adjustment exports.
 */

import type {
  CatalogMatrixModel,
  CatalogMatrixSheet,
} from "@/app/lib/catalog/catalog-matrix";
import { encodeStockLeafKey } from "@/app/lib/catalog/lens-product-stock-core";
import {
  AVAILABLE_ONLY_LEGEND_TEXT,
  POWER_WISE_LEGEND_TEXT,
  POWER_WISE_SUB_HEADERS,
  STOCK_CHECK_DISALLOWED_MARK,
} from "@/app/lib/catalog/stock-matrix-workbook";
import {
  PdfDocument,
  PdfPage,
  measureText,
} from "@/app/lib/pdf/simple-pdf";

export type PowerWiseLeafMap = Record<
  string,
  { onHand: number; reserved: number; available: number; blocked: number }
>;
export type AvailableLeafMap = Record<string, { available: number }>;

export type CatalogMatrixPdfMode =
  | { kind: "stock-check"; leaves: AvailableLeafMap }
  | { kind: "power-wise"; leaves: PowerWiseLeafMap }
  | { kind: "available-only"; leaves: AvailableLeafMap };

type MatrixRow = CatalogMatrixSheet["rows"][number];

const SUB_FILLS: Record<string, string> = {
  OH: "#D6EAF8",
  R: "#FCF3CF",
  Av: "#D5F5E3",
  Bl: "#FADBD8",
  Available: "#D5F5E3",
  Counted: "#FEF3C7",
};

function drawCentered(
  page: PdfPage,
  y: number,
  text: string,
  opts: { size?: number; bold?: boolean; color?: string }
) {
  page.text(page.width / 2, y, text, {
    size: opts.size ?? 10,
    bold: opts.bold,
    color: opts.color,
    align: "center",
    maxWidth: page.width - 48,
  });
}

function subHeadersFor(mode: CatalogMatrixPdfMode): readonly string[] {
  if (mode.kind === "stock-check") return ["Available", "Counted"];
  if (mode.kind === "power-wise") return POWER_WISE_SUB_HEADERS;
  return ["Available"];
}

function legendFor(mode: CatalogMatrixPdfMode): string {
  if (mode.kind === "stock-check") {
    return "Fill blank Counted cells (same layout as Excel). Crossed cells are not used.";
  }
  if (mode.kind === "power-wise") return POWER_WISE_LEGEND_TEXT;
  return AVAILABLE_ONLY_LEGEND_TEXT;
}

function cellValues(
  mode: CatalogMatrixPdfMode,
  sheet: CatalogMatrixSheet,
  row: MatrixRow,
  colKey: string
): string[] {
  const subs = subHeadersFor(mode);
  const matrixCell = row.cells[colKey];
  if (!matrixCell || !matrixCell.allowed) {
    return subs.map(() => STOCK_CHECK_DISALLOWED_MARK);
  }

  if (mode.kind === "stock-check") {
    if (!matrixCell.present || !matrixCell.variantId) return ["0", ""];
    const key = encodeStockLeafKey(
      matrixCell.variantId,
      matrixCell.cellKey.sph,
      matrixCell.cellKey.cyl
    );
    return [String(mode.leaves[key]?.available ?? 0), ""];
  }

  if (mode.kind === "available-only") {
    if (!matrixCell.present || !matrixCell.variantId) return ["0"];
    const key = encodeStockLeafKey(
      matrixCell.variantId,
      matrixCell.cellKey.sph,
      matrixCell.cellKey.cyl
    );
    return [String(mode.leaves[key]?.available ?? 0)];
  }

  // power-wise
  if (!matrixCell.present || !matrixCell.variantId) return ["0", "0", "0", "0"];
  const key = encodeStockLeafKey(
    matrixCell.variantId,
    matrixCell.cellKey.sph,
    matrixCell.cellKey.cyl
  );
  const leaf = mode.leaves[key];
  if (!leaf) return ["0", "0", "0", "0"];
  return [
    String(leaf.onHand),
    String(leaf.reserved),
    String(leaf.available),
    String(leaf.blocked),
  ];
}

function drawSheetTable(
  doc: PdfDocument,
  startPage: PdfPage,
  startY: number,
  sheet: CatalogMatrixSheet,
  mode: CatalogMatrixPdfMode
): { page: PdfPage; y: number } {
  let page = startPage;
  let y = startY;
  const landscape = true;
  const marginX = 20;
  const usable = page.width - marginX * 2;
  const stubCount = sheet.stubColumns.length;
  const dataCount = sheet.dataColumns.length;
  const subs = subHeadersFor(mode);
  const subCount = subs.length;
  const totalCols = stubCount + dataCount * subCount;
  const minCol = mode.kind === "power-wise" ? 11 : 14;
  const maxStub = 34;
  const colW = Math.max(minCol, Math.min(24, usable / Math.max(totalCols, 1)));
  const stubW = Math.min(maxStub, Math.max(colW, 20));
  const dataW = Math.max(
    minCol,
    (usable - stubW * stubCount) / Math.max(dataCount * subCount, 1)
  );
  const rowH = 13;
  const headerH = 12;
  const fontSize = dataW < 16 ? 6 : dataW < 20 ? 6.5 : 7.5;

  const colX = (index: number) => {
    if (index < stubCount) return marginX + index * stubW;
    return marginX + stubCount * stubW + (index - stubCount) * dataW;
  };
  const colWidth = (index: number) => (index < stubCount ? stubW : dataW);

  const paintCell = (
    colIndex: number,
    top: number,
    height: number,
    text: string,
    opts?: { bold?: boolean; fill?: string; muted?: boolean }
  ) => {
    const x = colX(colIndex);
    const w = colWidth(colIndex);
    page.rect(x, top, w, height, {
      stroke: "#94A3B8",
      lineWidth: 0.35,
      fill: opts?.fill,
    });
    if (!text) return;
    const size = opts?.bold ? fontSize + 0.4 : fontSize;
    const tw = measureText(text, size, !!opts?.bold);
    page.text(x + Math.max(1.5, (w - tw) / 2), top + height * 0.72, text, {
      size,
      bold: opts?.bold,
      color: opts?.muted ? "#64748B" : "#0B0F14",
      maxWidth: w - 2,
    });
  };

  const drawTitle = () => {
    page.text(marginX, y + 9, sheet.title, { size: 9.5, bold: true });
    if (sheet.subtitle) {
      page.text(
        marginX + measureText(sheet.title, 9.5, true) + 8,
        y + 9,
        sheet.subtitle,
        {
          size: 7.5,
          color: "#64748B",
          maxWidth: usable - 80,
        }
      );
    }
    y += 14;
  };

  const drawColumnHeaders = () => {
    for (let si = 0; si < stubCount; si++) {
      paintCell(si, y, headerH * 2, sheet.stubColumns[si]!.label, {
        bold: true,
        fill: "#F1F5F9",
      });
    }
    for (let di = 0; di < dataCount; di++) {
      const start = stubCount + di * subCount;
      const x = colX(start);
      const w = dataW * subCount;
      page.rect(x, y, w, headerH, {
        stroke: "#94A3B8",
        lineWidth: 0.35,
        fill: "#E2E8F0",
      });
      const label = sheet.dataColumns[di]!.label;
      const tw = measureText(label, fontSize, true);
      page.text(x + Math.max(1.5, (w - tw) / 2), y + headerH * 0.72, label, {
        size: fontSize,
        bold: true,
        maxWidth: w - 2,
      });
    }
    y += headerH;
    for (let di = 0; di < dataCount; di++) {
      for (let si = 0; si < subCount; si++) {
        const label = subs[si]!;
        paintCell(stubCount + di * subCount + si, y, headerH, label, {
          bold: true,
          fill: SUB_FILLS[label] ?? "#F8FAFC",
        });
      }
    }
    y += headerH;
  };

  if (y + 20 + headerH * 2 > page.height - 28) {
    page = doc.addPage({ landscape });
    y = 32;
  }
  drawTitle();
  drawColumnHeaders();

  for (const row of sheet.rows) {
    if (y + rowH + 2 > page.height - 28) {
      page = doc.addPage({ landscape });
      y = 32;
      drawTitle();
      drawColumnHeaders();
    }
    for (let si = 0; si < stubCount; si++) {
      const stub = sheet.stubColumns[si]!;
      paintCell(si, y, rowH, String(row.stub[stub.key] ?? "—"), {
        bold: true,
        fill: "#F8FAFC",
      });
    }
    for (let di = 0; di < dataCount; di++) {
      const col = sheet.dataColumns[di]!;
      const values = cellValues(mode, sheet, row, col.key);
      for (let si = 0; si < subCount; si++) {
        const text = values[si] ?? "";
        const disallowed = text === STOCK_CHECK_DISALLOWED_MARK;
        const isCountedBlank =
          mode.kind === "stock-check" && si === 1 && !disallowed;
        paintCell(stubCount + di * subCount + si, y, rowH, text, {
          muted: disallowed,
          fill: isCountedBlank
            ? "#FFFBEB"
            : disallowed
              ? "#F0F0F0"
              : undefined,
        });
      }
    }
    y += rowH;
  }

  y += 10;
  return { page, y };
}

export function buildCatalogMatrixPdf(input: {
  productName: string;
  skuCode: string;
  rangeLabel: string;
  axis: number | null;
  matrix: CatalogMatrixModel;
  mode: CatalogMatrixPdfMode;
  title?: string;
}): Buffer {
  const doc = new PdfDocument({
    title: input.title ?? `${input.skuCode}`,
    subject: legendFor(input.mode),
  });
  let page = doc.addPage({ landscape: true });
  let y = 24;

  drawCentered(page, y + 11, input.productName, { size: 12, bold: true });
  y += 16;
  drawCentered(page, y + 9, input.skuCode, { size: 10, bold: true });
  y += 14;
  drawCentered(
    page,
    y + 8,
    `Range ${input.rangeLabel}${input.axis != null ? ` · Axis ${input.axis}` : ""}`,
    { size: 8.5 }
  );
  y += 12;
  drawCentered(page, y + 7, legendFor(input.mode), {
    size: 7.5,
    color: "#64748B",
  });
  y += 16;

  for (const sheet of input.matrix.sheets) {
    ({ page, y } = drawSheetTable(doc, page, y, sheet, input.mode));
  }

  return doc.toBuffer();
}
