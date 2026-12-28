import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { actorFromSession, buildAuditRequestContext } from "@/app/lib/audit";
import {
  batchStartCatalogStockCheckSheets,
  CatalogStockCheckError,
  listCatalogStockCheckSessions,
  startCatalogStockCheck,
} from "@/app/lib/catalog/catalog-stock-check";

function requireAdmin(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return { error: auth.error };
  if (auth.session.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session: auth.session };
}

/** GET /api/admin/stock/check-sessions */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const sp = req.nextUrl.searchParams;
    const statusesRaw = sp.get("statuses");
    const statuses = statusesRaw
      ? statusesRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : null;
    const data = await listCatalogStockCheckSessions({
      status: sp.get("status") ?? undefined,
      statuses,
      activeOnly: sp.get("activeOnly") === "1" || sp.get("activeOnly") === "true",
      productId: sp.get("productId"),
      page: Number(sp.get("page") ?? 1) || 1,
      limit: Number(sp.get("limit") ?? 20) || 20,
    });
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof CatalogStockCheckError) {
      return NextResponse.json(
        { error: error.message, code: error.code, details: error.details },
        { status: error.status }
      );
    }
    console.error("GET /api/admin/stock/check-sessions", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * POST /api/admin/stock/check-sessions — start freeze.
 * Sheet-scoped: { productId, seedVariantId } or batch { sheets: [{ productId, variantId }] }.
 * Legacy: { productId } whole product, or { powerIds }.
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const actor = actorFromSession(auth.session);
    const request = buildAuditRequestContext(req);
    const notes = typeof body?.notes === "string" ? body.notes : null;

    if (Array.isArray(body?.sheets)) {
      const sheets = body!.sheets
        .map((raw) => {
          const row = (raw ?? {}) as Record<string, unknown>;
          return {
            productId: String(row.productId ?? "").trim(),
            variantId: String(row.variantId ?? row.seedVariantId ?? "").trim(),
            expectedGroupKey:
              typeof row.expectedGroupKey === "string" ? row.expectedGroupKey : null,
          };
        })
        .filter((s) => s.productId && s.variantId);
      if (sheets.length === 0) {
        return NextResponse.json(
          { error: "sheets must include productId and variantId.", code: "VALIDATION" },
          { status: 400 }
        );
      }
      const batch = await batchStartCatalogStockCheckSheets({
        sheets,
        notes,
        actor,
        request,
      });
      return NextResponse.json(batch, { status: 201 });
    }

    const powerIds = Array.isArray(body?.powerIds)
      ? body!.powerIds.map((x) => String(x))
      : null;
    const seedVariantId =
      typeof body?.seedVariantId === "string"
        ? body.seedVariantId
        : typeof body?.variantId === "string"
          ? body.variantId
          : null;
    const session = await startCatalogStockCheck({
      productId: typeof body?.productId === "string" ? body.productId : null,
      seedVariantId,
      expectedGroupKey:
        typeof body?.expectedGroupKey === "string" ? body.expectedGroupKey : null,
      powerIds,
      wholeProduct: body?.wholeProduct === true,
      notes,
      actor,
      request,
    });
    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    if (error instanceof CatalogStockCheckError) {
      return NextResponse.json(
        { error: error.message, code: error.code, details: error.details },
        { status: error.status }
      );
    }
    console.error("POST /api/admin/stock/check-sessions", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
