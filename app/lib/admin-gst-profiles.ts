import { adminFetch } from "@/app/lib/admin-api";
import type { Paginated } from "@/app/lib/types/api-client";

export type AdminGstProfile = {
  id: string;
  name: string;
  hsnCode: string;
  gstRatePercent: number;
  isDefault: boolean;
  lensProductCount: number;
  extraItemCount: number;
};

export type GstProfileInput = {
  name: string;
  hsnCode: string;
  gstRatePercent: number;
  isDefault?: boolean;
};

export type AdminGstProductOverride = {
  id: string;
  family: string;
  label: string;
  gstProfileId: string | null;
};

export async function listAdminGstProfiles(): Promise<AdminGstProfile[]> {
  const data = await adminFetch<{ items: AdminGstProfile[] }>("/api/finance/gst-profiles");
  return data.items;
}

export function saveAdminGstProfile(input: GstProfileInput & { id?: string }) {
  const { id, ...body } = input;
  return adminFetch<AdminGstProfile>(
    id ? `/api/finance/gst-profiles/${id}` : "/api/finance/gst-profiles",
    { method: id ? "PUT" : "POST", body: JSON.stringify(body) }
  );
}

export function setDefaultAdminGstProfile(id: string) {
  return adminFetch<AdminGstProfile>(`/api/finance/gst-profiles/${id}`, { method: "PATCH" });
}

export function deleteAdminGstProfile(id: string) {
  return adminFetch<{ ok: boolean }>(`/api/finance/gst-profiles/${id}`, { method: "DELETE" });
}

export function listAdminGstProductOverrides(params: { q: string; page: number }) {
  const sp = new URLSearchParams({ page: String(params.page), limit: "20" });
  if (params.q) sp.set("q", params.q);
  return adminFetch<Paginated<AdminGstProductOverride>>(
    `/api/finance/gst-profiles/products?${sp.toString()}`
  );
}

export function assignAdminGstProfile(input: { lensProductId: string; gstProfileId: string | null }) {
  return adminFetch<{ id: string; gstProfileId: string | null }>(
    "/api/finance/gst-profiles/products",
    { method: "PUT", body: JSON.stringify(input) }
  );
}
