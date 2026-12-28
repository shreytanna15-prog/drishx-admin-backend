"use client";

import {
  fetchCatalogParents,
  fetchCatalogSellRows,
  type CatalogListParams,
  type CatalogSellRow,
  type LensProduct,
} from "@/app/lib/admin-lens-catalog";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";
import type { Paginated, QueryOptions } from "@/app/lib/types/api-client";

function deps(p: CatalogListParams) {
  return [p.q, p.familyId, p.baseId, p.materialId, p.coatingId, p.isActive, p.page, p.limit];
}

export function useGetCatalogSellRows(
  params: CatalogListParams,
  options?: QueryOptions<Paginated<CatalogSellRow>>
) {
  return useApiQuery(
    QUERY_REGISTRY.getCatalogSellRows,
    () => fetchCatalogSellRows(params),
    deps(params),
    options
  );
}

export function useGetCatalogParents(
  params: CatalogListParams,
  options?: QueryOptions<Paginated<LensProduct>>
) {
  return useApiQuery(
    QUERY_REGISTRY.getCatalogParents,
    () => fetchCatalogParents(params),
    deps(params),
    options
  );
}
