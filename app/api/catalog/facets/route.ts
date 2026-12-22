import { NextRequest, NextResponse } from "next/server";
import { listCatalogFacets } from "@/app/lib/catalog/catalog-facets";

// GET /api/catalog/facets?family=sv|kt|v2
// Public: coating + power-shape chips for the shop product list.
export async function GET(req: NextRequest) {
  try {
    const family = req.nextUrl.searchParams.get("family");
    const facets = await listCatalogFacets({ family });
    return NextResponse.json(facets);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Invalid family.") {
      return NextResponse.json(
        { error: message, code: "INVALID_FAMILY" },
        { status: 400 }
      );
    }
    console.error("GET /api/catalog/facets", error);
    return NextResponse.json({ error: "Facets unavailable." }, { status: 500 });
  }
}
