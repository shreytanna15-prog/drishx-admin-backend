import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "../../../../../../lib/session-auth";
import { activateProductSkuGroupById, skuGroupActor } from "../../../../../../lib/catalog/product-sku-group-crud";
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

// POST /api/admin/catalog/sku-groups/:groupId/activate
export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const { groupId } = await ctx.params;
    const group = await activateProductSkuGroupById(groupId, skuGroupActor(auth.session.userId, req));
    return NextResponse.json({ group });
  } catch (error) {
    if (error instanceof ProductSkuGroupError) {
      return NextResponse.json(
        {
          error: error.code === "GROUP_NOT_ACTIVATABLE" ? error.code : error.message,
          code: error.code,
          messages: error.messages,
          collisions: error.collisions,
        },
        { status: error.status }
      );
    }
    console.error("POST sku-groups/activate", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
