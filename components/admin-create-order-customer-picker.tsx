"use client";

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { AdminApiError } from "@/app/lib/admin-api";
import {
  createWalkInCustomer,
  fetchWalkInHistory,
  lookupWalkInMobile,
  sendWalkInMobileOtp,
  verifyWalkInMobileOtp,
  type AdminCustomer,
} from "@/app/lib/admin-customers";
import {
  filterEligibleCreateOrderCustomers,
  formatCustomerPickerLabel,
  isEligibleCreateOrderCustomer,
  type CreateOrderCustomerCandidate,
} from "@/app/lib/admin-create-order-eligibility";
import { usePaginatedListState } from "@/app/lib/hooks/use-paginated-list-state";
import { useGetCustomers } from "@/app/lib/modules/customers/query/use-get-customers";
import {
  QueryEmptyState,
  QueryErrorState,
  QueryLoadMoreButton,
} from "@/components/query-list-states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Props = {
  selectedCustomer: CreateOrderCustomerCandidate | null;
  onSelectCustomer: (customer: CreateOrderCustomerCandidate | null) => void;
};

export function AdminCreateOrderCustomerPicker({
  selectedCustomer,
  onSelectCustomer,
}: Props) {
  const [customerQuery, setCustomerQuery] = useState("");
  const [debouncedCustomerQ, setDebouncedCustomerQ] = useState("");
  const [customerMode, setCustomerMode] = useState<"search" | "walkin">("search");
  const [walkInMobile, setWalkInMobile] = useState("");
  const [walkInCode, setWalkInCode] = useState("");
  const [walkInName, setWalkInName] = useState("");
  const [walkInShop, setWalkInShop] = useState("");
  const [walkInSessionId, setWalkInSessionId] = useState<string | null>(null);
  const [walkInChallengeId, setWalkInChallengeId] = useState<string | null>(null);
  const [walkInPhase, setWalkInPhase] = useState<"idle" | "need_otp" | "need_create">("idle");
  const [walkInBusy, setWalkInBusy] = useState(false);
  const [walkInError, setWalkInError] = useState<string | null>(null);
  const [walkInHistory, setWalkInHistory] = useState<AdminCustomer[]>([]);
  const [walkInHistoryLoading, setWalkInHistoryLoading] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(
      () => setDebouncedCustomerQ(customerQuery.trim()),
      300
    );
    return () => window.clearTimeout(t);
  }, [customerQuery]);

  const {
    page: customerPage,
    setPage: setCustomerPage,
    items: customers,
    onPageSuccess: onCustomersPageSuccess,
    acknowledgeCurrentKey: acknowledgeCustomersKey,
  } = usePaginatedListState<CreateOrderCustomerCandidate>(debouncedCustomerQ);

  const {
    data: customersPage,
    loading: customersLoading,
    refreshing: customersRefreshing,
    error: customersQueryError,
    refetch: refetchCustomers,
  } = useGetCustomers(
    {
      status: "orderable",
      page: customerPage,
      limit: 30,
      q: debouncedCustomerQ || undefined,
    },
    {
      onSuccess: (page) => {
        onCustomersPageSuccess({
          page: page.page,
          items: filterEligibleCreateOrderCustomers(
            page.items as CreateOrderCustomerCandidate[]
          ),
        });
      },
      onError: () => acknowledgeCustomersKey(),
    }
  );

  const customersError = customersQueryError?.message ?? null;
  const customersHasMore = Boolean(customersPage?.hasMore);

  useEffect(() => {
    if (customerMode !== "walkin") return;
    let cancelled = false;
    setWalkInHistoryLoading(true);
    void fetchWalkInHistory({ page: 1, limit: 20 })
      .then((page) => {
        if (!cancelled) setWalkInHistory(page.items);
      })
      .catch(() => {
        if (!cancelled) setWalkInHistory([]);
      })
      .finally(() => {
        if (!cancelled) setWalkInHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [customerMode]);

  function selectWalkInCustomer(customer: AdminCustomer) {
    if (!isEligibleCreateOrderCustomer(customer)) {
      setWalkInError("This customer is not eligible for create-order.");
      return;
    }
    onSelectCustomer(customer);
    setCustomerMode("search");
    setWalkInPhase("idle");
    setCustomerPage(1);
    void refetchCustomers();
  }

  async function handleWalkInLookup() {
    setWalkInError(null);
    setWalkInBusy(true);
    setWalkInPhase("idle");
    setWalkInChallengeId(null);
    setWalkInSessionId(null);
    setWalkInCode("");
    try {
      const result = await lookupWalkInMobile(walkInMobile.trim());
      setWalkInMobile(result.mobileNumber || walkInMobile.trim());
      if (result.kind === "path_a") {
        setWalkInError(
          result.message ??
            "This mobile is a self-signup customer. Use Search instead."
        );
        return;
      }
      if (result.kind === "staff_created" && !result.orderable) {
        setWalkInError(
          result.message ?? "This customer cannot be used for walk-in."
        );
        return;
      }
      if (
        result.kind === "staff_created" &&
        result.skipOtp &&
        result.customer
      ) {
        selectWalkInCustomer(result.customer);
        return;
      }
      setWalkInPhase("need_otp");
    } catch (err) {
      setWalkInError(
        err instanceof AdminApiError ? err.message : "Failed to look up mobile."
      );
    } finally {
      setWalkInBusy(false);
    }
  }

  async function handleWalkInSendOtp() {
    setWalkInError(null);
    setWalkInBusy(true);
    try {
      const res = await sendWalkInMobileOtp(walkInMobile.trim());
      setWalkInSessionId(res.providerSessionId);
      setWalkInMobile(res.mobileNumber);
    } catch (err) {
      setWalkInError(
        err instanceof AdminApiError ? err.message : "Failed to send OTP."
      );
    } finally {
      setWalkInBusy(false);
    }
  }

  async function handleWalkInVerifyOtp() {
    setWalkInError(null);
    setWalkInBusy(true);
    try {
      const res = await verifyWalkInMobileOtp({
        mobileNumber: walkInMobile.trim(),
        code: walkInCode.trim(),
        sessionId: walkInSessionId,
      });
      setWalkInChallengeId(res.challengeId);
      setWalkInMobile(res.mobileNumber);
      if (res.walkInKind === "path_a" || res.code === "WALK_IN_PATH_A") {
        setWalkInError(
          res.message ??
            "This mobile is a self-signup customer. Use Search instead."
        );
        setWalkInPhase("idle");
        return;
      }
      if (res.code === "WALK_IN_NOT_ORDERABLE") {
        setWalkInError(
          res.message ?? "This customer cannot be used for walk-in."
        );
        setWalkInPhase("idle");
        return;
      }
      if (res.user && isEligibleCreateOrderCustomer(res.user)) {
        selectWalkInCustomer(res.user);
        return;
      }
      setWalkInPhase("need_create");
    } catch (err) {
      setWalkInError(
        err instanceof AdminApiError ? err.message : "Failed to verify OTP."
      );
    } finally {
      setWalkInBusy(false);
    }
  }

  async function handleWalkInCreate() {
    if (!walkInChallengeId) {
      setWalkInError("Verify mobile OTP first.");
      return;
    }
    setWalkInError(null);
    setWalkInBusy(true);
    try {
      const customer = await createWalkInCustomer({
        mobileNumber: walkInMobile.trim(),
        challengeId: walkInChallengeId,
        name: walkInName.trim() || undefined,
        shopName: walkInShop.trim() || undefined,
      });
      selectWalkInCustomer(customer);
    } catch (err) {
      setWalkInError(
        err instanceof AdminApiError
          ? err.message
          : "Failed to create walk-in customer."
      );
    } finally {
      setWalkInBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-extrabold text-(--brand-text)">Customer</h2>
        <p className="mt-1 text-sm text-(--brand-text-muted)">
          Approved customers or staff walk-ins. Orders belong to this account.
        </p>
        {selectedCustomer ? (
          <div className="mt-3 rounded-xl border border-(--brand-primary)/30 bg-(--brand-primary)/10 px-3 py-2 text-sm">
            <span className="font-semibold text-(--brand-text)">
              {formatCustomerPickerLabel(selectedCustomer)}
            </span>
            <span className="text-(--brand-text-muted)">
              {" "}
              · {selectedCustomer.email}
              {selectedCustomer.mobileNumber
                ? ` · ${selectedCustomer.mobileNumber}`
                : ""}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-2 h-7 text-xs"
              onClick={() => onSelectCustomer(null)}
            >
              Change
            </Button>
          </div>
        ) : null}
      </div>

      {!selectedCustomer ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={customerMode === "search" ? "default" : "outline"}
              onClick={() => setCustomerMode("search")}
              className="h-9 rounded-xl font-bold"
            >
              Search
            </Button>
            <Button
              type="button"
              size="sm"
              variant={customerMode === "walkin" ? "default" : "outline"}
              onClick={() => setCustomerMode("walkin")}
              className="h-9 rounded-xl font-bold"
            >
              Walk-in
            </Button>
          </div>

          {customerMode === "walkin" ? (
            <div className="space-y-3 rounded-xl border border-(--brand-card-border) p-4">
              <p className="text-sm text-(--brand-text-muted)">
                Staff-created only. Verified mobiles skip OTP; new mobiles need OTP
                then create.
              </p>
              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <Input
                  value={walkInMobile}
                  onChange={(e) => {
                    setWalkInMobile(e.target.value);
                    if (walkInPhase !== "idle") setWalkInPhase("idle");
                  }}
                  placeholder="10-digit mobile"
                  className="h-11 rounded-xl"
                  inputMode="tel"
                  disabled={walkInBusy || walkInPhase === "need_create"}
                />
                <Button
                  type="button"
                  disabled={
                    walkInBusy ||
                    !walkInMobile.trim() ||
                    walkInPhase === "need_create"
                  }
                  onClick={() => void handleWalkInLookup()}
                  className="h-11 rounded-xl font-bold"
                >
                  {walkInBusy && walkInPhase === "idle" ? "…" : "Continue"}
                </Button>
              </div>
              {walkInPhase === "need_otp" || walkInPhase === "need_create" ? (
                <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto]">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={walkInBusy || walkInPhase === "need_create"}
                    onClick={() => void handleWalkInSendOtp()}
                    className="h-11 rounded-xl font-bold"
                  >
                    Send OTP
                  </Button>
                  <Input
                    value={walkInCode}
                    onChange={(e) => setWalkInCode(e.target.value)}
                    placeholder="OTP code"
                    className="h-11 rounded-xl"
                    inputMode="numeric"
                    disabled={walkInBusy || walkInPhase === "need_create"}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      walkInBusy ||
                      !walkInCode.trim() ||
                      walkInPhase === "need_create"
                    }
                    onClick={() => void handleWalkInVerifyOtp()}
                    className="h-11 rounded-xl font-bold"
                  >
                    Verify
                  </Button>
                </div>
              ) : null}
              {walkInPhase === "need_create" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    value={walkInName}
                    onChange={(e) => setWalkInName(e.target.value)}
                    placeholder="Contact name (optional)"
                    className="h-11 rounded-xl"
                  />
                  <Input
                    value={walkInShop}
                    onChange={(e) => setWalkInShop(e.target.value)}
                    placeholder="Shop name (optional)"
                    className="h-11 rounded-xl"
                  />
                  <Button
                    type="button"
                    disabled={walkInBusy}
                    onClick={() => void handleWalkInCreate()}
                    className="h-11 rounded-xl bg-(--brand-primary) font-bold text-black sm:col-span-2"
                  >
                    {walkInBusy ? "Creating…" : "Create walk-in & select"}
                  </Button>
                </div>
              ) : null}
              {walkInError ? (
                <p className="text-sm text-(--brand-danger)" role="alert">
                  {walkInError}
                </p>
              ) : null}
              <div className="border-t border-(--brand-card-border) pt-3">
                <p className="mb-2 text-xs font-semibold text-(--brand-text-muted)">
                  Recent staff-created
                </p>
                {walkInHistoryLoading ? (
                  <p className="text-xs text-(--brand-text-muted)">Loading…</p>
                ) : walkInHistory.length === 0 ? (
                  <p className="text-xs text-(--brand-text-muted)">
                    No prior walk-in customers yet.
                  </p>
                ) : (
                  <ul className="max-h-40 space-y-1 overflow-y-auto">
                    {walkInHistory.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="w-full rounded-lg px-2 py-1.5 text-left text-xs font-medium text-(--brand-text) hover:bg-(--brand-primary)/10"
                          disabled={walkInBusy}
                          onClick={() => selectWalkInCustomer(c)}
                        >
                          {formatCustomerPickerLabel(c)}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-(--brand-text-muted)" />
                <Input
                  value={customerQuery}
                  onChange={(e) => setCustomerQuery(e.target.value)}
                  placeholder="Search name, business, email, mobile…"
                  className="h-11 rounded-xl pl-10"
                />
              </div>
              {customersLoading &&
              customerPage === 1 &&
              customers.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-(--brand-text-muted)">
                  <Loader2 className="size-4 animate-spin" /> Loading customers…
                </p>
              ) : customersError ? (
                <QueryErrorState
                  message={customersError}
                  onRetry={() => {
                    setCustomerPage(1);
                    void refetchCustomers();
                  }}
                />
              ) : customers.length === 0 ? (
                <QueryEmptyState message="No matching eligible customers." />
              ) : (
                <div className="space-y-2">
                  <ul className="max-h-56 space-y-2 overflow-y-auto">
                    {customers.map((c) => {
                      const pendingWalkIn =
                        c.approvalStatus === "PENDING_REVIEW" &&
                        Boolean(c.createdByStaffId);
                      return (
                        <li key={c.id}>
                          <button
                            type="button"
                            onClick={() => onSelectCustomer(c)}
                            className="w-full rounded-xl border border-(--brand-card-border) px-4 py-3 text-left transition hover:bg-(--brand-primary)/5"
                          >
                            <div className="flex flex-wrap items-center gap-2 font-semibold text-(--brand-text)">
                              {formatCustomerPickerLabel(c)}
                              {pendingWalkIn ? (
                                <span className="rounded-md border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-100">
                                  Pending walk-in
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 text-xs text-(--brand-text-muted)">
                              {[c.name, c.email, c.mobileNumber]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <QueryLoadMoreButton
                    hasMore={customersHasMore}
                    loading={customersLoading || customersRefreshing}
                    onLoadMore={() => setCustomerPage((p) => p + 1)}
                  />
                </div>
              )}
            </>
          )}
        </>
      ) : null}
    </div>
  );
}