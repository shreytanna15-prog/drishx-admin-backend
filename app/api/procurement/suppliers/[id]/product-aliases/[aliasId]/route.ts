import { NextRequest, NextResponse } from "next/server";
import { buildAuditRequestContext } from "@/app/lib/audit";
import {
  requireSupplierEdit,
  readJsonBody,
  supplierErrorResponse,
} from "@/app/lib/suppliers";
import {
  ignoreProductAlias,
  mapProductAlias,
  SupplierCatalogMapError,
  unmapProductAlias,
} from "@/app/lib/supplier-catalog-map";

type Ctx = { params: Promise<{ id: string; aliasId: string }> };

function mapError(error: unknown, route: string) {
  if (error instanceof SupplierCatalogMapError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }
  return supplierErrorResponse(error, route);
}

/**
 * PATCH /api/procurement/suppliers/:id/product-aliases/:aliasId
 * Body: { action: "map"|"ignore"|"unmap", lensProductVariantId?, lensProductId?, notes? }
 */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const gate = await requireSupplierEdit(req);
  if ("error" in gate) return gate.error;

  try {
    const { id, aliasId } = await ctx.params;
    const body = (await readJsonBody(req)) as {
      action?: string;
      lensProductVariantId?: string;
      lensProductId?: string | null;
      notes?: string | null;
    };
    const action = String(body.action ?? "").toLowerCase();
    const request = buildAuditRequestContext(req);

    if (action === "map") {
      if (!body.lensProductVariantId?.trim()) {
        return NextResponse.json(
          { error: "lensProductVariantId is required to map.", code: "VALIDATION" },
          { status: 400 }
        );
      }
      const alias = await mapProductAlias({
        supplierId: id,
        aliasId,
        lensProductVariantId: body.lensProductVariantId.trim(),
        lensProductId: body.lensProductId,
        notes: body.notes,
        actor: gate.actor,
        request,
      });
      return NextResponse.json({ alias });
    }

    if (action === "ignore") {
      const alias = await ignoreProductAlias({
        supplierId: id,
        aliasId,
        notes: body.notes,
        actor: gate.actor,
        request,
      });
      return NextResponse.json({ alias });
    }

    if (action === "unmap") {
      const alias = await unmapProductAlias({
        supplierId: id,
        aliasId,
        actor: gate.actor,
        request,
      });
      return NextResponse.json({ alias });
    }

    return NextResponse.json(
      { error: 'action must be "map", "ignore", or "unmap".', code: "VALIDATION" },
      { status: 400 }
    );
  } catch (error) {
    return mapError(error, "PATCH product-aliases/[aliasId]");
  }
}
