"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { AdminSelect } from "@/components/admin-select";
import { AdminTable } from "@/components/admin-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  catalogMapAction,
  createCatalogPhraseMap,
  fetchCatalogPhraseMaps,
  fetchCatalogProductAliases,
  searchCatalogAttributeTargets,
  searchCatalogMapVariants,
  type AdminAttributeCandidate,
  type AdminMapVariant,
  type AdminPhraseMap,
  type AdminPhraseTargetOption,
  type AdminProductAlias,
} from "@/app/lib/admin-supplier-catalog-map";
import { fetchSuppliers, type AdminSupplier } from "@/app/lib/admin-suppliers";
import { cn } from "@/lib/utils";

type Section = "phrases" | "resolve" | "confirmed";

/** UI kinds → phrase targetType + optional ATTRIBUTE_VALUE master. */
const PHRASE_KINDS = [
  { kind: "family", label: "Family", targetType: "FAMILY" as const },
  { kind: "base", label: "Base", targetType: "ATTRIBUTE_VALUE" as const },
  { kind: "index", label: "Index", targetType: "ATTRIBUTE_VALUE" as const },
  { kind: "coating", label: "Coating", targetType: "ATTRIBUTE_VALUE" as const },
  { kind: "color", label: "Color", targetType: "ATTRIBUTE_VALUE" as const },
  { kind: "material", label: "Material", targetType: "ATTRIBUTE_VALUE" as const },
  { kind: "diameter", label: "Diameter", targetType: "ATTRIBUTE_VALUE" as const },
  {
    kind: "progressive-type",
    label: "Progressive type",
    targetType: "ATTRIBUTE_VALUE" as const,
  },
  { kind: "axis", label: "Axis", targetType: "AXIS" as const },
  { kind: "power-range", label: "Power range", targetType: "POWER_RANGE" as const },
  { kind: "tag", label: "Tag (soft hint)", targetType: "TAG" as const },
] as const;

type ResolveRow = {
  title: string;
  candidates: AdminAttributeCandidate[];
  unknownTokens: string[];
  hits: Array<{ phrase: string; scope: string; targetCount: number }>;
  mappedAliasVariantId: string | null;
  loading?: boolean;
  error?: string;
};

export function CatalogMapsWorkspace({
  initialSupplierId,
}: {
  initialSupplierId?: string | null;
}) {
  const [section, setSection] = useState<Section>("phrases");
  const [suppliers, setSuppliers] = useState<AdminSupplier[]>([]);
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>(
    () => (initialSupplierId ? [initialSupplierId] : [])
  );
  const [filterSupplierId, setFilterSupplierId] = useState(initialSupplierId ?? "");
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  // Phrases
  const [phrases, setPhrases] = useState<AdminPhraseMap[]>([]);
  const [phraseQ, setPhraseQ] = useState("");
  const [loadingPhrases, setLoadingPhrases] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [phraseKind, setPhraseKind] =
    useState<(typeof PHRASE_KINDS)[number]["kind"]>("family");
  const [targetPick, setTargetPick] = useState<AdminPhraseTargetOption | null>(null);
  const [targetSearch, setTargetSearch] = useState("");
  const [targetOptions, setTargetOptions] = useState<AdminPhraseTargetOption[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [tagCode, setTagCode] = useState("");
  const [asGlobal, setAsGlobal] = useState(true);

  // Title resolve
  const [paste, setPaste] = useState("");
  const [resolveRows, setResolveRows] = useState<ResolveRow[]>([]);
  const [manualOverrideTitle, setManualOverrideTitle] = useState<string | null>(null);
  const [variantQ, setVariantQ] = useState("");
  const [manualVariants, setManualVariants] = useState<AdminMapVariant[]>([]);

  // Confirmed / list
  const [status, setStatus] = useState<"MAPPED" | "UNMAPPED" | "IGNORED" | "">("MAPPED");
  const [q, setQ] = useState("");
  const [aliases, setAliases] = useState<AdminProductAlias[]>([]);
  const [total, setTotal] = useState(0);
  const [loadingAliases, setLoadingAliases] = useState(false);

  const primarySupplierId = selectedSupplierIds[0] ?? filterSupplierId ?? "";

  useEffect(() => {
    fetchSuppliers({ pageSize: 200, includeInactive: false })
      .then((res) => {
        setSuppliers(res.suppliers);
        setCanEdit(res.canEdit);
      })
      .catch((err) => {
        setSuppliers([]);
        setError(
          err instanceof AdminApiError
            ? err.message
            : "Failed to load suppliers. Please refresh."
        );
      });
  }, []);

  async function reloadPhrases() {
    setLoadingPhrases(true);
    setError("");
    try {
      const res = await fetchCatalogPhraseMaps({
        supplierId: filterSupplierId || undefined,
        q: phraseQ || undefined,
        includeGlobal: true,
      });
      setPhrases(res.items);
      setCanEdit(res.canEdit);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Failed to load phrases.");
    } finally {
      setLoadingPhrases(false);
    }
  }

  async function reloadAliases() {
    setLoadingAliases(true);
    setError("");
    try {
      const res = await fetchCatalogProductAliases({
        supplierId: filterSupplierId || undefined,
        status: status || undefined,
        q: q || undefined,
        pageSize: 100,
      });
      setAliases(res.items);
      setTotal(res.total);
      setCanEdit(res.canEdit);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Failed to load maps.");
    } finally {
      setLoadingAliases(false);
    }
  }

  useEffect(() => {
    if (section === "phrases") void reloadPhrases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, filterSupplierId, phraseQ]);

  useEffect(() => {
    if (section === "confirmed") void reloadAliases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, filterSupplierId, status, q]);

  useEffect(() => {
    if (phraseKind === "tag") {
      setTargetOptions([]);
      setTargetPick(null);
      setLoadingTargets(false);
      return;
    }
    let cancelled = false;
    setLoadingTargets(true);
    setTargetOptions([]);
    const t = window.setTimeout(() => {
      void searchCatalogAttributeTargets({
        kind: phraseKind,
        q: targetSearch || undefined,
        limit: 40,
      })
        .then((res) => {
          if (cancelled) return;
          setTargetOptions(res.items);
        })
        .catch(() => {
          if (cancelled) return;
          setTargetOptions([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingTargets(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [phraseKind, targetSearch]);

  const selectedSet = useMemo(
    () => new Set(selectedSupplierIds),
    [selectedSupplierIds]
  );

  const filterSupplierOptions = useMemo(
    () => [
      { value: "", label: "All suppliers" },
      ...suppliers.map((s) => ({ value: s.id, label: s.name })),
    ],
    [suppliers]
  );

  const phraseKindOptions = useMemo(
    () => PHRASE_KINDS.map((k) => ({ value: k.kind, label: k.label })),
    []
  );

  function toggleSupplier(id: string) {
    setSelectedSupplierIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function savePhrase() {
    setError("");
    setMessage("");
    if (!phrase.trim()) {
      setError("Phrase is required.");
      return;
    }
    if (!asGlobal && !selectedSupplierIds.length) {
      setError("Select suppliers or save as global.");
      return;
    }
    const meta = PHRASE_KINDS.find((k) => k.kind === phraseKind)!;
    if (meta.targetType === "TAG") {
      if (!tagCode.trim()) {
        setError("Enter a tag code (soft hint).");
        return;
      }
    } else if (!targetPick) {
      setError("Pick a catalog attribute from the list.");
      return;
    }
    setBusy(true);
    try {
      const res = await createCatalogPhraseMap({
        externalPhrase: phrase.trim(),
        global: asGlobal,
        supplierIds: asGlobal ? undefined : selectedSupplierIds,
        targets: [
          meta.targetType === "TAG"
            ? { targetType: "TAG", tagCode: tagCode.trim() }
            : {
                targetType: meta.targetType,
                targetId: targetPick!.id,
              },
        ],
      });
      setMessage(
        `Saved “${phrase.trim()}” → ${targetPick?.label ?? tagCode} on ${res.count} scope(s).`
      );
      setPhrase("");
      setTargetPick(null);
      setTagCode("");
      void reloadPhrases();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Save phrase failed.");
    } finally {
      setBusy(false);
    }
  }

  async function runImportAndResolve() {
    setError("");
    setMessage("");
    if (!selectedSupplierIds.length) {
      setError("Select at least one supplier.");
      return;
    }
    const titles = [
      ...new Set(
        paste
          .split(/\r?\n/)
          .map((t) => t.trim())
          .filter(Boolean)
      ),
    ];
    if (!titles.length) {
      setError("Paste at least one product title (one per line).");
      return;
    }
    setBusy(true);
    try {
      const res = await catalogMapAction({
        action: "import",
        supplierIds: selectedSupplierIds,
        titles,
      });
      setMessage(
        `Imported: ${res.created ?? 0} new, ${res.skipped ?? 0} skipped. Resolving attributes…`
      );
      const supplierId = selectedSupplierIds[0];
      const rows: ResolveRow[] = [];
      for (const title of titles) {
        try {
          const resolved = await searchCatalogMapVariants({
            title,
            supplierId,
            limit: 5,
          });
          rows.push({
            title,
            candidates: resolved.candidates ?? [],
            unknownTokens: resolved.unknownTokens ?? [],
            hits: resolved.hits ?? [],
            mappedAliasVariantId: resolved.mappedAliasVariantId ?? null,
          });
        } catch (err) {
          rows.push({
            title,
            candidates: [],
            unknownTokens: [],
            hits: [],
            mappedAliasVariantId: null,
            error: err instanceof AdminApiError ? err.message : "Resolve failed",
          });
        }
      }
      setResolveRows(rows);
      setSection("resolve");
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmCandidate(
    title: string,
    candidate: AdminAttributeCandidate | AdminMapVariant
  ) {
    if (!selectedSupplierIds.length) {
      setError("Select at least one supplier.");
      return;
    }
    const variantId =
      "lensProductVariantId" in candidate
        ? candidate.lensProductVariantId
        : candidate.id;
    const productId = candidate.productId;
    const skuCode = candidate.skuCode;
    const productLabel = candidate.productLabel;
    const variantName =
      "variantName" in candidate ? candidate.variantName : candidate.name;
    setBusy(true);
    setError("");
    try {
      const res = await catalogMapAction({
        action: "map",
        supplierIds: selectedSupplierIds,
        externalName: title,
        lensProductVariantId: variantId,
        lensProductId: productId,
      });
      setMessage(
        `Confirmed “${title}” → ${skuCode} on ${res.mapped ?? selectedSupplierIds.length} supplier(s).`
      );
      setResolveRows((prev) =>
        prev.map((r) =>
          r.title === title
            ? {
                ...r,
                mappedAliasVariantId: variantId,
                candidates: [
                  {
                    lensProductVariantId: variantId,
                    productId,
                    productLabel,
                    variantName,
                    skuCode,
                    score: 1000,
                    matchedPhrases: ["confirmed"],
                  },
                ],
              }
            : r
        )
      );
      setManualOverrideTitle(null);
      setManualVariants([]);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Confirm failed.");
    } finally {
      setBusy(false);
    }
  }

  async function ignoreTitle(title: string) {
    if (!selectedSupplierIds.length) {
      setError("Select at least one supplier.");
      return;
    }
    setBusy(true);
    try {
      await catalogMapAction({
        action: "ignore",
        supplierIds: selectedSupplierIds,
        externalName: title,
      });
      setMessage(`Ignored “${title}”.`);
      setResolveRows((prev) => prev.filter((r) => r.title !== title));
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Ignore failed.");
    } finally {
      setBusy(false);
    }
  }

  async function searchManualOverride() {
    setBusy(true);
    try {
      const res = await searchCatalogMapVariants({
        q: variantQ,
        pageSize: 20,
      });
      setManualVariants(res.items ?? []);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Search failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <p
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {message ? (
        <p
          className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
          role="status"
        >
          {message}
        </p>
      ) : null}

      <div className="rounded-lg border border-(--brand-card-border) bg-(--brand-card-bg) p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-(--brand-text)">
              Apply to suppliers
            </h2>
            <p className="mt-0.5 text-xs text-(--brand-text-muted)">
              Phrase maps and confirms write to every selected supplier. Catalog stays the
              source of truth.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSelectedSupplierIds(suppliers.map((s) => s.id))}
            >
              Select all
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSelectedSupplierIds([])}
            >
              Clear
            </Button>
          </div>
        </div>
        <div className="mt-3 flex max-h-36 flex-wrap gap-2 overflow-y-auto">
          {suppliers.map((s) => {
            const on = selectedSet.has(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => toggleSupplier(s.id)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  on
                    ? "border-(--brand-accent) bg-(--brand-accent)/15 text-(--brand-text)"
                    : "border-(--brand-card-border) text-(--brand-text-muted) hover:bg-(--brand-input-bg)"
                )}
              >
                {s.name}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-(--brand-text-muted)">
          Selected: {selectedSupplierIds.length}
          {primarySupplierId
            ? ` · resolve uses ${suppliers.find((s) => s.id === primarySupplierId)?.name ?? "first"}`
            : ""}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-(--brand-card-border) pb-3">
        {(
          [
            { id: "phrases" as const, label: "A · Phrase maps" },
            { id: "resolve" as const, label: "B · Title resolve" },
            { id: "confirmed" as const, label: "C · Confirmed maps" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSection(t.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              section === t.id
                ? "bg-(--brand-accent)/20 text-(--brand-text)"
                : "text-(--brand-text-muted) hover:bg-(--brand-input-bg)"
            )}
          >
            {t.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-(--brand-text-muted)">Filter list</span>
          <AdminSelect
            id="filter-supplier"
            size="sm"
            value={filterSupplierId}
            onValueChange={setFilterSupplierId}
            options={filterSupplierOptions}
            placeholder="All suppliers"
            aria-label="Filter list by supplier"
            triggerClassName="w-[14rem]"
            contentClassName="max-h-72"
          />
        </div>
      </div>

      {section === "phrases" ? (
        <div className="space-y-6">
          {canEdit ? (
            <div className="rounded-lg border border-(--brand-card-border) p-4">
              <h3 className="text-sm font-semibold">Teach phrase → attribute</h3>
              <p className="mt-1 text-xs text-(--brand-text-muted)">
                Tokens like DECENTRX, 1.56, FF mean whatever you map here. No coded optical
                grammar.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Input
                  value={phrase}
                  onChange={(e) => setPhrase(e.target.value)}
                  placeholder="Supplier token / phrase"
                />
                <AdminSelect
                  value={phraseKind}
                  onValueChange={(value) => {
                    setPhraseKind(value as (typeof PHRASE_KINDS)[number]["kind"]);
                    setTargetPick(null);
                    setTargetSearch("");
                    setLoadingTargets(value !== "tag");
                    setTargetOptions([]);
                  }}
                  options={phraseKindOptions}
                  placeholder="Attribute type"
                  aria-label="Phrase attribute type"
                  contentClassName="max-h-72"
                />
                {phraseKind === "tag" ? (
                  <Input
                    value={tagCode}
                    onChange={(e) => setTagCode(e.target.value)}
                    placeholder="Tag code e.g. plus_and_minus_range"
                  />
                ) : (
                  <div className="sm:col-span-2 space-y-2">
                    <Input
                      value={targetSearch}
                      onChange={(e) => setTargetSearch(e.target.value)}
                      placeholder={`Search ${phraseKind}…`}
                      disabled={loadingTargets && !targetSearch}
                      aria-busy={loadingTargets}
                    />
                    {targetPick ? (
                      <p className="text-xs text-(--brand-text)">
                        Selected:{" "}
                        <span className="font-medium">{targetPick.label}</span>
                        {targetPick.code ? (
                          <span className="ml-1 font-mono text-(--brand-text-muted)">
                            ({targetPick.code})
                          </span>
                        ) : null}
                        <button
                          type="button"
                          className="ml-2 underline"
                          onClick={() => setTargetPick(null)}
                        >
                          Clear
                        </button>
                      </p>
                    ) : (
                      <ul
                        className="max-h-40 overflow-y-auto rounded border border-(--brand-card-border) text-xs"
                        aria-live="polite"
                      >
                        {loadingTargets ? (
                          <li className="flex items-center gap-2 px-2 py-3 text-(--brand-text-muted)">
                            <Loader2 className="size-3.5 animate-spin" />
                            Loading {phraseKind} options…
                          </li>
                        ) : (
                          <>
                            {targetOptions.map((opt) => (
                              <li key={opt.id}>
                                <button
                                  type="button"
                                  className="flex w-full items-center justify-between px-2 py-1.5 text-left hover:bg-(--brand-input-bg)"
                                  onClick={() => setTargetPick(opt)}
                                >
                                  <span>{opt.label}</span>
                                  {opt.code ? (
                                    <span className="font-mono text-(--brand-text-muted)">
                                      {opt.code}
                                    </span>
                                  ) : null}
                                </button>
                              </li>
                            ))}
                            {!targetOptions.length ? (
                              <li className="px-2 py-2 text-(--brand-text-muted)">
                                No matches for {phraseKind}.
                              </li>
                            ) : null}
                          </>
                        )}
                      </ul>
                    )}
                  </div>
                )}
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={asGlobal}
                    onChange={(e) => setAsGlobal(e.target.checked)}
                  />
                  Global (all suppliers)
                </label>
              </div>
              <div className="mt-3 flex justify-end">
                <Button type="button" disabled={busy} onClick={() => void savePhrase()}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                  Save phrase map
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex items-center gap-2">
            <Input
              className="h-8 w-56 text-sm"
              value={phraseQ}
              onChange={(e) => setPhraseQ(e.target.value)}
              placeholder="Search phrases"
            />
          </div>

          <AdminTable>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Scope</TableHead>
                  <TableHead>Phrase</TableHead>
                  <TableHead>Targets</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingPhrases ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-sm text-(--brand-text-muted)">
                      Loading…
                    </TableCell>
                  </TableRow>
                ) : phrases.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-sm text-(--brand-text-muted)">
                      No phrase maps yet. Teach tokens above.
                    </TableCell>
                  </TableRow>
                ) : (
                  phrases.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="text-xs">
                        {row.supplierId ? "Supplier" : "Global"}
                      </TableCell>
                      <TableCell className="font-mono text-sm">
                        {row.externalPhrase}
                      </TableCell>
                      <TableCell className="text-xs text-(--brand-text-muted)">
                        {row.targets.map((t) => t.display).join(", ")}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </AdminTable>
        </div>
      ) : null}

      {section === "resolve" ? (
        <div className="space-y-6">
          {canEdit ? (
            <div className="rounded-lg border border-(--brand-card-border) p-4">
              <h3 className="text-sm font-semibold">Import titles + resolve</h3>
              <p className="mt-1 text-xs text-(--brand-text-muted)">
                Paste Excel titles. We tokenize via phrase maps and show candidate product /
                variant (our name + SKU). Confirm writes their name ↔ our variant — never
                auto-posts stock.
              </p>
              <textarea
                className="mt-2 min-h-28 w-full rounded-md border border-(--brand-card-border) bg-(--brand-input-bg) px-3 py-2 font-mono text-xs"
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder={"DECENTRX 1.56 FF Prog UV420 HC\nMagnus 1.67 BR"}
              />
              <div className="mt-3 flex justify-end">
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void runImportAndResolve()}
                >
                  {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                  Import & resolve
                </Button>
              </div>
            </div>
          ) : null}

          {resolveRows.length === 0 ? (
            <p className="text-sm text-(--brand-text-muted)">
              No titles in the resolve queue yet.
            </p>
          ) : (
            <ul className="space-y-4">
              {resolveRows.map((row) => (
                <li
                  key={row.title}
                  className="rounded-lg border border-(--brand-card-border) p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-(--brand-text-muted)">Their name</div>
                      <div className="font-medium">{row.title}</div>
                      {row.hits.length ? (
                        <div className="mt-1 text-xs text-(--brand-text-muted)">
                          Matched: {row.hits.map((h) => h.phrase).join(", ")}
                        </div>
                      ) : null}
                      {row.unknownTokens.length ? (
                        <div className="mt-1 text-xs text-amber-700">
                          Unknown tokens: {row.unknownTokens.join(", ")} — teach in Phrase
                          maps
                        </div>
                      ) : null}
                      {row.mappedAliasVariantId ? (
                        <div className="mt-1 text-xs text-emerald-700">Confirmed map</div>
                      ) : null}
                      {row.error ? (
                        <div className="mt-1 text-xs text-red-700">{row.error}</div>
                      ) : null}
                    </div>
                    {canEdit && !row.mappedAliasVariantId ? (
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => void ignoreTitle(row.title)}
                        >
                          Ignore
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setManualOverrideTitle(row.title);
                            setVariantQ("");
                            setManualVariants([]);
                          }}
                        >
                          Manual SKU
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-3">
                    <div className="mb-1 text-xs text-(--brand-text-muted)">
                      Our name (candidates)
                    </div>
                    {row.candidates.length === 0 ? (
                      <p className="text-xs text-(--brand-text-muted)">
                        No attribute candidates. Teach more phrases or use Manual SKU.
                      </p>
                    ) : (
                      <ul className="space-y-1">
                        {row.candidates.map((c) => (
                          <li
                            key={c.lensProductVariantId}
                            className="flex flex-wrap items-center justify-between gap-2 rounded px-2 py-1.5 text-sm hover:bg-(--brand-input-bg)"
                          >
                            <div>
                              <div>{c.productLabel}</div>
                              <div className="text-xs text-(--brand-text-muted)">
                                {c.variantName} ·{" "}
                                <span className="font-mono">{c.skuCode}</span> · score{" "}
                                {c.score}
                              </div>
                            </div>
                            {canEdit && !row.mappedAliasVariantId ? (
                              <Button
                                type="button"
                                size="sm"
                                disabled={busy}
                                onClick={() => void confirmCandidate(row.title, c)}
                              >
                                Confirm
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {manualOverrideTitle === row.title ? (
                    <div className="mt-3 border-t border-(--brand-card-border) pt-3">
                      <p className="text-xs text-(--brand-text-muted)">
                        Rare override: search catalog SKU / name
                      </p>
                      <div className="mt-2 flex gap-2">
                        <Input
                          value={variantQ}
                          onChange={(e) => setVariantQ(e.target.value)}
                          placeholder="Search SKU / name"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy || !variantQ.trim()}
                          onClick={() => void searchManualOverride()}
                        >
                          <Search className="size-4" />
                        </Button>
                      </div>
                      <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto text-xs">
                        {manualVariants.map((v) => (
                          <li key={v.id}>
                            <button
                              type="button"
                              className="w-full rounded px-2 py-1.5 text-left hover:bg-(--brand-input-bg)"
                              disabled={busy}
                              onClick={() => void confirmCandidate(row.title, v)}
                            >
                              <span className="font-mono">{v.skuCode}</span>
                              <span className="ml-2">{v.productLabel}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {section === "confirmed" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "MAPPED" as const, label: "Mapped" },
                { id: "UNMAPPED" as const, label: "Unmapped" },
                { id: "IGNORED" as const, label: "Ignored" },
                { id: "" as const, label: "All" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id || "all"}
                type="button"
                onClick={() => setStatus(tab.id)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  status === tab.id
                    ? "border-(--brand-accent) bg-(--brand-accent)/15"
                    : "border-(--brand-card-border) text-(--brand-text-muted)"
                )}
              >
                {tab.label}
              </button>
            ))}
            <Input
              className="ml-auto h-8 w-48 text-sm"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search title / SKU / supplier"
            />
            <span className="text-xs text-(--brand-text-muted)">{total} total</span>
          </div>

          <AdminTable>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Their name</TableHead>
                  <TableHead>Our name</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Status</TableHead>
                  {canEdit ? <TableHead className="w-28">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingAliases ? (
                  <TableRow>
                    <TableCell
                      colSpan={canEdit ? 6 : 5}
                      className="text-sm text-(--brand-text-muted)"
                    >
                      Loading…
                    </TableCell>
                  </TableRow>
                ) : aliases.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={canEdit ? 6 : 5}
                      className="text-sm text-(--brand-text-muted)"
                    >
                      No maps in this filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  aliases.map((alias) => (
                    <TableRow key={alias.id}>
                      <TableCell className="text-sm">
                        {alias.supplier?.name ?? "—"}
                      </TableCell>
                      <TableCell className="max-w-xs text-sm">
                        <div className="font-medium">{alias.externalName}</div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {alias.variant ? (
                          <div>
                            <div>{alias.variant.productLabel}</div>
                            <div className="text-xs text-(--brand-text-muted)">
                              {alias.variant.name}
                            </div>
                          </div>
                        ) : (
                          <span className="text-(--brand-text-muted)">—</span>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {alias.variant?.skuCode ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs">{alias.status}</TableCell>
                      {canEdit ? (
                        <TableCell>
                          {alias.status !== "IGNORED" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => {
                                setSelectedSupplierIds([alias.supplierId]);
                                void ignoreTitle(alias.externalName);
                              }}
                            >
                              Ignore
                            </Button>
                          ) : null}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </AdminTable>
        </div>
      ) : null}
    </div>
  );
}
