import { NextRequest, NextResponse } from "next/server";
import { getProductPowerPicker } from "@/app/lib/catalog/product-sku-group-picker";

type Ctx = { params: Promise<{ productId: string }> };

// GET /api/storefront/products/:productId/power-picker
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const { productId } = await ctx.params;
    const id = productId?.trim();
    if (!id) {
      return NextResponse.json(
        { error: "productId is required.", code: "VALIDATION" },
        { status: 400 }
      );
    }
    const sp = new URL(req.url).searchParams;
    const picker = await getProductPowerPicker(id, {
      view: sp.get("view"),
      rangeKey: sp.get("rangeKey"),
    });
    return NextResponse.json(picker);
  } catch (error) {
    console.error("GET power-picker", error);
    return NextResponse.json(
      { error: "Power picker unavailable." },
      { status: 500 }
    );
  }
}
