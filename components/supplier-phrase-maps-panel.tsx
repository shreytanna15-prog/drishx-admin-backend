"use client";

import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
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
import {
  createPhraseMap,
  deletePhraseMap,
} from "@/app/lib/admin-supplier-catalog-map";
import {
  useGetPhraseMaps,
  useGetUnknownPhrases,
} from "@/app/lib/modules/supplier-catalog-map/query/use-get-phrase-maps";
import { AdminApiError } from "@/app/lib/admin-api";

const TARGET_TYPES = [
  "ATTRIBUTE_VALUE",
  "FAMILY",
  "AXIS",
  "POWER_RANGE",
  "TAG",
] as const;

export function SupplierPhraseMapsPanel({
  supplierId,
  canEdit,
}: {
  supplierId: string;
  canEdit: boolean;
}) {
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [phrase, setPhrase] = useState("");
  const [targetType, setTargetType] =
    useState<(typeof TARGET_TYPES)[number]>("TAG");
  const [targetId, setTargetId] = useState("");
  const [tagCode, setTagCode] = useState("plus_and_minus_range");
  const [asGlobal, setAsGlobal] = useState(false);
  const [busy, setBusy] = useState(false);

  const phrasesQuery = useGetPhraseMaps(supplierId, { q: q || undefined, includeGlobal: true });
  const unknownQuery = useGetUnknownPhrases(supplierId);

  async function savePhrase() {
    setError("");
    setMessage("");
    if (!phrase.trim()) {
      setError("Phrase is required.");
      return;
    }
    setBusy(true);
    try {
      await createPhraseMap(supplierId, {
        externalPhrase: phrase.trim(),
        global: asGlobal,
        targets: [
          targetType === "TAG"
            ? { targetType: "TAG", tagCode: tagCode.trim() || "custom" }
            : { targetType, targetId: targetId.trim() },
        ],
      });
      setMessage("Phrase map saved.");
      setPhrase("");
      void phrasesQuery.refetch();
      void unknownQuery.refetch();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function removePhrase(id: string) {
    setBusy(true);
    setError("");
    try {
      await deletePhraseMap(supplierId, id);
      setMessage("Phrase map deleted.");
      void phrasesQuery.refetch();
      void unknownQuery.refetch();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  const items = phrasesQuery.data?.items ?? [];
  const unknown = unknownQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-(--brand-text)">Phrase maps</h2>
        <p className="mt-1 text-sm text-(--brand-text-muted)">
          Teach fragments like ± or CLIK so unmapped titles get better suggestions. Phrases never
          auto-post stock — confirm a product alias for identity.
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
        <div className="grid gap-3 rounded-lg border border-(--brand-card-border) bg-(--brand-card-bg) p-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="text-sm font-medium" htmlFor="phrase-input">
              External phrase
            </label>
            <Input
              id="phrase-input"
              className="mt-1"
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              placeholder="e.g. ± or CLIK or GRN"
            />
          </div>
          <div>
            <label className="text-sm font-medium" htmlFor="target-type">
              Target type
            </label>
            <select
              id="target-type"
              className="mt-1 h-9 w-full rounded-md border border-(--brand-card-border) bg-(--brand-input-bg) px-2 text-sm"
              value={targetType}
              onChange={(e) =>
                setTargetType(e.target.value as (typeof TARGET_TYPES)[number])
              }
            >
              {TARGET_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          {targetType === "TAG" ? (
            <div>
              <label className="text-sm font-medium" htmlFor="tag-code">
                Tag code
              </label>
              <Input
                id="tag-code"
                className="mt-1"
                value={tagCode}
                onChange={(e) => setTagCode(e.target.value)}
                placeholder="plus_and_minus_range"
              />
            </div>
          ) : (
            <div>
              <label className="text-sm font-medium" htmlFor="target-id">
                Catalog target id
              </label>
              <Input
                id="target-id"
                className="mt-1 font-mono text-xs"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                placeholder="cuid of family / axis / attr / range"
              />
            </div>
          )}
          <label className="flex items-center gap-2 text-sm md:col-span-2">
            <input
              type="checkbox"
              checked={asGlobal}
              onChange={(e) => setAsGlobal(e.target.checked)}
            />
            Save as global default (all suppliers; supplier rows override)
          </label>
          <div className="md:col-span-2 flex justify-end">
            <Button type="button" onClick={() => void savePhrase()} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Save phrase map
            </Button>
          </div>
        </div>
      ) : null}

      <div>
        <h3 className="text-sm font-semibold text-(--brand-text)">
          Unknown tokens in unmapped titles
        </h3>
        <p className="text-xs text-(--brand-text-muted)">
          Click a token to start a new phrase map.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {unknownQuery.loading ? (
            <span className="text-xs text-(--brand-text-muted)">Loading…</span>
          ) : unknown.length === 0 ? (
            <span className="text-xs text-(--brand-text-muted)">No unknown tokens yet.</span>
          ) : (
            unknown.map((u) => (
              <button
                key={u.token}
                type="button"
                className="rounded-full border border-(--brand-card-border) px-2.5 py-1 text-xs hover:bg-(--brand-input-bg)"
                onClick={() => {
                  setPhrase(u.token);
                  setTargetType("TAG");
                  setTagCode(u.token.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
                }}
              >
                {u.token} <span className="text-(--brand-text-muted)">×{u.count}</span>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter phrases"
          className="h-8 max-w-xs text-sm"
        />
      </div>

      <div className="overflow-hidden rounded-lg border border-(--brand-card-border)">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Phrase</TableHead>
              <TableHead>Scope</TableHead>
              <TableHead>Targets</TableHead>
              {canEdit ? <TableHead className="w-20" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {phrasesQuery.loading ? (
              <TableRow>
                <TableCell colSpan={canEdit ? 4 : 3} className="text-sm text-(--brand-text-muted)">
                  Loading…
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={canEdit ? 4 : 3} className="text-sm text-(--brand-text-muted)">
                  No phrase maps yet.
                </TableCell>
              </TableRow>
            ) : (
              items.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="text-sm font-medium">{row.externalPhrase}</TableCell>
                  <TableCell className="text-xs">
                    {row.supplierId ? "Supplier" : "Global"}
                    {!row.active ? " · inactive" : ""}
                  </TableCell>
                  <TableCell className="text-xs text-(--brand-text-muted)">
                    {row.targets
                      .map((t) =>
                        t.targetType === "TAG"
                          ? `TAG:${t.tagCode}`
                          : `${t.targetType}:${t.targetId?.slice(0, 8)}…`
                      )
                      .join(", ")}
                  </TableCell>
                  {canEdit ? (
                    <TableCell>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void removePhrase(row.id)}
                        disabled={busy}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
