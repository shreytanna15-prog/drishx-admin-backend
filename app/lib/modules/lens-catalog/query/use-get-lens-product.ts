"use client";

import {
  fetchLensProduct,
  type LensProduct,
} from "@/app/lib/admin-lens-catalog";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import type { QueryOptions } from "@/app/lib/types/api-client";

export function useGetLensProduct(
  id: string | undefined,
  options?: QueryOptions<{ product: LensProduct }>
) {
  return useApiQuery(
    QUERY_REGISTRY.getLensProduct,
    () => fetchLensProduct(id!),
    [id],
    { ...options, enabled: Boolean(id) && options?.enabled !== false }
  );
}
