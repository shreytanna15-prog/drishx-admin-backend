import {
  CartLineType,
  InvoiceStatus,
  LedgerEntryType,
  OrderStatus,
  Prisma,
  TransactionStatus,
  TransactionType,
} from "@prisma/client";
import { prisma, withDbRetry } from "@/app/lib/prisma";
import { AuditAction, AuditModule, recordAuditEvent } from "@/app/lib/audit";
import { resolveCatalogLiveMode } from "@/app/lib/catalog/catalog-order-live-policy";
import { assessStaffOnBehalfOrderEligibility } from "@/app/lib/customer-order-eligibility";
import { getCompanyFinanceSettings } from "@/app/lib/finance/company-settings";
import { assertHardCreditAtCheckout } from "@/app/lib/finance/credit-limit";
import { postCustomerLedgerInvoice } from "@/app/lib/finance/customer-ledger";
import { resolveInvoiceNumber } from "@/app/lib/finance/invoice-number";
import { postSalesInvoiceJournal } from "@/app/lib/finance/journal";
import { resolveTierFromUser } from "@/app/lib/finance/pricing-tier";
import { generateUniqueOrderNumber } from "@/app/lib/order-numbers";
import { dispatchSlotForNow } from "@/app/lib/dispatch-cutoff";
import { assignmentCreateFields, resolveOrderAssigneeId } from "@/app/lib/assign-order-to-employee";
import { buildOnBehalfActivityMessage, resolveOrderAttribution } from "@/app/lib/order-attribution";
import { logOrderActivity } from "@/app/lib/order-activity";
import { notifyStaffOfNewOrder } from "@/app/lib/staff-notifications";
import { BillingError } from "./billing-error";
import { buildBill } from "./bill-build";
import { loadBillCustomer } from "./bill-context";
import { parseBillDate } from "./bill-dates";
import type { BillInput } from "./bill-types";
import {
  adjustmentAudit,
  assertBillPricing,
  assertDeliveryService,
  BILL_TX,
  invoiceHeaderData,
  invoiceLineData,
  lockBillStock,
  orderHeaderFields,
  planReservations,
  stockIds,
  writeBillLines,
  type BillActor,
} from "./bill-write";

export type CreatedBill = { invoiceId: string; orderId: string; invoiceNumber: string; replayed: boolean };

async function findReplay(
  db: Prisma.TransactionClient | typeof prisma,
  input: BillInput
): Promise<CreatedBill | null> {
  if (!input.requestId) return null;
  const order = await db.order.findUnique({
    where: { billRequestId: input.requestId },
    select: { id: true, userId: true, invoice: { select: { id: true, invoiceNumber: true } } },
  });
  if (!order?.invoice) return null;
  if (order.userId !== input.customerId) {
    throw new BillingError("This request id was already used for another bill.", 409, "REQUEST_ID_CONFLICT");
  }
  return { invoiceId: order.invoice.id, orderId: order.id, invoiceNumber: order.invoice.invoiceNumber, replayed: true };
}

export async function createBill(input: BillInput, actor: BillActor): Promise<CreatedBill> {
  const replay = await withDbRetry(() => findReplay(prisma, input));
  if (replay) return replay;

  const { live } = resolveCatalogLiveMode(input.stockMode, actor.role, { rejectNonLive: true });
  const [customer, settings, assignedToId, orderNumber, cutoff] = await Promise.all([
    withDbRetry(() => loadBillCustomer(input.customerId)),
    getCompanyFinanceSettings(),
    resolveOrderAssigneeId({ checkoutBatchId: null }),
    generateUniqueOrderNumber(),
    dispatchSlotForNow(),
  ]);
  const tier = await resolveTierFromUser(customer);
  const attribution = resolveOrderAttribution({
    session: { role: actor.role, userId: actor.userId },
    customerUserId: customer.id,
  });
  const customerLabel = customer.businessName?.trim() || customer.name?.trim() || customer.email;

  let result: CreatedBill;
  try {
    result = await withDbRetry(() =>
      prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${customer.id} FOR UPDATE`;
      const again = await findReplay(tx, input);
      if (again) return again;
      const locked = await loadBillCustomer(customer.id, tx);
      const eligibility = assessStaffOnBehalfOrderEligibility(locked);
      if (!eligibility.ok) throw new BillingError(eligibility.message, 403, eligibility.code);
      await assertDeliveryService(tx, input.deliveryServiceId);

      const { powerIds, extraIds } = stockIds(input.lines);
      await lockBillStock(tx, powerIds, extraIds);
      const bill = await buildBill({
        db: tx,
        settings,
        customer: locked,
        tier,
        lines: input.lines,
        placeOfSupplyCode: input.placeOfSupplyCode,
        customerGstin: input.customer.gstin,
        checkListPrice: true,
      });
      assertBillPricing(bill, input, actor);
      const plan = planReservations(bill, live);
      const totals = bill.pricing.totals;
      const credit = await assertHardCreditAtCheckout(locked, totals.grandTotal, tx);
      if (!credit.ok) throw new BillingError(credit.message, 403, "CREDIT_LIMIT");

      const numbering = await resolveInvoiceNumber(tx, parseBillDate(input.billDate)!, input.invoiceNumber);
      const reference = `BILL-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
      const description = `Sale for bill ${numbering.number}`;
      const transaction = await tx.transaction.create({
        data: {
          reference,
          amount: totals.taxableAmount,
          currency: "INR",
          type: TransactionType.CREDIT,
          status: TransactionStatus.COMPLETED,
          description,
          userId: actor.userId,
        },
      });
      await tx.ledgerEntry.create({
        data: {
          transactionId: transaction.id,
          entryType: LedgerEntryType.CREDIT,
          amount: totals.taxableAmount,
          description,
        },
      });

      const reservedQuantity = plan.reduce((s, p) => s + p.reservedQuantity, 0);
      const needsProcurement = plan.some((p) => p.shortage > 0);
      const order = await tx.order.create({
        data: {
          ...orderHeaderFields(bill, input),
          ...assignmentCreateFields(assignedToId),
          ...attribution,
          ...cutoff,
          orderNumber,
          userId: locked.id,
          billRequestId: input.requestId,
          lineType: CartLineType.WHOLESALE,
          reservedQuantity,
          pickedQuantity: 0,
          status: needsProcurement ? OrderStatus.AWAITING_PROCUREMENT : OrderStatus.PENDING,
          transactionId: transaction.id,
        },
      });
      const ids = await writeBillLines(tx, order, plan, actor);
      const invoice = await tx.invoice.create({
        data: {
          ...invoiceHeaderData(bill, input, settings, locked, numbering),
          userId: locked.id,
          orderId: order.id,
          status: InvoiceStatus.ISSUED,
          lines: { create: bill.lines.map((line, i) => invoiceLineData(line, i, ids)) },
        },
      });
      await postCustomerLedgerInvoice({
        customerId: locked.id,
        invoiceId: invoice.id,
        amount: totals.grandTotal,
        description: `Invoice ${invoice.invoiceNumber}`,
        tx,
      });
      await postSalesInvoiceJournal({
        invoiceId: invoice.id,
        taxable: totals.taxableAmount,
        cgst: totals.cgstAmount,
        sgst: totals.sgstAmount,
        igst: totals.igstAmount,
        total: totals.grandTotal,
        tx,
      });

      await recordAuditEvent(tx, {
        action: AuditAction.INVOICE_ISSUED,
        module: AuditModule.FINANCE,
        entityType: "Invoice",
        entityId: invoice.id,
        actor: actor.actor,
        request: actor.request ?? null,
        context: { invoiceNumber: invoice.invoiceNumber, orderId: order.id, amount: totals.grandTotal },
        message: `Bill ${invoice.invoiceNumber} issued`,
      });

      const message = buildOnBehalfActivityMessage({
        orderNumber: order.orderNumber,
        orderId: order.id,
        customerLabel,
        sessionRole: actor.role,
        actorLabel: actor.actor.actorName ?? null,
      });
      await recordAuditEvent(tx, {
        action: AuditAction.ORDER_CREATED,
        module: AuditModule.ORDER,
        entityType: "Order",
        entityId: order.id,
        actor: actor.actor,
        request: actor.request ?? null,
        context: {
          orderNumber,
          isBill: true,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          grandTotal: totals.grandTotal,
          lineCount: bill.lines.length,
          reservedQuantity,
          ...adjustmentAudit(bill, input),
        },
        relatedRefs: { transactionId: transaction.id, invoiceId: invoice.id },
        activityMessage: message,
      });
      await logOrderActivity(tx, {
        orderId: order.id,
        actorUserId: actor.userId,
        action: "ORDER_CREATED_ON_BEHALF",
        message,
        metadata: { orderSource: attribution.orderSource, customerUserId: locked.id, invoiceId: invoice.id },
      });
      return { invoiceId: invoice.id, orderId: order.id, invoiceNumber: invoice.invoiceNumber, replayed: false };
    }, BILL_TX)
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await findReplay(prisma, input);
      if (again) return again;
      if (input.invoiceNumber) {
        const taken = await prisma.invoice.findUnique({ where: { invoiceNumber: input.invoiceNumber }, select: { id: true } });
        if (taken) throw new BillingError(`Invoice number ${input.invoiceNumber} is already used.`, 409, "INVOICE_NUMBER_TAKEN");
      }
    }
    throw error;
  }

  if (!result.replayed) {
    await notifyStaffOfNewOrder(result.orderId, `${customerLabel} (bill)`, assignedToId).catch((error) => {
      console.error("Bill staff notification failed:", error);
    });
  }
  return result;
}
