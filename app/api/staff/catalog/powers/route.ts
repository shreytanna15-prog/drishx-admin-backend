import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { requireStaffPermission } from "@/app/lib/staff-access";
import { listStaffCatalogPowers } from "@/app/lib/catalog/staff-catalog";
import { parsePowerShapeFilter } from "@/app/lib/lens-power-shape-filter";

// GET /api/staff/catalog/powers?type=&search=&coating=&powerShape=&page=&limit=
// Staff: full stock rows (cost, quantity, inactive) for inventory / purchase-stock.
export async function GET(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;

  const gate = await requireStaffPermission(auth.session, "inventory.view");
  if ("error" in gate) return gate.error;

  try {
    const sp = req.nextUrl.searchParams;
    const result = await listStaffCatalogPowers({
      type: sp.get("type") ?? undefined,
      search: sp.get("search") ?? undefined,
      coating: sp.get("coating") ?? undefined,
      powerShape: parsePowerShapeFilter(sp.get("powerShape")) ?? undefined,
      page: Number(sp.get("page") ?? 1),
      limit: Number(sp.get("limit") ?? 21),
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Unsupported catalog family.") {
      return NextResponse.json(
        { error: message, code: "FAMILY_UNSUPPORTED" },
        { status: 400 }
      );
    }
    console.error("GET /api/staff/catalog/powers", error);
    return NextResponse.json({ error: "Catalog unavailable." }, { status: 500 });
  }
}
