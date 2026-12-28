import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "../../../lib/session-auth";
import { CatalogOrderStockError } from "../../../lib/catalog/catalog-order-stock";
import { LensType } from "@prisma/client";
import { CartLineType } from "../../../lib/cart-line-type";
import { prisma } from "../../../lib/prisma";
import {
  BULK_CART_MAX_LINES,
  bulkUpsertCartReservations,
  type UpsertCartReservationInput,
} from "../../../lib/cart-reservations";
import { assertLegacySelfServeAllowed } from "../../../lib/catalog/catalog-order-feature-flags";
import {
  loadSkuGroupIdentityByPower,
  type SkuGroupIdentity,
} from "../../../lib/catalog/product-sku-group-identity";

const CART_SUPPORTED_LENS_TYPES: LensType[] = [
  LensType.SINGLE_VISION,
  LensType.KRYPTOK,
  LensType.PROGRESSIVE,
];

function parseLensType(value: unknown): LensType | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  if (normalized === "SINGLE VISION" || normalized === "SINGLE_VISION") {
    return LensType.SINGLE_VISION;
  }
  if (normalized === "KRYPTOK") return LensType.KRYPTOK;
  if (normalized === "PROGRESSIVE") return LensType.PROGRESSIVE;
  return Object.values(LensType).includes(normalized as LensType)
    ? (normalized as LensType)
    : null;
}

function parseCartLineType(value: unknown): CartLineType | null {
  return value === CartLineType.WHOLESALE || value === CartLineType.RETAIL
    ? value
    : null;
}

function familyToLensType(code: string): LensType | null {
  if (code === "SV") return LensType.SINGLE_VISION;
  if (code === "KT") return LensType.KRYPTOK;
  if (code === "V2") return LensType.PROGRESSIVE;
  return null;
}

async function parseBulkLine(
  raw: unknown,
  actingUserId: string,
  actorRole: string,
  groupsByPower: Map<string, SkuGroupIdentity>
): Promise<
  | { ok: true; line: UpsertCartReservationInput }
  | { ok: false; error: string; code?: string; status?: number }
> {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Invalid cart line." };
  }

  const line = raw as Record<string, unknown>;
  const powerId =
    typeof line.lensProductPowerId === "string"
      ? line.lensProductPowerId.trim()
      : "";
  const cartLineKey =
    typeof line.cartLineKey === "string" ? line.cartLineKey.trim() : null;
  const quantity = Number(line.quantity);
  const lineType = parseCartLineType(line.lineType) ?? CartLineType.RETAIL;

  if (!cartLineKey || !Number.isInteger(quantity) || quantity < 1) {
    return {
      ok: false,
      error:
        "Each line requires cartLineKey, quantity, and either lensProductPowerId or legacy lensType+lensId+unitPrice.",
    };
  }

  if (powerId) {
    const leaf = await prisma.lensProductPower.findUnique({
      where: { id: powerId },
      include: {
        lensProductVariant: {
          select: {
            name: true,
            sellingPrice: true,
            product: { select: { family: { select: { code: true, name: true } } } },
          },
        },
      },
    });
    if (!leaf) {
      return { ok: false, error: "Catalog stock leaf not found.", status: 404 };
    }
    const mappedType = familyToLensType(
      leaf.lensProductVariant.product.family.code
    );
    if (!mappedType) {
      return {
        ok: false,
        error: "Unsupported catalog family for cart.",
        code: "FAMILY_UNSUPPORTED",
        status: 400,
      };
    }
    const skuGroup = groupsByPower.get(powerId);
    const unitPrice = skuGroup?.sellingPrice ?? Number(leaf.lensProductVariant.sellingPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      return { ok: false, error: "Catalog power is not priced." };
    }
    return {
      ok: true,
      line: {
        userId: actingUserId,
        lensType: mappedType,
        lensId: null,
        cartLineKey,
        quantity,
        unitPrice,
        lineType,
        lensProductPowerId: powerId,
        sph: Number(leaf.sph),
        cyl: Number(leaf.cyl),
        add: line.add !== undefined && line.add !== null ? Number(line.add) : null,
        axis:
          line.axis !== undefined && line.axis !== null
            ? Number(line.axis)
            : null,
        eye: typeof line.eye === "string" ? line.eye : null,
        brand: leaf.lensProductVariant.name,
        coating: typeof line.coating === "string" ? line.coating : null,
        item: skuGroup?.label ?? leaf.lensProductVariant.name,
        lensTypeLabel: leaf.lensProductVariant.product.family.name,
      },
    };
  }

  const lensType = parseLensType(line.lensType);
  const lensId = typeof line.lensId === "string" ? line.lensId : null;
  const unitPrice = Number(line.unitPrice);

  if (!lensType || !lensId || !Number.isFinite(unitPrice) || unitPrice < 0) {
    return {
      ok: false,
      error:
        "Legacy lines require lensType, lensId, cartLineKey, quantity, and unitPrice. Cutover SV/KT/V2 lines must send lensProductPowerId.",
    };
  }

  if (!CART_SUPPORTED_LENS_TYPES.includes(lensType)) {
    return { ok: false, error: "Unsupported lens type for cart." };
  }

  try {
    assertLegacySelfServeAllowed(actorRole, "cart");
  } catch (err) {
    return {
      ok: false,
      error: (err as Error).message,
      code: (err as { code?: string }).code,
      status: (err as { status?: number }).status,
    };
  }

  return {
    ok: true,
    line: {
      userId: actingUserId,
      lensType,
      lensId,
      cartLineKey,
      quantity,
      unitPrice,
      lineType,
      sph: line.sph !== undefined && line.sph !== null ? Number(line.sph) : null,
      cyl: line.cyl !== undefined && line.cyl !== null ? Number(line.cyl) : null,
      add: line.add !== undefined && line.add !== null ? Number(line.add) : null,
      axis:
        line.axis !== undefined && line.axis !== null ? Number(line.axis) : null,
      eye: typeof line.eye === "string" ? line.eye : null,
      brand: typeof line.brand === "string" ? line.brand : null,
      coating: typeof line.coating === "string" ? line.coating : null,
      item: typeof line.item === "string" ? line.item : null,
      lensTypeLabel:
        typeof line.lensTypeLabel === "string" ? line.lensTypeLabel : null,
    },
  };
}

// POST /api/cart/bulk — add or replace many cart lines in one SQL upsert
export async function POST(req: NextRequest) {
  const { session, error } = getSessionOrUnauthorized(req);
  if (!session) {
    return error;
  }

  try {
    const body = await req.json();
    const actingUserId =
      session.role === "CUSTOMER"
        ? session.userId
        : session.role === "ADMIN" || session.role === "EMPLOYEE"
          ? typeof body?.userId === "string" && body.userId.trim()
            ? body.userId.trim()
            : null
          : null;

    if (!actingUserId) {
      return NextResponse.json(
        { error: "Customer userId is required." },
        { status: 400 }
      );
    }

    const rawLines = Array.isArray(body?.lines) ? body.lines : null;
    if (!rawLines || rawLines.length === 0) {
      return NextResponse.json(
        { error: "lines array is required." },
        { status: 400 }
      );
    }

    if (rawLines.length > BULK_CART_MAX_LINES) {
      return NextResponse.json(
        {
          error: `Cannot add more than ${BULK_CART_MAX_LINES} cart lines at once.`,
        },
        { status: 400 }
      );
    }

    const groupsByPower = await loadSkuGroupIdentityByPower(
      rawLines.flatMap((raw: { lensProductPowerId?: unknown } | null) =>
        typeof raw?.lensProductPowerId === "string" && raw.lensProductPowerId.trim()
          ? [raw.lensProductPowerId.trim()]
          : []
      )
    );
    const lines: UpsertCartReservationInput[] = [];
    for (const raw of rawLines) {
      const parsed = await parseBulkLine(raw, actingUserId, session.role, groupsByPower);
      if (!parsed.ok) {
        return NextResponse.json(
          { error: parsed.error, code: parsed.code },
          { status: parsed.status ?? 400 }
        );
      }
      lines.push(parsed.line);
    }

    await bulkUpsertCartReservations(lines, {
      releaseExpired: false,
      skipReturnRows: lines.length > 1,
    });

    return NextResponse.json({
      count: lines.length,
      message: `Added ${lines.length} item(s) to cart.`,
    });
  } catch (error) {
    if (error instanceof CatalogOrderStockError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message =
      error instanceof Error ? error.message : "Failed to update cart.";
    console.error("POST /api/cart/bulk error:", error);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
