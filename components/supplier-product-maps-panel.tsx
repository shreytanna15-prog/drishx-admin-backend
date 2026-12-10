"use client";

import { useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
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
  searchMapVariants,
  suggestVariantsForTitle,
  type AdminMapVariant,
  type AdminProductAlias,
} from "@/app/lib/admin-supplier-catalog-map";
import { useGetProductAliases } from "@/app/lib/modules/supplier-catalog-map/query/use-get-product-aliases";
import { useImportProductAliases } from "@/app/lib/modules/supplier-catalog-map/mutation/use-import-product-aliases";
import { usePatchProductAlias } from "@/app/lib/modules/supplier-catalog-map/mutation/use-patch-product-alias";
import { cn } from "@/lib/utils";

type StatusFilter = "" | "UNMAPPED" | "MAPPED" | "IGNORED";

export function SupplierProductMapsPanel({
  supplierId,
  canEdit,
}: {
  supplierId: string;
  canEdit: boolean;
}) {
  const [status, setStatus] = useState<StatusFilter>("UNMAPPED");
  const [q, setQ] = useState("");
  const [paste, setPaste] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [mappingId, setMappingId] = useState<string | null>(null);
  const [variantQ, setVariantQ] = useState("");
  const [variants, setVariants] = useState<AdminMapVariant[]>([]);
  const [suggestions, setSuggestions] = useState<AdminMapVariant[]>([]);
  const [searching, setSearching] = useState(false);

  const aliasesQuery = useGetProductAliases(supplierId, {
    status: status || undefined,
    q: q || undefined,
    pageSize: 100,
  });

  const importMutation = useImportProductAliases(supplierId, {
    onSuccess: (data) => {
      setMessage(`Imported ${data.created} new title(s); skipped ${data.skipped} existing.`);
      setPaste("");
      void aliasesQuery.refetch();
    },
    onError: (err) => setError(err.message),
  });

  const patchMutation = usePatchProductAlias(supplierId, {
    onSuccess: () => {
      setMappingId(null);
      setVariants([]);
      setSuggestions([]);
      setVariantQ("");
      setMessage("Alias updated.");
      void aliasesQuery.refetch();
    },
    onError: (err) => setError(err.message),
  });

  const items = aliasesQuery.data?.items ?? [];
  const total = aliasesQuery.data?.total ?? 0;

  const statusTabs = useMemo(
    () =>
      [
        { id: "" as StatusFilter, label: "All" },
        { id: "UNMAPPED" as StatusFilter, label: "Unmapped" },
        { id: "MAPPED" as StatusFilter, label: "Mapped" },
        { id: "IGNORED" as StatusFilter, label: "Ignored" },
      ] as const,
    []
  );

  async function runImport() {
    setError("");
    setMessage("");
    const titles = paste
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!titles.length) {
      setError("Paste at least one product title (one per line).");
      return;
    }
    await importMutation.mutate(titles);
  }

  async function openMap(alias: AdminProductAlias) {
    setError("");
    setMappingId(alias.id);
    setVariantQ("");
    setVariants([]);
    setSuggestions([]);
    setSearching(true);
    try {
      const suggested = await suggestVariantsForTitle(supplierId, alias.externalName);
      setSuggestions(suggested.suggestions ?? []);
    } catch {
      setSuggestions([]);
    } finally {
      setSearching(false);
    }
  }

  async function searchVariants() {
    setSearching(true);
    setError("");
    try {
      const res = await searchMapVariants(supplierId, { q: variantQ, pageSize: 20 });
      setVariants(res.items);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Variant search failed.");
    } finally {
      setSearching(false);
    }
  }

  function pickVariant(variant: AdminMapVariant) {
    if (!mappingId) return;
    void patchMutation.mutate({
      aliasId: mappingId,
      action: "map",
      lensProductVariantId: variant.id,
      lensProductId: variant.productId,
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-(--brand-text)">Product maps</h2>
        <p className="mt-1 text-sm text-(--brand-text-muted)">
          Map supplier Excel titles to your catalog variants. Catalog SKU/name stay source of
          truth — mapping is additive only.
        </p>
      </div>

      {error ? (
        <p className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">
          {message}
        </p>
      ) : null}

      {canEdit ? (
        <div className="rounded-lg border border-(--brand-card-border) bg-(--brand-card-bg) p-4">
          <label className="text-sm font-medium text-(--brand-text)" htmlFor="alias-paste">
            Import titles (one per line)
          </label>
          <textarea
            id="alias-paste"
            className="mt-2 min-h-28 w-full rounded-md border border-(--brand-card-border) bg-(--brand-input-bg) px-3 py-2 font-mono text-xs text-(--brand-text)"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder={"DECENTRX 1.56 FF Prog UV420 HC\nMagnus 1.67 BR -10/-2\n…"}
          />
          <div className="mt-3 flex justify-end">
            <Button
              type="button"
              onClick={() => void runImport()}
              disabled={importMutation.pending}
            >
              {importMutation.pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Import titles
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {statusTabs.map((tab) => (
          <button
            key={tab.id || "all"}
            type="button"
            onClick={() => setStatus(tab.id)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              status === tab.id
                ? "border-(--brand-accent) bg-(--brand-accent)/15 text-(--brand-text)"
                : "border-(--brand-card-border) text-(--brand-text-muted) hover:bg-(--brand-input-bg)"
            )}
          >
            {tab.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search titles / SKU"
            className="h-8 w-48 text-sm"
          />
          <span className="text-xs text-(--brand-text-muted)">{total} total</span>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-(--brand-card-border)">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Supplier title</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Mapped to</TableHead>
              {canEdit ? <TableHead className="w-48">Actions</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {aliasesQuery.loading ? (
              <TableRow>
                <TableCell colSpan={canEdit ? 4 : 3} className="text-sm text-(--brand-text-muted)">
                  Loading…
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={canEdit ? 4 : 3} className="text-sm text-(--brand-text-muted)">
                  No aliases yet. Paste supplier titles above to start.
                </TableCell>
              </TableRow>
            ) : (
              items.map((alias) => (
                <TableRow key={alias.id}>
                  <TableCell className="max-w-md text-sm">
                    <div className="font-medium text-(--brand-text)">{alias.externalName}</div>
                    <div className="font-mono text-[11px] text-(--brand-text-muted)">
                      {alias.externalKey}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">{alias.status}</TableCell>
                  <TableCell className="text-sm">
                    {alias.variant ? (
                      <div>
                        <div className="font-mono text-xs">{alias.variant.skuCode}</div>
                        <div className="text-(--brand-text-muted)">{alias.variant.name}</div>
                      </div>
                    ) : (
                      <span className="text-(--brand-text-muted)">—</span>
                    )}
                  </TableCell>
                  {canEdit ? (
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void openMap(alias)}
                        >
                          Map
                        </Button>
                        {alias.status !== "IGNORED" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void patchMutation.mutate({
                                aliasId: alias.id,
                                action: "ignore",
                              })
                            }
                          >
                            Ignore
                          </Button>
                        ) : null}
                        {alias.status !== "UNMAPPED" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void patchMutation.mutate({
                                aliasId: alias.id,
                                action: "unmap",
                              })
                            }
                          >
                            Reset
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {mappingId ? (
        <div className="rounded-lg border border-(--brand-card-border) bg-(--brand-card-bg) p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-(--brand-text)">Pick catalog variant</h3>
            <Button type="button" variant="ghost" size="sm" onClick={() => setMappingId(null)}>
              Close
            </Button>
          </div>

          {suggestions.length > 0 ? (
            <div className="mt-3">
              <p className="text-xs font-medium text-(--brand-text-muted)">Suggestions (phrase score)</p>
              <ul className="mt-1 space-y-1">
                {suggestions.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      className="w-full rounded-md border border-(--brand-card-border) px-3 py-2 text-left text-sm hover:bg-(--brand-input-bg)"
                      onClick={() => pickVariant(v)}
                    >
                      <span className="font-mono text-xs">{v.skuCode}</span>
                      <span className="mx-2 text-(--brand-text-muted)">·</span>
                      {v.name}
                      {v.score != null ? (
                        <span className="ml-2 text-xs text-(--brand-text-muted)">score {v.score}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="mt-3 flex gap-2">
            <Input
              value={variantQ}
              onChange={(e) => setVariantQ(e.target.value)}
              placeholder="Search your SKU / name"
              className="h-9"
              onKeyDown={(e) => {
                if (e.key === "Enter") void searchVariants();
              }}
            />
            <Button type="button" variant="outline" onClick={() => void searchVariants()} disabled={searching}>
              {searching ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
              Search
            </Button>
          </div>
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
            {variants.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  className="w-full rounded-md border border-(--brand-card-border) px-3 py-2 text-left text-sm hover:bg-(--brand-input-bg)"
                  onClick={() => pickVariant(v)}
                >
                  <span className="font-mono text-xs">{v.skuCode}</span>
                  <span className="mx-2 text-(--brand-text-muted)">·</span>
                  {v.name}
                  <div className="text-xs text-(--brand-text-muted)">{v.productLabel}</div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
