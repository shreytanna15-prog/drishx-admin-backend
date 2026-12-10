"use client";

import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";
import {
  patchProductAlias,
  type AdminProductAlias,
} from "@/app/lib/admin-supplier-catalog-map";
import type { MutationOptions } from "@/app/lib/types/api-client";

type Vars = {
  aliasId: string;
  action: "map" | "ignore" | "unmap";
  lensProductVariantId?: string;
  lensProductId?: string | null;
  notes?: string | null;
};

export function usePatchProductAlias(
  supplierId: string,
  options?: MutationOptions<{ alias: AdminProductAlias }, Vars>
) {
  return useApiMutation(
    (vars: Vars) =>
      patchProductAlias(supplierId, vars.aliasId, {
        action: vars.action,
        lensProductVariantId: vars.lensProductVariantId,
        lensProductId: vars.lensProductId,
        notes: vars.notes,
      }),
    options
  );
}
