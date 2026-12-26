"use client";

import {
  fetchLensAttributes,
  type LensAttribute,
  type LensAttributeType,
} from "@/app/lib/admin-lens-catalog";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import type { QueryOptions } from "@/app/lib/types/api-client";

export type GetLensAttributesParams = {
  type: LensAttributeType;
  activeOnly?: boolean;
};

export function useGetLensAttributes(
  params: GetLensAttributesParams,
  options?: QueryOptions<{ type: string; items: LensAttribute[] }>
) {
  return useApiQuery(
    QUERY_REGISTRY.getLensAttributes,
    () => fetchLensAttributes(params.type, { activeOnly: params.activeOnly }),
    [params.type, params.activeOnly],
    options
  );
}
