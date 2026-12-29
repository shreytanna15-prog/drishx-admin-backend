import { NotificationType, OrderStatus } from "@prisma/client";
import { prisma, withDbRetry } from "@/app/lib/prisma";
import { AuditAction, AuditModule, recordAuditEvent, singleChange } from "@/app/lib/audit";
import { activateOrderLoyalty } from "@/app/lib/loyalty/activate";
import { logOrderActivity } from "@/app/lib/order-activity";
import { formatOrderStatusLabel } from "@/app/lib/order-status-transitions";
import { billingAudit } from "./audit";
import { BillingError } from "./billing-error";
import { canHandoverBill } from "./bill-policy";
import { loadBillStockLines, pickBillLines } from "./bill-stock";
import { BILL_TX, type BillActor } from "./bill-write";

/** Counter sale: deducts every reserved line and completes the order. */
export async function handoverBill(invoiceId: string, actor: BillActor) {
  const invoice = await withDbRetry(() =>
    prisma.invoice.findUnique({
      where: { id: invoiceId },
      select: { orderId: true, invoiceNumber: true, order: { select: { isBill: true } } },
    })
  );
  if (!invoice) throw new BillingError("Bill not found.", 404, "NOT_FOUND");
  if (!invoice.order.isBill) throw new BillingError("This invoice is not a bill.", 400, "NOT_A_BILL");
  const orderId = invoice.orderId;

  const order = await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
    const current = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    if (current.status === OrderStatus.COMPLETED) {
      throw new BillingError("These goods were already handed over.", 409, "ALREADY_COMPLETED");
    }
    const lines = await loadBillStockLines(tx, orderId);
    if (!canHandoverBill({ ...current, lines: [...lines.lens, ...lines.extra] })) {
      throw new BillingError(
        "Goods can be handed over only before dispatch and when every item is fully reserved.",
        409,
        "HANDOVER_NOT_ALLOWED"
      );
    }
    const pickedQuantity = await pickBillLines(tx, orderId, current.quantity, {
      actor: actor.actor,
      actorUserId: actor.userId,
      request: actor.request,
    });
    const updated = await tx.order.update({
      where: { id: orderId },
      data: { status: OrderStatus.COMPLETED, pickedQuantity },
    });
    const message = `Status changed from ${formatOrderStatusLabel(current.status)} to Completed.`;
    await logOrderActivity(tx, {
      orderId,
      actorUserId: actor.userId,
      action: "STATUS_CHANGED",
      message,
      metadata: { from: current.status, to: OrderStatus.COMPLETED, handover: true },
    });
    await recordAuditEvent(tx, {
      action: AuditAction.ORDER_STATUS_CHANGED,
      module: AuditModule.ORDER,
      entityType: "Order",
      entityId: orderId,
      actor: actor.actor,
      request: actor.request ?? null,
      changes: singleChange("status", current.status, OrderStatus.COMPLETED),
      context: { orderNumber: current.orderNumber },
      activityMessage: message,
    });
    await billingAudit(tx, actor, {
      action: AuditAction.BILL_HANDED_OVER,
      module: AuditModule.FINANCE,
      entityType: "Invoice",
      entityId: invoiceId,
      message: `Goods for bill ${invoice.invoiceNumber} handed over`,
      context: { orderId, pickedQuantity },
    });
    await tx.notification.create({
      data: {
        userId: current.userId,
        orderId,
        type: NotificationType.ORDER_STATUS_UPDATED,
        title: "Order Update",
        message: `Your order #${orderId.slice(-8).toUpperCase()} is now Completed.`,
      },
    });
    return updated;
  }, BILL_TX)
  );

  await activateOrderLoyalty(orderId).catch(() => undefined);
  return { orderId, status: order.status };
}
