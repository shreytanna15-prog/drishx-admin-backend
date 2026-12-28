/**
 * Client wrappers for Power-wise Inventory (admin read-only browse).
 */

import { adminFetch } from "@/app/lib/admin-api";
import { downloadAuthenticatedFile } from "@/app/lib/admin-purchase-orders";
import type {
  CatalogMatrixFamilyCaps,
  CatalogMatrixModel,
} from "@/app/lib/catalog/catalog-matrix";

export type PowerWiseProductCard = {
  productId: string;
  name: string;
  familyCode: string;
  familyName: string;
  baseName: string;
  materialName: string | null;
  indexValue: number | null;
  coatingName: string | null;
  colorName: string | null;
  diameterName: string | null;
  progressiveTypeName: string | null;
  familyId: string;
  baseId: string;
  materialId: string | null;
  indexId: string | null;
  coatingId: string | null;
  colorId: string | null;
  diameterId: string | null;
  progressiveTypeId: string | null;
  variantCount: number;
  /** Distinct Level 2 sheets (power range + axis). */
  sheetCount: number;
  leafCount: number;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  totalBlocked: number;
  activeShortagesCount: number;
};

/** Level 2 — one catalog matrix sheet (power range + axis). */
export type PowerWiseVariantRow = {
  id: string;
  groupKey: string;
  skuCode: string;
  name: string;
  isActive: boolean;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis: number | null;
  rangeLabel: string;
  additions: number[];
  eyes: string[];
  variantCount: number;
  variantIds: string[];
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  totalBlocked: number;
  skuGroupId?: string;
  skuGroupLabel?: string;
  axes?: number[];
};

export function powerWiseAxisLabel(row: PowerWiseVariantRow): string {
  if (row.axes && row.axes.length > 1) return row.axes.join(", ");
  return row.axis != null ? String(row.axis) : "—";
}

/** Session that freezes this sheet, matched by key or any member variant. */
export function findSheetSession<
  S extends { productId: string | null; seedVariantId: string | null; groupKey: string | null },
>(
  sessions: S[],
  productId: string,
  sheet: { groupKey: string; variantIds: string[] }
): S | undefined {
  const members = new Set(sheet.variantIds);
  return sessions.find(
    (s) =>
      s.productId === productId &&
      (s.groupKey === sheet.groupKey ||
        (s.seedVariantId != null && members.has(s.seedVariantId)))
  );
}

export type PowerWiseMatrixCell = {
  onHand: number;
  reserved: number;
  available: number;
  blocked: number;
};

export type PowerWiseVariantMatrix = {
  productId: string;
  variantId: string;
  groupKey: string;
  skuCode: string;
  name: string;
  rangeLabel: string;
  axis: number | null;
  additions: number[];
  eyes: string[];
  variantCount: number;
  skuGroupId?: string | null;
  skuGroupLabel?: string | null;
  family: CatalogMatrixFamilyCaps & { code: string; name: string };
  variants: Array<{
    id: string;
    sphMin: number;
    sphMax: number;
    cylMin: number;
    cylMax: number;
    axis: number | null;
    eye: string | null;
    addition: { value: number | null } | null;
    addMin: number | null;
    skuGroupId?: string | null;
    skuGroupLabel?: string | null;
  }>;
  leaves: Record<string, PowerWiseMatrixCell>;
  matrix: CatalogMatrixModel;
};

export function fetchPowerWiseProducts(params?: {
  q?: string;
  familyCode?: string;
  familyId?: string;
  baseId?: string;
  materialId?: string;
  indexId?: string;
  coatingId?: string;
  colorId?: string;
  diameterId?: string;
  progressiveTypeId?: string;
  shortageOnly?: boolean;
}) {
  const sp = new URLSearchParams();
  if (params?.q) sp.set("q", params.q);
  if (params?.familyCode) sp.set("familyCode", params.familyCode);
  if (params?.familyId) sp.set("familyId", params.familyId);
  if (params?.baseId) sp.set("baseId", params.baseId);
  if (params?.materialId) sp.set("materialId", params.materialId);
  if (params?.indexId) sp.set("indexId", params.indexId);
  if (params?.coatingId) sp.set("coatingId", params.coatingId);
  if (params?.colorId) sp.set("colorId", params.colorId);
  if (params?.diameterId) sp.set("diameterId", params.diameterId);
  if (params?.progressiveTypeId) {
    sp.set("progressiveTypeId", params.progressiveTypeId);
  }
  if (params?.shortageOnly) sp.set("shortageOnly", "true");
  const qs = sp.toString();
  return adminFetch<{ products: PowerWiseProductCard[] }>(
    `/api/admin/stock/power-wise/products${qs ? `?${qs}` : ""}`
  );
}

export function fetchPowerWiseVariants(
  productId: string,
  params?: {
    q?: string;
    includeInactive?: boolean;
    axis?: number;
  }
) {
  const sp = new URLSearchParams();
  if (params?.q) sp.set("q", params.q);
  if (params?.includeInactive) sp.set("includeInactive", "true");
  if (params?.axis != null) sp.set("axis", String(params.axis));
  const qs = sp.toString();
  return adminFetch<{
    product: {
      productId: string;
      name: string;
      familyCode: string;
      familyName: string;
    };
    variants: PowerWiseVariantRow[];
  }>(
    `/api/admin/stock/power-wise/products/${productId}/variants${
      qs ? `?${qs}` : ""
    }`
  );
}

export function fetchPowerWiseVariantMatrix(
  productId: string,
  variantId: string,
  options?: { followOpenSession?: boolean }
) {
  return adminFetch<PowerWiseVariantMatrix>(
    `/api/admin/stock/power-wise/products/${productId}/variants/${variantId}/matrix${
      options?.followOpenSession ? "?session=open" : ""
    }`
  );
}

export async function downloadPowerWiseVariantExport(
  productId: string,
  variantId: string,
  format: "xlsx" | "pdf"
) {
  await downloadAuthenticatedFile(
    `/api/admin/stock/power-wise/products/${productId}/variants/${variantId}/export?format=${format}`,
    `power-wise-matrix.${format === "xlsx" ? "xlsx" : "pdf"}`
  );
}

/** Stock Check L3 — shared Available/Counted workbook (or PDF companion). */
export async function downloadStockCheckCountExport(
  productId: string,
  variantId: string,
  format: "xlsx" | "pdf"
) {
  await downloadAuthenticatedFile(
    `/api/admin/stock/check-export/${productId}/${variantId}?format=${format}`,
    `stock-check-matrix.${format === "xlsx" ? "xlsx" : "pdf"}`
  );
}

/** Zip of per-sheet Stock Check Available/Counted workbooks. */
export async function downloadStockCheckCountExportZip(
  sheets: Array<{ productId: string; variantId: string }>
) {
  const { getAccessToken } = await import("@/app/lib/client-auth");
  const { adminAuthFetch } = await import("@/app/lib/admin-auth-fetch");
  const { AdminApiError } = await import("@/app/lib/admin-api");
  const token = getAccessToken();
  if (!token) throw new AdminApiError("Not signed in.", 401);
  const res = await adminAuthFetch("/api/admin/stock/check-export/zip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sheets }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new AdminApiError(
      typeof data.error === "string" ? data.error : "Zip download failed.",
      res.status
    );
  }
  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = /filename="([^"]+)"/i.exec(disposition);
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = match?.[1] ?? "stock-check-sheets.zip";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}

export async function downloadStockAdjustmentVariantExport(
  productId: string,
  variantId: string,
  format: "xlsx" | "pdf"
) {
  await downloadAuthenticatedFile(
    `/api/admin/stock/adjustments/${productId}/variants/${variantId}/export?format=${format}`,
    `stock-adjustment-matrix.${format === "xlsx" ? "xlsx" : "pdf"}`
  );
}
