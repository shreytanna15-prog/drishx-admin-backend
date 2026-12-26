"use client";

import {
  addLensProductVariantsRequest,
  type LensProduct,
} from "@/app/lib/admin-lens-catalog";
import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";
import type { MutationOptions } from "@/app/lib/types/api-client";

export type AddLensProductVariantsPayload = {
  powerRangeIds: string[];
  axisIds?: string[];
  additionIds?: string[];
  purchasePrice?: number | null;
  sellingPrice?: number | null;
};

export type AddLensProductVariantsVariables = {
  productId: string;
  payload: AddLensProductVariantsPayload;
};

export function useAddLensProductVariants(
  options?: MutationOptions<
    { product: LensProduct },
    AddLensProductVariantsVariables
  >
) {
  return useApiMutation(
    ({ productId, payload }: AddLensProductVariantsVariables) =>
      addLensProductVariantsRequest(productId, payload),
    options
  );
}
