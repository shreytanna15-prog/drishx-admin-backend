import { NextRequest, NextResponse } from "next/server";
import { requireSupplierView, supplierErrorResponse } from "@/app/lib/suppliers";
import {
  searchVariantsForMap,
  suggestVariantsForTitle,
  SupplierCatalogMapError,
} from "@/app/lib/supplier-catalog-map";

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/procurement/suppliers/:id/product-aliases/variant-search?q=
 * Optional: &title= for phrase-based suggestions (Phase 2).
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  const gate = await requireSupplierView(req);
  if ("error" in gate) return gate.error;

  try {
    const { id } = await ctx.params;
    const sp = req.nextUrl.searchParams;
    const title = sp.get("title");
    if (title?.trim()) {
      const suggestions = await suggestVariantsForTitle({
        supplierId: id,
        title,
        limit: Number(sp.get("limit") || 3) || 3,
      });
      return NextResponse.json(suggestions);
    }
    const result = await searchVariantsForMap({
      q: sp.get("q"),
      page: Number(sp.get("page") || 1) || 1,
      pageSize: Number(sp.get("pageSize") || 20) || 20,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SupplierCatalogMapError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return supplierErrorResponse(error, "GET variant-search");
  }
}
