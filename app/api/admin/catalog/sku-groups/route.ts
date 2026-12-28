import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import {
  listAllProductSkuGroups,
  type SkuGroupListStatus,
} from "@/app/lib/catalog/product-sku-group-crud";

// GET /api/admin/catalog/sku-groups?q=&status=all|active|draft&page=&limit=
export async function GET(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;
  if (auth.session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  const sp = req.nextUrl.searchParams;
  const status = (sp.get("status") || "all") as SkuGroupListStatus;
  if (status !== "all" && status !== "active" && status !== "draft") {
    return NextResponse.json(
      { error: "status must be all, active or draft.", code: "VALIDATION" },
      { status: 400 }
    );
  }
  try {
    const result = await listAllProductSkuGroups({
      q: sp.get("q") ?? undefined,
      status,
      page: sp.has("page") ? Number(sp.get("page")) : undefined,
      limit: sp.has("limit") ? Number(sp.get("limit")) : undefined,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("GET /api/admin/catalog/sku-groups", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
