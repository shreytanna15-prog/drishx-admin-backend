import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "../../../../../../lib/session-auth";
import {
  skuGroupActor,
  updateProductSkuGroupPrice,
} from "../../../../../../lib/catalog/product-sku-group-crud";
import { ProductSkuGroupError } from "../../../../../../lib/catalog/product-sku-group-errors";

type Ctx = { params: Promise<{ groupId: string }> };

// PATCH /api/admin/catalog/sku-groups/:groupId/price
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;
  if (auth.session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const { groupId } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const group = await updateProductSkuGroupPrice(
      groupId,
      Number(body?.sellingPrice),
      skuGroupActor(auth.session.userId, req)
    );
    return NextResponse.json({ group });
  } catch (error) {
    if (error instanceof ProductSkuGroupError) {
      return NextResponse.json(
        { error: error.message, code: error.code, messages: error.messages },
        { status: error.status }
      );
    }
    console.error("PATCH sku-group price", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
