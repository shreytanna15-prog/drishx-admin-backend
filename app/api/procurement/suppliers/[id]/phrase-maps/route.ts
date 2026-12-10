import { NextRequest, NextResponse } from "next/server";
import { SupplierPhraseTargetType } from "@prisma/client";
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
 * GET /api/procurement/suppliers/:id/phrase-maps
 * ?unknown=1 → frequency list of unknown tokens from UNMAPPED titles
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  const gate = await requireSupplierView(req);
  if ("error" in gate) return gate.error;

  try {
    const { id } = await ctx.params;
    const sp = req.nextUrl.searchParams;
    if (sp.get("unknown") === "1") {
      const items = await unknownPhrasesForSupplier(id);
      return NextResponse.json({ items, canEdit: gate.canEdit });
    }
    const result = await listPhraseMaps({
      supplierId: id,
      includeGlobal: sp.get("includeGlobal") !== "0",
      q: sp.get("q"),
      page: Number(sp.get("page") || 1) || 1,
      pageSize: Number(sp.get("pageSize") || 50) || 50,
    });
    return NextResponse.json({ ...result, canEdit: gate.canEdit });
  } catch (error) {
    return mapError(error, "GET phrase-maps");
  }
}

/**
 * POST /api/procurement/suppliers/:id/phrase-maps
 * Body: { externalPhrase, targets: [{ targetType, targetId?, tagCode? }], active?, global? }
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const gate = await requireSupplierEdit(req);
  if ("error" in gate) return gate.error;

  try {
    const { id } = await ctx.params;
    const body = (await readJsonBody(req)) as {
      externalPhrase?: string;
      targets?: Array<{
        targetType?: string;
        targetId?: string | null;
        tagCode?: string | null;
      }>;
      active?: boolean;
      global?: boolean;
    };

    const targets: PhraseTargetInput[] = (body.targets ?? []).map((t) => {
      const targetType = String(t.targetType ?? "").toUpperCase() as SupplierPhraseTargetType;
      if (!Object.values(SupplierPhraseTargetType).includes(targetType)) {
        throw new SupplierCatalogMapError(
          `Invalid targetType "${t.targetType}".`,
          400,
          "VALIDATION"
        );
      }
      return {
        targetType,
        targetId: t.targetId,
        tagCode: t.tagCode,
      };
    });

    const phrase = await upsertPhraseMap({
      supplierId: body.global ? null : id,
      externalPhrase: String(body.externalPhrase ?? ""),
      targets,
      active: body.active,
      actor: gate.actor,
      request: buildAuditRequestContext(req),
    });
    return NextResponse.json({ phrase });
  } catch (error) {
    return mapError(error, "POST phrase-maps");
  }
}
