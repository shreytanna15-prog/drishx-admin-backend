import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { requireStaffPermission } from "@/app/lib/staff-access";
import { resolveLegacyPower } from "@/app/lib/catalog/legacy-power-resolve";
import { selectableRangeFromVariant } from "@/app/lib/catalog/selectable-range";

// GET /api/staff/catalog/powers/selectable-range?lensId=&lensType=&orderId=
// Staff: SPH/CYL/ADD options for the replacement-power picker on an order line,
// derived from the catalog power range instead of the legacy lens tables.
export async function GET(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;

  const gate = await requireStaffPermission(auth.session, "inventory.view");
  if ("error" in gate) return gate.error;

  const sp = req.nextUrl.searchParams;
  const lensId = sp.get("lensId")?.trim();
  if (!lensId) {
    return NextResponse.json(
      { error: "lensId is required.", code: "VALIDATION" },
      { status: 400 }
    );
  }

  try {
    const resolved = await resolveLegacyPower({
      lensId,
      lensType: sp.get("lensType"),
      orderId: sp.get("orderId"),
    });
    if (!resolved) {
      return NextResponse.json(
        { error: "Lens not mapped to the catalog.", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    const power = await prisma.lensProductPower.findUnique({
      where: { id: resolved.powerId },
      select: {
        lensProductVariant: {
          select: {
            sphMin: true,
            sphMax: true,
            cylMin: true,
            cylMax: true,
            additionId: true,
            product: { select: { family: { select: { code: true } } } },
          },
        },
      },
    });
    if (!power) {
      return NextResponse.json(
        { error: "Lens not mapped to the catalog.", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    const variant = power.lensProductVariant;
    const range = selectableRangeFromVariant({
      familyCode: variant.product.family.code,
      sphMin: Number(variant.sphMin),
      sphMax: Number(variant.sphMax),
      cylMin: Number(variant.cylMin),
      cylMax: Number(variant.cylMax),
      hasAddition: Boolean(variant.additionId),
    });

    return NextResponse.json({
      ...range,
      powerId: resolved.powerId,
      productId: resolved.productId,
      source: resolved.source,
    });
  } catch (error) {
    console.error("GET /api/staff/catalog/powers/selectable-range", error);
    return NextResponse.json({ error: "Range unavailable." }, { status: 500 });
  }
}
