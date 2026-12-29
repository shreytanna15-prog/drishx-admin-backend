"use client";

import {
  adjustAdminExtraItemStock,
  deleteAdminExtraItem,
  saveAdminExtraItem,
  uploadAdminExtraItemImage,
  type ExtraItemInput,
} from "@/app/lib/admin-extra-items";
import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";

export function useSaveExtraItem(onSaved: (id: string) => void) {
  return useApiMutation(
    async ({ photo, ...input }: ExtraItemInput & { id?: string; photo?: File | null }) => {
      const saved = await saveAdminExtraItem(input);
      onSaved(saved.id);
      return photo ? uploadAdminExtraItemImage({ id: saved.id, file: photo }) : saved;
    }
  );
}

export function useDeleteExtraItem() {
  return useApiMutation(deleteAdminExtraItem);
}

export function useAdjustExtraItemStock() {
  return useApiMutation(adjustAdminExtraItemStock);
}
