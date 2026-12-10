"use client";

import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";
import { importProductAliasTitles } from "@/app/lib/admin-supplier-catalog-map";
import type { MutationOptions } from "@/app/lib/types/api-client";

export function useImportProductAliases(
  supplierId: string,
  options?: MutationOptions<
    { created: number; skipped: number; totalSubmitted: number },
    string[]
  >
) {
  return useApiMutation(
    (titles: string[]) => importProductAliasTitles(supplierId, titles),
    options
  );
}
