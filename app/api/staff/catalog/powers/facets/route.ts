import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { requireStaffPermission } from "@/app/lib/staff-access";
import { listCatalogFacets } from "@/app/lib/catalog/catalog-facets";

// GET /api/staff/catalog/powers/facets?family=
// Staff: same chip payload as the legacy /api/lenses/coatings, including inactive.
export async function GET(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;

  const gate = await requireStaffPermission(auth.session, "inventory.view");
  if ("error" in gate) return gate.error;

  try {
    const family = req.nextUrl.searchParams.get("family");
    const facets = await listCatalogFacets({ family, includeInactive: true });
    return NextResponse.json(facets);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Invalid family.") {
      return NextResponse.json(
        { error: message, code: "INVALID_FAMILY" },
        { status: 400 }
      );
    }
    console.error("GET /api/staff/catalog/powers/facets", error);
    return NextResponse.json({ error: "Facets unavailable." }, { status: 500 });
  }
}
