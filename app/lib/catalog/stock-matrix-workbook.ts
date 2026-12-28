/**
 * Shared stock matrix Excel shell (Check / Adj / Power-wise).
 *
 * Same header + catalog matrix geometry; only the per-data-column sub-headers
 * and cell fill differ by mode:
 * - Stock Check L3 export / Adj L2 import: Available | Counted
 * - Stock Adjustment L3 export: Available only
 * - Power-wise L3 export: OH | R | Av | Bl
 */

import { createHash } from "node:crypto";
import type {
  CatalogMatrixCell,
  CatalogMatrixCellKey,
  CatalogMatrixModel,
  CatalogMatrixSheet,
} from "@/app/lib/catalog/catalog-matrix";
import { formatMatrixPower } from "@/app/lib/catalog/catalog-matrix";
import { encodeStockLeafKey } from "@/app/lib/catalog/lens-product-stock-core";

export const STOCK_CHECK_DISALLOWED_MARK = "×";
export const POWER_WISE_SUB_HEADERS = ["OH", "R", "Av", "Bl"] as const;

/** Soft fills for Power-wise sub-headers (print-safe, not vibrant). */
export const POWER_WISE_SUB_HEADER_FILLS = [
  "D6EAF8", // OH — light blue
  "FCF3CF", // R — light amber
  "D5F5E3", // Av — light green
  "FADBD8", // Bl — light rose
] as const;

export const POWER_WISE_DISALLOWED_FILL = "F0F0F0";
export const POWER_WISE_SHEET_TITLE_FILL = "EEF2F6";
export const POWER_WISE_LEGEND_TEXT =
  "OH = On-hand · R = Reserved · Av = Available · Bl = Blocked · × = not a valid power";

/** Soft fill for Available-only (Adj L3) sub-header — same green as Power-wise Av. */
export const AVAILABLE_ONLY_SUB_HEADER_FILL = "D5F5E3";
export const AVAILABLE_ONLY_LEGEND_TEXT =
  "Available = sellable qty · × = not a valid power";

export type StockCheckCountSheetMeta = {
  productId: string;
  variantId: string;
  groupKey: string;
  rangeLabel: string;
  axis: number | null;
  productName: string;
  skuCode: string;
  /** Fingerprint of the exported layout. Absent on older workbooks. */
  layoutHash?: string | null;
};

export type StockCheckCountParsedCell = {
  variantId: string;
  sph: number;
  cyl: number;
  availableExported: number | null;
  counted: number | null;
  label: string;
  allowed: boolean;
  excelRow: number;
  availableCol: number;
  countedCol: number;
};

export type StockCheckCountLayoutCell = {
  sheetKey: string;
  sheetTitle: string;
  matrixCell: CatalogMatrixCell;
  excelRow: number;
  availableCol: number;
  countedCol: number;
  label: string;
};

export type StockCheckCountLayout = {
  totalCols: number;
  /** 1-based Excel row where first sheet title is written. */
  contentStartRow: number;
  cells: StockCheckCountLayoutCell[];
  /** sheetKey → title row (1-based). */
  sheetTitleRows: Record<string, number>;
};

/** Human-readable leaf label for reports, e.g. `SPH -1.00 · CYL -0.50 · ADD +1.00 · Axis 90`. */
export function formatStockCheckCellLabel(cellKey: CatalogMatrixCellKey): string {
  const parts: string[] = [
    `SPH ${formatMatrixPower(cellKey.sph)}`,
    `CYL ${formatMatrixPower(cellKey.cyl)}`,
  ];
  if (cellKey.add != null) {
    parts.push(`ADD ${formatMatrixPower(cellKey.add)}`);
  }
  if (cellKey.eye) {
    parts.push(`Eye ${cellKey.eye}`);
  }
  if (cellKey.axis != null) {
    parts.push(`Axis ${cellKey.axis}`);
  }
  return parts.join(" · ");
}

function sheetWidth(sheet: CatalogMatrixSheet): number {
  return sheet.stubColumns.length + sheet.dataColumns.length * 2;
}

/**
 * Deterministic layout: header rows 1–4, then for each matrix sheet:
 * title, 2 header rows, data rows, blank spacer.
 */
export function computeStockCheckWorkbookLayout(
  matrix: CatalogMatrixModel
): StockCheckCountLayout {
  const totalCols = Math.max(
    10,
    ...matrix.sheets.map((s) => sheetWidth(s)),
    1
  );
  const contentStartRow = 5;
  let row = contentStartRow;
  const cells: StockCheckCountLayoutCell[] = [];
  const sheetTitleRows: Record<string, number> = {};

  for (const sheet of matrix.sheets) {
    sheetTitleRows[sheet.key] = row;
    row += 1; // title
    const headerRow1 = row;
    row += 1; // stub + merged data labels
    const headerRow2 = row;
    void headerRow1;
    void headerRow2;
    row += 1; // Available / Counted sub-headers

    const stubCount = sheet.stubColumns.length;
    for (const matrixRow of sheet.rows) {
      const excelRow = row;
      for (let di = 0; di < sheet.dataColumns.length; di++) {
        const col = sheet.dataColumns[di]!;
        const matrixCell = matrixRow.cells[col.key];
        if (!matrixCell) continue;
        const availableCol = stubCount + di * 2 + 1;
        const countedCol = availableCol + 1;
        cells.push({
          sheetKey: sheet.key,
          sheetTitle: sheet.title,
          matrixCell,
          excelRow,
          availableCol,
          countedCol,
          label: formatStockCheckCellLabel(matrixCell.cellKey),
        });
      }
      row += 1;
    }
    row += 1; // blank spacer between sheets
  }

  return { totalCols, contentStartRow, cells, sheetTitleRows };
}

/** Fingerprint of where each leaf sits in a count workbook. */
export function computeStockCheckLayoutHash(matrix: CatalogMatrixModel): string {
  const layout = computeStockCheckWorkbookLayout(matrix);
  const hash = createHash("sha256");
  for (const cell of layout.cells) {
    const { matrixCell } = cell;
    hash.update(
      [
        cell.excelRow,
        cell.availableCol,
        matrixCell.variantId ?? "",
        matrixCell.cellKey.sph.toFixed(2),
        matrixCell.cellKey.cyl.toFixed(2),
        matrixCell.allowed ? 1 : 0,
      ].join("|") + "\n"
    );
  }
  return `v1-${hash.digest("hex").slice(0, 32)}`;
}

function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "object" && value !== null && "text" in value) {
    return String((value as { text?: unknown }).text ?? "").trim();
  }
  return String(value).trim();
}

function parseOptionalInt(raw: string): number | null {
  if (!raw || raw === STOCK_CHECK_DISALLOWED_MARK) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isSafeInteger(n) || n < 0) return null;
  return n;
}

function parseMetaAxis(raw: string): number | null {
  const t = raw.trim();
  if (!t || t.toLowerCase() === "null" || t === "—") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Read product/SKU/meta header without needing the matrix geometry. */
export async function parseStockCheckCountWorkbookMeta(
  buffer: ArrayBuffer | Buffer
): Promise<StockCheckCountSheetMeta> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  // exceljs load accepts Buffer / ArrayBuffer
  await workbook.xlsx.load(buffer as never);
  const ws = workbook.worksheets[0];
  if (!ws) {
    throw new StockMatrixWorkbookError("Empty workbook.", "EMPTY_WORKBOOK");
  }

  const productName = cellText(ws.getCell(1, 1).value);
  const skuCode = cellText(ws.getCell(2, 1).value);

  const metaMap = new Map<string, string>();
  const metaRow = ws.getRow(3);
  const maxCol = Math.max(metaRow.cellCount, 20);
  for (let c = 1; c <= maxCol - 1; c += 2) {
    const key = cellText(metaRow.getCell(c).value).toLowerCase();
    const value = cellText(metaRow.getCell(c + 1).value);
    if (key) metaMap.set(key, value);
  }

  const productId = metaMap.get("productid") ?? "";
  const variantId = metaMap.get("variantid") ?? "";
  const groupKey = metaMap.get("groupkey") ?? "";
  const rangeLabel = metaMap.get("rangelabel") ?? "";
  const axis = parseMetaAxis(metaMap.get("axis") ?? "");

  if (!productId || !variantId || !groupKey) {
    throw new StockMatrixWorkbookError(
      "Workbook meta row is missing productId, variantId, or groupKey.",
      "META_MISSING"
    );
  }

  return {
    productId,
    variantId,
    groupKey,
    rangeLabel,
    axis,
    productName,
    skuCode,
    layoutHash: metaMap.get("layouthash") || null,
  };
}

/**
 * Whether a count workbook still lines up with the current matrix.
 * Older workbooks without a hash are checked by their titles and labels.
 */
export async function stockCheckWorkbookLayoutMatches(
  buffer: ArrayBuffer | Buffer,
  matrix: CatalogMatrixModel,
  meta: StockCheckCountSheetMeta
): Promise<boolean> {
  if (meta.layoutHash) {
    return meta.layoutHash === computeStockCheckLayoutHash(matrix);
  }

  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  const ws = workbook.worksheets[0];
  if (!ws) return false;
  const at = (r: number, c: number) => cellText(ws.getCell(r, c).value);

  let row = computeStockCheckWorkbookLayout(matrix).contentStartRow;
  for (const sheet of matrix.sheets) {
    if (at(row, 1) !== sheet.title.trim()) return false;
    row += 1;
    const stubCount = sheet.stubColumns.length;
    for (let si = 0; si < stubCount; si++) {
      if (at(row, si + 1) !== sheet.stubColumns[si]!.label.trim()) return false;
    }
    for (let di = 0; di < sheet.dataColumns.length; di++) {
      const col = stubCount + di * 2 + 1;
      if (at(row, col) !== sheet.dataColumns[di]!.label.trim()) return false;
      if (at(row + 1, col) !== "Available" || at(row + 1, col + 1) !== "Counted") {
        return false;
      }
    }
    if (at(row, stubCount + sheet.dataColumns.length * 2 + 1) !== "") return false;
    row += 2;
    for (const matrixRow of sheet.rows) {
      for (let si = 0; si < stubCount; si++) {
        const expected = matrixRow.stub[sheet.stubColumns[si]!.key] ?? "—";
        if (at(row, si + 1) !== expected.trim()) return false;
      }
      row += 1;
    }
    if (at(row, 1) !== "") return false;
    row += 1;
  }
  return at(row, 1) === "";
}

export async function buildStockCheckCountWorkbook(input: {
  productName: string;
  skuCode: string;
  sheetMeta: {
    productId: string;
    variantId: string;
    groupKey: string;
    rangeLabel: string;
    axis: number | null;
  };
  matrix: CatalogMatrixModel;
  leaves: Record<string, { available: number }>;
}): Promise<Buffer> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet("Stock Check", {
    views: [{ state: "frozen", xSplit: 0, ySplit: 4 }],
  });

  const layout = computeStockCheckWorkbookLayout(input.matrix);
  const lastCol = layout.totalCols;

  ws.mergeCells(1, 1, 1, lastCol);
  const nameCell = ws.getCell(1, 1);
  nameCell.value = input.productName;
  nameCell.alignment = { horizontal: "center", vertical: "middle" };
  nameCell.font = { bold: true, size: 14 };

  ws.mergeCells(2, 1, 2, lastCol);
  const skuCell = ws.getCell(2, 1);
  skuCell.value = input.skuCode;
  skuCell.alignment = { horizontal: "center", vertical: "middle" };
  skuCell.font = { bold: true, size: 12 };

  const metaPairs: Array<[string, string]> = [
    ["productId", input.sheetMeta.productId],
    ["variantId", input.sheetMeta.variantId],
    ["groupKey", input.sheetMeta.groupKey],
    ["rangeLabel", input.sheetMeta.rangeLabel],
    [
      "axis",
      input.sheetMeta.axis != null ? String(input.sheetMeta.axis) : "",
    ],
    ["layoutHash", computeStockCheckLayoutHash(input.matrix)],
  ];
  metaPairs.forEach(([k, v], i) => {
    const col = i * 2 + 1;
    ws.getCell(3, col).value = k;
    ws.getCell(3, col).font = { bold: true, size: 9 };
    ws.getCell(3, col + 1).value = v;
    ws.getCell(3, col + 1).font = { size: 9 };
  });

  // Sheet blocks
  let row = layout.contentStartRow;
  for (const sheet of input.matrix.sheets) {
    ws.getCell(row, 1).value = sheet.title;
    ws.getCell(row, 1).font = { bold: true, size: 11 };
    if (sheet.subtitle) {
      ws.getCell(row, 2).value = sheet.subtitle;
      ws.getCell(row, 2).font = { size: 9, italic: true };
    }
    row += 1;

    const stubCount = sheet.stubColumns.length;
    // Header row 1: stub labels + merged data column labels
    for (let si = 0; si < stubCount; si++) {
      const cell = ws.getCell(row, si + 1);
      cell.value = sheet.stubColumns[si]!.label;
      cell.font = { bold: true };
      cell.alignment = { horizontal: "center" };
    }
    for (let di = 0; di < sheet.dataColumns.length; di++) {
      const startCol = stubCount + di * 2 + 1;
      const endCol = startCol + 1;
      ws.mergeCells(row, startCol, row, endCol);
      const cell = ws.getCell(row, startCol);
      cell.value = sheet.dataColumns[di]!.label;
      cell.font = { bold: true };
      cell.alignment = { horizontal: "center" };
    }
    row += 1;

    // Header row 2: Available / Counted
    for (let di = 0; di < sheet.dataColumns.length; di++) {
      const availCol = stubCount + di * 2 + 1;
      const countedCol = availCol + 1;
      const a = ws.getCell(row, availCol);
      a.value = "Available";
      a.font = { bold: true, size: 9 };
      a.alignment = { horizontal: "center" };
      const c = ws.getCell(row, countedCol);
      c.value = "Counted";
      c.font = { bold: true, size: 9 };
      c.alignment = { horizontal: "center" };
    }
    row += 1;

    for (const matrixRow of sheet.rows) {
      for (let si = 0; si < stubCount; si++) {
        const stub = sheet.stubColumns[si]!;
        ws.getCell(row, si + 1).value = matrixRow.stub[stub.key] ?? "—";
      }
      for (let di = 0; di < sheet.dataColumns.length; di++) {
        const col = sheet.dataColumns[di]!;
        const matrixCell = matrixRow.cells[col.key];
        const availCol = stubCount + di * 2 + 1;
        const countedCol = availCol + 1;
        if (!matrixCell || !matrixCell.allowed) {
          ws.getCell(row, availCol).value = STOCK_CHECK_DISALLOWED_MARK;
          ws.getCell(row, countedCol).value = STOCK_CHECK_DISALLOWED_MARK;
          continue;
        }
        if (!matrixCell.present || !matrixCell.variantId) {
          ws.getCell(row, availCol).value = 0;
          ws.getCell(row, countedCol).value = "";
          continue;
        }
        const key = encodeStockLeafKey(
          matrixCell.variantId,
          matrixCell.cellKey.sph,
          matrixCell.cellKey.cyl
        );
        const available = input.leaves[key]?.available ?? 0;
        ws.getCell(row, availCol).value = available;
        ws.getCell(row, countedCol).value = "";
      }
      row += 1;
    }
    row += 1; // spacer
  }

  for (let c = 1; c <= lastCol; c++) {
    ws.getColumn(c).width = c <= 3 ? 12 : 10;
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Power-wise L3 export — same shell as Check, but each data column has
 * four sub-columns: OH | R | Av | Bl (read-only; no Counted blank).
 */
export async function buildPowerWiseFourStateWorkbook(input: {
  productName: string;
  skuCode: string;
  sheetMeta: {
    productId: string;
    variantId: string;
    groupKey: string;
    rangeLabel: string;
    axis: number | null;
  };
  matrix: CatalogMatrixModel;
  leaves: Record<
    string,
    { onHand: number; reserved: number; available: number; blocked: number }
  >;
}): Promise<Buffer> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet("Power-wise", {
    views: [{ state: "frozen", xSplit: 0, ySplit: 4 }],
  });

  const subCount = POWER_WISE_SUB_HEADERS.length;
  const totalCols = Math.max(
    10,
    ...input.matrix.sheets.map(
      (s) => s.stubColumns.length + s.dataColumns.length * subCount
    ),
    1
  );
  const lastCol = totalCols;
  const contentStartRow = 5;

  ws.mergeCells(1, 1, 1, lastCol);
  const nameCell = ws.getCell(1, 1);
  nameCell.value = input.productName;
  nameCell.alignment = { horizontal: "center", vertical: "middle" };
  nameCell.font = { bold: true, size: 14 };

  ws.mergeCells(2, 1, 2, lastCol);
  const skuCell = ws.getCell(2, 1);
  skuCell.value = input.skuCode;
  skuCell.alignment = { horizontal: "center", vertical: "middle" };
  skuCell.font = { bold: true, size: 12 };

  const metaPairs: Array<[string, string]> = [
    ["productId", input.sheetMeta.productId],
    ["variantId", input.sheetMeta.variantId],
    ["groupKey", input.sheetMeta.groupKey],
    ["rangeLabel", input.sheetMeta.rangeLabel],
    [
      "axis",
      input.sheetMeta.axis != null ? String(input.sheetMeta.axis) : "",
    ],
  ];
  metaPairs.forEach(([k, v], i) => {
    const col = i * 2 + 1;
    ws.getCell(3, col).value = k;
    ws.getCell(3, col).font = { bold: true, size: 9 };
    ws.getCell(3, col + 1).value = v;
    ws.getCell(3, col + 1).font = { size: 9 };
  });

  ws.mergeCells(4, 1, 4, lastCol);
  const legendCell = ws.getCell(4, 1);
  legendCell.value = POWER_WISE_LEGEND_TEXT;
  legendCell.font = { size: 9, italic: true, color: { argb: "FF5A6570" } };
  legendCell.alignment = { horizontal: "left", vertical: "middle" };

  let row = contentStartRow;
  for (const sheet of input.matrix.sheets) {
    const titleCell = ws.getCell(row, 1);
    titleCell.value = sheet.title;
    titleCell.font = { bold: true, size: 11 };
    titleCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${POWER_WISE_SHEET_TITLE_FILL}` },
    };
    if (sheet.subtitle) {
      const sub = ws.getCell(row, 2);
      sub.value = sheet.subtitle;
      sub.font = { size: 9, italic: true };
      sub.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: `FF${POWER_WISE_SHEET_TITLE_FILL}` },
      };
    }
    row += 1;

    const stubCount = sheet.stubColumns.length;
    for (let si = 0; si < stubCount; si++) {
      const cell = ws.getCell(row, si + 1);
      cell.value = sheet.stubColumns[si]!.label;
      cell.font = { bold: true };
      cell.alignment = { horizontal: "center" };
    }
    for (let di = 0; di < sheet.dataColumns.length; di++) {
      const startCol = stubCount + di * subCount + 1;
      const endCol = startCol + subCount - 1;
      ws.mergeCells(row, startCol, row, endCol);
      const cell = ws.getCell(row, startCol);
      cell.value = sheet.dataColumns[di]!.label;
      cell.font = { bold: true };
      cell.alignment = { horizontal: "center" };
    }
    row += 1;

    for (let di = 0; di < sheet.dataColumns.length; di++) {
      const startCol = stubCount + di * subCount + 1;
      for (let si = 0; si < subCount; si++) {
        const cell = ws.getCell(row, startCol + si);
        cell.value = POWER_WISE_SUB_HEADERS[si];
        cell.font = { bold: true, size: 9 };
        cell.alignment = { horizontal: "center" };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: `FF${POWER_WISE_SUB_HEADER_FILLS[si]}` },
        };
      }
    }
    row += 1;

    for (const matrixRow of sheet.rows) {
      for (let si = 0; si < stubCount; si++) {
        const stub = sheet.stubColumns[si]!;
        ws.getCell(row, si + 1).value = matrixRow.stub[stub.key] ?? "—";
      }
      for (let di = 0; di < sheet.dataColumns.length; di++) {
        const col = sheet.dataColumns[di]!;
        const matrixCell = matrixRow.cells[col.key];
        const startCol = stubCount + di * subCount + 1;
        if (!matrixCell || !matrixCell.allowed) {
          for (let si = 0; si < subCount; si++) {
            const cell = ws.getCell(row, startCol + si);
            cell.value = STOCK_CHECK_DISALLOWED_MARK;
            cell.font = { color: { argb: "FF9AA3AD" } };
            cell.alignment = { horizontal: "center" };
            cell.fill = {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: `FF${POWER_WISE_DISALLOWED_FILL}` },
            };
          }
          continue;
        }
        let values: [number, number, number, number] = [0, 0, 0, 0];
        if (matrixCell.present && matrixCell.variantId) {
          const key = encodeStockLeafKey(
            matrixCell.variantId,
            matrixCell.cellKey.sph,
            matrixCell.cellKey.cyl
          );
          const leaf = input.leaves[key];
          if (leaf) {
            values = [
              leaf.onHand,
              leaf.reserved,
              leaf.available,
              leaf.blocked,
            ];
          }
        }
        for (let si = 0; si < subCount; si++) {
          ws.getCell(row, startCol + si).value = values[si]!;
        }
      }
      row += 1;
    }
    row += 1;
  }

  for (let c = 1; c <= lastCol; c++) {
    ws.getColumn(c).width = c <= 3 ? 12 : 8;
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Stock Adjustment L3 export — same shell as Check / Power-wise, but each
 * data column is a single Available value (reference dump; not for import).
 */
export async function buildAvailableOnlyWorkbook(input: {
  productName: string;
  skuCode: string;
  sheetMeta: {
    productId: string;
    variantId: string;
    groupKey: string;
    rangeLabel: string;
    axis: number | null;
  };
  matrix: CatalogMatrixModel;
  leaves: Record<string, { available: number }>;
}): Promise<Buffer> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet("Stock Adjustment", {
    views: [{ state: "frozen", xSplit: 0, ySplit: 4 }],
  });

  const totalCols = Math.max(
    10,
    ...input.matrix.sheets.map(
      (s) => s.stubColumns.length + s.dataColumns.length
    ),
    1
  );
  const lastCol = totalCols;
  const contentStartRow = 5;

  ws.mergeCells(1, 1, 1, lastCol);
  const nameCell = ws.getCell(1, 1);
  nameCell.value = input.productName;
  nameCell.alignment = { horizontal: "center", vertical: "middle" };
  nameCell.font = { bold: true, size: 14 };

  ws.mergeCells(2, 1, 2, lastCol);
  const skuCell = ws.getCell(2, 1);
  skuCell.value = input.skuCode;
  skuCell.alignment = { horizontal: "center", vertical: "middle" };
  skuCell.font = { bold: true, size: 12 };

  const metaPairs: Array<[string, string]> = [
    ["productId", input.sheetMeta.productId],
    ["variantId", input.sheetMeta.variantId],
    ["groupKey", input.sheetMeta.groupKey],
    ["rangeLabel", input.sheetMeta.rangeLabel],
    [
      "axis",
      input.sheetMeta.axis != null ? String(input.sheetMeta.axis) : "",
    ],
  ];
  metaPairs.forEach(([k, v], i) => {
    const col = i * 2 + 1;
    ws.getCell(3, col).value = k;
    ws.getCell(3, col).font = { bold: true, size: 9 };
    ws.getCell(3, col + 1).value = v;
    ws.getCell(3, col + 1).font = { size: 9 };
  });

  ws.mergeCells(4, 1, 4, lastCol);
  const legendCell = ws.getCell(4, 1);
  legendCell.value = AVAILABLE_ONLY_LEGEND_TEXT;
  legendCell.font = { size: 9, italic: true, color: { argb: "FF5A6570" } };
  legendCell.alignment = { horizontal: "left", vertical: "middle" };

  let row = contentStartRow;
  for (const sheet of input.matrix.sheets) {
    const titleCell = ws.getCell(row, 1);
    titleCell.value = sheet.title;
    titleCell.font = { bold: true, size: 11 };
    titleCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${POWER_WISE_SHEET_TITLE_FILL}` },
    };
    if (sheet.subtitle) {
      const sub = ws.getCell(row, 2);
      sub.value = sheet.subtitle;
      sub.font = { size: 9, italic: true };
      sub.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: `FF${POWER_WISE_SHEET_TITLE_FILL}` },
      };
    }
    row += 1;

    const stubCount = sheet.stubColumns.length;
    for (let si = 0; si < stubCount; si++) {
      const cell = ws.getCell(row, si + 1);
      cell.value = sheet.stubColumns[si]!.label;
      cell.font = { bold: true };
      cell.alignment = { horizontal: "center" };
    }
    for (let di = 0; di < sheet.dataColumns.length; di++) {
      const col = stubCount + di + 1;
      const cell = ws.getCell(row, col);
      cell.value = sheet.dataColumns[di]!.label;
      cell.font = { bold: true };
      cell.alignment = { horizontal: "center" };
    }
    row += 1;

    for (let di = 0; di < sheet.dataColumns.length; di++) {
      const col = stubCount + di + 1;
      const cell = ws.getCell(row, col);
      cell.value = "Available";
      cell.font = { bold: true, size: 9 };
      cell.alignment = { horizontal: "center" };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: `FF${AVAILABLE_ONLY_SUB_HEADER_FILL}` },
      };
    }
    row += 1;

    for (const matrixRow of sheet.rows) {
      for (let si = 0; si < stubCount; si++) {
        const stub = sheet.stubColumns[si]!;
        ws.getCell(row, si + 1).value = matrixRow.stub[stub.key] ?? "—";
      }
      for (let di = 0; di < sheet.dataColumns.length; di++) {
        const dataCol = sheet.dataColumns[di]!;
        const matrixCell = matrixRow.cells[dataCol.key];
        const col = stubCount + di + 1;
        if (!matrixCell || !matrixCell.allowed) {
          const cell = ws.getCell(row, col);
          cell.value = STOCK_CHECK_DISALLOWED_MARK;
          cell.font = { color: { argb: "FF9AA3AD" } };
          cell.alignment = { horizontal: "center" };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: `FF${POWER_WISE_DISALLOWED_FILL}` },
          };
          continue;
        }
        let available = 0;
        if (matrixCell.present && matrixCell.variantId) {
          const key = encodeStockLeafKey(
            matrixCell.variantId,
            matrixCell.cellKey.sph,
            matrixCell.cellKey.cyl
          );
          available = input.leaves[key]?.available ?? 0;
        }
        ws.getCell(row, col).value = available;
      }
      row += 1;
    }
    row += 1;
  }

  for (let c = 1; c <= lastCol; c++) {
    ws.getColumn(c).width = c <= 3 ? 12 : 10;
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Parse Counted values using the same layout geometry as build.
 * Pass the current DB matrix so coordinates stay authoritative.
 */
export async function parseStockCheckCountWorkbook(
  buffer: ArrayBuffer | Buffer,
  matrix: CatalogMatrixModel
): Promise<{
  meta: StockCheckCountSheetMeta;
  cells: StockCheckCountParsedCell[];
}> {
  const meta = await parseStockCheckCountWorkbookMeta(buffer);
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  const ws = workbook.worksheets[0];
  if (!ws) {
    throw new StockMatrixWorkbookError("Empty workbook.", "EMPTY_WORKBOOK");
  }

  const layout = computeStockCheckWorkbookLayout(matrix);
  const cells: StockCheckCountParsedCell[] = [];

  for (const layoutCell of layout.cells) {
    const { matrixCell, excelRow, availableCol, countedCol, label } =
      layoutCell;
    const availableRaw = cellText(ws.getCell(excelRow, availableCol).value);
    const countedRaw = cellText(ws.getCell(excelRow, countedCol).value);

    if (!matrixCell.allowed) {
      cells.push({
        variantId: matrixCell.variantId ?? "",
        sph: matrixCell.cellKey.sph,
        cyl: matrixCell.cellKey.cyl,
        availableExported: null,
        counted: null,
        label,
        allowed: false,
        excelRow,
        availableCol,
        countedCol,
      });
      continue;
    }

    let availableExported: number | null = parseOptionalInt(availableRaw);
    if (availableExported == null && availableRaw === "") {
      availableExported = 0;
    }

    let counted: number | null = null;
    if (countedRaw && countedRaw !== STOCK_CHECK_DISALLOWED_MARK) {
      const n = Number(countedRaw);
      if (!Number.isFinite(n) || !Number.isSafeInteger(n) || n < 0) {
        throw new StockMatrixWorkbookError(
          `Invalid Counted value at row ${excelRow} (${label}): "${countedRaw}"`,
          "INVALID_COUNTED"
        );
      }
      counted = n;
    }

    cells.push({
      variantId: matrixCell.variantId ?? "",
      sph: matrixCell.cellKey.sph,
      cyl: matrixCell.cellKey.cyl,
      availableExported,
      counted,
      label,
      allowed: true,
      excelRow,
      availableCol,
      countedCol,
    });
  }

  return { meta, cells };
}

export class StockMatrixWorkbookError extends Error {
  code: string;
  constructor(message: string, code = "WORKBOOK_ERROR") {
    super(message);
    this.name = "StockMatrixWorkbookError";
    this.code = code;
  }
}

export type StockCheckImportCandidate = {
  label: string;
  variantId: string;
  sph: number;
  cyl: number;
  counted: number;
  currentAvailable: number;
};

/** Pure: decide which filled Counted cells need an adjustment. */
export function planStockCheckCountAdjustments(
  cells: Array<{
    allowed: boolean;
    variantId: string;
    sph: number;
    cyl: number;
    counted: number | null;
    label: string;
  }>,
  leaves: Record<string, { available: number }>
): { toApply: StockCheckImportCandidate[]; skipped: number } {
  const toApply: StockCheckImportCandidate[] = [];
  let skipped = 0;
  for (const cell of cells) {
    if (!cell.allowed || !cell.variantId) {
      skipped += 1;
      continue;
    }
    if (cell.counted == null) {
      skipped += 1;
      continue;
    }
    const leafKey = encodeStockLeafKey(cell.variantId, cell.sph, cell.cyl);
    const currentAvailable = leaves[leafKey]?.available ?? 0;
    if (cell.counted === currentAvailable) {
      skipped += 1;
      continue;
    }
    toApply.push({
      label: cell.label,
      variantId: cell.variantId,
      sph: cell.sph,
      cyl: cell.cyl,
      counted: cell.counted,
      currentAvailable,
    });
  }
  return { toApply, skipped };
}
