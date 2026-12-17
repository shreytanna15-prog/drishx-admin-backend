import { NextRequest, NextResponse } from "next/server";
import { resolveGroupedPowerSelection } from "@/app/lib/catalog/product-sku-group-resolve";
import { ProductSkuGroupError } from "@/app/lib/catalog/product-sku-group-errors";

// POST /api/catalog/powers/resolve-selection
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const productId = String(body?.productId ?? "").trim();
    if (!productId) {
      return NextResponse.json(
        { error: "productId is required.", code: "VALIDATION" },
        { status: 400 }
      );
    }
    const result = await resolveGroupedPowerSelection({
      productId,
      sph: Number(body?.sph),
      cyl: Number(body?.cyl),
      axis:
        body?.axis == null || body.axis === ""
          ? null
          : Number(body.axis),
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ProductSkuGroupError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          messages: error.messages,
        },
        { status: error.status }
      );
    }
    console.error("POST resolve-selection", error);
    return NextResponse.json(
      { error: "Could not resolve power selection." },
      { status: 500 }
    );
  }
}
