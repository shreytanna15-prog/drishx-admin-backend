"use client";

import {
  fetchProductSkuGroups,
  type ProductSkuGroup,
} from "@/app/lib/admin-lens-catalog";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import type { QueryOptions } from "@/app/lib/types/api-client";

export function useGetProductSkuGroups(
  productId: string | undefined,
  options?: QueryOptions<{ groups: ProductSkuGroup[] }>
) {
  return useApiQuery(
    QUERY_REGISTRY.getProductSkuGroups,
    () => fetchProductSkuGroups(productId!),
    [productId],
    { ...options, enabled: Boolean(productId) && options?.enabled !== false }
  );
}
