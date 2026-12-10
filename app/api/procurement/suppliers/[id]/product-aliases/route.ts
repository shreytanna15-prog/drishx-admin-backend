import { NextRequest, NextResponse } from "next/server";
import { SupplierProductAliasStatus } from "@prisma/client";
import { buildAuditRequestContext } from "@/app/lib/audit";
import {
  requireSupplierEdit,
  requireSupplierView,
  readJsonBody,
  supplierErrorResponse,
} from "@/app/lib/suppliers";
import {
  ensureAndIgnoreAliasByTitle,
  ensureAndMapAliasByTitle,
  listProductAliases,
  SupplierCatalogMapError,
  upsertAliasesFromTitles,
} from "@/app/lib/supplier-catalog-map";

type Ctx = { params: Promise<{ id: string }> };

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
 * GET /api/procurement/suppliers/:id/product-aliases
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  const gate = await requireSupplierView(req);
  if ("error" in gate) return gate.error;

  try {
    const { id } = await ctx.params;
    const sp = req.nextUrl.searchParams;
    const statusRaw = sp.get("status");
    const status =
      statusRaw &&
      Object.values(SupplierProductAliasStatus).includes(
        statusRaw as SupplierProductAliasStatus
      )
        ? (statusRaw as SupplierProductAliasStatus)
        : null;
    const result = await listProductAliases({
      supplierId: id,
      status,
      q: sp.get("q"),
      page: Number(sp.get("page") || 1) || 1,
      pageSize: Number(sp.get("pageSize") || sp.get("limit") || 50) || 50,
    });
    return NextResponse.json({ ...result, canEdit: gate.canEdit });
  } catch (error) {
    return mapError(error, "GET product-aliases");
  }
}

/**
 * POST /api/procurement/suppliers/:id/product-aliases
 * Body variants:
 * - { titles: string[] } — bulk import UNMAPPED aliases
 * - { action: "map", externalName, lensProductVariantId, lensProductId?, notes? }
 * - { action: "ignore", externalName, notes? }
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const gate = await requireSupplierEdit(req);
  if ("error" in gate) return gate.error;

  try {
    const { id } = await ctx.params;
    const body = (await readJsonBody(req)) as {
      titles?: unknown;
      action?: string;
      externalName?: string;
      lensProductVariantId?: string;
      lensProductId?: string | null;
      notes?: string | null;
    };
    const request = buildAuditRequestContext(req);
    const action = String(body.action ?? "").toLowerCase();

    if (action === "map") {
      if (!body.externalName?.trim() || !body.lensProductVariantId?.trim()) {
        return NextResponse.json(
          {
            error: "externalName and lensProductVariantId are required.",
            code: "VALIDATION",
          },
          { status: 400 }
        );
      }
      const alias = await ensureAndMapAliasByTitle({
        supplierId: id,
        externalName: body.externalName,
        lensProductVariantId: body.lensProductVariantId.trim(),
        lensProductId: body.lensProductId,
        notes: body.notes,
        actor: gate.actor,
        request,
      });
      return NextResponse.json({ alias });
    }

    if (action === "ignore") {
      if (!body.externalName?.trim()) {
        return NextResponse.json(
          { error: "externalName is required.", code: "VALIDATION" },
          { status: 400 }
        );
      }
      const alias = await ensureAndIgnoreAliasByTitle({
        supplierId: id,
        externalName: body.externalName,
        notes: body.notes,
        actor: gate.actor,
        request,
      });
      return NextResponse.json({ alias });
    }

    const titles = Array.isArray(body.titles)
      ? body.titles.map((t) => String(t ?? ""))
      : [];
    const result = await upsertAliasesFromTitles({
      supplierId: id,
      titles,
      actor: gate.actor,
      request,
    });
    return NextResponse.json(result);
  } catch (error) {
    return mapError(error, "POST product-aliases");
  }
}
