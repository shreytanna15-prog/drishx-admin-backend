"use client";

import { useState, type FormEvent } from "react";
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
  useDebounced,
} from "@/components/billing/billing-ui";
import type { AdminGstProfile } from "@/app/lib/admin-gst-profiles";
import {
  useGetGstProductOverrides,
  useGetGstProfiles,
} from "@/app/lib/modules/billing/query/use-gst-profiles";
import { useGstProfileMutations } from "@/app/lib/modules/billing/mutation/use-gst-profile-mutations";

function ProfileForm({
  profile,
  pending,
  error,
  onSubmit,
}: {
  profile: AdminGstProfile | null;
  pending: boolean;
  error: Error | null;
  onSubmit: (input: { id?: string; name: string; hsnCode: string; gstRatePercent: number; isDefault: boolean }) => void;
}) {
  const [name, setName] = useState(profile?.name ?? "");
  const [hsnCode, setHsnCode] = useState(profile?.hsnCode ?? "");
  const [rate, setRate] = useState(profile ? String(profile.gstRatePercent) : "");
  const [isDefault, setIsDefault] = useState(profile?.isDefault ?? false);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({ id: profile?.id, name, hsnCode, gstRatePercent: Number(rate), isDefault });
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      <BillingError error={error} />
      <BillingField label="Profile name">
        <input className={billingInputClass} value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
      </BillingField>
      <div className="grid grid-cols-2 gap-3">
        <BillingField label="HSN code">
          <input
            className={billingInputClass}
            value={hsnCode}
            inputMode="numeric"
            onChange={(e) => setHsnCode(e.target.value)}
            required
            pattern="\d{4}|\d{6}|\d{8}"
            title="4, 6, or 8 digits"
          />
        </BillingField>
        <BillingField label="GST rate %">
          <input
            className={billingInputClass}
            type="number"
            min={0}
            max={100}
            step="0.01"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            required
          />
        </BillingField>
      </div>
      <label className="flex items-center gap-2 text-sm text-(--brand-text)">
        <input
          type="checkbox"
          checked={isDefault}
          disabled={profile?.isDefault}
          onChange={(e) => setIsDefault(e.target.checked)}
        />
        Use as the default profile
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save profile"}
      </Button>
    </form>
  );
}

export default function TaxesPage() {
  const profiles = useGetGstProfiles();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(search.trim());
  const products = useGetGstProductOverrides(q, page);
  const mutations = useGstProfileMutations(() => {
    void profiles.refetch();
    void products.refetch();
  });
  const [editing, setEditing] = useState<AdminGstProfile | "new" | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [deleting, setDeleting] = useState<AdminGstProfile | null>(null);
  const [deleteTried, setDeleteTried] = useState(false);
  const list = profiles.data ?? [];
  const defaultProfile = list.find((p) => p.isDefault);

  function open(target: AdminGstProfile | "new") {
    setSubmitted(false);
    setEditing(target);
  }

  return (
    <AdminPage title="Taxes" subtitle="GST profiles and product overrides">
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-(--brand-text)">Taxes</h1>
            <p className="mt-1 text-sm text-(--brand-text-muted)">
              GST profiles set the HSN and rate for new bills. Saved bills keep the values they were issued with.
            </p>
          </div>
          <Button type="button" onClick={() => open("new")}>Add GST profile</Button>
        </div>

        <BillingError error={profiles.error} onRetry={() => void profiles.refetch()} />

        {profiles.loading ? (
          <TableSkeleton compact columns={5} rows={3} />
        ) : (
          <div className={`${billingCardClass} overflow-x-auto`}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Profile</TableHead>
                  <TableHead>HSN</TableHead>
                  <TableHead>GST</TableHead>
                  <TableHead>In use</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((p) => (
                  <TableRow key={p.id} data-testid="gst-profile-row">
                    <TableCell className="font-semibold text-(--brand-text)">
                      {p.name}
                      {p.isDefault ? <Badge variant="outline" className="ml-2">Default</Badge> : null}
                    </TableCell>
                    <TableCell>{p.hsnCode}</TableCell>
                    <TableCell>{p.gstRatePercent}%</TableCell>
                    <TableCell className="text-(--brand-text-muted)">
                      {p.lensProductCount} products · {p.extraItemCount} extra items
                    </TableCell>
                    <TableCell className="space-x-2 text-right whitespace-nowrap">
                      <Button type="button" size="sm" variant="outline" onClick={() => open(p)}>Edit</Button>
                      {!p.isDefault ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={mutations.setDefault.pending}
                            onClick={() => void mutations.setDefault.mutate(p.id)}
                          >
                            Make default
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              setDeleteTried(false);
                              setDeleting(p);
                            }}
                          >
                            Delete
                          </Button>
                        </>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-(--brand-text)">Lens product overrides</h2>
              <p className="text-sm text-(--brand-text-muted)">
                Products without an override use the default profile. Grouped products follow their parent product.
              </p>
            </div>
            <input
              aria-label="Search lens products"
              className={`${billingInputClass} max-w-xs`}
              placeholder="Search lens products…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <BillingError error={products.error} onRetry={() => void products.refetch()} />
          <BillingError error={mutations.assign.error ?? mutations.setDefault.error} />
          {products.loading ? (
            <TableSkeleton compact columns={3} rows={6} />
          ) : (
            <div className={`${billingCardClass} overflow-x-auto`}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Family</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead className="w-72">GST profile</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(products.data?.items ?? []).map((product) => (
                    <TableRow key={product.id}>
                      <TableCell>{product.family}</TableCell>
                      <TableCell className="whitespace-normal text-(--brand-text)">{product.label}</TableCell>
                      <TableCell>
                        <select
                          aria-label={`GST profile for ${product.label}`}
                          className={billingInputClass}
                          value={product.gstProfileId ?? ""}
                          disabled={mutations.assign.pending}
                          onChange={(e) =>
                            void mutations.assign.mutate({
                              lensProductId: product.id,
                              gstProfileId: e.target.value || null,
                            })
                          }
                        >
                          <option value="">
                            Default{defaultProfile ? ` (${defaultProfile.gstRatePercent}%)` : ""}
                          </option>
                          {list.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} · {p.gstRatePercent}%
                            </option>
                          ))}
                        </select>
                      </TableCell>
                    </TableRow>
                  ))}
                  {products.data && products.data.items.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="h-20 text-center text-(--brand-text-muted)">
                        No lens products found.
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
              <BillingPager page={page} hasMore={Boolean(products.data?.hasMore)} onPage={setPage} />
            </div>
          )}
        </section>
      </div>

      <AdminModal
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing === "new" ? "Add GST profile" : "Edit GST profile"}
      >
        {editing ? (
          <ProfileForm
            key={editing === "new" ? "new" : editing.id}
            profile={editing === "new" ? null : editing}
            pending={mutations.save.pending}
            error={submitted ? mutations.save.error : null}
            onSubmit={async (input) => {
              setSubmitted(true);
              const saved = await mutations.save.mutate(input);
              if (saved) setEditing(null);
            }}
          />
        ) : null}
      </AdminModal>

      <AdminConfirmDialog
        open={deleting !== null}
        title="Delete GST profile"
        description={deleting ? `Delete ${deleting.name}?` : ""}
        confirmLabel="Delete"
        tone="destructive"
        busy={mutations.remove.pending}
        error={deleteTried ? mutations.remove.error?.message : null}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          setDeleteTried(true);
          const res = await mutations.remove.mutate(deleting.id);
          if (res) setDeleting(null);
        }}
      />
    </AdminPage>
  );
}
