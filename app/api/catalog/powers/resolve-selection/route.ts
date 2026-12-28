import { NextRequest, NextResponse } from "next/server";
import { resolveGroupedPowerSelection } from "@/app/lib/catalog/product-sku-group-resolve";
import { ProductSkuGroupError } from "@/app/lib/catalog/product-sku-group-errors";

// POST /api/catalog/powers/resolve-selection
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const productId = String(body?.productId ?? "").trim();
    if (!productId || productId.length > 64) {
      return NextResponse.json(
        { error: "productId is required.", code: "VALIDATION" },
        { status: 400 }
      );
    }
    const sph = Number(body?.sph);
    const cyl = Number(body?.cyl);
    const axis =
      body?.axis == null || body.axis === "" ? null : Number(body.axis);
    const addition =
      body?.addition == null || body.addition === ""
        ? null
        : Number(body.addition);
    const eye =
      body?.eye == null || String(body.eye).trim() === ""
        ? null
        : String(body.eye).trim();
    const groupId =
      body?.groupId == null || String(body.groupId).trim() === ""
        ? null
        : String(body.groupId).trim();
    const rangeKey =
      body?.rangeKey == null || String(body.rangeKey).trim() === ""
        ? null
        : String(body.rangeKey).trim();
    if (!Number.isFinite(sph) || !Number.isFinite(cyl) || (axis !== null && !Number.isFinite(axis))) {
      return NextResponse.json(
        { error: "sph, cyl (and axis when provided) must be finite numbers.", code: "VALIDATION" },
        { status: 400 }
      );
    }
    if (addition !== null && !Number.isFinite(addition)) {
      return NextResponse.json(
        { error: "addition must be a finite number.", code: "VALIDATION" },
        { status: 400 }
      );
    }
    const noAddition = body?.noAddition === true;
    if (noAddition && addition !== null) {
      return NextResponse.json(
        { error: "Send either addition or noAddition, not both.", code: "VALIDATION" },
        { status: 400 }
      );
    }
    const result = await resolveGroupedPowerSelection({
      noAddition,
      productId,
      sph,
      cyl,
      axis,
      groupId,
      rangeKey,
      addition,
      eye,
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
