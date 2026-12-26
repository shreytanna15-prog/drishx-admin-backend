"use client";

import {
  fetchLensProductMatrixStock,
  type CatalogMatrixStockResponse,
} from "@/app/lib/admin-lens-catalog";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import type { QueryOptions } from "@/app/lib/types/api-client";

export function useGetLensProductMatrixStock(
  productId: string | undefined,
  options?: QueryOptions<CatalogMatrixStockResponse>
) {
  return useApiQuery(
    QUERY_REGISTRY.getLensProductMatrixStock,
    () => fetchLensProductMatrixStock(productId!),
    [productId],
    { ...options, enabled: Boolean(productId) && options?.enabled !== false }
  );
}
