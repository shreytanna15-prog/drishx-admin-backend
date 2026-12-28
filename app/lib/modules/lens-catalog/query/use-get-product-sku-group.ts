"use client";

import {
  fetchProductSkuGroupById,
  type ProductSkuGroup,
} from "@/app/lib/admin-lens-catalog";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import type { QueryOptions } from "@/app/lib/types/api-client";

export function useGetProductSkuGroup(
  groupId: string | undefined,
  options?: QueryOptions<{ group: ProductSkuGroup }>
) {
  return useApiQuery(
    QUERY_REGISTRY.getProductSkuGroup,
    () => fetchProductSkuGroupById(groupId!),
    [groupId],
    { ...options, enabled: Boolean(groupId) && options?.enabled !== false }
  );
}
