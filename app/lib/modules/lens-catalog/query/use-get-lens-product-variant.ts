"use client";

import {
  fetchLensProductVariant,
  type LensProductVariant,
} from "@/app/lib/admin-lens-catalog";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import type { QueryOptions } from "@/app/lib/types/api-client";

export function useGetLensProductVariant(
  id: string | undefined,
  options?: QueryOptions<{ variant: LensProductVariant }>
) {
  return useApiQuery(
    QUERY_REGISTRY.getLensProductVariant,
    () => fetchLensProductVariant(id!),
    [id],
    { ...options, enabled: Boolean(id) && options?.enabled !== false }
  );
}
