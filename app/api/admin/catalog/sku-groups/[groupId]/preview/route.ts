import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "../../../../../../lib/session-auth";
import { getProductSkuGroupById } from "../../../../../../lib/catalog/product-sku-group-crud";
import { previewProductSkuGroup } from "../../../../../../lib/catalog/product-sku-group-preview";
import { ProductSkuGroupError } from "../../../../../../lib/catalog/product-sku-group-errors";

function requireAdmin(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return { error: auth.error };
  if (auth.session.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session: auth.session };
}

type Ctx = { params: Promise<{ groupId: string }> };

// GET /api/admin/catalog/sku-groups/:groupId/preview?memberVariantIds=a,b
export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const { groupId } = await ctx.params;
    const group = await getProductSkuGroupById(groupId);
    const raw = req.nextUrl.searchParams.get("memberVariantIds");
    const memberVariantIds = raw
      ? raw.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;
    const preview = await previewProductSkuGroup(
      group.productId,
      memberVariantIds,
      groupId
    );
    return NextResponse.json(preview);
  } catch (error) {
    if (error instanceof ProductSkuGroupError) {
      return NextResponse.json(
        { error: error.message, code: error.code, messages: error.messages },
        { status: error.status }
      );
    }
    console.error("GET sku-groups/preview", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
