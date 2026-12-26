"use client";

import {
  updateLensProductVariantRequest,
  type LensProductVariant,
} from "@/app/lib/admin-lens-catalog";
import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";
import type { MutationOptions } from "@/app/lib/types/api-client";

export type UpdateLensProductVariantPayload = {
  purchasePrice?: number | null;
  sellingPrice?: number | null;
  isActive?: boolean;
};

export type UpdateLensProductVariantVariables = {
  id: string;
  payload: UpdateLensProductVariantPayload;
};

export function useUpdateLensProductVariant(
  options?: MutationOptions<
    { variant: LensProductVariant },
    UpdateLensProductVariantVariables
  >
) {
  return useApiMutation(
    ({ id, payload }: UpdateLensProductVariantVariables) =>
      updateLensProductVariantRequest(id, payload),
    options
  );
}
