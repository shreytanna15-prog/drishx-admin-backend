"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Package } from "lucide-react";
import { AdminPage } from "@/components/admin-shell";
import { AdminModal } from "@/components/admin-modal";
import { AdminConfirmDialog } from "@/components/admin-confirm-dialog";
import { TableSkeleton } from "@/components/admin-skeletons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BillingError,
  BillingField,
  BillingPager,
  billingCardClass,
  billingInputClass,
  money,
  useDebounced,
} from "@/components/billing/billing-ui";
import type { AdminExtraItem } from "@/app/lib/admin-extra-items";
import { useGetGstProfiles } from "@/app/lib/modules/billing/query/use-gst-profiles";
import { useGetExtraItem, useGetExtraItems } from "@/app/lib/modules/extra-items/query/use-extra-items";
import {
  useAdjustExtraItemStock,
  useDeleteExtraItem,
  useSaveExtraItem,
} from "@/app/lib/modules/extra-items/mutation/use-extra-item-mutations";

function ExtraItemForm({
  item,
  onSaved,
  onDone,
}: {
  item: AdminExtraItem | null;
  onSaved: () => void;
  onDone: () => void;
}) {
  const profiles = useGetGstProfiles();
  const [savedId, setSavedId] = useState(item?.id);
  const [form, setForm] = useState({
    name: item?.name ?? "",
    sku: item?.sku ?? "",
    description: item?.description ?? "",
    purchasePrice: String(item?.purchasePrice ?? 0),
    sellingPrice: item ? String(item.sellingPrice) : "",
    quantity: "0",
    minStock: String(item?.minStock ?? 0),
    unit: item?.unit ?? "pcs",
    gstProfileId: item?.gstProfileId ?? "",
  });
  const [photo, setPhoto] = useState<File | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const save = useSaveExtraItem((id) => {
    setSavedId(id);
    onSaved();
  });
  const list = profiles.data ?? [];
  const gstProfileId = form.gstProfileId || list.find((p) => p.isDefault)?.id || list[0]?.id || "";
  const hasProfileOption = list.some((p) => p.id === gstProfileId);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const result = await save.mutate({
      id: savedId,
      name: form.name,
      sku: form.sku,
      description: form.description,
      purchasePrice: Number(form.purchasePrice) || 0,
      sellingPrice: Number(form.sellingPrice),
      minStock: Number(form.minStock) || 0,
      unit: form.unit,
      gstProfileId,
      quantity: savedId ? undefined : Number(form.quantity) || 0,
      removeImage,
      photo,
    });
    if (result) {
      onSaved();
      onDone();
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      <BillingError error={save.error ?? profiles.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <BillingField label="Name">
          <input className={billingInputClass} value={form.name} onChange={set("name")} required maxLength={120} />
        </BillingField>
        <BillingField label="SKU">
          <input className={billingInputClass} value={form.sku} onChange={set("sku")} maxLength={60} />
        </BillingField>
        <BillingField label="Description" className="sm:col-span-2">
          <input className={billingInputClass} value={form.description} onChange={set("description")} maxLength={500} />
        </BillingField>
        <BillingField label="Purchase price">
          <input className={billingInputClass} type="number" min={0} step="0.01" value={form.purchasePrice} onChange={set("purchasePrice")} />
        </BillingField>
        <BillingField label="Selling price">
          <input className={billingInputClass} type="number" min={0.01} step="0.01" value={form.sellingPrice} onChange={set("sellingPrice")} required />
        </BillingField>
        {!savedId ? (
          <BillingField label="Opening stock">
            <input className={billingInputClass} type="number" min={0} step={1} value={form.quantity} onChange={set("quantity")} />
          </BillingField>
        ) : null}
        <BillingField label="Minimum stock">
          <input className={billingInputClass} type="number" min={0} step={1} value={form.minStock} onChange={set("minStock")} />
        </BillingField>
        <BillingField label="Unit">
          <input className={billingInputClass} value={form.unit} onChange={set("unit")} maxLength={20} />
        </BillingField>
        <BillingField label="GST profile">
          <select
            className={billingInputClass}
            value={hasProfileOption ? gstProfileId : ""}
            onChange={set("gstProfileId")}
            disabled={list.length === 0}
            required
          >
            {list.length === 0 ? (
              <option value="">Loading GST profiles…</option>
            ) : (
              list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.gstRatePercent}% · HSN {p.hsnCode}
                </option>
              ))
            )}
          </select>
        </BillingField>
        <BillingField label="Photo" className="sm:col-span-2">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="block w-full text-sm text-(--brand-text-muted)"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
          />
        </BillingField>
        {item?.imageUrl ? (
          <label className="flex items-center gap-2 text-sm text-(--brand-text)">
            <input type="checkbox" checked={removeImage} onChange={(e) => setRemoveImage(e.target.checked)} />
            Remove current photo
          </label>
        ) : null}
      </div>
      <Button type="submit" disabled={save.pending || !hasProfileOption}>
        {save.pending ? "Saving…" : "Save item"}
      </Button>
    </form>
  );
}

function StockPanel({ item, onChanged }: { item: AdminExtraItem; onChanged: () => void }) {
  const detail = useGetExtraItem(item.id);
  const adjust = useAdjustExtraItemStock();
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const current = detail.data?.id === item.id ? detail.data : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await adjust.mutate({ id: item.id, delta: Number(delta), reason });
    if (res) {
      setDelta("");
      setReason("");
      onChanged();
      void detail.refetch();
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-(--brand-text)">
        On hand {current?.quantity ?? item.quantity} · Reserved {current?.reserved ?? item.reserved} · Available{" "}
        {current?.available ?? item.available}
      </p>
      {!item.archivedAt ? (
        <form className="space-y-3" onSubmit={submit}>
          <BillingError error={adjust.error} />
          <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
            <BillingField label="Change (+/-)">
              <input className={billingInputClass} type="number" step={1} value={delta} onChange={(e) => setDelta(e.target.value)} required />
            </BillingField>
            <BillingField label="Reason">
              <input className={billingInputClass} value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={300} />
            </BillingField>
          </div>
          <Button type="submit" disabled={adjust.pending}>
            {adjust.pending ? "Saving…" : "Adjust stock"}
          </Button>
        </form>
      ) : null}
      <h3 className="text-sm font-bold text-(--brand-text)">Movement history</h3>
      <BillingError error={detail.error} onRetry={() => void detail.refetch()} />
      {!current ? (
        <TableSkeleton compact columns={4} rows={3} />
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Qty</TableHead>
                <TableHead>On hand</TableHead>
                <TableHead>Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {current.movements.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="text-xs">{new Date(m.createdAt).toLocaleString("en-IN")}</TableCell>
                  <TableCell className="text-xs">{m.movementType}</TableCell>
                  <TableCell>
                    {m.quantityDelta !== 0 ? (m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta) : m.quantity}
                  </TableCell>
                  <TableCell>{m.quantityAfter}</TableCell>
                  <TableCell className="whitespace-normal text-xs">
                    {m.order ? (
                      <Link href={`/orders/${m.order.id}`} className="mr-1 text-(--brand-primary) hover:underline">
                        #{m.order.orderNumber ?? m.order.id.slice(0, 8)}
                      </Link>
                    ) : null}
                    {m.notes}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function DeleteDialog({
  item,
  onClose,
  onDone,
}: {
  item: AdminExtraItem;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const remove = useDeleteExtraItem();
  return (
    <AdminConfirmDialog
      open
      title="Delete extra item"
      description={`Delete ${item.name}? Items already used on a bill are archived so history stays intact.`}
      confirmLabel="Delete"
      tone="destructive"
      busy={remove.pending}
      error={remove.error?.message}
      onCancel={onClose}
      onConfirm={async () => {
        const res = await remove.mutate(item.id);
        if (res) onDone(res.archived ? `${item.name} was archived.` : `${item.name} was deleted.`);
      }}
    />
  );
}

export default function ExtraItemsPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [archived, setArchived] = useState(false);
  const q = useDebounced(search.trim());
  const items = useGetExtraItems({ q, page, archived });
  const [editing, setEditing] = useState<AdminExtraItem | "new" | null>(null);
  const [stockItem, setStockItem] = useState<AdminExtraItem | null>(null);
  const [deleting, setDeleting] = useState<AdminExtraItem | null>(null);
  const [notice, setNotice] = useState("");
  const refresh = () => void items.refetch();
  const rows = items.data?.items ?? [];

  return (
    <AdminPage title="Extra items" subtitle="Admin-only inventory for bills">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-(--brand-text)">Extra items</h1>
            <p className="mt-1 text-sm text-(--brand-text-muted)">
              Items sold only through admin bills. Customers never see this inventory.
            </p>
          </div>
          <Button type="button" onClick={() => setEditing("new")}>Add extra item</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            aria-label="Search extra items"
            className={`${billingInputClass} max-w-sm`}
            placeholder="Search name, SKU, description…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <label className="flex items-center gap-2 text-sm text-(--brand-text-muted)">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => {
                setArchived(e.target.checked);
                setPage(1);
              }}
            />
            Show archived
          </label>
        </div>
        {notice ? <p className="text-sm text-(--brand-text)" role="status">{notice}</p> : null}
        <BillingError error={items.error} onRetry={refresh} />
        {items.loading ? (
          <TableSkeleton compact columns={6} rows={6} />
        ) : (
          <div className={`${billingCardClass} overflow-x-auto`}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Purchase</TableHead>
                  <TableHead>Selling</TableHead>
                  <TableHead>GST</TableHead>
                  <TableHead>Stock</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((item) => (
                  <TableRow key={item.id} data-testid="extra-item-row">
                    <TableCell>
                      <div className="flex items-center gap-3">
                        {item.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.imageUrl} alt="" className="size-10 rounded-lg object-cover" />
                        ) : (
                          <span className="flex size-10 items-center justify-center rounded-lg bg-(--brand-input-bg)">
                            <Package className="size-4 text-(--brand-text-muted)" />
                          </span>
                        )}
                        <div>
                          <div className="font-semibold text-(--brand-text)">{item.name}</div>
                          {item.sku ? <div className="text-xs text-(--brand-text-muted)">{item.sku}</div> : null}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{money(item.purchasePrice)}</TableCell>
                    <TableCell>
                      {money(item.sellingPrice)} / {item.unit}
                    </TableCell>
                    <TableCell>
                      {item.gstProfile.gstRatePercent}% · {item.gstProfile.hsnCode}
                    </TableCell>
                    <TableCell>
                      <div className="text-(--brand-text)">
                        {item.available} available
                        {item.lowStock ? (
                          <Badge variant="outline" className="ml-2 border-amber-500 text-amber-500">Low stock</Badge>
                        ) : null}
                      </div>
                      <div className="text-xs text-(--brand-text-muted)">
                        {item.quantity} on hand · {item.reserved} reserved
                      </div>
                    </TableCell>
                    <TableCell className="space-x-2 text-right whitespace-nowrap">
                      <Button type="button" size="sm" variant="outline" onClick={() => setStockItem(item)}>Stock</Button>
                      {!item.archivedAt ? (
                        <>
                          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(item)}>Edit</Button>
                          <Button type="button" size="sm" variant="destructive" onClick={() => setDeleting(item)}>Delete</Button>
                        </>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center text-(--brand-text-muted)">
                      {q ? "No extra items match your search." : archived ? "No archived items." : "No extra items yet."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
            <BillingPager page={page} hasMore={Boolean(items.data?.hasMore)} onPage={setPage} />
          </div>
        )}
      </div>

      <AdminModal
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing === "new" ? "Add extra item" : "Edit extra item"}
        size="lg"
      >
        {editing ? (
          <ExtraItemForm
            key={editing === "new" ? "new" : editing.id}
            item={editing === "new" ? null : editing}
            onSaved={refresh}
            onDone={() => setEditing(null)}
          />
        ) : null}
      </AdminModal>
      <AdminModal
        open={stockItem !== null}
        onOpenChange={(o) => !o && setStockItem(null)}
        title={stockItem ? `Stock · ${stockItem.name}` : "Stock"}
        size="xl"
      >
        {stockItem ? <StockPanel key={stockItem.id} item={stockItem} onChanged={refresh} /> : null}
      </AdminModal>
      {deleting ? (
        <DeleteDialog
          item={deleting}
          onClose={() => setDeleting(null)}
          onDone={(message) => {
            setDeleting(null);
            setNotice(message);
            refresh();
          }}
        />
      ) : null}
    </AdminPage>
  );
}
