"use client";

import { quoteAdminCatalogCart } from "@/app/lib/admin-orders";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";

type Input = Parameters<typeof quoteAdminCatalogCart>[0];

export function useGetAdminCartQuote(input: Input, enabled: boolean) {
  const lineKey = JSON.stringify(input.lines);
  const requestKey = `${input.customerId}:${lineKey}`;
  return useApiQuery(
    QUERY_REGISTRY.getAdminCartQuote,
    async () => ({ ...await quoteAdminCatalogCart(input), requestKey }),
    [input.customerId, lineKey],
    { enabled: enabled && Boolean(input.customerId) && input.lines.length > 0 }
  );
}
