import { NextRequest, NextResponse } from "next/server";
import { requireSupplierView, supplierErrorResponse } from "@/app/lib/suppliers";
import {
  searchPhraseTargetOptions,
  SupplierCatalogMapError,
} from "@/app/lib/supplier-catalog-map";

/**
 * GET /api/procurement/catalog-maps/attribute-targets?kind=family|axis|power-range|coating|…&q=
 */
export async function GET(req: NextRequest) {
  const gate = await requireSupplierView(req);
  if ("error" in gate) return gate.error;

  try {
    const sp = req.nextUrl.searchParams;
    const kind = sp.get("kind")?.trim();
    if (!kind) {
      return NextResponse.json(
        { error: "kind is required.", code: "VALIDATION" },
        { status: 400 }
      );
    }
    const items = await searchPhraseTargetOptions({
      kind,
      q: sp.get("q"),
      limit: Number(sp.get("limit") || 40) || 40,
    });
    return NextResponse.json({ items });
  } catch (error) {
    if (error instanceof SupplierCatalogMapError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return supplierErrorResponse(error, "GET catalog-maps/attribute-targets");
  }
}
