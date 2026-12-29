import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import {
  actorFromSession,
  buildAuditRequestContext,
  type AuditActor,
  type AuditRequestContext,
} from "@/app/lib/audit";
import type { SessionPayload } from "@/app/lib/auth";
import { CatalogOrderStockError } from "@/app/lib/catalog/catalog-order-stock";
import { CatalogStockFreezeError } from "@/app/lib/catalog/catalog-stock-freeze";
import { CatalogLivePolicyError } from "@/app/lib/catalog/catalog-order-live-policy";
import { NegotiatedPriceError } from "@/app/lib/finance/negotiate-line-math";
import { AdminNegotiationError } from "@/app/lib/finance/admin-order-negotiate-feature-flags";
import { TaxCalcError } from "@/app/lib/finance/tax-calc";
import { BillingError } from "./billing-error";

export type AdminRouteContext = {
  session: SessionPayload;
  actor: AuditActor;
  request: AuditRequestContext;
};

function statusOf(error: unknown): { status: number; code?: string; message: string } | null {
  if (!(error instanceof Error)) return null;
  if (error instanceof BillingError) {
    return { status: error.status, code: error.code, message: error.message };
  }
  if (
    error instanceof CatalogOrderStockError ||
    error instanceof NegotiatedPriceError ||
    error instanceof AdminNegotiationError ||
    error instanceof CatalogLivePolicyError ||
    error instanceof CatalogStockFreezeError
  ) {
    return { status: error.status, code: error.code, message: error.message };
  }
  if (error instanceof TaxCalcError) {
    return { status: 400, code: error.code, message: error.message };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return { status: 409, code: "CONFLICT", message: "A record with these details already exists." };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2028") {
    return { status: 503, code: "DB_BUSY", message: "Database is busy. Please try again in a moment." };
  }
  return null;
}

/** ADMIN-only JSON route wrapper for billing, GST, and extra item endpoints. */
export async function adminJson(
  req: NextRequest,
  label: string,
  handler: (ctx: AdminRouteContext) => Promise<unknown>,
  status = 200
) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;
  if (auth.session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden. Admin only.", code: "FORBIDDEN" }, { status: 403 });
  }
  try {
    const body = await handler({
      session: auth.session,
      actor: actorFromSession(auth.session),
      request: buildAuditRequestContext(req),
    });
    return NextResponse.json(body, { status });
  } catch (error) {
    const known = statusOf(error);
    if (known) {
      return NextResponse.json({ error: known.message, code: known.code }, { status: known.status });
    }
    console.error(`${label} error:`, error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function readJson(req: NextRequest): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BillingError("A JSON object body is required.");
  }
  return body as Record<string, unknown>;
}
