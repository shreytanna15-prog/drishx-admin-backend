import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { isAdminOrderNegotiationEnabled } from "@/app/lib/finance/admin-order-negotiate-feature-flags";
import { quoteAdminCatalogCart } from "@/app/lib/finance/quote-admin-catalog-cart";
import { NegotiatedPriceError } from "@/app/lib/finance/negotiate-line-math";

export async function POST(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;
  if (auth.session.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin only." }, { status: 403 });
  }
  if (!isAdminOrderNegotiationEnabled()) {
    return NextResponse.json({ error: "Admin negotiated pricing is not enabled yet.", code: "NEGOTIATION_DISABLED" }, { status: 503 });
  }
  try {
    const body = await req.json() as Record<string, unknown>;
    const customerId = typeof body.customerId === "string" ? body.customerId.trim() : "";
    const rawLines = Array.isArray(body.lines) ? body.lines : [];
    if (!customerId || rawLines.length === 0 || rawLines.length > 40) {
      return NextResponse.json({ error: "Customer and 1–40 lines are required." }, { status: 400 });
    }
    const lines = rawLines.map((raw) => {
      const row = raw as Record<string, unknown>;
      if (typeof row.powerId !== "string" || !row.powerId.trim() ||
        typeof row.quantity !== "number" || !Number.isInteger(row.quantity) || row.quantity <= 0 ||
        (row.pairUnitPrice !== undefined && (typeof row.pairUnitPrice !== "number" || !Number.isFinite(row.pairUnitPrice))) ||
        (row.negotiatedDiscountAmount !== undefined && (typeof row.negotiatedDiscountAmount !== "number" || !Number.isFinite(row.negotiatedDiscountAmount)))) {
        throw new NegotiatedPriceError("Invalid catalog quote line.");
      }
      return {
        powerId: row.powerId.trim(), quantity: row.quantity,
        pairUnitPrice: row.pairUnitPrice as number | undefined,
        negotiatedDiscountAmount: row.negotiatedDiscountAmount as number | undefined,
      };
    });
    return NextResponse.json(await quoteAdminCatalogCart({ customerId, lines }));
  } catch (error) {
    if (error instanceof NegotiatedPriceError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("POST /api/orders/catalog/quote", error);
    return NextResponse.json({ error: "Could not preview catalog prices." }, { status: 500 });
  }
}
