import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "../../../../../lib/session-auth";
import { listUnhealthyActiveSkuGroups } from "../../../../../lib/catalog/product-sku-group-crud";

// GET /api/admin/catalog/sku-groups/health
// Active groups that would degrade to the legacy list (invalid/colliding).
export async function GET(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;
  if (auth.session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  try {
    const unhealthy = await listUnhealthyActiveSkuGroups();
    return NextResponse.json({ unhealthy, count: unhealthy.length });
  } catch (error) {
    console.error("GET sku-group health", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
