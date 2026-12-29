import { prisma } from "@/app/lib/prisma";
import { getCompanyFinanceSettings } from "@/app/lib/finance/company-settings";
import type { AdminRouteContext } from "./admin-route";
import { parseBillInput } from "./bill-input";
import type { BillActor } from "./bill-write";

export function billActor(ctx: AdminRouteContext): BillActor {
  return { actor: ctx.actor, request: ctx.request, userId: ctx.session.userId, role: ctx.session.role };
}

export async function parseBillRequest(body: Record<string, unknown>, invoiceId?: string) {
  const customerId = typeof body.customerId === "string" ? body.customerId.trim() : "";
  const [settings, customer, invoice] = await Promise.all([
    getCompanyFinanceSettings(),
    customerId ? prisma.user.findUnique({ where: { id: customerId }, select: { gstNumber: true } }) : null,
    invoiceId
      ? prisma.invoice.findUnique({ where: { id: invoiceId }, select: { companyGstin: true, customerGstin: true } })
      : null,
  ]);
  const known = new Set(
    [settings.gstin, customer?.gstNumber, invoice?.companyGstin, invoice?.customerGstin].flatMap((g) =>
      g?.trim() ? [g.trim().toUpperCase()] : []
    )
  );
  return parseBillInput(body, known);
}
