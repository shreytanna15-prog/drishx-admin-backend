import { OrderStatus, Prisma } from "@prisma/client";
import { prisma, withDbRetry } from "@/app/lib/prisma";
import { AuditAction, AuditModule } from "@/app/lib/audit";
import { resolveCatalogLiveMode } from "@/app/lib/catalog/catalog-order-live-policy";
import { cancelCatalogWholesaleLineStock } from "@/app/lib/catalog/catalog-order-stock";
import { releaseExtraItemLine } from "@/app/lib/extra-items/stock";
import { getCompanyFinanceSettings } from "@/app/lib/finance/company-settings";
import { assertHardCreditAtCheckout } from "@/app/lib/finance/credit-limit";
import { postCustomerLedgerInvoiceDelta } from "@/app/lib/finance/customer-ledger";
import { resolveInvoiceNumber } from "@/app/lib/finance/invoice-number";
import { postSalesInvoiceAdjustmentJournal } from "@/app/lib/finance/journal";
import {
  computeInvoiceMoneyDelta,
  invoiceMoneyDeltaIsNoop,
  type InvoiceMoneySnapshot,
} from "@/app/lib/finance/sync-order-invoice-pricing-policy";
import { cancelUnallocatedOrderDemand, OPEN_REQUEST_STATUSES } from "@/app/lib/procurement-requests";
import { logOrderActivity } from "@/app/lib/order-activity";
import { billingAudit } from "./audit";
import { BillingError } from "./billing-error";
import { billLineKey, buildBill } from "./bill-build";
import { parseBillDate } from "./bill-dates";
import { billItemsChanged } from "./bill-policy";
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
import { loadSavedBill } from "./saved-bill";

function money(row: Record<keyof InvoiceMoneySnapshot, unknown>): InvoiceMoneySnapshot {
  return {
    amount: Number(row.amount),
    taxableAmount: Number(row.taxableAmount),
    cgstAmount: Number(row.cgstAmount),
    sgstAmount: Number(row.sgstAmount),
    igstAmount: Number(row.igstAmount),
    discountAmount: Number(row.discountAmount),
  };
}

export async function updateBill(invoiceId: string, input: BillInput, actor: BillActor) {
  const ref = await withDbRetry(() =>
    prisma.invoice.findUnique({ where: { id: invoiceId }, select: { orderId: true, userId: true } })
  );
  if (!ref) throw new BillingError("Bill not found.", 404, "NOT_FOUND");
  if (!input.updatedAt) throw new BillingError("The bill version is missing.", 400, "VERSION_REQUIRED");
  const { live } = resolveCatalogLiveMode(input.stockMode, actor.role, { rejectNonLive: true });
  const baseSettings = await withDbRetry(() => getCompanyFinanceSettings());

  try {
    return await withDbRetry(() =>
      prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${ref.orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${invoiceId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${ref.userId} FOR UPDATE`;

      const saved = await loadSavedBill(tx, invoiceId);
      const { invoice, order } = saved;
      if (input.customerId !== invoice.userId) {
        throw new BillingError("The customer on a saved bill cannot be changed.", 400, "CUSTOMER_FIXED");
      }
      if (!saved.policy.canEdit) {
        throw new BillingError(saved.policy.lockReason ?? "This bill cannot be edited.", 409, "BILL_LOCKED");
      }
      if (input.updatedAt !== invoice.updatedAt.toISOString()) {
        throw new BillingError("This bill was changed elsewhere. Reload it and try again.", 409, "BILL_CHANGED");
      }

      const itemsChanged = billItemsChanged(
        saved.lines,
        input.lines.map((l) => ({ key: billLineKey(l.kind, l.itemId), quantity: l.quantity }))
      );
      const hasShortage = order.wholesaleLineItems.some((l) => l.reservedQuantity < l.quantity);
      const rebuild = itemsChanged || (live && hasShortage && saved.policy.canEditItems);
      if (itemsChanged && !saved.policy.canEditItems) {
        throw new BillingError(
          "Items and quantities can only change before picking starts.",
          409,
          "ITEMS_LOCKED"
        );
      }
      if (input.deliveryServiceId !== order.deliveryServiceId) {
        await assertDeliveryService(tx, input.deliveryServiceId);
      }

      const settings = {
        ...baseSettings,
        state: invoice.companyState ?? baseSettings.state,
        stateCode: invoice.companyStateCode ?? baseSettings.stateCode,
      };
      const merged: BillInput = {
        ...input,
        company: {
          name: invoice.companyLegalName ?? "",
          tradeName: invoice.companyTradeName ?? "",
          gstin: invoice.companyGstin ?? "",
          address: invoice.companyAddress ?? "",
          phone: invoice.companyPhone ?? "",
          email: invoice.companyEmail ?? "",
          ...input.company,
        },
        customer: {
          name: invoice.customerLegalName ?? "",
          gstin: invoice.customerGstin ?? "",
          address: invoice.customerAddress ?? "",
          phone: invoice.customerPhone ?? "",
          email: invoice.customerEmail ?? "",
          ...input.customer,
        },
        footerNotes: input.footerNotes === undefined ? (invoice.footerNotes ?? "") : input.footerNotes,
        bankDetails: input.bankDetails === undefined ? (invoice.bankDetails ?? "") : input.bankDetails,
      };

      if (rebuild) {
        const next = stockIds(input.lines);
        await lockBillStock(
          tx,
          [...next.powerIds, ...order.wholesaleLineItems.flatMap((l) => (l.lensProductPowerId ? [l.lensProductPowerId] : []))],
          [...next.extraIds, ...order.extraItemLines.map((l) => l.extraItemId)]
        );
      }

      const bill = await buildBill({
        db: tx,
        settings,
        customer: invoice.user,
        tier: saved.tier,
        lines: input.lines,
        placeOfSupplyCode: input.placeOfSupplyCode ?? invoice.placeOfSupplyCode,
        customerGstin: merged.customer.gstin,
        saved: saved.snapshots,
        checkListPrice: true,
      });
      assertBillPricing(bill, merged, actor);
      const plan = rebuild ? planReservations(bill, live) : null;

      const numbering = await resolveInvoiceNumber(
        tx,
        parseBillDate(input.billDate)!,
        input.invoiceNumber,
        invoice.invoiceNumber
      );
      const header = invoiceHeaderData(bill, merged, settings, invoice.user, numbering);
      const delta = computeInvoiceMoneyDelta(money(invoice), money(header));
      if (delta.amount > 0) {
        const credit = await assertHardCreditAtCheckout(invoice.user, delta.amount, tx);
        if (!credit.ok) throw new BillingError(credit.message, 403, "CREDIT_LIMIT");
      }

      await tx.invoiceLine.deleteMany({ where: { invoiceId } });
      let ids = new Map(saved.lines.map((l) => [l.key, l.sourceId]));
      let stockUpdate: Prisma.OrderUncheckedUpdateInput = {};
      if (plan) {
        await cancelUnallocatedOrderDemand({
          orderId: order.id,
          reason: "Bill edited",
          tx,
          actor: actor.actor,
          request: actor.request,
        });
        const committed = await tx.procurementRequest.count({
          where: { orderId: order.id, source: "ORDER_SHORTAGE", status: { in: [...OPEN_REQUEST_STATUSES] } },
        });
        if (committed > 0) {
          throw new BillingError(
            "A supplier order is already placed for this bill's shortage, so its items cannot change.",
            409,
            "PROCUREMENT_COMMITTED"
          );
        }
        for (const line of order.wholesaleLineItems) {
          await cancelCatalogWholesaleLineStock({ tx, line, actor: actor.actor, request: actor.request });
        }
        for (const line of order.extraItemLines) {
          await releaseExtraItemLine(tx, line, actor.userId, "Bill edited");
        }
        await tx.wholesaleOrderLineItem.deleteMany({ where: { orderId: order.id } });
        await tx.orderExtraItemLine.deleteMany({ where: { orderId: order.id } });
        ids = await writeBillLines(tx, order, plan, actor);
        stockUpdate = {
          reservedQuantity: plan.reduce((s, p) => s + p.reservedQuantity, 0),
          pickedQuantity: 0,
          status: plan.some((p) => p.shortage > 0) ? OrderStatus.AWAITING_PROCUREMENT : OrderStatus.PENDING,
        };
      } else {
        for (const line of bill.lines) {
          const id = ids.get(billLineKey(line.input.kind, line.input.itemId))!;
          const data = { unitPrice: line.price.unitPrice, totalAmount: line.price.gross };
          if (line.input.kind === "LENS") await tx.wholesaleOrderLineItem.update({ where: { id }, data });
          else await tx.orderExtraItemLine.update({ where: { id }, data });
        }
      }

      await tx.order.update({
        where: { id: order.id },
        data: { ...orderHeaderFields(bill, merged), ...stockUpdate },
      });
      const updated = await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          ...header,
          customerBillingState: invoice.customerBillingState ?? header.customerBillingState,
          updatedAt: new Date(Math.max(Date.now(), invoice.updatedAt.getTime() + 1)),
          lines: { create: bill.lines.map((line, i) => invoiceLineData(line, i, ids)) },
        },
      });

      if (!invoiceMoneyDeltaIsNoop(delta)) {
        await postCustomerLedgerInvoiceDelta({
          customerId: invoice.userId,
          invoiceId,
          amountDelta: delta.amount,
          description: `Bill ${updated.invoiceNumber} edited`,
          tx,
        });
        await postSalesInvoiceAdjustmentJournal({
          invoiceId,
          deltaTaxable: delta.taxableAmount,
          deltaCgst: delta.cgstAmount,
          deltaSgst: delta.sgstAmount,
          deltaIgst: delta.igstAmount,
          deltaTotal: delta.amount,
          tx,
        });
      }
      if (order.transactionId) {
        const description = `Sale for bill ${updated.invoiceNumber}`;
        const changed = await tx.transaction.updateMany({
          where: { id: order.transactionId, status: { not: "VOIDED" } },
          data: { amount: header.taxableAmount, description },
        });
        if (changed.count > 0) {
          await tx.ledgerEntry.updateMany({
            where: { transactionId: order.transactionId },
            data: { amount: header.taxableAmount, description },
          });
        }
      }

      const audit = adjustmentAudit(bill, merged);
      await billingAudit(tx, actor, {
        action: AuditAction.BILL_UPDATED,
        module: AuditModule.FINANCE,
        entityType: "Invoice",
        entityId: invoiceId,
        message: `Bill ${updated.invoiceNumber} updated`,
        reasonText: audit.adjustmentReason ?? undefined,
        context: {
          orderId: order.id,
          previousInvoiceNumber: invoice.invoiceNumber,
          invoiceNumber: updated.invoiceNumber,
          previousAmount: Number(invoice.amount),
          amount: header.amount,
          amountDelta: delta.amount,
          itemsChanged: rebuild,
          ...audit,
        },
      });
      await logOrderActivity(tx, {
        orderId: order.id,
        actorUserId: actor.userId,
        action: "BILL_UPDATED",
        message: `Bill ${updated.invoiceNumber} updated`,
        metadata: { invoiceId, amountDelta: delta.amount },
      });
      return { invoiceId, orderId: order.id, invoiceNumber: updated.invoiceNumber };
    }, BILL_TX)
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && input.invoiceNumber) {
      throw new BillingError(`Invoice number ${input.invoiceNumber} is already used.`, 409, "INVOICE_NUMBER_TAKEN");
    }
    throw error;
  }
}
