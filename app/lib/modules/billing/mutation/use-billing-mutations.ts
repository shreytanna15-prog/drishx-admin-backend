"use client";

import {
  cancelAdminBill,
  handoverAdminBill,
  pickAdminExtraItemLine,
  recordAdminInvoicePayment,
  saveAdminBill,
  type BillSaveResult,
} from "@/app/lib/admin-billing";
import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";

export function useSaveBill(options: {
  onSuccess: (result: BillSaveResult) => void;
  onError?: (error: Error) => void;
}) {
  return useApiMutation(saveAdminBill, {
    onSuccess: (result) => options.onSuccess(result),
    onError: (error) => options.onError?.(error),
  });
}

export function useInvoiceActions(onChanged: () => void) {
  const onSuccess = () => onChanged();
  return {
    pay: useApiMutation(recordAdminInvoicePayment, { onSuccess }),
    handover: useApiMutation(handoverAdminBill, { onSuccess }),
    cancel: useApiMutation(cancelAdminBill, { onSuccess }),
  };
}

export function usePickExtraItemLine(onSuccess: (order: Awaited<ReturnType<typeof pickAdminExtraItemLine>>) => void) {
  return useApiMutation(pickAdminExtraItemLine, { onSuccess: (order) => onSuccess(order) });
}
