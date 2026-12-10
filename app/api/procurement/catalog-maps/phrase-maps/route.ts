import { NextRequest, NextResponse } from "next/server";
import { buildAuditRequestContext } from "@/app/lib/audit";
import {
  requireSupplierEdit,
  requireSupplierView,
  readJsonBody,
  supplierErrorResponse,
} from "@/app/lib/suppliers";
import {
  listPhraseMaps,
  SupplierCatalogMapError,
  unknownPhrasesForSupplier,
  upsertPhraseMap,
  type PhraseTargetInput,
} from "@/app/lib/supplier-catalog-map";
import { SupplierPhraseTargetType } from "@prisma/client";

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
 * GET /api/procurement/catalog-maps/phrase-maps
 * ?supplierId= optional; ?unknown=1 for unknown tokens (requires supplierId);
 * includeGlobal defaults true when listing.
 */
export async function GET(req: NextRequest) {
  const gate = await requireSupplierView(req);
  if ("error" in gate) return gate.error;

  try {
    const sp = req.nextUrl.searchParams;
    const supplierId = sp.get("supplierId");
    if (sp.get("unknown") === "1") {
      if (!supplierId) {
        return NextResponse.json(
          { error: "supplierId is required for unknown phrases.", code: "VALIDATION" },
          { status: 400 }
        );
      }
      const items = await unknownPhrasesForSupplier(supplierId);
      return NextResponse.json({ items, canEdit: gate.canEdit });
    }
    const result = await listPhraseMaps({
      supplierId: supplierId || null,
      includeGlobal: sp.get("includeGlobal") !== "0",
      q: sp.get("q"),
      page: Number(sp.get("page") || 1) || 1,
      pageSize: Number(sp.get("pageSize") || 50) || 50,
    });
    return NextResponse.json({ ...result, canEdit: gate.canEdit });
  } catch (error) {
    return mapError(error, "GET catalog-maps/phrase-maps");
  }
}

/**
 * POST /api/procurement/catalog-maps/phrase-maps
 * Body: { externalPhrase, targets, supplierId?, global?, active? }
 * When supplierIds[] is provided, creates the same phrase for each (or global once).
 */
export async function POST(req: NextRequest) {
  const gate = await requireSupplierEdit(req);
  if ("error" in gate) return gate.error;

  try {
    const body = (await readJsonBody(req)) as {
      externalPhrase?: string;
      targets?: Array<{
        targetType?: string;
        targetId?: string | null;
        tagCode?: string | null;
      }>;
      supplierId?: string | null;
      supplierIds?: unknown;
      global?: boolean;
      active?: boolean;
    };
    const request = buildAuditRequestContext(req);
    const phrase = String(body.externalPhrase ?? "").trim();
    const rawTargets = Array.isArray(body.targets) ? body.targets : [];
    const targets: PhraseTargetInput[] = rawTargets.map((t) => ({
      targetType: t.targetType as SupplierPhraseTargetType,
      targetId: t.targetId,
      tagCode: t.tagCode,
    }));

    if (body.global) {
      const row = await upsertPhraseMap({
        supplierId: null,
        externalPhrase: phrase,
        targets,
        active: body.active,
        actor: gate.actor,
        request,
      });
      return NextResponse.json({ phrases: [row], count: 1 });
    }

    const ids = Array.isArray(body.supplierIds)
      ? body.supplierIds.map((id) => String(id ?? "")).filter(Boolean)
      : body.supplierId
        ? [body.supplierId]
        : [];
    if (!ids.length) {
      return NextResponse.json(
        {
          error: "Provide supplierId(s) or set global: true.",
          code: "VALIDATION",
        },
        { status: 400 }
      );
    }
    const phrases = [];
    for (const supplierId of ids) {
      phrases.push(
        await upsertPhraseMap({
          supplierId,
          externalPhrase: phrase,
          targets,
          active: body.active,
          actor: gate.actor,
          request,
        })
      );
    }
    return NextResponse.json({ phrases, count: phrases.length });
  } catch (error) {
    return mapError(error, "POST catalog-maps/phrase-maps");
  }
}
