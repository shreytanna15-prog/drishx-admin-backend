"use client";

import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import {
  fetchPhraseMaps,
  fetchUnknownPhrases,
  type AdminPhraseMap,
} from "@/app/lib/admin-supplier-catalog-map";
import type { QueryOptions } from "@/app/lib/types/api-client";

export function useGetPhraseMaps(
  supplierId: string | undefined,
  params: { q?: string; page?: number; includeGlobal?: boolean } = {},
  options?: QueryOptions<{
    items: AdminPhraseMap[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
    canEdit: boolean;
  }>
) {
  return useApiQuery(
    QUERY_REGISTRY.getSupplierPhraseMaps,
    () => fetchPhraseMaps(supplierId!, params),
    [supplierId, params.q, params.page, params.includeGlobal],
    { ...options, enabled: Boolean(supplierId) && (options?.enabled ?? true) }
  );
}

export function useGetUnknownPhrases(
  supplierId: string | undefined,
  options?: QueryOptions<{
    items: Array<{ token: string; count: number }>;
    canEdit: boolean;
  }>
) {
  return useApiQuery(
    QUERY_REGISTRY.getSupplierUnknownPhrases,
    () => fetchUnknownPhrases(supplierId!),
    [supplierId],
    { ...options, enabled: Boolean(supplierId) && (options?.enabled ?? true) }
  );
}
