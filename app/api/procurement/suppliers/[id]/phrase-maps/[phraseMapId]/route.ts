import { NextRequest, NextResponse } from "next/server";
import { buildAuditRequestContext } from "@/app/lib/audit";
import {
  requireSupplierEdit,
  supplierErrorResponse,
} from "@/app/lib/suppliers";
import {
  deletePhraseMap,
  SupplierCatalogMapError,
} from "@/app/lib/supplier-catalog-map";

type Ctx = { params: Promise<{ id: string; phraseMapId: string }> };

/**
 * DELETE /api/procurement/suppliers/:id/phrase-maps/:phraseMapId
 */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const gate = await requireSupplierEdit(req);
  if ("error" in gate) return gate.error;

  try {
    const { id, phraseMapId } = await ctx.params;
    await deletePhraseMap({
      phraseMapId,
      supplierId: id,
      actor: gate.actor,
      request: buildAuditRequestContext(req),
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof SupplierCatalogMapError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return supplierErrorResponse(error, "DELETE phrase-maps/[phraseMapId]");
  }
}
