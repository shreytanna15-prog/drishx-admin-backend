"use client";

import {
  assignAdminGstProfile,
  deleteAdminGstProfile,
  saveAdminGstProfile,
  setDefaultAdminGstProfile,
} from "@/app/lib/admin-gst-profiles";
import { useApiMutation } from "@/app/lib/hooks/use-api-mutation";

export function useGstProfileMutations(onChanged: () => void) {
  const onSuccess = () => onChanged();
  return {
    save: useApiMutation(saveAdminGstProfile, { onSuccess }),
    setDefault: useApiMutation(setDefaultAdminGstProfile, { onSuccess }),
    remove: useApiMutation(deleteAdminGstProfile, { onSuccess }),
    assign: useApiMutation(assignAdminGstProfile, { onSuccess }),
  };
}
