"use client";

import { putAdminWholesaleLinePick, type AdminOrder } from "@/app/lib/admin-orders";
import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";
import type { MutationOptions } from "@/app/lib/types/api-client";

type Input = { orderId: string; lineId: string; pickedQuantity: number };

export function usePickWholesaleLine(options?: MutationOptions<AdminOrder, Input>) {
  return useApiMutation(
    ({ orderId, lineId, pickedQuantity }: Input) =>
      putAdminWholesaleLinePick(orderId, lineId, pickedQuantity),
    options
  );
}
