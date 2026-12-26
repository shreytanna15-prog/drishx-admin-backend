"use client";

import {
  updateLensProductParentRequest,
  type LensProduct,
} from "@/app/lib/admin-lens-catalog";
import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";
import type { MutationOptions } from "@/app/lib/types/api-client";

export type UpdateLensProductParentVariables = {
  productId: string;
  payload: { coatingId: string | null };
};

export function useUpdateLensProductParent(
  options?: MutationOptions<
    { product: LensProduct },
    UpdateLensProductParentVariables
  >
) {
  return useApiMutation(
    ({ productId, payload }: UpdateLensProductParentVariables) =>
      updateLensProductParentRequest(productId, payload),
    options
  );
}
