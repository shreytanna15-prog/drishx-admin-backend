/**
 * Client wrappers for Lens* attribute masters + LensProduct parent/variants (RC-04).
 */

import { adminFetch } from "./admin-api";
import type { Paginated } from "./types/api-client";

export type LensAttributeType =
  | "family"
  | "base"
  | "material"
  | "index"
  | "coating"
  | "color"
  | "axis"
  | "addition"
  | "diameter"
  | "progressive-type";

export type LensAttribute = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  value?: number;
  supportsAxis?: boolean;
  supportsAdd?: boolean;
  supportsEye?: boolean;
  supportsProgressiveType?: boolean;
  createdAt: string;
  updatedAt: string;
};

/** RC-03 power-range master (SPH/CYL bounds). `label` is `-6.00/+2.00`. */
export type LensPowerRange = {
  id: string;
  label: string;
  cylSummary: string;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type LensPowerRangeBounds = {
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
};

export type LensAttrRef = { id: string; code: string; name: string };

export type LensFamilyRef = LensAttrRef & {
  supportsAxis: boolean;
  supportsAdd: boolean;
  supportsEye: boolean;
  supportsProgressiveType: boolean;
};

export type LensAttrValueRef = LensAttrRef & { value: number | null };

export type LensProductVariant = {
  id: string;
  productId: string;
  powerRangeId: string;
  axisId: string | null;
  additionId: string | null;
  skuCode: string;
  name: string;
  rangeType: string;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  addMin: number | null;
  addMax: number | null;
  axis: number | null;
  eye: string | null;
  purchasePrice: number;
  sellingPrice: number;
  isActive: boolean;
  skuGroupId?: string | null;
  skuGroupLabel?: string | null;
  createdAt: string;
  updatedAt: string;
  powerRange: {
    id: string;
    label: string;
    cylSummary: string;
    sphMin: number;
    sphMax: number;
    cylMin: number;
    cylMax: number;
  };
  rangeLabel: string;
  rangeSummary: string;
  axisRef: LensAttrValueRef | null;
  addition: LensAttrValueRef | null;
  product: {
    id: string;
    baseCode: string;
    familyId: string;
    baseId: string;
    materialId: string | null;
    indexId: string | null;
    colorId: string | null;
    coatingId: string | null;
    diameterId: string | null;
    progressiveTypeId: string | null;
    family: LensFamilyRef;
    base: LensAttrRef;
    material: LensAttrRef | null;
    index: LensAttrValueRef | null;
    color: LensAttrRef | null;
    coating: LensAttrRef | null;
    diameter: LensAttrRef | null;
    progressiveType: LensAttrRef | null;
    attributeSummary: string;
  };
  rangeCard?: {
    key: string;
    powerRangeId: string;
    axisId: string | null;
    axis: number | null;
    rangeLabel: string;
    childVariantIds: string[];
    representativeId: string;
    purchasePrice: number;
    sellingPrice: number;
    isActive: boolean;
    priceMismatch: boolean;
    statusMixed: boolean;
    displaySku: string;
    displayName: string;
    childCount: number;
  } | null;
};

export type LensProduct = {
  id: string;
  baseCode: string;
  familyId: string;
  baseId: string;
  materialId: string | null;
  indexId: string | null;
  colorId: string | null;
  coatingId: string | null;
  diameterId: string | null;
  progressiveTypeId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  family: LensFamilyRef;
  base: LensAttrRef;
  material: LensAttrRef | null;
  index: LensAttrValueRef | null;
  color: LensAttrRef | null;
  coating: LensAttrRef | null;
  diameter: LensAttrRef | null;
  progressiveType: LensAttrRef | null;
  attributeSummary: string;
  variantCount: number;
  rangeCount?: number;
  skuGroups?: LensProductSkuGroup[];
  variants: LensProductVariant[];
};

export type LensProductSkuGroup = {
  id: string;
  label: string;
  sellingPrice: number;
  primaryVariantId: string | null;
  memberVariantIds: string[];
};

export type CompatibilityResponse = {
  bases: Array<{
    baseId: string;
    baseCode: string;
    baseName: string;
    materials: Array<{
      id: string;
      code: string;
      name: string;
      isActive: boolean;
    }>;
  }>;
};

export type VariantPreview = {
  powerRangeId: string;
  axisId: string | null;
  axisLabel: string | null;
  additionId: string | null;
  additionLabel: string | null;
  eye: string | null;
  skuCode: string;
  name: string;
  rangeLabel: string;
};

export function fetchLensAttributes(
  type: LensAttributeType,
  opts?: { activeOnly?: boolean }
) {
  const sp = new URLSearchParams();
  if (opts?.activeOnly) sp.set("activeOnly", "true");
  const qs = sp.toString();
  return adminFetch<{ type: string; items: LensAttribute[] }>(
    `/api/admin/catalog/attributes/${type}${qs ? `?${qs}` : ""}`
  );
}

export function createLensAttributeRequest(
  type: LensAttributeType,
  body: {
    code: string;
    name: string;
    sortOrder?: number;
    isActive?: boolean;
    value?: number | null;
  }
) {
  return adminFetch<{ item: LensAttribute }>(
    `/api/admin/catalog/attributes/${type}`,
    { method: "POST", body: JSON.stringify(body) }
  );
}

export function updateLensAttributeRequest(
  type: LensAttributeType,
  id: string,
  body: {
    code?: string;
    name?: string;
    sortOrder?: number;
    isActive?: boolean;
    value?: number | null;
  }
) {
  return adminFetch<{ item: LensAttribute }>(
    `/api/admin/catalog/attributes/${type}/${id}`,
    { method: "PATCH", body: JSON.stringify(body) }
  );
}

export function fetchLensPowerRanges(opts?: { activeOnly?: boolean }) {
  const sp = new URLSearchParams();
  if (opts?.activeOnly) sp.set("activeOnly", "true");
  const qs = sp.toString();
  return adminFetch<{ items: LensPowerRange[] }>(
    `/api/admin/catalog/power-ranges${qs ? `?${qs}` : ""}`
  );
}

export function createLensPowerRangeRequest(
  body: LensPowerRangeBounds & { sortOrder?: number; isActive?: boolean }
) {
  return adminFetch<{ item: LensPowerRange }>(`/api/admin/catalog/power-ranges`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateLensPowerRangeRequest(
  id: string,
  body: Partial<LensPowerRangeBounds> & { sortOrder?: number; isActive?: boolean }
) {
  return adminFetch<{ item: LensPowerRange }>(
    `/api/admin/catalog/power-ranges/${id}`,
    { method: "PATCH", body: JSON.stringify(body) }
  );
}

export function fetchAttributeCompatibility(baseId?: string) {
  const sp = new URLSearchParams();
  if (baseId) sp.set("baseId", baseId);
  const qs = sp.toString();
  return adminFetch<CompatibilityResponse>(
    `/api/admin/catalog/attributes/compatibility${qs ? `?${qs}` : ""}`
  );
}

export function fetchLensProducts(params?: {
  view?: "flat" | "grouped";
  q?: string;
  familyId?: string;
  baseId?: string;
  materialId?: string;
  coatingId?: string;
  powerRangeId?: string;
  isActive?: boolean | null;
  page?: number;
  limit?: number;
}) {
  const sp = new URLSearchParams();
  sp.set("view", params?.view ?? "flat");
  if (params?.q) sp.set("q", params.q);
  if (params?.familyId) sp.set("familyId", params.familyId);
  if (params?.baseId) sp.set("baseId", params.baseId);
  if (params?.materialId) sp.set("materialId", params.materialId);
  if (params?.coatingId) sp.set("coatingId", params.coatingId);
  if (params?.powerRangeId) sp.set("powerRangeId", params.powerRangeId);
  if (params?.isActive === true) sp.set("isActive", "true");
  if (params?.isActive === false) sp.set("isActive", "false");
  if (params?.page) sp.set("page", String(params.page));
  if (params?.limit) sp.set("limit", String(params.limit));
  return adminFetch<
    Paginated<LensProductVariant | LensProduct> & {
      items: Array<LensProductVariant | LensProduct>;
      view: "flat" | "grouped";
    }
  >(`/api/admin/catalog/lens-products?${sp.toString()}`);
}

export type CatalogListParams = {
  q?: string;
  familyId?: string;
  baseId?: string;
  materialId?: string;
  coatingId?: string;
  isActive?: boolean | null;
  page?: number;
  limit?: number;
};

export type CatalogSellRow = {
  key: string;
  kind: "group" | "range";
  productId: string;
  groupId: string | null;
  label: string;
  attributeSummary: string;
  rangeLabel: string;
  sellingPrice: number | null;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  isActive: boolean;
  statusMixed: boolean;
  cards: NonNullable<LensProductVariant["rangeCard"]>[];
};

export async function fetchCatalogSellRows(params: CatalogListParams) {
  const sp = new URLSearchParams({ view: "sell" });
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  return adminFetch<Paginated<CatalogSellRow>>(
    `/api/admin/catalog/lens-products?${sp.toString()}`
  );
}

export async function fetchCatalogParents(params: CatalogListParams) {
  const res = await fetchLensProducts({ ...params, view: "grouped" });
  return { ...res, items: res.items as LensProduct[] } as Paginated<LensProduct>;
}

export function fetchLensProduct(id: string) {
  return adminFetch<{ product: LensProduct }>(
    `/api/admin/catalog/lens-products/${id}`
  );
}

export function fetchLensProductVariant(id: string) {
  return adminFetch<{ variant: LensProductVariant }>(
    `/api/admin/catalog/lens-products/variants/${id}`
  );
}

export function createLensProductRequest(body: Record<string, unknown>) {
  return adminFetch<{ product: LensProduct }>(
    `/api/admin/catalog/lens-products`,
    { method: "POST", body: JSON.stringify(body) }
  );
}

export function previewLensProductRequest(body: Record<string, unknown>) {
  return adminFetch<{
    preview: {
      baseCode: string;
      existingParentId: string | null;
      variants: VariantPreview[];
    };
  }>(`/api/admin/catalog/lens-products`, {
    method: "POST",
    body: JSON.stringify({ ...body, preview: true }),
  });
}

export function addLensProductVariantsRequest(
  productId: string,
  body: {
    powerRangeIds: string[];
    axisIds?: string[];
    additionIds?: string[];
    purchasePrice?: number | null;
    sellingPrice?: number | null;
  }
) {
  return adminFetch<{ product: LensProduct }>(
    `/api/admin/catalog/lens-products/${productId}`,
    { method: "POST", body: JSON.stringify(body) }
  );
}

export function updateLensProductParentRequest(
  productId: string,
  body: { coatingId: string | null }
) {
  return adminFetch<{ product: LensProduct }>(
    `/api/admin/catalog/lens-products/${productId}`,
    { method: "PATCH", body: JSON.stringify(body) }
  );
}

export function updateLensProductVariantRequest(
  id: string,
  body: Record<string, unknown>
) {
  return adminFetch<{ variant: LensProductVariant }>(
    `/api/admin/catalog/lens-products/variants/${id}`,
    { method: "PATCH", body: JSON.stringify(body) }
  );
}

export type CatalogStockLeaf = {
  id: string;
  variantId: string;
  sph: number;
  cyl: number;
  current: number;
  blockedQty: number;
  minStock: number;
  targetStock: number;
  updatedAt: string;
};

export type CatalogMatrixStockResponse = {
  productId: string;
  family: LensFamilyRef & { name: string };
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
  leaves: Record<string, CatalogStockLeaf>;
};

/** GET live Current / Threshold / Target for a catalog parent matrix. */
export function fetchLensProductMatrixStock(productId: string) {
  return adminFetch<CatalogMatrixStockResponse>(
    `/api/admin/catalog/lens-products/${productId}/matrix`
  );
}

/** PATCH threshold/target — upserts LensProductPower leaves (never changes quantity). */
export function saveLensProductMatrixRulesRequest(
  productId: string,
  edits: Array<{
    variantId: string;
    sph: number;
    cyl: number;
    minStock: number;
    targetStock: number;
  }>
) {
  return adminFetch<{ leaves: CatalogStockLeaf[]; updated: number }>(
    `/api/admin/catalog/lens-products/${productId}/matrix/rules`,
    { method: "PATCH", body: JSON.stringify({ edits }) }
  );
}

export type ProductSkuGroupMember = {
  id: string;
  variantId: string;
  sortOrder: number;
  skuCode: string;
  name: string;
  sellingPrice: number;
  purchasePrice: number;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis: number | null;
  isActive: boolean;
  powerRangeId?: string;
  axisId?: string | null;
};

export type ProductSkuGroup = {
  id: string;
  productId: string;
  name: string | null;
  label: string;
  generatedName: string;
  sellingPrice: number;
  isActive: boolean;
  primaryVariantId: string | null;
  members: ProductSkuGroupMember[];
};

export type SkuGroupPreviewCell = {
  axis: number | null;
  sph: number;
  cyl: number;
  variantId: string | null;
  status: "ok" | "collision" | "empty";
  skuCodes?: string[];
};

export type SkuGroupPreview = {
  sphValues: number[];
  cylValues: number[];
  legend: { variantId: string; skuCode: string; color: string }[];
  cells: SkuGroupPreviewCell[];
  axes: Array<{ axis: number | null; axisKey: string; allowedCylBySph: Record<string, number[]> }>;
  allowedCylBySph: Record<string, number[]>;
  allowedCylBySphByAxis: Record<string, Record<string, number[]>>;
  collisions: Array<{
    key: string;
    sph: number;
    cyl: number;
    skuCodes: string[];
  }>;
};

export function fetchProductSkuGroup(productId: string) {
  return adminFetch<{ group: ProductSkuGroup | null }>(
    `/api/admin/catalog/lens-products/${productId}/sku-group`
  );
}

export function upsertProductSkuGroupRequest(
  productId: string,
  body: {
    name?: string | null;
    sellingPrice: number;
    primaryVariantId?: string | null;
    memberVariantIds: string[];
  }
) {
  return adminFetch<{ group: ProductSkuGroup }>(
    `/api/admin/catalog/lens-products/${productId}/sku-group`,
    { method: "PUT", body: JSON.stringify(body) }
  );
}

export function activateProductSkuGroupRequest(productId: string) {
  return adminFetch<{ group: ProductSkuGroup }>(
    `/api/admin/catalog/lens-products/${productId}/sku-group/activate`,
    { method: "POST" }
  );
}

export function deactivateProductSkuGroupRequest(productId: string) {
  return adminFetch<{ group: ProductSkuGroup }>(
    `/api/admin/catalog/lens-products/${productId}/sku-group/deactivate`,
    { method: "POST" }
  );
}

export function deleteProductSkuGroupRequest(productId: string) {
  return adminFetch<{ ok: true }>(
    `/api/admin/catalog/lens-products/${productId}/sku-group`,
    { method: "DELETE" }
  );
}

export function previewProductSkuGroupRequest(
  productId: string,
  memberVariantIds?: string[]
) {
  const sp = new URLSearchParams();
  if (memberVariantIds?.length) {
    sp.set("memberVariantIds", memberVariantIds.join(","));
  }
  const q = sp.toString();
  return adminFetch<SkuGroupPreview>(
    `/api/admin/catalog/lens-products/${productId}/sku-group/preview${q ? `?${q}` : ""}`
  );
}

export function fetchProductSkuGroups(productId: string) {
  return adminFetch<{ groups: ProductSkuGroup[] }>(
    `/api/admin/catalog/lens-products/${productId}/sku-groups`
  );
}

export type ProductSkuGroupListStatus = "all" | "active" | "draft";

export type ProductSkuGroupListItem = {
  id: string;
  label: string;
  productId: string;
  productName: string;
  family: string;
  sellingPrice: number;
  rangeCount: number;
  status: "active" | "draft";
  updatedAt: string;
};

export type ProductSkuGroupListParams = {
  q?: string;
  status?: ProductSkuGroupListStatus;
  page?: number;
  limit?: number;
};

export function fetchAllProductSkuGroups(params: ProductSkuGroupListParams = {}) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.status) sp.set("status", params.status);
  if (params.page) sp.set("page", String(params.page));
  if (params.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return adminFetch<Paginated<ProductSkuGroupListItem>>(
    `/api/admin/catalog/sku-groups${qs ? `?${qs}` : ""}`
  );
}

export function fetchProductSkuGroupById(groupId: string) {
  return adminFetch<{ group: ProductSkuGroup }>(
    `/api/admin/catalog/sku-groups/${groupId}`
  );
}

export function updateProductSkuGroupPriceRequest(
  groupId: string,
  sellingPrice: number
) {
  return adminFetch<{ group: ProductSkuGroup }>(
    `/api/admin/catalog/sku-groups/${groupId}/price`,
    { method: "PATCH", body: JSON.stringify({ sellingPrice }) }
  );
}

export function createProductSkuGroupRequest(
  productId: string,
  body: {
    name?: string | null;
    sellingPrice: number;
    primaryVariantId?: string | null;
    memberVariantIds: string[];
  }
) {
  return adminFetch<{ group: ProductSkuGroup }>(
    `/api/admin/catalog/lens-products/${productId}/sku-groups`,
    { method: "POST", body: JSON.stringify(body) }
  );
}

export function updateProductSkuGroupByIdRequest(
  groupId: string,
  body: {
    name?: string | null;
    sellingPrice: number;
    primaryVariantId?: string | null;
    memberVariantIds: string[];
  }
) {
  return adminFetch<{ group: ProductSkuGroup }>(
    `/api/admin/catalog/sku-groups/${groupId}`,
    { method: "PUT", body: JSON.stringify(body) }
  );
}

export function activateProductSkuGroupByIdRequest(groupId: string) {
  return adminFetch<{ group: ProductSkuGroup }>(
    `/api/admin/catalog/sku-groups/${groupId}/activate`,
    { method: "POST" }
  );
}

export function deactivateProductSkuGroupByIdRequest(groupId: string) {
  return adminFetch<{ group: ProductSkuGroup }>(
    `/api/admin/catalog/sku-groups/${groupId}/deactivate`,
    { method: "POST" }
  );
}

export function deleteProductSkuGroupByIdRequest(groupId: string) {
  return adminFetch<{ ok: true }>(`/api/admin/catalog/sku-groups/${groupId}`, {
    method: "DELETE",
  });
}

export function previewProductSkuGroupByIdRequest(
  groupId: string,
  memberVariantIds?: string[]
) {
  const sp = new URLSearchParams();
  if (memberVariantIds?.length) {
    sp.set("memberVariantIds", memberVariantIds.join(","));
  }
  const q = sp.toString();
  return adminFetch<SkuGroupPreview>(
    `/api/admin/catalog/sku-groups/${groupId}/preview${q ? `?${q}` : ""}`
  );
}

export { steppedRange as steppedPowerRange } from "./catalog/lens-product-range";
export {
  formatCylSummary,
  formatPowerLabel,
  formatPowerRangeCompact,
  formatPowerRangeLabel,
  formatPowerRangeSpan,
  getPowerSelectOptions,
} from "./catalog/catalog-power-select-options";
export {
  getAdditionSelectOptions,
  getAxisSelectOptions,
  getDiameterSelectOptions,
} from "./catalog/catalog-axis-add-diameter-options";
