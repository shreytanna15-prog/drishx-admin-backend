import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { prisma } from "@/app/lib/prisma";
import { getCustomerOutstanding } from "@/app/lib/finance/credit-limit";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) return auth.error;
  if (auth.session.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin only." }, { status: 403 });
  }
  const { id } = await params;
  const pageRaw = Number(req.nextUrl.searchParams.get("page") ?? 1);
  const limitRaw = Number(req.nextUrl.searchParams.get("limit") ?? 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, Math.floor(pageRaw)) : 1;
  const limit = Number.isFinite(limitRaw) ? Math.min(20, Math.max(1, Math.floor(limitRaw))) : 10;
  try {
    const customer = await prisma.user.findUnique({
      where: { id }, select: { id: true, role: true, creditLimit: true, creditAllowed: true, accountAction: true },
    });
    if (!customer || customer.role !== "CUSTOMER") {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }
    const [total, invoices, payments, claims, creditNotes, outstanding] = await Promise.all([
      prisma.invoice.count({ where: { userId: id } }),
      prisma.invoice.findMany({
        where: { userId: id }, skip: (page - 1) * limit, take: limit,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true, invoiceNumber: true, issuedAt: true, dueDate: true, amount: true,
          amountOutstanding: true, status: true,
          order: {
            select: {
              productSkuGroupLabel: true, listUnitPrice: true, unitPrice: true,
              tierDiscountAmount: true, negotiatedDiscountAmount: true,
            },
          },
          lines: { orderBy: { lineNumber: "asc" }, select: {
            description: true, powerLabel: true, quantity: true,
            listUnitPrice: true, unitPrice: true, discountAmount: true,
            taxableAmount: true, lineTotal: true,
          } },
        },
      }),
      prisma.payment.findMany({ where: { customerId: id }, orderBy: { paidAt: "desc" }, take: 20,
        select: { id: true, paymentNumber: true, amount: true, paidAt: true, mode: true } }),
      prisma.paymentClaim.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 20,
        select: { id: true, amount: true, status: true, reference: true, createdAt: true } }),
      prisma.creditNote.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 20,
        select: { id: true, creditNoteNumber: true, amount: true, createdAt: true } }),
      getCustomerOutstanding(id),
    ]);
    return NextResponse.json({
      customerId: id,
      outstanding,
      creditLimit: customer.creditLimit == null ? null : Number(customer.creditLimit),
      creditAllowed: customer.creditAllowed,
      availableCredit:
        customer.creditLimit == null
          ? null
          : Math.round((Number(customer.creditLimit) - outstanding + Number.EPSILON) * 100) / 100,
      onHold: customer.accountAction === "CREDIT_SUSPENDED" || customer.creditAllowed === false,
      invoices: invoices.map((inv) => ({
        ...inv,
        amount: Number(inv.amount), amountOutstanding: Number(inv.amountOutstanding),
        order: inv.order ? {
          ...inv.order,
          listUnitPrice: inv.order.listUnitPrice == null ? null : Number(inv.order.listUnitPrice),
          unitPrice: Number(inv.order.unitPrice),
          tierDiscountAmount: Number(inv.order.tierDiscountAmount ?? 0),
          negotiatedDiscountAmount: Number(inv.order.negotiatedDiscountAmount),
        } : null,
        lines: inv.lines.map((line) => ({
          ...line,
          quantity: Number(line.quantity), unitPrice: Number(line.unitPrice),
          listUnitPrice: line.listUnitPrice == null ? null : Number(line.listUnitPrice),
          discountAmount: Number(line.discountAmount),
          taxableAmount: Number(line.taxableAmount), lineTotal: Number(line.lineTotal),
        })),
      })),
      payments: payments.map((payment) => ({ ...payment, amount: Number(payment.amount) })),
      claims: claims.map((claim) => ({ ...claim, amount: Number(claim.amount) })),
      creditNotes: creditNotes.map((note) => ({ ...note, amount: Number(note.amount) })),
      page, limit, total, hasMore: page * limit < total,
      recentLimit: 20,
    });
  } catch (error) {
    console.error("GET /api/admin/clients/[id]/finance-party", error);
    return NextResponse.json({ error: "Could not load billing history." }, { status: 500 });
  }
}
