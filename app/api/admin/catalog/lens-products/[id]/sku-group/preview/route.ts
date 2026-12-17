import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "../../../../../../../lib/session-auth";
import { previewProductSkuGroup } from "../../../../../../../lib/catalog/product-sku-group-preview";
import { ProductSkuGroupError } from "../../../../../../../lib/catalog/product-sku-group-errors";

function requireAdmin(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return { error: auth.error };
  if (auth.session.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session: auth.session };
}

type Ctx = { params: Promise<{ id: string }> };

// GET /api/admin/catalog/lens-products/:id/sku-group/preview?memberVariantIds=a,b
export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const { id } = await ctx.params;
    const raw = req.nextUrl.searchParams.get("memberVariantIds");
    const memberVariantIds = raw
      ? raw.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;
    const preview = await previewProductSkuGroup(id, memberVariantIds);
    return NextResponse.json(preview);
  } catch (error) {
    if (error instanceof ProductSkuGroupError) {
      return NextResponse.json(
        { error: error.message, code: error.code, messages: error.messages },
        { status: error.status }
      );
    }
    console.error("GET sku-group/preview", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
