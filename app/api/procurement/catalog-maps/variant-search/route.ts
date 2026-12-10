import { NextRequest, NextResponse } from "next/server";
import { requireSupplierView, supplierErrorResponse } from "@/app/lib/suppliers";
import {
  resolveTitleByAttributes,
  searchVariantsForMap,
  SupplierCatalogMapError,
} from "@/app/lib/supplier-catalog-map";

/**
 * GET /api/procurement/catalog-maps/variant-search?q=
 * Optional: &title=&supplierId= for attribute-first resolve (candidates).
 */
export async function GET(req: NextRequest) {
  const gate = await requireSupplierView(req);
  if ("error" in gate) return gate.error;

  try {
    const sp = req.nextUrl.searchParams;
    const title = sp.get("title");
    const supplierId = sp.get("supplierId");
    if (title?.trim() && supplierId) {
      const resolved = await resolveTitleByAttributes({
        supplierId,
        title,
        limit: Number(sp.get("limit") || 8) || 8,
      });
      return NextResponse.json({
        candidates: resolved.candidates,
        suggestions: resolved.candidates.map((c) => ({
          id: c.lensProductVariantId,
          skuCode: c.skuCode,
          name: c.variantName,
          productId: c.productId,
          productLabel: c.productLabel,
          score: c.score,
          matchedPhrases: c.matchedPhrases,
        })),
        unknownTokens: resolved.unknownTokens,
        hits: resolved.hits,
        matchedPhrases: resolved.matchedPhrases,
        mappedAliasVariantId: resolved.mappedAliasVariantId,
      });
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
    return supplierErrorResponse(error, "GET catalog-maps/variant-search");
  }
}
