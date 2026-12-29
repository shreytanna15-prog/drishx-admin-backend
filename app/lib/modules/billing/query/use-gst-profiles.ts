"use client";

import {
  listAdminGstProductOverrides,
  listAdminGstProfiles,
} from "@/app/lib/admin-gst-profiles";
import { QUERY_REGISTRY } from "@/app/lib/constants/api-registry";
import { useApiQuery } from "@/app/lib/hooks/use-api-query";

export function useGetGstProfiles() {
  return useApiQuery(QUERY_REGISTRY.getGstProfiles, listAdminGstProfiles, []);
}

export function useGetGstProductOverrides(q: string, page: number) {
  return useApiQuery(
    QUERY_REGISTRY.getGstProductOverrides,
    () => listAdminGstProductOverrides({ q, page }),
    [q, page]
  );
}
