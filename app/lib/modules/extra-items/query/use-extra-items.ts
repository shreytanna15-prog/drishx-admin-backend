"use client";

import { getAdminExtraItem, listAdminExtraItems } from "@/app/lib/admin-extra-items";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";

export function useGetExtraItems(params: { q: string; page: number; archived?: boolean }) {
  const { q, page, archived = false } = params;
  return useApiQuery(
    QUERY_REGISTRY.getExtraItems,
    () => listAdminExtraItems({ q, page, archived }),
    [q, page, archived]
  );
}

export function useGetExtraItem(id: string | null) {
  return useApiQuery(QUERY_REGISTRY.getExtraItem, () => getAdminExtraItem(id!), [id], {
    enabled: Boolean(id),
  });
}
