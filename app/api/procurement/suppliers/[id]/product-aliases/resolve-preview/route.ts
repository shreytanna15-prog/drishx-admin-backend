import { NextRequest, NextResponse } from "next/server";
import {
  requireSupplierView,
  readJsonBody,
  supplierErrorResponse,
} from "@/app/lib/suppliers";
import {
  resolvePreview,
  SupplierCatalogMapError,
} from "@/app/lib/supplier-catalog-map";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/procurement/suppliers/:id/product-aliases/resolve-preview
 * Body: { titles: string[] }
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const gate = await requireSupplierView(req);
  if ("error" in gate) return gate.error;

  try {
    const { id } = await ctx.params;
    const body = (await readJsonBody(req)) as { titles?: unknown };
    const titles = Array.isArray(body.titles)
      ? body.titles.map((t) => String(t ?? ""))
      : [];
    const result = await resolvePreview({ supplierId: id, titles });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SupplierCatalogMapError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return supplierErrorResponse(error, "POST resolve-preview");
  }
}
