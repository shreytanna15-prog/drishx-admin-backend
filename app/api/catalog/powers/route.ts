import { NextRequest, NextResponse } from "next/server";
import { listShopCatalogPowers } from "@/app/lib/catalog/shop-stock";
import { parseRangeCardKey } from "@/app/lib/catalog/catalog-range-card";
import { parsePowerShapeFilter } from "@/app/lib/lens-power-shape-filter";

const FAMILY_ALIASES: Record<string, "SV" | "KT" | "V2"> = {
  sv: "SV",
  "single-vision": "SV",
  kt: "KT",
  kryptok: "KT",
  v2: "V2",
  progressive: "V2",
};
const SORT_OPTIONS = ["newest", "price_asc", "price_desc", "stock_first", "sph_asc"] as const;

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const familyRaw = searchParams.get("family")?.trim().toLowerCase();
    const family = familyRaw ? FAMILY_ALIASES[familyRaw] : undefined;
    if (familyRaw && !family) {
      return NextResponse.json({ error: "Unsupported catalog family.", code: "FAMILY_UNSUPPORTED" }, { status: 400 });
    }
    const sortRaw = searchParams.get("sort");
    const sort = SORT_OPTIONS.find((option) => option === sortRaw);
    const rangeKey = searchParams.get("rangeKey")?.trim() || undefined;
    if (rangeKey && !parseRangeCardKey(rangeKey)) {
      return NextResponse.json({ error: "Invalid rangeKey.", code: "VALIDATION" }, { status: 400 });
    }
    return NextResponse.json(await listShopCatalogPowers({
      q: searchParams.get("q") ?? undefined,
      productId: searchParams.get("productId") ?? undefined,
      skuGroupId: searchParams.get("skuGroupId") ?? undefined,
      rangeKey,
      family,
      coating: searchParams.get("coating") ?? undefined,
      powerShape: parsePowerShapeFilter(searchParams.get("powerShape")) ?? undefined,
      sort,
      page: Number(searchParams.get("page") ?? 1),
      limit: Number(searchParams.get("limit") ?? 24),
    }));
  } catch (error) {
    console.error("GET /api/catalog/powers", error);
    return NextResponse.json({ error: "Catalog unavailable." }, { status: 500 });
  }
}
