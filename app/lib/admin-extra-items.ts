import { adminFetch } from "@/app/lib/admin-api";
import type { Paginated } from "@/app/lib/types/api-client";
import type { GstProfileRef } from "@/app/lib/finance/gst-profile-rules";

export type AdminExtraItem = {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  imageUrl: string | null;
  purchasePrice: number;
  sellingPrice: number;
  quantity: number;
  reserved: number;
  available: number;
  minStock: number;
  lowStock: boolean;
  unit: string;
  gstProfileId: string;
  gstProfile: GstProfileRef;
  archivedAt: string | null;
};

export type AdminExtraItemMovement = {
  id: string;
  movementType: string;
  quantity: number;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  notes: string | null;
  createdAt: string;
  order: { id: string; orderNumber: number | string | null } | null;
};

export type AdminExtraItemDetail = AdminExtraItem & { movements: AdminExtraItemMovement[] };

export type ExtraItemInput = {
  name: string;
  sku: string;
  description: string;
  purchasePrice: number;
  sellingPrice: number;
  minStock: number;
  unit: string;
  gstProfileId: string;
  quantity?: number;
  removeImage?: boolean;
};

const BASE = "/api/admin/extra-items";

export function listAdminExtraItems(params: { q: string; page: number; limit?: number; archived?: boolean }) {
  const sp = new URLSearchParams({ page: String(params.page), limit: String(params.limit ?? 20) });
  if (params.q) sp.set("q", params.q);
  if (params.archived) sp.set("archived", "1");
  return adminFetch<Paginated<AdminExtraItem>>(`${BASE}?${sp.toString()}`);
}

export function getAdminExtraItem(id: string) {
  return adminFetch<AdminExtraItemDetail>(`${BASE}/${id}`);
}

export function saveAdminExtraItem({ id, ...body }: ExtraItemInput & { id?: string }) {
  return adminFetch<AdminExtraItemDetail>(id ? `${BASE}/${id}` : BASE, {
    method: id ? "PUT" : "POST",
    body: JSON.stringify(body),
  });
}

export function deleteAdminExtraItem(id: string) {
  return adminFetch<{ ok: boolean; archived: boolean }>(`${BASE}/${id}`, { method: "DELETE" });
}

export function adjustAdminExtraItemStock({ id, ...body }: { id: string; delta: number; reason: string }) {
  return adminFetch<AdminExtraItemDetail>(`${BASE}/${id}/stock`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function uploadAdminExtraItemImage({ id, file }: { id: string; file: File }) {
  const form = new FormData();
  form.set("file", file);
  return adminFetch<AdminExtraItemDetail>(`${BASE}/${id}/image`, { method: "POST", body: form });
}
