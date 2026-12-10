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
  applyMapAcrossSuppliers,
  ensureAndIgnoreAliasByTitle,
  importTitlesAcrossSuppliers,
  listProductAliases,
  SupplierCatalogMapError,
} from "@/app/lib/supplier-catalog-map";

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
 * GET /api/procurement/catalog-maps/product-aliases
 * Cross-supplier list. Optional ?supplierId=
 */
export async function GET(req: NextRequest) {
  const gate = await requireSupplierView(req);
  if ("error" in gate) return gate.error;

  try {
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
      supplierId: sp.get("supplierId") || null,
      status,
      q: sp.get("q"),
      page: Number(sp.get("page") || 1) || 1,
      pageSize: Number(sp.get("pageSize") || sp.get("limit") || 50) || 50,
    });
    return NextResponse.json({ ...result, canEdit: gate.canEdit });
  } catch (error) {
    return mapError(error, "GET catalog-maps/product-aliases");
  }
}

/**
 * POST /api/procurement/catalog-maps/product-aliases
 * - { action: "import", supplierIds, titles }
 * - { action: "map", supplierIds, externalName, lensProductVariantId, ... }
 * - { action: "ignore", supplierIds, externalName }
 */
export async function POST(req: NextRequest) {
  const gate = await requireSupplierEdit(req);
  if ("error" in gate) return gate.error;

  try {
    const body = (await readJsonBody(req)) as {
      action?: string;
      supplierIds?: unknown;
      titles?: unknown;
      externalName?: string;
      lensProductVariantId?: string;
      lensProductId?: string | null;
      notes?: string | null;
    };
    const request = buildAuditRequestContext(req);
    const supplierIds = Array.isArray(body.supplierIds)
      ? body.supplierIds.map((id) => String(id ?? ""))
      : [];
    const action = String(body.action ?? "").toLowerCase();

    if (action === "import") {
      const titles = Array.isArray(body.titles)
        ? body.titles.map((t) => String(t ?? ""))
        : [];
      const result = await importTitlesAcrossSuppliers({
        supplierIds,
        titles,
        actor: gate.actor,
        request,
      });
      return NextResponse.json(result);
    }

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
      const result = await applyMapAcrossSuppliers({
        supplierIds,
        externalName: body.externalName,
        lensProductVariantId: body.lensProductVariantId.trim(),
        lensProductId: body.lensProductId,
        notes: body.notes,
        actor: gate.actor,
        request,
      });
      return NextResponse.json(result);
    }

    if (action === "ignore") {
      if (!body.externalName?.trim()) {
        return NextResponse.json(
          { error: "externalName is required.", code: "VALIDATION" },
          { status: 400 }
        );
      }
      if (!supplierIds.length) {
        return NextResponse.json(
          { error: "Select at least one supplier.", code: "VALIDATION" },
          { status: 400 }
        );
      }
      const aliases = [];
      for (const supplierId of supplierIds) {
        aliases.push(
          await ensureAndIgnoreAliasByTitle({
            supplierId,
            externalName: body.externalName,
            notes: body.notes,
            actor: gate.actor,
            request,
          })
        );
      }
      return NextResponse.json({ ignored: aliases.length, aliases });
    }

    return NextResponse.json(
      {
        error: 'action must be "import", "map", or "ignore".',
        code: "VALIDATION",
      },
      { status: 400 }
    );
  } catch (error) {
    return mapError(error, "POST catalog-maps/product-aliases");
  }
}
