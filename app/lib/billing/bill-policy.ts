import type { InvoiceStatus } from "@prisma/client";
import { invoiceStatusBlocksOrderPricingEdit } from "@/app/lib/finance/sync-order-invoice-pricing-policy";

export type BillPolicyInput = {
  isBill: boolean;
  invoiceStatus: InvoiceStatus;
  amountPaid: number;
  paymentAllocationCount: number;
  creditNoteCount: number;
  creditNoteAllocationCount: number;
  pendingClaimCount: number;
  activeReturnCount: number;
  orderStatus: string;
  pickedQuantity: number;
};

export function billEditPolicy(p: BillPolicyInput) {
  let lockReason: string | null = null;
  if (!p.isBill) lockReason = "Only bills created with Create bill can be edited.";
  else if (p.orderStatus === "CANCELLED" || p.invoiceStatus === "CANCELLED" || p.invoiceStatus === "VOID") {
    lockReason = "This bill is cancelled.";
  } else if (
    invoiceStatusBlocksOrderPricingEdit(p.invoiceStatus, p.amountPaid, {
      paymentAllocationCount: p.paymentAllocationCount,
      creditNoteCount: p.creditNoteCount,
    }) ||
    p.creditNoteAllocationCount > 0
  ) {
    lockReason =
      "This bill has a payment or credit note, so it can no longer be edited. Use a return for later changes. A credit note can only reduce the outstanding balance, so a fully paid bill cannot receive one.";
  } else if (p.pendingClaimCount > 0) {
    lockReason = "A payment claim is pending for this bill. Resolve it before editing.";
  } else if (p.activeReturnCount > 0) {
    lockReason = "This bill has a return, so it can no longer be edited.";
  }
  const canEdit = lockReason === null;
  const canEditItems =
    canEdit &&
    (p.orderStatus === "PENDING" || p.orderStatus === "AWAITING_PROCUREMENT") &&
    p.pickedQuantity <= 0;
  return { canEdit, canEditItems, lockReason };
}

export function billItemsChanged(
  before: Array<{ key: string; quantity: number }>,
  after: Array<{ key: string; quantity: number }>
) {
  if (before.length !== after.length) return true;
  const map = new Map(before.map((l) => [l.key, l.quantity]));
  return after.some((l) => map.get(l.key) !== l.quantity);
}

const HANDOVER_STATUSES = new Set(["PENDING", "PICKING", "PACKED"]);

export function canHandoverBill(order: {
  status: string;
  quantity: number;
  reservedQuantity: number;
  lines: Array<{ quantity: number; reservedQuantity: number }>;
}) {
  return (
    HANDOVER_STATUSES.has(order.status) &&
    order.lines.length > 0 &&
    order.lines.every((l) => l.reservedQuantity >= l.quantity)
  );
}

export function canCancelBill(p: BillPolicyInput) {
  return (
    p.orderStatus !== "CANCELLED" &&
    p.orderStatus !== "COMPLETED" &&
    !invoiceStatusBlocksOrderPricingEdit(p.invoiceStatus, p.amountPaid, {
      paymentAllocationCount: p.paymentAllocationCount,
      creditNoteCount: p.creditNoteCount,
    })
  );
}
