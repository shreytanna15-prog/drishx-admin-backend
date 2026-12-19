"use client";

import { getFinanceParty } from "@/app/lib/admin-client-finance";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";

export function useGetFinanceParty(customerId: string | undefined, page: number) {
  return useApiQuery(
    QUERY_REGISTRY.getFinanceParty,
    () => getFinanceParty(customerId!, page),
    [customerId, page],
    { enabled: Boolean(customerId) }
  );
}
