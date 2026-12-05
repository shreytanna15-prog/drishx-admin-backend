import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { actorFromSession, buildAuditRequestContext } from "@/app/lib/audit";
import { importStockCheckCountWorkbook } from "@/app/lib/catalog/stock-check-count-import";
import { PowerWiseStockError } from "@/app/lib/catalog/power-wise-stock";
import { LensProductServiceError } from "@/app/lib/catalog/lens-product-service";
import { CatalogStockAdjustmentError } from "@/app/lib/catalog/catalog-stock-adjustment";

function requireAdmin(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return { error: auth.error };
  if (auth.session.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session: auth.session };
}

/**
 * POST /api/admin/stock/adjustments/import
 * Sheet-scoped import of Stock Check Available/Counted workbook.
 * Form fields: file, productId, variantId (sheet seed).
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const productId = String(formData.get("productId") ?? "").trim();
    const variantId = String(formData.get("variantId") ?? "").trim();
    const freezeSessionId = String(
      formData.get("freezeSessionId") ?? formData.get("allowFrozenSessionId") ?? ""
    ).trim();

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "No file uploaded.", code: "VALIDATION" },
        { status: 400 }
      );
    }
    if (!productId || !variantId) {
      return NextResponse.json(
        {
          error: "productId and variantId are required for sheet-scoped import.",
          code: "VALIDATION",
        },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await importStockCheckCountWorkbook({
      buffer,
      productId,
      variantId,
      allowFrozenSessionId: freezeSessionId || null,
      actor: actorFromSession(auth.session),
      request: buildAuditRequestContext(req),
    });

    return NextResponse.json({
      ...result,
      message: `${result.applied} adjustment(s) applied, ${result.skipped} skipped, ${result.errors.length} error(s).`,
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
    if (error instanceof CatalogStockAdjustmentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("POST /api/admin/stock/adjustments/import", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
