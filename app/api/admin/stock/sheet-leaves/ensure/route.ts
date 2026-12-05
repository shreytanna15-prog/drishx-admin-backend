import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { actorFromSession, buildAuditRequestContext } from "@/app/lib/audit";
import {
  CatalogSheetLeavesError,
  ensureCatalogSheetLeaves,
  previewCatalogSheetLeaves,
} from "@/app/lib/catalog/catalog-sheet-leaves";

function requireAdmin(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return { error: auth.error };
  if (auth.session.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session: auth.session };
}

/**
 * POST /api/admin/stock/sheet-leaves/ensure
 * Body: { productId, variantId | seedVariantId, preview?: boolean }
 * preview:true → counts only; preview:false → create missing allowed leaves at qty 0.
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const productId = String(body?.productId ?? "").trim();
    const seedVariantId = String(
      body?.variantId ?? body?.seedVariantId ?? ""
    ).trim();
    const preview = body?.preview === true;

    if (!productId || !seedVariantId) {
      return NextResponse.json(
        {
          error: "productId and variantId are required.",
          code: "VALIDATION",
        },
        { status: 400 }
      );
    }

    if (preview) {
      const data = await previewCatalogSheetLeaves({
        productId,
        seedVariantId,
      });
      return NextResponse.json(data);
    }

    const actor = actorFromSession(auth.session);
    const request = buildAuditRequestContext(req);
    const data = await ensureCatalogSheetLeaves({
      productId,
      seedVariantId,
      actor,
      request,
    });
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof CatalogSheetLeavesError) {
      return NextResponse.json(
        { error: error.message, code: error.code, details: error.details },
        { status: error.status }
      );
    }
    console.error("POST /api/admin/stock/sheet-leaves/ensure", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
