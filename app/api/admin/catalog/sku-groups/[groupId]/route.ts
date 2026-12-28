import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "../../../../../lib/session-auth";
import {
  deleteProductSkuGroupById,
  getProductSkuGroupById,
  upsertProductSkuGroup, skuGroupActor } from "../../../../../lib/catalog/product-sku-group-crud";
import { ProductSkuGroupError } from "../../../../../lib/catalog/product-sku-group-errors";

function requireAdmin(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return { error: auth.error };
  if (auth.session.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session: auth.session };
}

function errorResponse(error: unknown, label: string) {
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
  console.error(label, error);
  return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
}

type Ctx = { params: Promise<{ groupId: string }> };

// GET /api/admin/catalog/sku-groups/:groupId
export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const { groupId } = await ctx.params;
    const group = await getProductSkuGroupById(groupId);
    return NextResponse.json({ group });
  } catch (error) {
    return errorResponse(error, "GET sku-group");
  }
}

// PUT /api/admin/catalog/sku-groups/:groupId
export async function PUT(req: NextRequest, ctx: Ctx) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const { groupId } = await ctx.params;
    const existing = await getProductSkuGroupById(groupId);
    const body = await req.json();
    const memberVariantIds = Array.isArray(body?.memberVariantIds)
      ? body.memberVariantIds.map((x: unknown) => String(x ?? "").trim()).filter(Boolean)
      : [];
    const group = await upsertProductSkuGroup({
      productId: existing.productId,
      groupId,
      name:
        body?.name === undefined
          ? existing.name
          : body.name != null
            ? String(body.name)
            : null,
      sellingPrice: Number(body?.sellingPrice),
      primaryVariantId:
        body?.primaryVariantId != null && String(body.primaryVariantId).trim()
          ? String(body.primaryVariantId).trim()
          : null,
      memberVariantIds,
      actor: skuGroupActor(auth.session.userId, req),
    });
    return NextResponse.json({ group });
  } catch (error) {
    return errorResponse(error, "PUT sku-group");
  }
}

// DELETE /api/admin/catalog/sku-groups/:groupId
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const { groupId } = await ctx.params;
    const result = await deleteProductSkuGroupById(groupId, skuGroupActor(auth.session.userId, req));
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error, "DELETE sku-group");
  }
}
