"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
  type Dispatch,
  type SetStateAction,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  Plus,
  ShoppingCart,
  X,
} from "lucide-react";
import { AdminApiError } from "@/app/lib/admin-api";
import { listActiveDeliveryServiceOptions } from "@/app/lib/admin-delivery";
import {
  createAdminCatalogStockOrder,
  createAdminRxOrder,
  searchAdminCatalogPowers,
  formatMoney,
  type AdminCatalogPowerHit,
} from "@/app/lib/admin-orders";
import {
  resolveCatalogLensSearchUi,
  type CreateOrderCustomerCandidate,
} from "@/app/lib/admin-create-order-eligibility";
import {
  addAdminCreateUiTab,
  closeAdminCreateUiTab,
  createDefaultAdminCreateSession,
  getAdminCreateBrowserTabId,
  mergeCartLine,
  readAdminCreateSession,
  tabCartLineCount,
  updateUiFreezeAfterPlaceFail,
  writeAdminCreateSession,
  type AdminCreateSession,
  type AdminCreateUiTab,
  ADMIN_CREATE_MAX_UI_TABS,
} from "@/app/lib/admin-create-order-session";
import { orderTotalFromPairPrice } from "@/app/lib/lens-pricing";
import { useGetAdminNegotiationConfig } from "@/app/lib/modules/orders/query/use-get-admin-negotiation-config";
import { useGetAdminCartQuote } from "@/app/lib/modules/orders/query/use-get-admin-cart-quote";
import { AdminCreateOrderCustomerPicker } from "@/components/admin-create-order-customer-picker";
import { AdminCreateOrderFreezeBubble } from "@/components/admin-create-order-freeze-bubble";
import { AdminCreateOrderShopBrowse } from "@/components/admin-create-order-shop-browse";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminSelect } from "@/components/admin-select";
import { cn } from "@/lib/utils";

type CatalogPowerHit = AdminCatalogPowerHit;

type DeliveryServiceOption = {
  id: string;
  courierCompany: string;
  serviceName: string;
  serviceType: string;
  customerRate: number | string;
  etaText?: string | null;
  isActive?: boolean;
};

type PanelMode = "catalog" | "rx";

type RxDraft = {
  lensType: "single-vision" | "kryptok" | "progressive";
  orderFor: "both" | "right" | "left";
  quantity: number;
  feature: string;
  lensIndex: string;
  coating: string;
  productName: string;
  remarks: string;
  deliveryServiceId: string;
  right: { sph: string; cyl: string; axis: string; add: string };
  left: { sph: string; cyl: string; axis: string; add: string };
};

const emptyRxEye = { sph: "0", cyl: "0", axis: "0", add: "" };

const initialRxDraft: RxDraft = {
  lensType: "single-vision",
  orderFor: "both",
  quantity: 1,
  feature: "Clear",
  lensIndex: "1.56",
  coating: "HMC",
  productName: "",
  remarks: "",
  deliveryServiceId: "",
  right: { ...emptyRxEye },
  left: { ...emptyRxEye },
};

function powerLabel(power: CatalogPowerHit): string {
  const parts = [
    power.skuCode,
    power.name,
    `SPH ${power.sph.toFixed(2)}`,
    `CYL ${power.cyl.toFixed(2)}`,
    power.axis != null ? `Axis ${power.axis}` : null,
    power.addition != null ? `ADD ${power.addition}` : null,
    power.eye,
  ].filter(Boolean);
  return parts.join(" · ");
}

function parseEyeNumber(raw: string): number | null {
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function tabLabel(tab: AdminCreateUiTab): string {
  if (tab.customer) {
    const name =
      tab.customer.businessName?.trim() ||
      tab.customer.shopName?.trim() ||
      tab.customer.name?.trim() ||
      tab.customer.email;
    const count = tabCartLineCount(tab);
    return count > 0 ? `${name} (${count})` : name;
  }
  return tab.label;
}

function patchTab(
  session: AdminCreateSession,
  tabId: string,
  patch: Partial<AdminCreateUiTab> | ((tab: AdminCreateUiTab) => AdminCreateUiTab)
): AdminCreateSession {
  return {
    ...session,
    tabs: session.tabs.map((t) => {
      if (t.id !== tabId) return t;
      return typeof patch === "function" ? patch(t) : { ...t, ...patch };
    }),
  };
}

export function AdminCreateOrderPanel() {
  const router = useRouter();
  const [panelMode, setPanelMode] = useState<PanelMode>("catalog");
  const [browserTabId] = useState(() => getAdminCreateBrowserTabId());
  const [session, setSession] = useState<AdminCreateSession>(
    createDefaultAdminCreateSession
  );
  const [sessionReady, setSessionReady] = useState(false);

  const activeTab =
    session.tabs.find((t) => t.id === session.activeTabId) ?? session.tabs[0]!;
  const { data: negotiationConfig } = useGetAdminNegotiationConfig();
  const negotiationEnabled = Boolean(negotiationConfig?.negotiationEnabled);
  const quoteLines = activeTab.lines.map((line) => ({
    powerId: line.powerId,
    quantity: line.quantity,
    pairUnitPrice: line.pairUnitPriceInput === undefined ? undefined : Number(line.pairUnitPriceInput),
    negotiatedDiscountAmount: line.negotiatedDiscountInput === undefined ? undefined : Number(line.negotiatedDiscountInput),
    negotiatedDiscountPercent: line.negotiatedDiscountPercentInput === undefined ? undefined : Number(line.negotiatedDiscountPercentInput),
  }));
  const quoteInputsValid = quoteLines.every((line) =>
    (line.pairUnitPrice === undefined || (Number.isFinite(line.pairUnitPrice) && line.pairUnitPrice > 0)) &&
    (line.negotiatedDiscountAmount === undefined ||
      (Number.isFinite(line.negotiatedDiscountAmount) && line.negotiatedDiscountAmount >= 0)) &&
    (line.negotiatedDiscountPercent === undefined ||
      (Number.isFinite(line.negotiatedDiscountPercent) && line.negotiatedDiscountPercent >= 0 && line.negotiatedDiscountPercent <= 100))
  );
  const {
    data: cartQuote, loading: quoteLoading, refreshing: quoteRefreshing,
    error: quoteError,
  } = useGetAdminCartQuote({
    customerId: activeTab.customer?.id ?? "",
    lines: quoteLines,
  }, negotiationEnabled && quoteInputsValid);
  const quoteReady = cartQuote?.requestKey ===
    `${activeTab.customer?.id ?? ""}:${JSON.stringify(quoteLines)}`;
  const hasNegotiatedLine = activeTab.lines.some((line) =>
    line.pairUnitPriceInput !== undefined ||
    line.negotiatedDiscountInput !== undefined ||
    line.negotiatedDiscountPercentInput !== undefined
  );
  const belowCostInQuote = Boolean(cartQuote?.items.some((item) => item.belowCost));

  const [lensSearch, setLensSearch] = useState("");
  const [lensHits, setLensHits] = useState<CatalogPowerHit[]>([]);
  const [lensLoading, setLensLoading] = useState(false);
  const [pickPower, setPickPower] = useState<CatalogPowerHit | null>(null);
  const [pickQty, setPickQty] = useState(1);
  const [showQuickPower, setShowQuickPower] = useState(false);
  const [quickPower, setQuickPower] = useState<CatalogPowerHit | null>(null);
  const [quickQty, setQuickQty] = useState(1);
  const [quickStockMode, setQuickStockMode] = useState<"LIVE" | "NON_LIVE">(
    "LIVE"
  );

  const [deliveryServices, setDeliveryServices] = useState<
    DeliveryServiceOption[]
  >([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [leafFrozenBanner, setLeafFrozenBanner] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const placeLockRef = useRef(false);
  const [, startTransition] = useTransition();

  const [rxStep, setRxStep] = useState<1 | 2 | 3 | 4>(1);
  const [rxCustomer, setRxCustomer] =
    useState<CreateOrderCustomerCandidate | null>(null);
  const [rx, setRx] = useState<RxDraft>(initialRxDraft);
  const [rxSubmitting, setRxSubmitting] = useState(false);
  const rxLockRef = useRef(false);

  useEffect(() => {
    setSession(readAdminCreateSession(browserTabId));
    setSessionReady(true);
  }, [browserTabId]);

  useEffect(() => {
    if (!sessionReady) return;
    writeAdminCreateSession(browserTabId, session);
  }, [session, browserTabId, sessionReady]);

  useEffect(() => {
    let cancelled = false;
    void listActiveDeliveryServiceOptions()
      .then((list) => {
        if (!cancelled) setDeliveryServices(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const lensSearchUi = resolveCatalogLensSearchUi({
    search: lensSearch,
    hits: lensHits,
    loading: lensLoading,
  });

  useEffect(() => {
    if (panelMode !== "catalog") return;
    if (!lensSearchUi.queryReady) {
      setLensHits([]);
      return;
    }
    const q = lensSearch.trim();
    let cancelled = false;
    const handle = window.setTimeout(() => {
      startTransition(() => {
        void (async () => {
          setLensLoading(true);
          try {
            const res = await searchAdminCatalogPowers({ q, page: 1, limit: 24 });
            if (cancelled) return;
            setLensHits(res.items ?? []);
          } catch {
            if (!cancelled) setLensHits([]);
          } finally {
            if (!cancelled) setLensLoading(false);
          }
        })();
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [panelMode, lensSearch, lensSearchUi.queryReady]);

  const setActiveTab = useCallback((tabId: string) => {
    setSession((s) => ({ ...s, activeTabId: tabId }));
    setPickPower(null);
    setLensSearch("");
    setSubmitError(null);
    setLeafFrozenBanner(null);
  }, []);

  function requestCustomerChange(customer: CreateOrderCustomerCandidate | null) {
    const hasCart = activeTab.lines.length > 0;
    if (
      hasCart &&
      customer?.id !== activeTab.customer?.id &&
      activeTab.customer != null
    ) {
      const ok = window.confirm(
        "This tab has cart lines. Change customer and discard the cart?"
      );
      if (!ok) return;
      setSession((s) =>
        patchTab(s, activeTab.id, {
          customer,
          lines: [],
          uiFreezeQty: {},
          label: customer
            ? tabLabel({ ...activeTab, customer, lines: [] })
            : activeTab.label,
        })
      );
      return;
    }
    setSession((s) =>
      patchTab(s, activeTab.id, {
        customer,
        label: customer
          ? tabLabel({ ...activeTab, customer })
          : activeTab.label,
      })
    );
  }

  function handleAddToCart() {
    if (!pickPower) {
      setSubmitError("Select a power to add.");
      return;
    }
    if (!Number.isInteger(pickQty) || pickQty <= 0) {
      setSubmitError("Quantity must be a positive whole number.");
      return;
    }
    if (
      activeTab.stockMode === "LIVE" &&
      pickQty > pickPower.available
    ) {
      const available = pickPower.available;
      setSubmitError(
        available === 0
          ? "No stock available for this power in LIVE mode. Lower the quantity, or switch Stock mode to NON_LIVE to order with procurement."
          : `Only ${available} available in LIVE mode (you asked for ${pickQty}). Lower the quantity, or switch Stock mode to NON_LIVE to order the shortage via procurement.`
      );
      return;
    }
    setSubmitError(null);
    setLeafFrozenBanner(null);
    setSession((s) =>
      patchTab(s, activeTab.id, (tab) => mergeCartLine(tab, pickPower, pickQty))
    );
    setPickPower(null);
    setPickQty(1);
  }

  function removeCartLine(powerId: string) {
    setSession((s) =>
      patchTab(s, activeTab.id, (tab) => {
        const lines = tab.lines.filter((l) => l.powerId !== powerId);
        const { [powerId]: _drop, ...uiFreezeQty } = tab.uiFreezeQty;
        return { ...tab, lines, uiFreezeQty };
      })
    );
  }

  function editCartLinePrice(
    powerId: string,
    patch: { pairUnitPriceInput?: string; negotiatedDiscountInput?: string; negotiatedDiscountPercentInput?: string }
  ) {
    setSession((current) => patchTab(current, activeTab.id, (tab) => ({
      ...tab,
      lines: tab.lines.map((line) => {
        if (line.powerId !== powerId) return line;
        const next = { ...line, ...patch };
        // Amount and percent are alternatives: editing one clears the other.
        if (patch.negotiatedDiscountInput !== undefined) next.negotiatedDiscountPercentInput = undefined;
        if (patch.negotiatedDiscountPercentInput !== undefined) next.negotiatedDiscountInput = undefined;
        return next;
      }),
    })));
  }

  function dismissFreezePower(powerId: string) {
    setSession((s) =>
      patchTab(s, activeTab.id, (tab) => {
        const { [powerId]: _drop, ...uiFreezeQty } = tab.uiFreezeQty;
        return { ...tab, uiFreezeQty };
      })
    );
  }

  async function placeCatalogBatch() {
    if (placeLockRef.current || placing) return;
    if (!activeTab.customer) {
      setSubmitError("Select a customer for this tab.");
      return;
    }
    if (activeTab.lines.length === 0) {
      setSubmitError("Add at least one catalog line to the cart.");
      return;
    }
    if (negotiationEnabled && (!quoteInputsValid || !quoteReady || quoteLoading || quoteRefreshing || quoteError)) {
      setSubmitError("Review the pair price and discount on each line, then wait for the updated total.");
      return;
    }
    if (negotiationEnabled && hasNegotiatedLine && !(activeTab.negotiationReason ?? "").trim()) {
      setSubmitError("Enter a reason for the negotiated price.");
      return;
    }
    if (negotiationEnabled && belowCostInQuote && !activeTab.belowCostConfirmed) {
      setSubmitError("Confirm that you understand the below-cost line before placing.");
      return;
    }
    placeLockRef.current = true;
    setPlacing(true);
    setSubmitError(null);
    setLeafFrozenBanner(null);

    const checkoutBatchId = `admin_batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const failures: string[] = [];
    const failedPowerIds = new Set<string>();
    let firstOrderId: string | null = null;
    let successCount = 0;

    for (const line of activeTab.lines) {
      try {
        const res = await createAdminCatalogStockOrder({
          userId: activeTab.customer.id,
          lensProductPowerId: line.powerId,
          quantity: line.quantity,
          stockMode: activeTab.stockMode,
          notes: activeTab.notes.trim() || undefined,
          deliveryServiceId: activeTab.deliveryServiceId || undefined,
          checkoutBatchId,
          ...(negotiationEnabled ? {
            ...(line.pairUnitPriceInput !== undefined ? { unitPrice: Number(line.pairUnitPriceInput) } : {}),
            ...(line.negotiatedDiscountInput !== undefined ? { negotiatedDiscountAmount: Number(line.negotiatedDiscountInput) } : {}),
            ...(line.negotiatedDiscountPercentInput !== undefined ? { negotiatedDiscountPercent: Number(line.negotiatedDiscountPercentInput) } : {}),
            ...(hasNegotiatedLine ? {
              negotiationReason: (activeTab.negotiationReason ?? "").trim(),
              ...(belowCostInQuote ? { negotiationBelowCostConfirmed: activeTab.belowCostConfirmed === true } : {}),
            } : {}),
            ...(() => {
              const quotedList = cartQuote?.items.find((item) => item.powerId === line.powerId)?.listPairPrice;
              return quotedList !== undefined ? { expectedListPairPrice: quotedList } : {};
            })(),
          } : {}),
        });
        successCount += 1;
        if (!firstOrderId) firstOrderId = res.order.id;
      } catch (err) {
        failedPowerIds.add(line.powerId);
        const message =
          err instanceof AdminApiError ? err.message : "Place failed.";
        failures.push(`${powerLabel(line.power)}: ${message}`);
        if (err instanceof AdminApiError && err.code === "LEAF_FROZEN") {
          setLeafFrozenBanner(
            message ||
              "This power is under stock-check freeze. Resolve the freeze session or remove the line."
          );
          setSession((s) =>
            patchTab(s, activeTab.id, (tab) =>
              updateUiFreezeAfterPlaceFail(tab, line.powerId, line.power.available)
            )
          );
          try {
            const refresh = await searchAdminCatalogPowers({
              q: line.power.skuCode || line.power.name,
              page: 1,
              limit: 5,
            });
            const hit = refresh.items?.find((h) => h.id === line.powerId);
            if (hit) {
              setSession((s) =>
                patchTab(s, activeTab.id, (tab) => ({
                  ...tab,
                  lines: tab.lines.map((l) =>
                    l.powerId === line.powerId ? { ...l, power: hit } : l
                  ),
                }))
              );
            }
          } catch {
            /* refresh optional */
          }
        }
      }
    }

    placeLockRef.current = false;
    setPlacing(false);

    if (successCount > 0) {
      setSession((s) =>
        patchTab(s, activeTab.id, (tab) => ({
          ...tab,
          lines: tab.lines.filter((line) => failedPowerIds.has(line.powerId)),
          uiFreezeQty: Object.fromEntries(
            Object.entries(tab.uiFreezeQty).filter(([powerId]) => failedPowerIds.has(powerId))
          ),
          notes: failedPowerIds.size > 0 ? tab.notes : "",
        }))
      );
      if (firstOrderId && failures.length === 0) {
        router.push(`/orders/${firstOrderId}`);
        return;
      }
    }

    if (failures.length > 0) {
      setSubmitError(`${successCount} placed; ${failures.length} failed. Review the remaining lines and retry. ${failures.join(" ")}`);
    }
  }

  async function placeQuickPower() {
    if (!activeTab.customer || !quickPower) {
      setSubmitError("Customer and power required.");
      return;
    }
    if (!Number.isInteger(quickQty) || quickQty <= 0) {
      setSubmitError("Invalid quantity.");
      return;
    }
    setPlacing(true);
    setSubmitError(null);
    setLeafFrozenBanner(null);
    try {
      const res = await createAdminCatalogStockOrder({
        userId: activeTab.customer.id,
        lensProductPowerId: quickPower.id,
        quantity: quickQty,
        stockMode: quickStockMode,
        notes: activeTab.notes.trim() || undefined,
        deliveryServiceId: activeTab.deliveryServiceId || undefined,
      });
      router.push(`/orders/${res.order.id}`);
    } catch (err) {
      if (err instanceof AdminApiError && err.code === "LEAF_FROZEN") {
        setLeafFrozenBanner(err.message);
      }
      setSubmitError(
        err instanceof AdminApiError ? err.message : "Could not place order."
      );
    } finally {
      setPlacing(false);
    }
  }

  const cartTotal = activeTab.lines.reduce(
    (sum, l) =>
      sum + orderTotalFromPairPrice(Number(l.power.price), l.quantity),
    0
  );

  if (panelMode === "rx") {
    return (
      <AdminCreateOrderRxWizard
        step={rxStep}
        setStep={setRxStep}
        customer={rxCustomer}
        setCustomer={setRxCustomer}
        rx={rx}
        setRx={setRx}
        deliveryServices={deliveryServices}
        submitting={rxSubmitting}
        submitError={submitError}
        setSubmitError={setSubmitError}
        onBackToCatalog={() => {
          setPanelMode("catalog");
          setSubmitError(null);
        }}
        onConfirm={async () => {
          if (rxLockRef.current || rxSubmitting || !rxCustomer) return;
          rxLockRef.current = true;
          setRxSubmitting(true);
          setSubmitError(null);
          try {
            const prescription: Record<string, unknown> = {};
            if (rx.orderFor === "both" || rx.orderFor === "right") {
              prescription.right = {
                sph: Number(rx.right.sph),
                cyl: Number(rx.right.cyl),
                axis: Number(rx.right.axis),
                add: rx.right.add.trim() ? Number(rx.right.add) : null,
              };
            }
            if (rx.orderFor === "both" || rx.orderFor === "left") {
              prescription.left = {
                sph: Number(rx.left.sph),
                cyl: Number(rx.left.cyl),
                axis: Number(rx.left.axis),
                add: rx.left.add.trim() ? Number(rx.left.add) : null,
              };
            }
            const res = await createAdminRxOrder({
              userId: rxCustomer.id,
              lensType: rx.lensType,
              orderFor: rx.orderFor,
              quantity: rx.quantity,
              feature: rx.feature,
              lensIndex: rx.lensIndex,
              coating: rx.coating,
              productName: rx.productName.trim() || undefined,
              remarks: rx.remarks.trim() || undefined,
              deliveryServiceId: rx.deliveryServiceId || undefined,
              prescription,
            });
            router.push(`/orders/${res.order.id}`);
          } catch (err) {
            rxLockRef.current = false;
            setRxSubmitting(false);
            setSubmitError(
              err instanceof AdminApiError
                ? err.message
                : "Could not place RX order."
            );
          }
        }}
      />
    );
  }

  return (
    <div className="relative mx-auto flex max-w-4xl flex-col gap-4 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 overflow-x-auto rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-2">
          {session.tabs.map((tab) => {
            const isActive = tab.id === session.activeTabId;
            return (
              <div
                key={tab.id}
                className={cn(
                  "flex max-w-56 items-center gap-1 rounded-xl pr-1",
                  isActive
                    ? "bg-(--brand-primary)/15"
                    : "hover:bg-(--brand-primary)/5"
                )}
              >
                <button
                  type="button"
                  className={cn(
                    "min-w-0 truncate rounded-xl px-3 py-1.5 text-xs font-bold",
                    isActive
                      ? "text-(--brand-primary)"
                      : "text-(--brand-text-muted)"
                  )}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tabLabel(tab)}
                </button>
                {session.tabs.length > 1 ? (
                  <button
                    type="button"
                    className="rounded-md p-1 text-(--brand-text-muted) hover:text-(--brand-text)"
                    aria-label="Close tab"
                    onClick={() => {
                      setSession((s) => closeAdminCreateUiTab(s, tab.id));
                      if (tab.id === session.activeTabId) {
                        setPickPower(null);
                        setLensSearch("");
                      }
                    }}
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-xl"
            disabled={session.tabs.length >= ADMIN_CREATE_MAX_UI_TABS}
            onClick={() => {
              setSession((s) => addAdminCreateUiTab(s) ?? s);
            }}
          >
            <Plus className="size-4" /> New tab
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-xl"
            onClick={() => {
              setPanelMode("rx");
              setRxStep(1);
              setSubmitError(null);
            }}
          >
            RX prescription
          </Button>
        </div>
      </div>

      {leafFrozenBanner ? (
        <div
          className="rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 py-3 text-sm text-amber-950 dark:text-amber-100"
          role="alert"
        >
          <strong>Stock-check freeze:</strong> {leafFrozenBanner}
        </div>
      ) : null}

      {submitError ? (
        <div className="auth-alert-error" role="alert">
          {submitError}
        </div>
      ) : null}

      <section className="rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5 shadow-(--brand-card-shadow) sm:p-6">
        <AdminCreateOrderCustomerPicker
          selectedCustomer={activeTab.customer}
          onSelectCustomer={requestCustomerChange}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_minmax(0,18rem)]">
        <section className="space-y-4 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5 sm:p-6">
          <div>
            <h2 className="text-lg font-extrabold text-(--brand-text)">
              Catalog shop
            </h2>
            <p className="mt-1 text-sm text-(--brand-text-muted)">
              Browse storefront like the customer shop, add powers to this
              tab&apos;s cart, then place (LIVE default; NON_LIVE admin-only).
            </p>
          </div>

          <label className="block text-sm font-semibold text-(--brand-label)">
            Stock mode (this tab)
            <select
              className="mt-1 block h-11 w-full rounded-xl border border-(--brand-input-border) bg-(--brand-card) px-3"
              value={activeTab.stockMode}
              onChange={(e) =>
                setSession((s) =>
                  patchTab(s, activeTab.id, {
                    stockMode: e.target.value as "LIVE" | "NON_LIVE",
                  })
                )
              }
            >
              <option value="LIVE">LIVE — available stock</option>
              <option value="NON_LIVE">NON_LIVE — procure shortage (admin)</option>
            </select>
          </label>

          <AdminCreateOrderShopBrowse
            onPickPower={(power, quantity) => {
              setPickPower(power);
              setPickQty(quantity);
              setSession((s) =>
                patchTab(s, activeTab.id, (tab) =>
                  mergeCartLine(tab, power, quantity)
                )
              );
              setPickPower(null);
            }}
          />

          <DeliverySelect
            value={activeTab.deliveryServiceId}
            services={deliveryServices}
            onChange={(id) =>
              setSession((s) =>
                patchTab(s, activeTab.id, { deliveryServiceId: id })
              )
            }
          />
          <label className="block text-sm font-semibold text-(--brand-label)">
            Order notes (optional)
            <Input
              value={activeTab.notes}
              onChange={(e) =>
                setSession((s) =>
                  patchTab(s, activeTab.id, { notes: e.target.value })
                )
              }
              className="mt-1 h-11 rounded-xl"
            />
          </label>

          <div className="border-t border-(--brand-card-border) pt-4">
            <button
              type="button"
              className="text-xs font-bold uppercase tracking-wide text-(--brand-text-muted)"
              onClick={() => setShowQuickPower((v) => !v)}
            >
              {showQuickPower ? "Hide" : "Show"} quick power search (escape hatch)
            </button>
            {showQuickPower ? (
              <div className="mt-3 space-y-3 rounded-xl border border-dashed border-(--brand-card-border) p-3">
                <p className="text-xs text-(--brand-text-muted)">
                  Secondary: search by SKU/power name, or place a single line
                  without browsing the shop.
                </p>
                <Input
                  value={lensSearch}
                  onChange={(e) => setLensSearch(e.target.value)}
                  placeholder="Search SKU, name, power… (2+ chars)"
                  className="h-10 rounded-xl"
                />
                {lensSearchUi.loading ? (
                  <p className="flex items-center gap-2 text-sm text-(--brand-text-muted)">
                    <Loader2 className="size-4 animate-spin" /> Searching…
                  </p>
                ) : null}
                <ul className="max-h-40 space-y-1 overflow-y-auto">
                  {lensSearchUi.hits.map((power) => (
                    <li key={power.id}>
                      <button
                        type="button"
                        onClick={() => setPickPower(power)}
                        className={cn(
                          "w-full rounded-lg border px-2 py-1.5 text-left text-xs",
                          pickPower?.id === power.id
                            ? "border-(--brand-primary) bg-(--brand-primary)/10"
                            : "border-(--brand-card-border)"
                        )}
                      >
                        {powerLabel(power)}
                      </button>
                    </li>
                  ))}
                </ul>
                {pickPower ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <Input
                      type="number"
                      min={1}
                      className="h-9 w-20 rounded-xl"
                      value={pickQty}
                      onChange={(e) =>
                        setPickQty(
                          Math.max(1, Math.round(Number(e.target.value) || 1))
                        )
                      }
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-9 rounded-xl"
                      onClick={handleAddToCart}
                    >
                      Add to cart
                    </Button>
                  </div>
                ) : null}
                <select
                  className="block h-10 w-full rounded-xl border border-(--brand-input-border) bg-(--brand-card) px-3 text-sm"
                  value={quickPower?.id ?? ""}
                  onChange={(e) => {
                    const hit = lensHits.find((h) => h.id === e.target.value);
                    setQuickPower(hit ?? null);
                  }}
                >
                  <option value="">Or place single line…</option>
                  {lensHits.map((h) => (
                    <option key={h.id} value={h.id}>
                      {powerLabel(h)}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap gap-2">
                  <Input
                    type="number"
                    min={1}
                    className="h-10 w-24 rounded-xl"
                    value={quickQty}
                    onChange={(e) =>
                      setQuickQty(Math.max(1, Math.round(Number(e.target.value) || 1)))
                    }
                  />
                  <select
                    className="h-10 rounded-xl border border-(--brand-input-border) bg-(--brand-card) px-2 text-sm"
                    value={quickStockMode}
                    onChange={(e) =>
                      setQuickStockMode(e.target.value as "LIVE" | "NON_LIVE")
                    }
                  >
                    <option value="LIVE">LIVE</option>
                    <option value="NON_LIVE">NON_LIVE</option>
                  </select>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={placing}
                    className="h-10 rounded-xl"
                    onClick={() => void placeQuickPower()}
                  >
                    Place line
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <aside className="flex flex-col gap-3 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-4">
          <div className="flex items-center gap-2 font-extrabold text-(--brand-text)">
            <ShoppingCart className="size-4" /> Cart
          </div>
          {activeTab.lines.length === 0 ? (
            <p className="text-sm text-(--brand-text-muted)">No lines yet.</p>
          ) : (
            <ul className="max-h-72 space-y-2 overflow-y-auto text-sm">
              {activeTab.lines.map((line) => (
                <li
                  key={line.powerId}
                  className="rounded-lg border border-(--brand-card-border) px-2 py-2"
                >
                  <div className="font-semibold text-(--brand-text)">
                    {line.quantity} × {line.power.name || line.power.skuCode}
                  </div>
                   <div className="text-xs text-(--brand-text-muted)">
                     {formatMoney(
                      orderTotalFromPairPrice(
                        Number(line.power.price),
                        line.quantity
                      )
                     )}
                   </div>
                   {negotiationEnabled ? (
                     <div className="mt-2 grid grid-cols-3 gap-2">
                       <label className="text-xs font-semibold text-(--brand-label)">
                         Unit / pair (final after tier)
                         <Input type="number" min="0.01" step="0.01"
                           value={line.pairUnitPriceInput ?? String(quoteReady ? (cartQuote?.items.find((item) => item.powerId === line.powerId)?.pairUnitPrice ?? line.power.price) : line.power.price)}
                           onChange={(event) => editCartLinePrice(line.powerId, { pairUnitPriceInput: event.target.value })}
                           className="mt-1 h-9 border-(--brand-input-border) bg-(--brand-input-bg)" />
                       </label>
                       <label className="text-xs font-semibold text-(--brand-label)">
                         Extra discount (₹)
                         <Input type="number" min="0" step="0.01"
                           value={line.negotiatedDiscountInput ?? ""}
                           placeholder="0"
                           onChange={(event) => editCartLinePrice(line.powerId, { negotiatedDiscountInput: event.target.value })}
                           className="mt-1 h-9 border-(--brand-input-border) bg-(--brand-input-bg)" />
                       </label>
                       <label className="text-xs font-semibold text-(--brand-label)">
                         Extra discount (%)
                         <Input type="number" min="0" max="100" step="0.01"
                           value={line.negotiatedDiscountPercentInput ?? ""}
                           placeholder="—"
                           onChange={(event) => editCartLinePrice(line.powerId, { negotiatedDiscountPercentInput: event.target.value })}
                           className="mt-1 h-9 border-(--brand-input-border) bg-(--brand-input-bg)" />
                       </label>
                       {quoteReady && cartQuote?.items.find((item) => item.powerId === line.powerId) ? (() => {
                         const row = cartQuote.items.find((item) => item.powerId === line.powerId)!;
                         return <p className="col-span-3 text-xs text-(--brand-text-muted)">
                           List {formatMoney(row.listPairPrice)}/pair · Tier -{formatMoney(row.tierDiscountAmount)} · Extra -{formatMoney(row.negotiatedDiscountAmount)}{row.negotiatedDiscountPercent !== null ? ` (${row.negotiatedDiscountPercent}%)` : ""} · GST {formatMoney(row.gstAmount)} · Total {formatMoney(row.grandTotal)}
                           {row.belowCost ? <span className="ml-1 text-(--brand-danger)">Below purchase cost</span> : null}
                         </p>;
                       })() : null}
                     </div>
                   ) : null}
                  <button
                    type="button"
                    className="mt-1 text-xs font-semibold text-(--brand-danger)"
                    onClick={() => removeCartLine(line.powerId)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-(--brand-card-border) pt-3 text-sm font-semibold text-(--brand-text)">
             {negotiationEnabled ? "Est. total incl. GST:" : "Est. total:"} {quoteReady && negotiationEnabled ? formatMoney(cartQuote!.total) : negotiationEnabled ? "Updating…" : formatMoney(cartTotal)}
             {negotiationEnabled && (quoteLoading || quoteRefreshing) ? <p className="text-xs text-(--brand-label)">Updating preview…</p> : null}
             {negotiationEnabled && quoteError ? <p role="alert" className="text-xs text-(--brand-danger)">{quoteError.message}</p> : null}
             {negotiationEnabled && cartQuote?.taxIncomplete ? <p className="text-xs text-(--brand-label)">GST uses the company default until a product tax mapping is configured.</p> : null}
          </div>
          {negotiationEnabled && hasNegotiatedLine ? (
            <div className="space-y-2 border-t border-(--brand-card-border) pt-3">
              <label className="block text-xs font-semibold text-(--brand-label)">
                Reason for negotiated price
                <Input maxLength={300} value={activeTab.negotiationReason ?? ""}
                  placeholder="e.g. Repeat customer, bundle deal"
                  onChange={(event) => setSession((s) => patchTab(s, activeTab.id, { negotiationReason: event.target.value }))}
                  className="mt-1 h-9 border-(--brand-input-border) bg-(--brand-input-bg)" />
              </label>
              {belowCostInQuote ? (
                <label className="flex items-start gap-2 text-xs font-semibold text-(--brand-danger)">
                  <input type="checkbox" checked={activeTab.belowCostConfirmed === true}
                    onChange={(event) => setSession((s) => patchTab(s, activeTab.id, { belowCostConfirmed: event.target.checked }))}
                    className="mt-0.5" />
                  I understand this line sells below purchase cost.
                </label>
              ) : null}
            </div>
          ) : null}
          <Button
            type="button"
             disabled={placing || activeTab.lines.length === 0 || (negotiationEnabled && (!quoteInputsValid || !quoteReady || quoteLoading || quoteRefreshing || Boolean(quoteError) || (hasNegotiatedLine && !(activeTab.negotiationReason ?? "").trim()) || (belowCostInQuote && !activeTab.belowCostConfirmed)))}
            className="h-11 w-full rounded-xl bg-(--brand-primary) font-extrabold text-(--brand-primary-text)"
            onClick={() => void placeCatalogBatch()}
          >
            {placing ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Placing…
              </>
            ) : (
              <>
                <Check className="size-4" /> Place catalog batch
              </>
            )}
          </Button>
          <Button asChild variant="outline" className="h-10 rounded-xl">
            <Link href="/orders">
              <ArrowLeft className="size-4" /> Back to orders
            </Link>
          </Button>
        </aside>
      </div>

      <AdminCreateOrderFreezeBubble
        tab={activeTab}
        onDismissPower={dismissFreezePower}
      />
    </div>
  );
}

type RxWizardProps = {
  step: 1 | 2 | 3 | 4;
  setStep: (s: 1 | 2 | 3 | 4) => void;
  customer: CreateOrderCustomerCandidate | null;
  setCustomer: (c: CreateOrderCustomerCandidate | null) => void;
  rx: RxDraft;
  setRx: Dispatch<SetStateAction<RxDraft>>;
  deliveryServices: DeliveryServiceOption[];
  submitting: boolean;
  submitError: string | null;
  setSubmitError: (m: string | null) => void;
  onBackToCatalog: () => void;
  onConfirm: () => void;
};

function AdminCreateOrderRxWizard({
  step,
  setStep,
  customer,
  setCustomer,
  rx,
  setRx,
  deliveryServices,
  submitting,
  submitError,
  setSubmitError,
  onBackToCatalog,
  onConfirm,
}: RxWizardProps) {
  const STEPS = [
    { id: 1 as const, label: "Customer" },
    { id: 2 as const, label: "RX build" },
    { id: 3 as const, label: "Review" },
    { id: 4 as const, label: "Confirm" },
  ];

  function goNext() {
    setSubmitError(null);
    if (step === 1 && !customer) {
      setSubmitError("Select a customer.");
      return;
    }
    if (step === 2) {
      const rightSph = parseEyeNumber(rx.right.sph);
      const leftSph = parseEyeNumber(rx.left.sph);
      if ((rx.orderFor === "both" || rx.orderFor === "right") && rightSph == null) {
        setSubmitError("Right eye SPH is required.");
        return;
      }
      if ((rx.orderFor === "both" || rx.orderFor === "left") && leftSph == null) {
        setSubmitError("Left eye SPH is required.");
        return;
      }
    }
    setStep(step < 4 ? ((step + 1) as 1 | 2 | 3 | 4) : step);
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Button
        type="button"
        variant="ghost"
        className="w-fit rounded-xl"
        onClick={onBackToCatalog}
      >
        <ArrowLeft className="size-4" /> Back to catalog shop
      </Button>
      <nav className="flex flex-wrap gap-2 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-3">
        {STEPS.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={s.id > step}
            onClick={() => {
              if (s.id < step) {
                setSubmitError(null);
                setStep(s.id);
              }
            }}
            className={cn(
              "rounded-xl px-3 py-1.5 text-xs font-bold uppercase tracking-wide",
              s.id === step
                ? "bg-(--brand-primary) text-(--brand-primary-text)"
                : s.id < step
                  ? "bg-(--brand-primary)/15 text-(--brand-primary)"
                  : "text-(--brand-text-muted)"
            )}
          >
            {s.id}. {s.label}
          </button>
        ))}
      </nav>
      {submitError ? (
        <div className="auth-alert-error" role="alert">
          {submitError}
        </div>
      ) : null}
      <section className="rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-5 sm:p-6">
        {step === 1 ? (
          <AdminCreateOrderCustomerPicker
            selectedCustomer={customer}
            onSelectCustomer={setCustomer}
          />
        ) : null}
        {step === 2 ? (
          <div className="space-y-4">
            <h2 className="text-lg font-extrabold text-(--brand-text)">
              RX prescription
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-(--brand-label)">
                Lens type
                <AdminSelect
                  className="mt-1"
                  value={rx.lensType}
                  onValueChange={(v) =>
                    setRx((p) => ({
                      ...p,
                      lensType: v as RxDraft["lensType"],
                    }))
                  }
                  options={[
                    { value: "single-vision", label: "Single vision" },
                    { value: "kryptok", label: "Kryptok" },
                    { value: "progressive", label: "Progressive" },
                  ]}
                  placeholder="Lens type"
                  triggerClassName="h-11 rounded-xl min-w-0"
                />
              </label>
              <label className="text-sm font-semibold text-(--brand-label)">
                Order for
                <AdminSelect
                  className="mt-1"
                  value={rx.orderFor}
                  onValueChange={(v) =>
                    setRx((p) => ({
                      ...p,
                      orderFor: v as RxDraft["orderFor"],
                    }))
                  }
                  options={[
                    { value: "both", label: "Both eyes" },
                    { value: "right", label: "Right only" },
                    { value: "left", label: "Left only" },
                  ]}
                  placeholder="Order for"
                  triggerClassName="h-11 rounded-xl min-w-0"
                />
              </label>
            </div>
            {(rx.orderFor === "both" || rx.orderFor === "right") && (
              <EyeFields
                label="Right eye"
                value={rx.right}
                showAdd={rx.lensType !== "single-vision"}
                onChange={(right) => setRx((p) => ({ ...p, right }))}
              />
            )}
            {(rx.orderFor === "both" || rx.orderFor === "left") && (
              <EyeFields
                label="Left eye"
                value={rx.left}
                showAdd={rx.lensType !== "single-vision"}
                onChange={(left) => setRx((p) => ({ ...p, left }))}
              />
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm font-semibold text-(--brand-label)">
                Feature
                <Input
                  value={rx.feature}
                  onChange={(e) =>
                    setRx((p) => ({ ...p, feature: e.target.value }))
                  }
                  className="mt-1 h-11 rounded-xl"
                />
              </label>
              <label className="text-sm font-semibold text-(--brand-label)">
                Index
                <Input
                  value={rx.lensIndex}
                  onChange={(e) =>
                    setRx((p) => ({ ...p, lensIndex: e.target.value }))
                  }
                  className="mt-1 h-11 rounded-xl"
                />
              </label>
              <label className="text-sm font-semibold text-(--brand-label)">
                Coating
                <Input
                  value={rx.coating}
                  onChange={(e) =>
                    setRx((p) => ({ ...p, coating: e.target.value }))
                  }
                  className="mt-1 h-11 rounded-xl"
                />
              </label>
            </div>
            <label className="block text-sm font-semibold text-(--brand-label)">
              Quantity
              <Input
                type="number"
                min={1}
                value={rx.quantity}
                onChange={(e) =>
                  setRx((p) => ({
                    ...p,
                    quantity: Math.max(1, Math.round(Number(e.target.value) || 1)),
                  }))
                }
                className="mt-1 h-11 rounded-xl"
              />
            </label>
            <DeliverySelect
              value={rx.deliveryServiceId}
              services={deliveryServices}
              onChange={(id) => setRx((p) => ({ ...p, deliveryServiceId: id }))}
            />
          </div>
        ) : null}
        {step === 3 ? (
          <dl className="space-y-2 text-sm">
            <ReviewRow
              label="Customer"
              value={customer ? customer.email : "—"}
            />
            <ReviewRow label="Lens type" value={rx.lensType} />
            <ReviewRow label="Order for" value={rx.orderFor} />
            <ReviewRow label="Quantity" value={String(rx.quantity)} />
          </dl>
        ) : null}
        {step === 4 ? (
          <div className="space-y-4">
            <p className="text-sm text-(--brand-text-muted)">
              Submit RX order on behalf of customer. Admin hold until warehouse
              release.
            </p>
            <Button
              type="button"
              disabled={submitting}
              onClick={onConfirm}
              className="h-11 rounded-xl bg-(--brand-primary) font-extrabold"
            >
              {submitting ? "Placing…" : "Confirm RX order"}
            </Button>
          </div>
        ) : null}
        <div className="mt-6 flex justify-between border-t border-(--brand-card-border) pt-4">
          {step > 1 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => setStep((step - 1) as 1 | 2 | 3 | 4)}
            >
              Back
            </Button>
          ) : (
            <span />
          )}
          {step < 4 ? (
            <Button
              type="button"
              className="bg-(--brand-primary) font-extrabold"
              onClick={goNext}
            >
              Continue <ArrowRight className="size-4" />
            </Button>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 border-b border-(--brand-card-border) py-2 sm:grid-cols-[9rem_1fr]">
      <dt className="font-semibold text-(--brand-label)">{label}</dt>
      <dd className="text-(--brand-text)">{value}</dd>
    </div>
  );
}

function DeliverySelect({
  value,
  services,
  onChange,
}: {
  value: string;
  services: DeliveryServiceOption[];
  onChange: (id: string) => void;
}) {
  return (
    <label className="block text-sm font-semibold text-(--brand-label)">
      Delivery service (optional)
      <AdminSelect
        className="mt-1"
        value={value}
        onValueChange={onChange}
        options={[
          { value: "", label: "None selected" },
          ...services.map((s) => ({
            value: s.id,
            label: `${s.courierCompany} · ${s.serviceName}${s.etaText ? ` (${s.etaText})` : ""}`,
          })),
        ]}
        placeholder="None selected"
        triggerClassName="h-11 rounded-xl min-w-0"
      />
    </label>
  );
}

function EyeFields({
  label,
  value,
  showAdd,
  onChange,
}: {
  label: string;
  value: { sph: string; cyl: string; axis: string; add: string };
  showAdd: boolean;
  onChange: (next: typeof value) => void;
}) {
  return (
    <fieldset className="rounded-xl border border-(--brand-card-border) p-3">
      <legend className="px-1 text-sm font-extrabold text-(--brand-text)">
        {label}
      </legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(
          [
            ["sph", "SPH"],
            ["cyl", "CYL"],
            ["axis", "AXIS"],
            ...(showAdd ? ([["add", "ADD"]] as const) : []),
          ] as const
        ).map(([key, text]) => (
          <label key={key} className="text-xs font-semibold text-(--brand-label)">
            {text}
            <Input
              value={value[key]}
              onChange={(e) =>
                onChange({ ...value, [key]: e.target.value })
              }
              className="mt-1 h-10 rounded-lg"
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
