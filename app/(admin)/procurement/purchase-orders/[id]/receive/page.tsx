"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Loader2, Plus } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { AdminConfirmDialog } from "@/components/admin-confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminSelect } from "@/components/admin-select";
import { AdminTable } from "@/components/admin-table";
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
  cancelGoodsReceiptApi,
  confirmGoodsReceiptApi,
  createDraftReceiptMultipart,
  LINE_STATUS_CLASS,
  patchGoodsReceipt,
  type GoodsReceiptDetail,
} from "@/app/lib/admin-goods-receipts";
import {
  mapOrIgnoreTitle,
  searchCatalogMapVariants,
  searchMapVariants,
  type AdminAttributeCandidate,
  type AdminMapVariant,
} from "@/app/lib/admin-supplier-catalog-map";
import { cn } from "@/lib/utils";

type Step = "upload" | "reconcile" | "confirm";

export default function ReceiveGoodsPage() {
  const params = useParams();
  const router = useRouter();
  const poId = typeof params.id === "string" ? params.id : "";

  const [step, setStep] = useState<Step>("upload");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<GoodsReceiptDetail | null>(null);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [billFile, setBillFile] = useState<File | null>(null);
  const [courier, setCourier] = useState("");
  const [awb, setAwb] = useState("");
  const [billProduct, setBillProduct] = useState("");
  const [billRange, setBillRange] = useState("");
  const [billQty, setBillQty] = useState("");
  const [billRows, setBillRows] = useState<
    Array<{ productLabel: string; rangeLabel: string; billQuantity: number }>
  >([]);
  const [tab, setTab] = useState("ALL");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  /** One idempotency key per receipt: retries after a network error re-use it. */
  const confirmKeyRef = useRef<{ receiptId: string; key: string } | null>(null);
  const [mapTitle, setMapTitle] = useState<string | null>(null);
  const [mapQ, setMapQ] = useState("");
  const [mapHits, setMapHits] = useState<AdminMapVariant[]>([]);
  const [mapBusy, setMapBusy] = useState(false);
  const [mapNote, setMapNote] = useState("");

  const filteredLines = useMemo(() => {
    const lines = receipt?.lines ?? [];
    if (tab === "ALL") return lines;
    return lines.filter((l) => l.lineStatus === tab);
  }, [receipt, tab]);

  const supplierIdForMaps =
    receipt?.supplierId || receipt?.purchaseOrder?.supplier?.id || null;

  async function searchInlineVariants() {
    if (!supplierIdForMaps || !mapQ.trim()) return;
    setMapBusy(true);
    setError("");
    try {
      const res = await searchMapVariants(supplierIdForMaps, {
        q: mapQ.trim(),
        pageSize: 12,
      });
      setMapHits(res.items);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Variant search failed.");
    } finally {
      setMapBusy(false);
    }
  }

  async function applyInlineMap(
    variant: AdminMapVariant | AdminAttributeCandidate,
    titleOverride?: string
  ) {
    const title = (titleOverride ?? mapTitle)?.trim();
    if (!supplierIdForMaps || !title) return;
    const variantId =
      "lensProductVariantId" in variant ? variant.lensProductVariantId : variant.id;
    const skuCode = variant.skuCode;
    setMapBusy(true);
    setError("");
    setMapNote("");
    try {
      await mapOrIgnoreTitle(supplierIdForMaps, {
        action: "map",
        externalName: title,
        lensProductVariantId: variantId,
        lensProductId: variant.productId,
      });
      setMapNote(
        `Mapped “${title}” → ${skuCode}. Discard this draft and re-upload Excel to re-resolve.`
      );
      setReceipt((prev) =>
        prev
          ? {
              ...prev,
              unmatchedProductTitles: (prev.unmatchedProductTitles ?? []).filter(
                (u) => (u.externalName ?? "") !== title
              ),
            }
          : prev
      );
      setMapTitle(null);
      setMapHits([]);
      setMapQ("");
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Map failed.");
    } finally {
      setMapBusy(false);
    }
  }

  async function applyInlineIgnore(title: string) {
    if (!supplierIdForMaps) return;
    setMapBusy(true);
    setError("");
    setMapNote("");
    try {
      await mapOrIgnoreTitle(supplierIdForMaps, {
        action: "ignore",
        externalName: title,
      });
      setMapNote(
        `Ignored “${title}”. Discard this draft and re-upload Excel so the row is excluded from stock.`
      );
      setReceipt((prev) =>
        prev
          ? {
              ...prev,
              unmatchedProductTitles: (prev.unmatchedProductTitles ?? []).filter(
                (u) => (u.externalName ?? "") !== title
              ),
            }
          : prev
      );
      if (mapTitle === title) {
        setMapTitle(null);
        setMapHits([]);
        setMapQ("");
      }
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Ignore failed.");
    } finally {
      setMapBusy(false);
    }
  }

  async function uploadAndValidate() {
    if (!excelFile || !billFile) {
      setError("Both documents are required: the supplier bill and the power-wise Excel.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.set("excel", excelFile);
      form.set("bill", billFile);
      form.set(
        "shipment",
        JSON.stringify({
          courier: courier || null,
          awb: awb || null,
        })
      );
      form.set("billSummaries", JSON.stringify(billRows));
      const res = await createDraftReceiptMultipart(poId, form);
      setReceipt({
        ...res.receipt,
        unmatchedProductTitles:
          res.unmatchedProductTitles ?? res.receipt.unmatchedProductTitles ?? [],
      });
      setStep("reconcile");
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  function addBillRow() {
    const qty = Number(billQty);
    if (!billProduct.trim() || !Number.isInteger(qty) || qty < 0) {
      setError("Bill summary needs product label and a whole-number quantity.");
      return;
    }
    setBillRows((prev) => [
      ...prev,
      {
        productLabel: billProduct.trim(),
        rangeLabel: billRange.trim(),
        billQuantity: qty,
      },
    ]);
    setBillProduct("");
    setBillRange("");
    setBillQty("");
    setError("");
  }

  async function saveLineEdits(): Promise<boolean> {
    if (!receipt) return false;
    setBusy(true);
    setError("");
    try {
      const res = await patchGoodsReceipt(receipt.id, {
        lineUpdates: receipt.lines.map((l) => ({
          id: l.id,
          acceptedQuantity: l.acceptedQuantity,
          damagedQuantity: l.damagedQuantity,
          actionCode: l.actionCode,
        })),
        billResolutions: receipt.billSummaries.map((b) => ({
          id: b.id,
          resolution: b.resolution,
        })),
      });
      setReceipt(res.receipt);
      return true;
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Save failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Discard the draft receipt (no stock change) and go back to upload. */
  async function discardDraft() {
    if (!receipt) return;
    setBusy(true);
    setError("");
    try {
      await cancelGoodsReceiptApi(receipt.id);
      setReceipt(null);
      confirmKeyRef.current = null;
      setStep("upload");
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Could not discard the draft receipt.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmReceipt() {
    if (!receipt) return;
    setBusy(true);
    setConfirmError("");
    try {
      if (confirmKeyRef.current?.receiptId !== receipt.id) {
        confirmKeyRef.current = {
          receiptId: receipt.id,
          key:
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `grn-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        };
      }
      const res = await confirmGoodsReceiptApi(receipt.id, confirmKeyRef.current.key);
      setReceipt(res.receipt);
      setConfirmOpen(false);
      router.push(`/procurement/purchase-orders/${poId}`);
    } catch (err) {
      setConfirmError(
        err instanceof AdminApiError
          ? err.message
          : "Confirm failed. Nothing was posted — you can retry safely."
      );
    } finally {
      setBusy(false);
    }
  }

  function updateLine(
    id: string,
    patch: Partial<GoodsReceiptDetail["lines"][number]>
  ) {
    setReceipt((prev) =>
      prev
        ? {
            ...prev,
            lines: prev.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)),
          }
        : prev
    );
  }

  return (
    <AdminPage
      title="Receive goods"
      subtitle="Upload the supplier bill + power-wise Excel, validate and reconcile, then confirm — stock updates only on Confirm Receipt."
    >
      <div className="mb-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/procurement/purchase-orders/${poId}`}>
            <ArrowLeft className="size-4" />
            Back to PO
          </Link>
        </Button>
      </div>

      <ol className="mb-6 flex flex-wrap gap-2 text-sm">
        {(
          [
            ["upload", "1. Upload"],
            ["reconcile", "2. Reconcile"],
            ["confirm", "3. Confirm"],
          ] as const
        ).map(([key, label]) => (
          <li
            key={key}
            className={cn(
              "rounded-md border px-3 py-1",
              step === key
                ? "border-(--brand-text) bg-(--brand-input-bg) font-medium text-(--brand-text)"
                : "border-(--brand-card-border) text-(--brand-text-muted)"
            )}
          >
            {label}
          </li>
        ))}
      </ol>

      {error ? (
        <p className="mb-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          {error}
        </p>
      ) : null}

      {step === "upload" ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-(--brand-text)">
                Power-wise Excel (.xlsx) *
              </span>
              <Input
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => setExcelFile(e.target.files?.[0] ?? null)}
              />
              <span className="text-xs text-(--brand-text-muted)">
                Identity: lensProductPowerId, or skuCode+sph+cyl, or product+sph+cyl
                (supplier title via Product maps), or legacy lensType+lensId.
                Optional: range, power, damaged.
              </span>
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-(--brand-text)">
                Supplier bill (PDF / image) *
              </span>
              <Input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setBillFile(e.target.files?.[0] ?? null)}
              />
              <span className="text-xs text-(--brand-text-muted)">
                Required. Stored privately before the receipt is created; if
                storage is unavailable nothing is saved. Bill quantities are
                entered below (no automatic PDF reading).
              </span>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              <span className="text-(--brand-text-muted)">Courier</span>
              <Input value={courier} onChange={(e) => setCourier(e.target.value)} />
            </label>
            <label className="text-sm">
              <span className="text-(--brand-text-muted)">AWB / Tracking</span>
              <Input value={awb} onChange={(e) => setAwb(e.target.value)} />
            </label>
          </div>

          <div className="rounded-lg border border-(--brand-card-border) p-4">
            <h3 className="mb-2 text-sm font-semibold text-(--brand-text)">
              Bill line summaries (range-wise)
            </h3>
            <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
              <Input
                placeholder="Product"
                value={billProduct}
                onChange={(e) => setBillProduct(e.target.value)}
              />
              <Input
                placeholder="Range"
                value={billRange}
                onChange={(e) => setBillRange(e.target.value)}
              />
              <Input
                placeholder="Bill qty"
                type="number"
                min={0}
                value={billQty}
                onChange={(e) => setBillQty(e.target.value)}
              />
              <Button
                type="button"
                onClick={addBillRow}
                className="h-8 w-fit justify-self-start px-4"
              >
                <Plus className="size-4" />
                Add bill row
              </Button>
            </div>
            {billRows.length ? (
              <ul className="space-y-1 text-sm text-(--brand-text-muted)">
                {billRows.map((r, i) => (
                  <li key={`${r.productLabel}-${i}`}>
                    {r.productLabel}
                    {r.rangeLabel ? ` · ${r.rangeLabel}` : ""} — {r.billQuantity}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-(--brand-text-muted)">
                Optional — add rows to reconcile bill totals vs Excel by range.
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => void uploadAndValidate()}
              disabled={busy || !excelFile || !billFile}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Upload &amp; validate documents
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/procurement/purchase-orders/${poId}`}>Cancel</Link>
            </Button>
          </div>
        </div>
      ) : null}

      {step === "reconcile" && receipt ? (
        <div className="space-y-4">
          {(receipt.unmatchedProductTitles?.length ?? 0) > 0 ||
          receipt.confirmBlockers.some((b) =>
            b.toLowerCase().includes("not mapped")
          ) ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              <div className="mb-2 flex flex-wrap items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Unmapped supplier product titles
                  </p>
                  <p className="mt-1 text-xs opacity-90">
                    Attribute candidates appear below when phrase maps match.
                    Confirm writes their name ↔ our variant (no auto stock). After
                    mapping, discard this draft and re-upload Excel to re-resolve.
                  </p>
                </div>
              </div>
              {mapNote ? (
                <p className="mb-2 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
                  {mapNote}
                </p>
              ) : null}
              <ul className="mt-2 space-y-2 text-xs">
                {(receipt.unmatchedProductTitles ?? [])
                  .slice(0, 12)
                  .map((u, i) => {
                    const title = u.externalName ?? "";
                    const open = mapTitle === title && Boolean(title);
                    return (
                      <li
                        key={`${title || "row"}-${i}`}
                        className="rounded-md border border-amber-200/80 bg-white/60 px-2 py-2 dark:border-amber-900 dark:bg-black/20"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">
                            {title || "(blank title)"}
                          </span>
                          {u.unknownTokens?.length ? (
                            <span className="opacity-80">
                              Unknown: {u.unknownTokens.join(", ")}
                            </span>
                          ) : null}
                          {supplierIdForMaps && title ? (
                            <span className="ml-auto flex gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={mapBusy}
                                onClick={() => {
                                  setMapTitle(title);
                                  setMapQ(title);
                                  setMapHits([]);
                                  if (supplierIdForMaps) {
                                    void searchCatalogMapVariants({
                                      title,
                                      supplierId: supplierIdForMaps,
                                      limit: 5,
                                    }).then((res) => {
                                      setMapHits(
                                        (res.candidates ?? []).map((c) => ({
                                          id: c.lensProductVariantId,
                                          skuCode: c.skuCode,
                                          name: `${c.productLabel} / ${c.variantName}`,
                                          productId: c.productId,
                                          productLabel: c.productLabel,
                                          score: c.score,
                                        }))
                                      );
                                    });
                                  }
                                }}
                              >
                                Candidates
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={mapBusy}
                                onClick={() => void applyInlineIgnore(title)}
                              >
                                Ignore
                              </Button>
                            </span>
                          ) : null}
                        </div>
                        {(u.candidates?.length ?? 0) > 0 && !open ? (
                          <ul className="mt-2 space-y-1 border-t border-amber-200/60 pt-2 dark:border-amber-900">
                            {(u.candidates ?? []).slice(0, 5).map((c) => (
                              <li
                                key={c.lensProductVariantId}
                                className="flex flex-wrap items-center justify-between gap-2"
                              >
                                <div>
                                  <div>{c.productLabel}</div>
                                  <div className="opacity-80">
                                    {c.variantName} ·{" "}
                                    <span className="font-mono">{c.skuCode}</span>
                                  </div>
                                </div>
                                {supplierIdForMaps ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={mapBusy}
                                    onClick={() => void applyInlineMap(c, title)}
                                  >
                                    Confirm
                                  </Button>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {open ? (
                          <div className="mt-2 space-y-2 border-t border-amber-200/60 pt-2 dark:border-amber-900">
                            <div className="flex flex-wrap gap-2">
                              <Input
                                value={mapQ}
                                onChange={(e) => setMapQ(e.target.value)}
                                placeholder="Override: search catalog SKU / name"
                                className="h-8 max-w-xs bg-white text-xs dark:bg-transparent"
                              />
                              <Button
                                type="button"
                                size="sm"
                                disabled={mapBusy || !mapQ.trim()}
                                onClick={() => void searchInlineVariants()}
                              >
                                {mapBusy ? (
                                  <Loader2 className="size-3 animate-spin" />
                                ) : null}
                                Search
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setMapTitle(null);
                                  setMapHits([]);
                                }}
                              >
                                Cancel
                              </Button>
                            </div>
                            {mapHits.length > 0 ? (
                              <ul className="max-h-40 space-y-1 overflow-y-auto">
                                {mapHits.map((v) => (
                                  <li key={v.id}>
                                    <button
                                      type="button"
                                      className="w-full rounded px-2 py-1 text-left hover:bg-amber-100 dark:hover:bg-amber-900/40"
                                      onClick={() => void applyInlineMap(v)}
                                      disabled={mapBusy}
                                    >
                                      <span className="font-mono">{v.skuCode}</span>
                                      <span className="ml-2 opacity-80">
                                        {v.productLabel || v.name}
                                      </span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
              </ul>
              {supplierIdForMaps ? (
                <div className="mt-3">
                  <Button variant="outline" size="sm" asChild>
                    <Link
                      href={`/procurement/catalog-maps?supplierId=${encodeURIComponent(
                        supplierIdForMaps
                      )}`}
                      target="_blank"
                    >
                      Open Catalog maps
                    </Link>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {["ALL", "MATCHED", "SHORT", "EXTRA", "INVALID", "DAMAGED"].map(
              (t) => (
                <Button
                  key={t}
                  type="button"
                  size="sm"
                  variant={tab === t ? "default" : "outline"}
                  onClick={() => setTab(t)}
                >
                  {t}
                </Button>
              )
            )}
          </div>

          <AdminTable className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Power</TableHead>
                  <TableHead className="text-right">Ordered</TableHead>
                  <TableHead className="text-right">Prev recv</TableHead>
                  <TableHead className="text-right">Delivered</TableHead>
                  <TableHead className="text-right">Accepted</TableHead>
                  <TableHead className="text-right">Damaged</TableHead>
                  <TableHead className="text-right">Short</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell>
                      <div>{line.productLabel || line.lensType}</div>
                      <div className="text-xs text-(--brand-text-muted)">
                        {line.powerLabel || line.lensId}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      {line.orderedQuantity}
                    </TableCell>
                    <TableCell className="text-right">
                      {line.previouslyReceived}
                    </TableCell>
                    <TableCell className="text-right">
                      {line.deliveredQuantity}
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        min={0}
                        className="ml-auto w-20 text-right"
                        value={line.acceptedQuantity}
                        disabled={receipt.status === "CONFIRMED"}
                        onChange={(e) =>
                          updateLine(line.id, {
                            acceptedQuantity: Math.max(
                              0,
                              Math.trunc(Number(e.target.value) || 0)
                            ),
                          })
                        }
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        min={0}
                        className="ml-auto w-20 text-right"
                        value={line.damagedQuantity}
                        disabled={receipt.status === "CONFIRMED"}
                        onChange={(e) =>
                          updateLine(line.id, {
                            damagedQuantity: Math.max(
                              0,
                              Math.trunc(Number(e.target.value) || 0)
                            ),
                          })
                        }
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      {line.shortQuantity}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn(
                          "font-normal",
                          LINE_STATUS_CLASS[line.lineStatus]
                        )}
                      >
                        {line.lineStatus}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <AdminSelect
                        value={line.actionCode ?? "KEEP_PENDING"}
                        disabled={receipt.status === "CONFIRMED"}
                        onValueChange={(v) =>
                          updateLine(line.id, { actionCode: v })
                        }
                        options={[
                          { value: "KEEP_PENDING", label: "Keep pending" },
                          { value: "MARK_DAMAGED", label: "Mark damaged" },
                          { value: "ACCEPT_SHORT", label: "Accept short" },
                          { value: "REJECT_EXTRA", label: "Reject excess" },
                        ]}
                        size="sm"
                        triggerClassName="h-9 min-w-[9rem] rounded-md px-2"
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </AdminTable>

          {receipt.billSummaries.length > 0 ? (
            <AdminTable className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product / Range</TableHead>
                    <TableHead className="text-right">Bill qty</TableHead>
                    <TableHead className="text-right">Excel qty</TableHead>
                    <TableHead className="text-right">Diff</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Resolution</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {receipt.billSummaries.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        {row.productLabel}
                        {row.rangeLabel ? ` · ${row.rangeLabel}` : ""}
                      </TableCell>
                      <TableCell className="text-right">
                        {row.billQuantity}
                      </TableCell>
                      <TableCell className="text-right">
                        {row.excelQuantity}
                      </TableCell>
                      <TableCell className="text-right">
                        {row.difference}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={cn(
                            "font-normal",
                            row.difference === 0
                              ? LINE_STATUS_CLASS.MATCHED
                              : LINE_STATUS_CLASS.INVALID
                          )}
                        >
                          {row.difference === 0 ? "Matched" : "Mismatch"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <AdminSelect
                          value={row.resolution ?? ""}
                          disabled={row.difference === 0}
                          aria-label={`Resolution for ${row.productLabel}`}
                          onValueChange={(v) =>
                            setReceipt((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    billSummaries: prev.billSummaries.map((b) =>
                                      b.id === row.id
                                        ? {
                                            ...b,
                                            resolution: v || null,
                                          }
                                        : b
                                    ),
                                  }
                                : prev
                            )
                          }
                          options={[
                            { value: "", label: "Unresolved" },
                            {
                              value: "BILL_CORRECTION",
                              label: "Bill correction",
                            },
                            {
                              value: "EXCEL_CORRECTION",
                              label: "Excel correction",
                            },
                            { value: "ACCEPT_EXCEL", label: "Accept Excel" },
                            { value: "KEEP_PENDING", label: "Keep pending" },
                          ]}
                          size="sm"
                          triggerClassName="h-9 min-w-[9rem] rounded-md px-2"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </AdminTable>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void discardDraft()}
            >
              Discard &amp; re-upload
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void saveLineEdits()}
            >
              Save as draft
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                void saveLineEdits().then((ok) => {
                  if (ok) setStep("confirm");
                });
              }}
            >
              Next: review confirmation
            </Button>
          </div>
        </div>
      ) : null}

      {step === "confirm" && receipt ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-(--brand-card-border) bg-(--brand-input-bg) p-4 text-sm text-(--brand-text)">
            <p>
              <strong>{receipt.confirmSummary.acceptedUnits}</strong> unit(s) will
              be added to stock.
            </p>
            <p className="mt-1 text-(--brand-text-muted)">
              {receipt.confirmSummary.remainingOutstanding} unit(s) remain
              outstanding against {receipt.purchaseOrder.publicId} after this
              receipt. Damaged and excess quantities are not posted.
            </p>
            <p className="mt-1 text-(--brand-text-muted)">
              Documents: supplier bill {receipt.billStored ? "stored" : "missing"} ·
              power-wise Excel {receipt.excelStored ? "stored" : "missing"}
            </p>
          </div>
          {receipt.confirmBlockers.length ? (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              <p className="flex items-center gap-2 font-medium">
                <AlertTriangle className="size-4" />
                Resolve before confirming
              </p>
              <ul className="mt-1 list-disc pl-6">
                {receipt.confirmBlockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setStep("reconcile")}>
              Back to reconcile
            </Button>
            <Button
              type="button"
              disabled={busy || !receipt.canConfirm}
              onClick={() => {
                setConfirmError("");
                setConfirmOpen(true);
              }}
            >
              Confirm receipt
            </Button>
          </div>
        </div>
      ) : null}

      <AdminConfirmDialog
        open={confirmOpen && Boolean(receipt)}
        title="Confirm receipt?"
        description={
          <>
            <p>{receipt?.confirmSummary.acceptedUnits ?? 0} units will be added to stock.</p>
            <p className="mt-1">
              {receipt?.confirmSummary.remainingOutstanding ?? 0} units remain outstanding
              against {receipt?.purchaseOrder.publicId}.
            </p>
            <p className="mt-1">
              {receipt?.billSummaries.length
                ? "Bill quantity has been reconciled."
                : "No range-wise bill totals were entered."}{" "}
              Continue? Stock is posted once and cannot be posted again.
            </p>
          </>
        }
        confirmLabel="Confirm & update stock"
        busy={busy}
        error={confirmError}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void confirmReceipt()}
      />
    </AdminPage>
  );
}
