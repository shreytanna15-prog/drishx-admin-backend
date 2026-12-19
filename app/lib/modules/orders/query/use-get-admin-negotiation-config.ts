"use client";

import { getAdminCatalogNegotiationConfig } from "@/app/lib/admin-orders";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";

export function useGetAdminNegotiationConfig() {
  return useApiQuery(
    QUERY_REGISTRY.getAdminNegotiationConfig,
    getAdminCatalogNegotiationConfig,
    []
  );
}
