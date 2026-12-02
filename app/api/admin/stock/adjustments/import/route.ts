import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import {
  fetchCatalogStockPowers,
  createBulkCatalogStockAdjustmentsRequest,
  type CatalogStockPower,
} from "@/app/lib/admin-stock";
import { AdminApiError } from "@/app/lib/admin-api";

function requireAdmin(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return { error: auth.error };
  if (auth.session.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session: auth.session };
}

/** POST /api/admin/stock/adjustments/import — bulk import adjustments from Excel */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(arrayBuffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
      return NextResponse.json({ error: "Empty workbook." }, { status: 400 });
    }

    // Expected columns: SKU, New Qty, Reason Code, Reason Text (optional)
    const rows: Array<{
      sku: string;
      newQty: number;
      reasonCode: string;
      reasonText?: string;
      rowNum: number;
      error?: string;
    }> = [];

    let rowNum = 1;
    worksheet.eachRow((row, index) => {
      if (index === 1) return; // skip header
      rowNum = index;
      const sku = row.getCell(1).text?.trim();
      const newQty = Number(row.getCell(2).text?.trim());
      const reasonCode = row.getCell(3).text?.trim();
      const reasonText = row.getCell(4).text?.trim() || undefined;

      let error: string | undefined;
      if (!sku) error = "Missing SKU";
      else if (!Number.isFinite(newQty) || newQty < 0) error = "Invalid qty";
      else if (!reasonCode) error = "Missing reason code";

      rows.push({ sku, newQty, reasonCode, reasonText, rowNum, error });
    });

    // Fetch all powers for SKU lookup
    const powersRes = await fetchCatalogStockPowers({ limit: 5000 });
    const skuToPower = new Map<string, string>();
    for (const p of powersRes.items) {
      if (p.skuCode) skuToPower.set(p.skuCode.toLowerCase(), p.id);
    }

    // Validate and build adjustments
    const validItems: Array<{
      powerId: string;
      countedQty: number;
      reasonCode: string;
      reasonText?: string;
    }> = [];

    const errors: Array<{ row: number; sku: string; error: string }> = [];

    for (const row of rows) {
      if (row.error) {
        errors.push({ row: row.rowNum, sku: row.sku, error: row.error });
        continue;
      }
      const powerId = skuToPower.get(row.sku.toLowerCase());
      if (!powerId) {
        errors.push({ row: row.rowNum, sku: row.sku, error: "SKU not found" });
        continue;
      }
      validItems.push({
        powerId,
        countedQty: row.newQty,
        reasonCode: row.reasonCode,
        reasonText: row.reasonText,
      });
    }

    if (validItems.length === 0) {
      return NextResponse.json(
        { applied: 0, errors, message: "No valid rows to apply." },
        { status: 400 }
      );
    }

    await createBulkCatalogStockAdjustmentsRequest({ items: validItems });

    return NextResponse.json({
      applied: validItems.length,
      errors,
      message: `${validItems.length} adjustment(s) applied. ${errors.length} row(s) skipped.`,
    });
  } catch (error) {
    if (error instanceof AdminApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("POST /api/admin/stock/adjustments/import", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}