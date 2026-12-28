"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Snowflake,
  Trash2,
} from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { FreezeVerifyDialog } from "@/components/catalog/freeze-verify-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  batchStartCatalogStockCheckSheetsRequest,
  beginResolveCatalogStockCheckRequest,
  cancelCatalogStockCheckRequest,
  completeResolveCatalogStockCheckRequest,
  ensureCatalogSheetLeavesRequest,
  fetchCatalogStockCheckSessions,
  startCatalogStockCheckRequest,
  verifySameCatalogStockCheckRequest,
  type CatalogStockCheckSession,
  type EnsureSheetLeavesPreview,
} from "@/app/lib/admin-stock";
import { downloadStockCheckCountExportZip } from "@/app/lib/admin-power-wise-stock";
import {
  clearFreezeCartSheets,
  FREEZE_CART_EVENT,
  freezeCartSheetKey,
  readFreezeCart,
  removeFromFreezeCart,
  type FreezeCartSheet,
  writeFreezeCart,
} from "@/app/lib/freeze-cart-storage";

export default function FreezeCartPage() {
  const router = useRouter();
  const [staging, setStaging] = useState<FreezeCartSheet[]>([]);
  const [sessions, setSessions] = useState<CatalogStockCheckSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [freezingKey, setFreezingKey] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [downloadLock, setDownloadLock] = useState(false);
  const [ensureLock, setEnsureLock] = useState(false);
  const [ensureProgress, setEnsureProgress] = useState<string | null>(null);
  /** Sheets that failed freeze with NO_LEAVES (one or many from Freeze all). */
  const [noLeavesSheets, setNoLeavesSheets] = useState<FreezeCartSheet[]>([]);
  const [ensurePreviewBatch, setEnsurePreviewBatch] = useState<{
    sheets: FreezeCartSheet[];
    previews: EnsureSheetLeavesPreview[];
    missing: number;
    allowed: number;
    alreadyExisted: number;
  } | null>(null);
  const [verifySession, setVerifySession] =
    useState<CatalogStockCheckSession | null>(null);

  const refreshStaging = useCallback(() => {
    setStaging(readFreezeCart());
  }, []);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchCatalogStockCheckSessions({
        activeOnly: true,
        limit: 100,
      });
      setSessions(res.items);
      return res.items;
    } catch (err) {
      setError(
        err instanceof AdminApiError
          ? err.message
          : "Failed to load frozen sheets."
      );
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  /** Sync localStorage staging + active freeze sessions; prune already-frozen staging rows. */
  async function handleRefresh() {
    if (busy || downloadLock || ensureLock || freezingKey) return;
    setError(null);
    setStatusMessage(null);
    setNoLeavesSheets([]);
    setEnsurePreviewBatch(null);
    setVerifySession(null);

    const cart = readFreezeCart();
    setStaging(cart);

    const items = await loadSessions();
    if (!items) return;

    const frozenKeys = new Set(
      items
        .filter(
          (s) =>
            (s.status === "OPEN" || s.status === "RESOLVING") &&
            s.productId &&
            s.groupKey
        )
        .map((s) => freezeCartSheetKey({ productId: s.productId!, groupKey: s.groupKey! }))
    );
    if (frozenKeys.size === 0) return;

    const stillStaging = cart.filter((s) => !frozenKeys.has(freezeCartSheetKey(s)));
    if (stillStaging.length !== cart.length) {
      writeFreezeCart(stillStaging);
      setStaging(stillStaging);
    }
  }

  useEffect(() => {
    refreshStaging();
    void loadSessions();
    const onCart = () => refreshStaging();
    window.addEventListener(FREEZE_CART_EVENT, onCart);
    window.addEventListener("storage", onCart);
    return () => {
      window.removeEventListener(FREEZE_CART_EVENT, onCart);
      window.removeEventListener("storage", onCart);
    };
  }, [refreshStaging, loadSessions]);

  const openSessions = sessions.filter((s) => s.status === "OPEN");
  const resolvingSessions = sessions.filter((s) => s.status === "RESOLVING");

  async function handleFreezeAll() {
    if (staging.length === 0 || busy || downloadLock || freezingKey || ensureLock)
      return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    setNoLeavesSheets([]);
    setEnsurePreviewBatch(null);
    try {
      const batch = await batchStartCatalogStockCheckSheetsRequest({
        sheets: staging.map((s) => ({
          productId: s.productId,
          variantId: s.variantId,
          expectedGroupKey: s.groupKey,
        })),
        notes: "Freeze cart",
      });
      const sent = new Map(staging.map((s) => [`${s.productId}:${s.variantId}`, s]));
      const okSheets = batch.results.flatMap((r) => {
        const sheet = sent.get(`${r.productId}:${r.variantId}`);
        return r.ok && sheet ? [sheet] : [];
      });
      const nextRowErrors: Record<string, string> = {};
      for (const r of batch.results) {
        const sheet = sent.get(`${r.productId}:${r.variantId}`);
        if (!r.ok && r.code === "SHEET_CHANGED" && sheet) {
          nextRowErrors[freezeCartSheetKey(sheet)] =
            r.error ?? "This sheet changed. Remove it and add it again.";
        }
      }
      setRowErrors(nextRowErrors);
      clearFreezeCartSheets(okSheets);
      refreshStaging();
      await loadSessions();
      if (batch.failed > 0) {
        const noLeavesResults = batch.results.filter(
          (r) => !r.ok && r.code === "NO_LEAVES"
        );
        const sheets = noLeavesResults
          .map(
            (r) =>
              staging.find(
                (s) =>
                  s.productId === r.productId && s.variantId === r.variantId
              ) ?? null
          )
          .filter((s): s is FreezeCartSheet => s != null);
        if (sheets.length > 0) {
          setNoLeavesSheets(sheets);
          setError(
            sheets.length === 1
              ? `${noLeavesResults[0]?.error ?? "This sheet has no stock leaves yet."} Frozen ${batch.frozen}, failed ${batch.failed}.`
              : `${sheets.length} sheets have no stock leaves yet. Frozen ${batch.frozen}, failed ${batch.failed}.`
          );
        } else {
          setError(
            `Frozen ${batch.frozen}, failed ${batch.failed}. Failed sheets stay in cart.`
          );
        }
      }
    } catch (err) {
      setError(
        err instanceof AdminApiError ? err.message : "Failed to freeze sheets."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleFreezeOne(sheet: FreezeCartSheet) {
    if (busy || downloadLock || freezingKey || ensureLock) return;
    const key = freezeCartSheetKey(sheet);
    setFreezingKey(key);
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setError(null);
    setStatusMessage(null);
    setNoLeavesSheets([]);
    setEnsurePreviewBatch(null);
    try {
      await startCatalogStockCheckRequest({
        productId: sheet.productId,
        seedVariantId: sheet.variantId,
        expectedGroupKey: sheet.groupKey,
        notes: "Freeze cart (single sheet)",
      });
      removeFromFreezeCart(sheet.productId, sheet.groupKey);
      refreshStaging();
      await loadSessions();
    } catch (err) {
      if (err instanceof AdminApiError && err.code === "SHEET_CHANGED") {
        setRowErrors((prev) => ({ ...prev, [key]: err.message }));
      } else if (err instanceof AdminApiError && err.code === "NO_LEAVES") {
        setNoLeavesSheets([sheet]);
        setError(err.message);
      } else {
        setError(
          err instanceof AdminApiError
            ? err.message
            : `Failed to freeze ${sheet.rangeLabel}.`
        );
      }
    } finally {
      setFreezingKey(null);
    }
  }

  async function handleCreateLeavesPreview() {
    if (
      noLeavesSheets.length === 0 ||
      busy ||
      downloadLock ||
      ensureLock ||
      freezingKey
    )
      return;
    const sheets = noLeavesSheets;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const previews = await Promise.all(
        sheets.map((sheet) =>
          ensureCatalogSheetLeavesRequest({
            productId: sheet.productId,
            variantId: sheet.variantId,
            preview: true,
          })
        )
      );
      setEnsurePreviewBatch({
        sheets,
        previews,
        missing: previews.reduce((n, p) => n + p.missing, 0),
        allowed: previews.reduce((n, p) => n + p.allowed, 0),
        alreadyExisted: previews.reduce((n, p) => n + p.alreadyExisted, 0),
      });
    } catch (err) {
      setError(
        err instanceof AdminApiError
          ? err.message
          : "Failed to preview stock leaves."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmCreateLeaves() {
    if (
      !ensurePreviewBatch ||
      ensurePreviewBatch.sheets.length === 0 ||
      ensureLock ||
      freezingKey
    )
      return;
    const { sheets } = ensurePreviewBatch;
    setEnsurePreviewBatch(null);
    setEnsureLock(true);
    setError(null);
    setStatusMessage(null);
    let createdTotal = 0;
    let alreadyTotal = 0;
    let failed = 0;
    try {
      for (let i = 0; i < sheets.length; i++) {
        const sheet = sheets[i]!;
        setEnsureProgress(
          sheets.length === 1
            ? "Creating stock leaves…"
            : `Creating stock leaves… (${i + 1} of ${sheets.length})`
        );
        try {
          const result = await ensureCatalogSheetLeavesRequest({
            productId: sheet.productId,
            variantId: sheet.variantId,
            preview: false,
          });
          createdTotal += result.created;
          alreadyTotal += result.alreadyExisted;
        } catch {
          failed += 1;
        }
      }
      setNoLeavesSheets([]);
      if (failed === 0) {
        setStatusMessage(
          sheets.length === 1
            ? `Created ${createdTotal} leaves (${alreadyTotal} already existed). Freeze again when ready.`
            : `Created leaves for ${sheets.length} sheets (${createdTotal} new, ${alreadyTotal} already existed). Freeze all again when ready.`
        );
      } else {
        setError(
          `Created leaves for ${sheets.length - failed} of ${sheets.length} sheets (${createdTotal} new). ${failed} failed — try again for remaining sheets.`
        );
      }
    } finally {
      setEnsureProgress(null);
      setEnsureLock(false);
    }
  }

  async function downloadSheets(
    sheets: Array<{ productId: string; variantId: string }>
  ) {
    if (sheets.length === 0 || downloadLock || ensureLock) return;
    const cleaned = sheets.filter((s) => s.productId && s.variantId);
    if (cleaned.length === 0) return;
    setDownloadLock(true);
    setError(null);
    try {
      await downloadStockCheckCountExportZip(cleaned);
    } catch (err) {
      setError(
        err instanceof AdminApiError
          ? err.message
          : "Excel zip download failed."
      );
    } finally {
      setDownloadLock(false);
    }
  }

  async function runVerifyAction(
    action: "cancel" | "same" | "manual" | "import"
  ) {
    if (!verifySession || busy || ensureLock) return;
    setBusy(true);
    setError(null);
    try {
      if (action === "cancel") {
        await cancelCatalogStockCheckRequest(verifySession.id);
        setVerifySession(null);
        await loadSessions();
        return;
      }
      if (action === "same") {
        await verifySameCatalogStockCheckRequest(verifySession.id);
        setVerifySession(null);
        await loadSessions();
        return;
      }
      const resolved = await beginResolveCatalogStockCheckRequest(
        verifySession.id
      );
      const productId = resolved.session.productId;
      const variantId = resolved.session.seedVariantId;
      setVerifySession(null);
      await loadSessions();
      if (!productId || !variantId) return;
      if (action === "manual") {
        router.push(
          `/inventory/stock-adjustments/${productId}/${variantId}?freezeSession=${resolved.session.id}`
        );
      } else {
        router.push(
          `/inventory/stock-adjustments/${productId}?freezeSession=${resolved.session.id}&importVariant=${variantId}`
        );
      }
    } catch (err) {
      setError(
        err instanceof AdminApiError ? err.message : "Verify action failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleComplete(sessionId: string) {
    if (busy || downloadLock || ensureLock) return;
    setBusy(true);
    setError(null);
    try {
      await completeResolveCatalogStockCheckRequest(sessionId);
      await loadSessions();
    } catch (err) {
      setError(
        err instanceof AdminApiError
          ? err.message
          : "Failed to complete freeze."
      );
    } finally {
      setBusy(false);
    }
  }

  const locked =
    busy ||
    downloadLock ||
    ensureLock ||
    ensurePreviewBatch != null ||
    freezingKey != null;

  return (
    <AdminPage
      title="Freeze cart"
      subtitle="Stage sheets locally, freeze on the server, then verify, adjust, or import. No time limit — unfreeze manually."
    >
      {downloadLock || ensureLock ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="flex flex-col items-center gap-3 rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-8 py-6 shadow-lg">
            <Loader2
              className="size-8 animate-spin text-(--brand-primary)"
              aria-hidden
            />
            <p className="text-center text-sm font-semibold text-(--brand-text)">
              {ensureLock
                ? (ensureProgress ?? "Creating stock leaves…")
                : "Downloading Excel…"}
              <span className="mt-1 block text-xs font-medium text-(--brand-text-muted)">
                UI locked until finished.
              </span>
            </p>
          </div>
        </div>
      ) : null}

      {ensurePreviewBatch ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ensure-leaves-title"
            className="w-full max-w-md rounded-xl border border-(--brand-card-border) bg-(--brand-card) p-5 shadow-xl"
          >
            <h2
              id="ensure-leaves-title"
              className="text-base font-bold text-(--brand-text)"
            >
              Create stock leaves
            </h2>
            <p className="mt-2 text-sm text-(--brand-text)">
              {ensurePreviewBatch.sheets.length === 1 ? (
                <>
                  Create ~{ensurePreviewBatch.missing} stock leaves for{" "}
                  <span className="font-semibold">
                    {ensurePreviewBatch.sheets[0]!.productName}
                  </span>
                  {ensurePreviewBatch.sheets[0]!.rangeLabel
                    ? ` (${ensurePreviewBatch.sheets[0]!.rangeLabel})`
                    : ""}
                  ?
                </>
              ) : (
                <>
                  Create ~{ensurePreviewBatch.missing} stock leaves across{" "}
                  <span className="font-semibold">
                    {ensurePreviewBatch.sheets.length} sheets
                  </span>
                  ?
                </>
              )}
            </p>
            <p className="mt-2 text-xs text-(--brand-text-muted)">
              {ensurePreviewBatch.allowed} allowed on the matrix
              {ensurePreviewBatch.alreadyExisted > 0
                ? `, ${ensurePreviewBatch.alreadyExisted} already exist`
                : ""}
              . This can take a while. Stock qty starts at 0. Freeze again after
              creation finishes.
            </p>
            {ensurePreviewBatch.sheets.length > 1 ? (
              <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-xs text-(--brand-text-muted)">
                {ensurePreviewBatch.sheets.map((s, i) => (
                  <li key={`${s.productId}:${s.variantId}`}>
                    {s.productName}
                    {s.rangeLabel ? ` · ${s.rangeLabel}` : ""}
                    {ensurePreviewBatch.previews[i]
                      ? ` (~${ensurePreviewBatch.previews[i]!.missing})`
                      : ""}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                className="h-9"
                disabled={ensureLock}
                onClick={() => setEnsurePreviewBatch(null)}
              >
                Cancel
              </Button>
              <Button
                className="h-9"
                disabled={ensureLock || ensurePreviewBatch.missing === 0}
                onClick={() => void handleConfirmCreateLeaves()}
              >
                Create leaves
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {verifySession ? (
        <FreezeVerifyDialog
          session={verifySession}
          busy={busy}
          onClose={() => setVerifySession(null)}
          onCancel={() => void runVerifyAction("cancel")}
          onVerifySame={() => void runVerifyAction("same")}
          onChangeManually={() => void runVerifyAction("manual")}
          onImportExcel={() => void runVerifyAction("import")}
        />
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm" className="h-9">
          <Link href="/inventory/stock-checks">
            <ArrowLeft className="size-4" />
            Stock Checks
          </Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-9"
          disabled={locked}
          onClick={() => void handleRefresh()}
        >
          <RefreshCw className="size-4" />
          {loading ? "Refreshing…" : "Refresh"}
        </Button>
      </div>

      {error ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p className="text-sm text-red-600">{error}</p>
          {noLeavesSheets.length > 0 ? (
            <Button
              size="sm"
              className="h-8"
              disabled={locked}
              onClick={() => void handleCreateLeavesPreview()}
            >
              {noLeavesSheets.length === 1
                ? "Create those leaves"
                : `Create leaves for ${noLeavesSheets.length} sheets`}
            </Button>
          ) : null}
        </div>
      ) : null}
      {statusMessage ? (
        <p className="mb-3 text-sm text-emerald-700">{statusMessage}</p>
      ) : null}

      {/* Staging */}
      <section className="mb-6 rounded-xl border border-(--brand-card-border) bg-(--brand-card) p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold uppercase tracking-wide text-(--brand-primary)">
            Staging ({staging.length})
          </h2>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8"
              disabled={staging.length === 0 || locked}
              onClick={() =>
                void downloadSheets(
                  staging.map((s) => ({
                    productId: s.productId,
                    variantId: s.variantId,
                  }))
                )
              }
            >
              <FileSpreadsheet className="size-3.5" />
              Preview Excel zip
            </Button>
            <Button
              size="sm"
              className="h-8"
              disabled={staging.length === 0 || locked}
              onClick={() => void handleFreezeAll()}
            >
              <Snowflake className="size-3.5" />
              {busy ? "Freezing…" : "Freeze all"}
            </Button>
          </div>
        </div>
        {staging.length === 0 ? (
          <p className="text-sm text-(--brand-text-muted)">
            Add sheets from Stock Check or Stock Adjustment Level 2.
          </p>
        ) : (
          <ul className="divide-y divide-(--brand-card-border)">
            {staging.map((s) => {
              const key = freezeCartSheetKey(s);
              const rowFreezing = freezingKey === key;
              return (
                <li
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <div>
                    <div className="font-medium text-(--brand-text)">
                      {s.productName}
                    </div>
                    <div className="text-xs text-(--brand-text-muted)">
                      {s.rangeLabel}
                      {s.axis != null ? ` · Axis ${s.axis}` : ""}
                    </div>
                    {rowErrors[key] ? (
                      <p className="mt-1 text-xs text-red-600" role="alert">
                        {rowErrors[key]}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      size="sm"
                      className="h-8"
                      disabled={locked}
                      onClick={() => void handleFreezeOne(s)}
                    >
                      <Snowflake className="size-3.5" />
                      {rowFreezing ? "Freezing…" : "Freeze"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8"
                      disabled={locked}
                      onClick={() => {
                        removeFromFreezeCart(s.productId, s.groupKey);
                        setRowErrors((prev) => {
                          const next = { ...prev };
                          delete next[key];
                          return next;
                        });
                        refreshStaging();
                      }}
                    >
                      <Trash2 className="size-3.5" />
                      Remove
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {staging.length > 0 ? (
          <button
            type="button"
            className="mt-2 text-xs text-(--brand-text-muted) underline"
            disabled={locked}
            onClick={() => {
              writeFreezeCart([]);
              refreshStaging();
            }}
          >
            Clear staging
          </button>
        ) : null}
      </section>

      {/* Frozen OPEN */}
      <section className="mb-6 rounded-xl border border-(--brand-card-border) bg-(--brand-card) p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold uppercase tracking-wide text-(--brand-primary)">
            Frozen ({openSessions.length})
          </h2>
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            disabled={openSessions.length === 0 || locked}
            onClick={() =>
              void downloadSheets(
                openSessions
                  .filter((s) => s.productId && s.seedVariantId)
                  .map((s) => ({
                    productId: s.productId!,
                    variantId: s.seedVariantId!,
                  }))
              )
            }
          >
            <FileSpreadsheet className="size-3.5" />
            Download Excel zip
          </Button>
        </div>
        {loading ? (
          <p className="text-sm text-(--brand-text-muted)">Loading…</p>
        ) : openSessions.length === 0 ? (
          <p className="text-sm text-(--brand-text-muted)">No OPEN freezes.</p>
        ) : (
          <ul className="divide-y divide-(--brand-card-border)">
            {openSessions.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-(--brand-text)">
                      {s.productName || "Unknown product"}
                    </span>
                    <Badge className="bg-(--brand-primary)/15 text-(--brand-primary)">
                      OPEN
                    </Badge>
                  </div>
                  <div className="text-xs text-(--brand-text-muted)">
                    {s.rangeLabel
                      ? `${s.rangeLabel}${s.axis != null ? ` · Axis ${s.axis}` : ""}`
                      : s.seedVariantId
                        ? "Sheet freeze"
                        : "Legacy product-wide"}
                    {` · ${s.lineCount} leaves`}
                  </div>
                </div>
                <Button
                  size="sm"
                  className="h-8"
                  disabled={locked}
                  onClick={() => setVerifySession(s)}
                >
                  Verify…
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Resolving */}
      <section className="rounded-xl border border-(--brand-card-border) bg-(--brand-card) p-4">
        <h2 className="mb-3 text-sm font-extrabold uppercase tracking-wide text-(--brand-primary)">
          Resolving ({resolvingSessions.length})
        </h2>
        {resolvingSessions.length === 0 ? (
          <p className="text-sm text-(--brand-text-muted)">
            No sheets currently applying diffs.
          </p>
        ) : (
          <ul className="divide-y divide-(--brand-card-border)">
            {resolvingSessions.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-(--brand-text)">
                      {s.productName || "Unknown product"}
                    </span>
                    <Badge variant="outline">RESOLVING</Badge>
                  </div>
                  <div className="text-xs text-(--brand-text-muted)">
                    {s.rangeLabel
                      ? `${s.rangeLabel}${s.axis != null ? ` · Axis ${s.axis}` : ""}`
                      : s.seedVariantId
                        ? "Sheet freeze"
                        : "Legacy product-wide"}
                    {` · ${s.lineCount} leaves`}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2 text-xs">
                    {s.productId && s.seedVariantId ? (
                      <>
                        <Link
                          className="underline text-(--brand-primary)"
                          href={`/inventory/stock-adjustments/${s.productId}/${s.seedVariantId}?freezeSession=${s.id}`}
                        >
                          Open adjustment
                        </Link>
                        <Link
                          className="underline text-(--brand-primary)"
                          href={`/inventory/stock-adjustments/${s.productId}?freezeSession=${s.id}&importVariant=${s.seedVariantId}`}
                        >
                          Import Excel
                        </Link>
                      </>
                    ) : null}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={locked}
                    onClick={() => void cancelCatalogStockCheckRequest(s.id).then(loadSessions)}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    className="h-8"
                    disabled={locked}
                    onClick={() => void handleComplete(s.id)}
                  >
                    Complete freeze
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AdminPage>
  );
}
