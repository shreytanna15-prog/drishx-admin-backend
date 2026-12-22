import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { requireStaffPermission } from "@/app/lib/staff-access";
import { resolveLegacyPower } from "@/app/lib/catalog/legacy-power-resolve";

// GET /api/staff/catalog/legacy-resolve?lensId=&lensType=&orderId=
// Staff: maps a legacy lens id (old orders) onto the catalog identity.
export async function GET(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;

  const gate = await requireStaffPermission(auth.session, "inventory.view");
  if ("error" in gate) return gate.error;

  const sp = req.nextUrl.searchParams;
  const lensId = sp.get("lensId")?.trim();
  if (!lensId) {
    return NextResponse.json(
      { error: "lensId is required.", code: "VALIDATION" },
      { status: 400 }
    );
  }

  try {
    const resolved = await resolveLegacyPower({
      lensId,
      lensType: sp.get("lensType"),
      orderId: sp.get("orderId"),
    });
    if (!resolved) {
      return NextResponse.json(
        { error: "Lens not mapped to the catalog.", code: "NOT_FOUND" },
        { status: 404 }
      );
    }
    return NextResponse.json(resolved);
  } catch (error) {
    console.error("GET /api/staff/catalog/legacy-resolve", error);
    return NextResponse.json({ error: "Resolve unavailable." }, { status: 500 });
  }
}
