import { adminFetch } from "@/app/lib/admin-api";

export type AdminProductAlias = {
  id: string;
  supplierId: string;
  supplier?: { id: string; name: string };
  externalName: string;
  externalKey: string;
  status: "UNMAPPED" | "MAPPED" | "IGNORED";
  notes: string | null;
  lensProductId: string | null;
  lensProductVariantId: string | null;
  variant: {
    id: string;
    skuCode: string;
    name: string;
    productId: string;
    productLabel: string;
  } | null;
  product: {
    id: string;
    baseCode: string;
    label: string;
  } | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminPhraseMap = {
  id: string;
  supplierId: string | null;
  scopeKey: string;
  externalPhrase: string;
  externalKey: string;
  active: boolean;
  targets: Array<{
    id: string;
    targetType: string;
    targetId: string | null;
    tagCode: string | null;
    /** e.g. Index, Coating, Family */
    kind: string;
    label: string | null;
    /** e.g. "Index · 1.56 (IDX156)" */
    display: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

export type AdminMapVariant = {
  id: string;
  skuCode: string;
  name: string;
  productId: string;
  productLabel: string;
  score?: number;
  matchedPhrases?: string[];
};

export type AdminAttributeCandidate = {
  lensProductVariantId: string;
  productId: string;
  productLabel: string;
  variantName: string;
  skuCode: string;
  score: number;
  matchedPhrases: string[];
};

export type AdminPhraseTargetOption = {
  id: string;
  label: string;
  code?: string;
  kind: string;
};

function base(supplierId: string) {
  return `/api/procurement/suppliers/${encodeURIComponent(supplierId)}`;
}

const catalogMapsBase = "/api/procurement/catalog-maps";

export function fetchCatalogProductAliases(
  params: {
    supplierId?: string;
    status?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  } = {}
) {
  const sp = new URLSearchParams();
  if (params.supplierId) sp.set("supplierId", params.supplierId);
  if (params.status) sp.set("status", params.status);
  if (params.q) sp.set("q", params.q);
  if (params.page) sp.set("page", String(params.page));
  if (params.pageSize) sp.set("pageSize", String(params.pageSize));
  const qs = sp.toString();
  return adminFetch<{
    items: AdminProductAlias[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
    canEdit: boolean;
  }>(`${catalogMapsBase}/product-aliases${qs ? `?${qs}` : ""}`);
}

export function catalogMapAction(
  body:
    | { action: "import"; supplierIds: string[]; titles: string[] }
    | {
        action: "map";
        supplierIds: string[];
        externalName: string;
        lensProductVariantId: string;
        lensProductId?: string | null;
        notes?: string | null;
      }
    | { action: "ignore"; supplierIds: string[]; externalName: string; notes?: string | null }
) {
  return adminFetch<{
    created?: number;
    skipped?: number;
    mapped?: number;
    ignored?: number;
    aliases?: AdminProductAlias[];
    suppliers?: number;
    totalSubmitted?: number;
  }>(`${catalogMapsBase}/product-aliases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function searchCatalogMapVariants(params: {
  q?: string;
  title?: string;
  supplierId?: string;
  page?: number;
  pageSize?: number;
  limit?: number;
} = {}) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.title) sp.set("title", params.title);
  if (params.supplierId) sp.set("supplierId", params.supplierId);
  if (params.page) sp.set("page", String(params.page));
  if (params.pageSize) sp.set("pageSize", String(params.pageSize));
  if (params.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return adminFetch<{
    items?: AdminMapVariant[];
    suggestions?: AdminMapVariant[];
    candidates?: AdminAttributeCandidate[];
    unknownTokens?: string[];
    hits?: Array<{ phrase: string; scope: string; targetCount: number }>;
    matchedPhrases?: Array<{
      phrase: string;
      targetType: string;
      targetId: string;
      tagCode?: string | null;
    }>;
    mappedAliasVariantId?: string | null;
    page?: number;
    pageSize?: number;
    total?: number;
    hasMore?: boolean;
  }>(`${catalogMapsBase}/variant-search${qs ? `?${qs}` : ""}`);
}

export function searchCatalogAttributeTargets(params: {
  kind: string;
  q?: string;
  limit?: number;
}) {
  const sp = new URLSearchParams({ kind: params.kind });
  if (params.q) sp.set("q", params.q);
  if (params.limit) sp.set("limit", String(params.limit));
  return adminFetch<{ items: AdminPhraseTargetOption[] }>(
    `${catalogMapsBase}/attribute-targets?${sp}`
  );
}

export function fetchCatalogPhraseMaps(
  params: { supplierId?: string; q?: string; page?: number; includeGlobal?: boolean } = {}
) {
  const sp = new URLSearchParams();
  if (params.supplierId) sp.set("supplierId", params.supplierId);
  if (params.q) sp.set("q", params.q);
  if (params.page) sp.set("page", String(params.page));
  if (params.includeGlobal === false) sp.set("includeGlobal", "0");
  const qs = sp.toString();
  return adminFetch<{
    items: AdminPhraseMap[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
    canEdit: boolean;
  }>(`${catalogMapsBase}/phrase-maps${qs ? `?${qs}` : ""}`);
}

export function createCatalogPhraseMap(body: {
  externalPhrase: string;
  targets: Array<{
    targetType: string;
    targetId?: string | null;
    tagCode?: string | null;
  }>;
  supplierIds?: string[];
  supplierId?: string | null;
  global?: boolean;
  active?: boolean;
}) {
  return adminFetch<{ phrases: AdminPhraseMap[]; count: number }>(
    `${catalogMapsBase}/phrase-maps`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );
}

export function fetchProductAliases(
  supplierId: string,
  params: {
    status?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  } = {}
) {
  const sp = new URLSearchParams();
  if (params.status) sp.set("status", params.status);
  if (params.q) sp.set("q", params.q);
  if (params.page) sp.set("page", String(params.page));
  if (params.pageSize) sp.set("pageSize", String(params.pageSize));
  const qs = sp.toString();
  return adminFetch<{
    items: AdminProductAlias[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
    canEdit: boolean;
  }>(`${base(supplierId)}/product-aliases${qs ? `?${qs}` : ""}`);
}

export function importProductAliasTitles(supplierId: string, titles: string[]) {
  return adminFetch<{ created: number; skipped: number; totalSubmitted: number }>(
    `${base(supplierId)}/product-aliases`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ titles }),
    }
  );
}

/** Ensure alias exists for Excel title and map (or ignore) in one call. */
export function mapOrIgnoreTitle(
  supplierId: string,
  body:
    | {
        action: "map";
        externalName: string;
        lensProductVariantId: string;
        lensProductId?: string | null;
        notes?: string | null;
      }
    | { action: "ignore"; externalName: string; notes?: string | null }
) {
  return adminFetch<{ alias: AdminProductAlias }>(
    `${base(supplierId)}/product-aliases`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );
}

export function patchProductAlias(
  supplierId: string,
  aliasId: string,
  body: {
    action: "map" | "ignore" | "unmap";
    lensProductVariantId?: string;
    lensProductId?: string | null;
    notes?: string | null;
  }
) {
  return adminFetch<{ alias: AdminProductAlias }>(
    `${base(supplierId)}/product-aliases/${encodeURIComponent(aliasId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );
}

export function resolvePreviewTitles(supplierId: string, titles: string[]) {
  return adminFetch<{
    total: number;
    mapped: number;
    unmapped: number;
    ignored: number;
    missing: number;
    samples: Array<{ title: string; status: string; skuCode: string | null }>;
  }>(`${base(supplierId)}/product-aliases/resolve-preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ titles }),
  });
}

export function searchMapVariants(
  supplierId: string,
  params: { q?: string; page?: number; pageSize?: number } = {}
) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.page) sp.set("page", String(params.page));
  if (params.pageSize) sp.set("pageSize", String(params.pageSize));
  const qs = sp.toString();
  return adminFetch<{
    items: AdminMapVariant[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
  }>(`${base(supplierId)}/product-aliases/variant-search${qs ? `?${qs}` : ""}`);
}

export function suggestVariantsForTitle(supplierId: string, title: string) {
  const sp = new URLSearchParams({ title });
  return adminFetch<{
    suggestions: AdminMapVariant[];
    unknownTokens: string[];
    hits: Array<{ phrase: string; scope: string; targetCount: number }>;
  }>(`${base(supplierId)}/product-aliases/variant-search?${sp}`);
}

export function fetchPhraseMaps(
  supplierId: string,
  params: { q?: string; page?: number; includeGlobal?: boolean } = {}
) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.page) sp.set("page", String(params.page));
  if (params.includeGlobal === false) sp.set("includeGlobal", "0");
  const qs = sp.toString();
  return adminFetch<{
    items: AdminPhraseMap[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
    canEdit: boolean;
  }>(`${base(supplierId)}/phrase-maps${qs ? `?${qs}` : ""}`);
}

export function fetchUnknownPhrases(supplierId: string) {
  return adminFetch<{ items: Array<{ token: string; count: number }>; canEdit: boolean }>(
    `${base(supplierId)}/phrase-maps?unknown=1`
  );
}

export function createPhraseMap(
  supplierId: string,
  body: {
    externalPhrase: string;
    targets: Array<{
      targetType: string;
      targetId?: string | null;
      tagCode?: string | null;
    }>;
    active?: boolean;
    global?: boolean;
  }
) {
  return adminFetch<{ phrase: AdminPhraseMap }>(`${base(supplierId)}/phrase-maps`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function deletePhraseMap(supplierId: string, phraseMapId: string) {
  return adminFetch<{ ok: boolean }>(
    `${base(supplierId)}/phrase-maps/${encodeURIComponent(phraseMapId)}`,
    { method: "DELETE" }
  );
}
