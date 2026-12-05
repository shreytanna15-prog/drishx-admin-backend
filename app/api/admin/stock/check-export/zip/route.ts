import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import {
  exportStockCheckCountSheet,
  PowerWiseStockError,
} from "@/app/lib/catalog/stock-check-count-export";
import { LensProductServiceError } from "@/app/lib/catalog/lens-product-service";

function requireAdmin(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return { error: auth.error };
  if (auth.session.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session: auth.session };
}

/**
 * POST /api/admin/stock/check-export/zip
 * Body: { sheets: [{ productId, variantId }] }
 * Returns a zip of per-sheet Available/Counted workbooks.
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      sheets?: Array<{ productId?: string; variantId?: string }>;
    };
    const sheets = Array.isArray(body.sheets) ? body.sheets : [];
    const cleaned = sheets
      .map((s) => ({
        productId: typeof s.productId === "string" ? s.productId.trim() : "",
        variantId: typeof s.variantId === "string" ? s.variantId.trim() : "",
      }))
      .filter((s) => s.productId && s.variantId);

    if (cleaned.length === 0) {
      return NextResponse.json(
        { error: "sheets must be a non-empty array of { productId, variantId }." },
        { status: 400 }
      );
    }
    if (cleaned.length > 40) {
      return NextResponse.json(
        { error: "At most 40 sheets per zip." },
        { status: 400 }
      );
    }

    const zip = new JSZip();
    const usedNames = new Map<string, number>();

    for (const sheet of cleaned) {
      const exported = await exportStockCheckCountSheet(
        sheet.productId,
        sheet.variantId,
        "xlsx"
      );
      let name = exported.fileName || `${sheet.variantId}.xlsx`;
      const n = usedNames.get(name) ?? 0;
      usedNames.set(name, n + 1);
      if (n > 0) {
        name = name.replace(/\.xlsx$/i, `-${n + 1}.xlsx`);
      }
      zip.file(name, exported.buffer);
    }

    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const stamp = new Date().toISOString().slice(0, 10);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="stock-check-sheets-${stamp}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof PowerWiseStockError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    if (error instanceof LensProductServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("POST /api/admin/stock/check-export/zip", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
