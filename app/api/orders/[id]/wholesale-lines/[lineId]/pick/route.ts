import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { requireStaffPermission } from "@/app/lib/staff-access";
import { employeeMayAccessOrder } from "@/app/lib/prescription-order-hold";
import { buildAuditRequestContext } from "@/app/lib/audit";
import { CatalogOrderStockError } from "@/app/lib/catalog/catalog-order-stock";
import { setCatalogWholesaleLinePickedQuantity } from "@/app/lib/order-inventory";
import { orderDetailInclude, serializeOrderDetail } from "@/app/lib/order-detail";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; lineId: string }> }
) {
  const { id, lineId } = await params;
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;
  const session = auth.session;
  if (session.role !== "ADMIN" && session.role !== "EMPLOYEE") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  if (session.role === "EMPLOYEE") {
    const gate = await requireStaffPermission(session, "orders.fulfill");
    if ("error" in gate) return gate.error;
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body.pickedQuantity !== "number" ||
      !Number.isInteger(body.pickedQuantity) || body.pickedQuantity < 0) {
    return NextResponse.json({ error: "Picked quantity must be a non-negative whole number." }, { status: 400 });
  }

  try {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    if (session.role === "EMPLOYEE" && !employeeMayAccessOrder({
      assignedToId: order.assignedToId,
      warehouseHold: order.warehouseHold,
      warehouseReleasedAt: order.warehouseReleasedAt,
    }, session.userId)) {
      return NextResponse.json({ error: "This order is not assigned to you or is held for admin release." }, { status: 403 });
    }

    await setCatalogWholesaleLinePickedQuantity(id, lineId, body.pickedQuantity, {
      actorUserId: session.userId,
      orderId: id,
      request: buildAuditRequestContext(req),
    });
    const updated = await prisma.order.findUnique({ where: { id }, include: orderDetailInclude });
    if (!updated) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    return NextResponse.json(await serializeOrderDetail(updated, session.role));
  } catch (error) {
    if (error instanceof CatalogOrderStockError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("PUT /api/orders/[id]/wholesale-lines/[lineId]/pick", error);
    return NextResponse.json({ error: "Could not update wholesale pick." }, { status: 500 });
  }
}
