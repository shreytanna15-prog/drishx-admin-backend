"use client";

import {
  updateProductSkuGroupPriceRequest,
  type ProductSkuGroup,
} from "@/app/lib/admin-lens-catalog";
import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";
import type { MutationOptions } from "@/app/lib/types/api-client";

type Vars = { groupId: string; sellingPrice: number };

export function useUpdateProductSkuGroupPrice(
  options?: MutationOptions<{ group: ProductSkuGroup }, Vars>
) {
  return useApiMutation(
    ({ groupId, sellingPrice }: Vars) =>
      updateProductSkuGroupPriceRequest(groupId, sellingPrice),
    options
  );
}
