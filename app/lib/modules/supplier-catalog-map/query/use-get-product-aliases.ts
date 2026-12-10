"use client";

import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import {
  fetchProductAliases,
  type AdminProductAlias,
} from "@/app/lib/admin-supplier-catalog-map";
import type { QueryOptions } from "@/app/lib/types/api-client";

export function useGetProductAliases(
  supplierId: string | undefined,
  params: { status?: string; q?: string; page?: number; pageSize?: number } = {},
  options?: QueryOptions<{
    items: AdminProductAlias[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
    canEdit: boolean;
  }>
) {
  return useApiQuery(
    QUERY_REGISTRY.getSupplierProductAliases,
    () => fetchProductAliases(supplierId!, params),
    [supplierId, params.status, params.q, params.page, params.pageSize],
    { ...options, enabled: Boolean(supplierId) && (options?.enabled ?? true) }
  );
}
