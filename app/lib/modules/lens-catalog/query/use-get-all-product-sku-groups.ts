"use client";

import {
  fetchAllProductSkuGroups,
  type ProductSkuGroupListItem,
  type ProductSkuGroupListParams,
} from "@/app/lib/admin-lens-catalog";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import type { Paginated, QueryOptions } from "@/app/lib/types/api-client";

export function useGetAllProductSkuGroups(
  params: ProductSkuGroupListParams,
  options?: QueryOptions<Paginated<ProductSkuGroupListItem>>
) {
  return useApiQuery(
    QUERY_REGISTRY.getAllProductSkuGroups,
    () => fetchAllProductSkuGroups(params),
    [params.q, params.status, params.page, params.limit],
    options
  );
}
