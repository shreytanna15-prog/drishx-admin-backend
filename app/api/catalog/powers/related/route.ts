import { NextRequest, NextResponse } from "next/server";
import {
  listRelatedCatalogPowers,
  RelatedPowersError,
} from "@/app/lib/catalog/related-powers";

// GET /api/catalog/powers/related?powerId=…&limit=5
// GET /api/catalog/powers/related?lensId=…&lensType=kryptok   (legacy bridge)
// Public: nearest other powers of the same catalog product.
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const limitRaw = sp.get("limit");
    const result = await listRelatedCatalogPowers({
      powerId: sp.get("powerId") ?? undefined,
      legacyLensId: sp.get("lensId") ?? undefined,
      legacyLensType: sp.get("lensType") ?? undefined,
      limit: limitRaw ? Number(limitRaw) : undefined,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof RelatedPowersError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("GET /api/catalog/powers/related", error);
    return NextResponse.json(
      { error: "Related products unavailable." },
      { status: 500 }
    );
  }
}
