"use client";

import {
  Suspense,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  usePathname,
  useRouter,
  useSearchParams,
  type ReadonlyURLSearchParams,
} from "next/navigation";
import { Badge } from "@/components/ui/badge";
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
import { InfiniteScrollSentinel } from "@/components/infinite-scroll-sentinel";
import {
  PaginatedListStatusBanner,
  TableSkeleton,
} from "@/components/admin-skeletons";
import { listAdminEmployees } from "@/app/lib/admin-employees";
import {
  resolvePaginatedListUi,
  usePaginatedListState,
} from "@/app/lib/hooks/use-paginated-list-state";
import {
  type AdminOrder,
  type OrdersListFilters,
  ORDER_STATUS_FILTERS,
  applyOrdersListFiltersToSearchParams,
  buildOrderDetailHref,
  buildOrdersReturnTo,
  formatDate,
  formatLensType,
  formatMoney,
  formatOrderDisplayId,
  formatPrescription,
  formatStatus,
  isAdminHeldWarehouseOrder,
  isPrescriptionLabOrder,
  parseOrdersListFilters,
  statusBadgeClass,
} from "@/app/lib/admin-orders";
import { formatPlacedByAdminBadge, isAdminPanelOrder } from "@/app/lib/order-attribution";
import type { AdminEmployee } from "@/app/lib/admin-employees";
import { useGetOrders } from "@/app/lib/modules/orders/query/use-get-orders";
import { useInfiniteScrollSentinel } from "@/hooks/use-progressive-list";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 30;

type AdminOrdersTableProps = {
  title: string;
  description: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  emptySearchMessage?: string;
  /** Server-side list scope (replaces client filterOrders). */
  scope?: "all" | "catalog" | "rx_lab";
  showNotes?: boolean;
  showFilters?: boolean;
  hideRxOrderKind?: boolean;
  hideOrderKindFilter?: boolean;
  defaultStatus?: string;
  headerActions?: ReactNode;
  orderDetailHash?: string;
  persistFiltersInUrl?: boolean;
};

type UrlBridge = {
  searchParams: ReadonlyURLSearchParams;
  pathname: string;
  router: ReturnType<typeof useRouter>;
};

export function AdminOrdersTable(props: AdminOrdersTableProps) {
  if (props.persistFiltersInUrl) {
    return (
      <Suspense fallback={<TableSkeleton compact columns={7} rows={8} />}>
        <AdminOrdersTableUrlBound {...props} />
      </Suspense>
    );
  }
  return <AdminOrdersTableImpl {...props} urlBridge={null} />;
}

function AdminOrdersTableUrlBound(props: AdminOrdersTableProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlBridge = useMemo(
    () => ({ searchParams, pathname, router }),
    [searchParams, pathname, router]
  );
  return <AdminOrdersTableImpl {...props} urlBridge={urlBridge} />;
}

function AdminOrdersTableImpl({
  title,
  description,
  searchPlaceholder = "Search by customer, order #, status…",
  emptyMessage = "No orders found yet.",
  emptySearchMessage = "No orders match your search.",
  scope = "all",
  showNotes = false,
  showFilters = false,
  hideRxOrderKind = false,
  hideOrderKindFilter = false,
  defaultStatus = "",
  headerActions,
  orderDetailHash,
  urlBridge,
}: AdminOrdersTableProps & { urlBridge: UrlBridge | null }) {
  const fallbackRouter = useRouter();
  const router = urlBridge?.router ?? fallbackRouter;
  const urlFilters: OrdersListFilters | null = urlBridge
    ? parseOrdersListFilters(urlBridge.searchParams)
    : null;

  const [query, setQuery] = useState(urlFilters?.q ?? "");
  const [debouncedQ, setDebouncedQ] = useState(query);
  const [status, setStatus] = useState(urlFilters?.status || defaultStatus);
  const [lineType, setLineType] = useState(urlFilters?.lineType ?? "");
  const [orderKind, setOrderKind] = useState(urlFilters?.orderKind ?? "");
  const [assigneeId, setAssigneeId] = useState(urlFilters?.assigneeId ?? "");
  const [dateFrom, setDateFrom] = useState(urlFilters?.dateFrom ?? "");
  const [dateTo, setDateTo] = useState(urlFilters?.dateTo ?? "");
  const [employees, setEmployees] = useState<AdminEmployee[]>([]);

  const openOrder = (orderId: string) => {
    const listPath = urlBridge?.pathname ?? "/orders";
    const listSearch = urlBridge
      ? urlBridge.searchParams
      : applyOrdersListFiltersToSearchParams(new URLSearchParams(), {
          q: query,
          status,
          lineType,
          orderKind,
          assigneeId,
          dateFrom,
          dateTo,
        });
    router.push(
      buildOrderDetailHref(orderId, {
        returnTo: buildOrdersReturnTo(listPath, listSearch),
        hash: orderDetailHash,
      })
    );
  };

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(query.trim()), 300);
    return () => window.clearTimeout(t);
  }, [query]);

  const listResetKey = [
    debouncedQ,
    status,
    lineType,
    orderKind,
    assigneeId,
    dateFrom,
    dateTo,
    scope ?? "",
  ].join("|");
  const {
    page,
    setPage,
    items,
    onPageSuccess,
    acknowledgeCurrentKey,
    awaitingCurrentKey,
  } = usePaginatedListState<AdminOrder>(listResetKey);

  const listParams = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      q: debouncedQ || undefined,
      status: status || undefined,
      lineType: lineType || undefined,
      orderKind: orderKind || undefined,
      assigneeId: assigneeId || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      scope,
    }),
    [
      page,
      debouncedQ,
      status,
      lineType,
      orderKind,
      assigneeId,
      dateFrom,
      dateTo,
      scope,
    ]
  );

  const { data, loading, refreshing, error, refetch } = useGetOrders(
    listParams,
    {
      onSuccess: onPageSuccess,
      onError: () => acknowledgeCurrentKey(),
    }
  );

  useEffect(() => {
    if (!showFilters) return;
    let cancelled = false;
    async function loadEmployees() {
      try {
        const employees = await listAdminEmployees();
        if (!cancelled) {
          setEmployees(employees);
        }
      } catch {
        if (!cancelled) setEmployees([]);
      }
    }
    void loadEmployees();
    return () => {
      cancelled = true;
    };
  }, [showFilters]);

  useEffect(() => {
    if (!urlBridge) return;

    const preserved = new URLSearchParams();
    const createReturn = urlBridge.searchParams.get("createReturn");
    if (createReturn) preserved.set("createReturn", createReturn);

    const next = applyOrdersListFiltersToSearchParams(preserved, {
      q: query,
      status,
      lineType,
      orderKind,
      assigneeId,
      dateFrom,
      dateTo,
    });
    const nextQs = next.toString();
    const currentQs = urlBridge.searchParams.toString();
    if (nextQs === currentQs) return;
    urlBridge.router.replace(
      nextQs ? `${urlBridge.pathname}?${nextQs}` : urlBridge.pathname,
      { scroll: false }
    );
  }, [
    urlBridge,
    query,
    status,
    lineType,
    orderKind,
    assigneeId,
    dateFrom,
    dateTo,
  ]);

  const hasMore = Boolean(data?.hasMore);
  const total = data?.total;
  const hasActiveFilters = Boolean(
    query.trim() ||
      status ||
      lineType ||
      orderKind ||
      assigneeId ||
      dateFrom ||
      dateTo
  );
  const listUi = resolvePaginatedListUi({
    loading,
    refreshing,
    itemCount: items.length,
    hasActiveFilters,
    awaitingCurrentKey,
    error: Boolean(error),
    entityLabel: "orders",
  });
  const colSpan = showNotes ? 8 : 7;
  const loadingMore = (loading || refreshing) && page > 1;

  const { setSentinelNode } = useInfiniteScrollSentinel({
    enabled: hasMore && !listUi.isPending,
    onLoadMore: () => setPage((p) => p + 1),
    deps: [items.length, page, hasMore, listUi.isPending],
  });

  const statusFilterOptions = useMemo(
    () => [
      { value: "", label: "All statuses" },
      ...ORDER_STATUS_FILTERS.map((s) => ({
        value: s,
        label: formatStatus(s),
      })),
    ],
    []
  );

  const lineTypeFilterOptions = useMemo(
    () => [
      { value: "", label: "All line types" },
      { value: "RETAIL", label: "Retail" },
      { value: "WHOLESALE", label: "Wholesale" },
    ],
    []
  );

  const orderKindFilterOptions = useMemo(() => {
    const opts = [
      { value: "", label: "All kinds" },
      { value: "RETAIL", label: "Catalog retail" },
      { value: "WHOLESALE", label: "Wholesale" },
      { value: "BILL", label: "Bill" },
      ...(hideRxOrderKind ? [] : [{ value: "RX", label: "RX" }]),
      { value: "COLOR", label: "Color lens" },
    ];
    return opts;
  }, [hideRxOrderKind]);

  const assigneeFilterOptions = useMemo(
    () => [
      { value: "", label: "All assignees" },
      { value: "__unassigned__", label: "Unassigned" },
      ...employees.map((emp) => ({
        value: emp.id,
        label: emp.name?.trim() || emp.email,
      })),
    ],
    [employees]
  );

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-(--brand-text)">
            {title}
          </h1>
          <p className="mt-1 text-sm text-(--brand-text-muted)">
            {listUi.pendingLabel
              ? listUi.pendingLabel
              : `${description} · ${
                  typeof total === "number" ? total : items.length
                } order${(typeof total === "number" ? total : items.length) === 1 ? "" : "s"}`}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {headerActions}
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-10 max-w-md border-(--brand-input-border) bg-(--brand-input-bg) text-(--brand-text) placeholder:text-(--brand-placeholder)"
          />
        </div>
      </div>

      {showFilters ? (
        <div className="mb-4 grid gap-2 rounded-2xl border border-(--brand-card-border) bg-(--brand-card) p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <AdminSelect
            value={status}
            onValueChange={setStatus}
            options={statusFilterOptions}
            placeholder="All statuses"
            size="sm"
            aria-label="Filter by status"
          />
          <AdminSelect
            value={lineType}
            onValueChange={setLineType}
            options={lineTypeFilterOptions}
            placeholder="All line types"
            size="sm"
            aria-label="Filter by line type"
          />
          {hideOrderKindFilter ? null : (
            <AdminSelect
              value={orderKind}
              onValueChange={setOrderKind}
              options={orderKindFilterOptions}
              placeholder="All kinds"
              size="sm"
              aria-label="Filter by order kind"
            />
          )}
          <AdminSelect
            value={assigneeId}
            onValueChange={setAssigneeId}
            options={assigneeFilterOptions}
            placeholder="All assignees"
            size="sm"
            aria-label="Filter by assignee"
          />
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-10 border-(--brand-input-border) bg-(--brand-input-bg)"
            aria-label="From date"
          />
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-10 border-(--brand-input-border) bg-(--brand-input-bg)"
            aria-label="To date"
          />
        </div>
      ) : null}

      {error ? (
        <div className="auth-alert-error mb-4" role="alert">
          {error.message}{" "}
          <button type="button" className="underline" onClick={() => void refetch()}>
            Retry
          </button>
        </div>
      ) : null}

      <PaginatedListStatusBanner message={listUi.statusBanner} />

      {listUi.showPendingPlaceholder ? (
        <TableSkeleton compact columns={colSpan} rows={8} />
      ) : (
        <AdminTable
          className={cn(
            listUi.showStaleContent && "opacity-55 transition-opacity",
            listUi.isPending && "transition-opacity"
          )}
          aria-busy={listUi.isPending || undefined}
        >
          <Table>
            <TableHeader>
              <TableRow className="border-(--brand-card-border) hover:bg-transparent">
                <TableHead className="text-(--brand-label)">Order</TableHead>
                <TableHead className="text-(--brand-label)">Customer</TableHead>
                <TableHead className="text-(--brand-label)">Product</TableHead>
                <TableHead className="text-(--brand-label)">Qty</TableHead>
                <TableHead className="text-(--brand-label)">Amount</TableHead>
                <TableHead className="text-(--brand-label)">Status</TableHead>
                {showNotes ? (
                  <TableHead className="text-(--brand-label)">RX details</TableHead>
                ) : null}
                <TableHead className="text-(--brand-label)">Placed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listUi.showEmpty ? (
                <TableRow>
                  <TableCell
                    colSpan={colSpan}
                    className="h-28 text-center text-(--brand-text-muted)"
                  >
                    {hasActiveFilters ? emptySearchMessage : emptyMessage}
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {items.map((order) => (
                    <TableRow
                      key={order.id}
                      role="link"
                      tabIndex={0}
                      onClick={() => openOrder(order.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openOrder(order.id);
                        }
                      }}
                      className="cursor-pointer border-(--brand-card-border) transition hover:bg-[rgba(240,161,50,0.06)]"
                    >
                      <TableCell className="align-top">
                        <span className="font-semibold text-(--brand-link)">
                          {formatOrderDisplayId(order)}
                        </span>
                        <div className="mt-0.5 text-xs text-(--brand-text-muted)">
                          {order.isBill ? "Bill" : order.lineType === "WHOLESALE" ? "Wholesale" : "Retail"}
                          {order.assignedTo
                            ? ` · ${order.assignedTo.name?.trim() || order.assignedTo.email}`
                            : ""}
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="font-semibold text-(--brand-text)">
                          {order.user?.name?.trim() || "Unnamed customer"}
                        </div>
                        <div className="mt-0.5 text-xs text-(--brand-text-muted)">
                          {order.user?.email}
                        </div>
                        {order.user?.businessName ? (
                          <div className="mt-0.5 text-xs text-(--brand-text-muted)">
                            {order.user.businessName}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="text-(--brand-text)">
                          {order.isBill ? "Bill" : formatLensType(order.lensType)}
                        </div>
                        <div className="mt-0.5 max-w-56 text-xs text-(--brand-text-muted)">
                          {order.isBill ? order.billSummary : formatPrescription(order)}
                        </div>
                        {order.hasOrderImage || order.orderImageUrl ? (
                          <span className="mt-1 inline-block text-xs font-semibold text-(--brand-link)">
                            Has prescription photo
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="align-top text-(--brand-text)">
                        {order.quantity}
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="font-semibold text-(--brand-text)">
                          {formatMoney(order.totalAmount)}
                        </div>
                        <div className="mt-0.5 text-xs text-(--brand-text-muted)">
                          {formatMoney(order.unitPrice)} per pair
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex flex-col gap-1">
                          <Badge
                            variant="outline"
                            className={cn(
                              "rounded-lg font-bold",
                              statusBadgeClass(order.status)
                            )}
                          >
                            {formatStatus(order.status)}
                          </Badge>
                          {isAdminHeldWarehouseOrder(order) ? (
                            <Badge
                              variant="outline"
                              className="rounded-lg font-bold border-(--brand-warning-border,rgba(180,83,9,0.35)) text-amber-800 dark:text-amber-300"
                            >
                              Admin hold
                            </Badge>
                          ) : isPrescriptionLabOrder(order) &&
                            order.warehouseReleasedAt ? (
                            <Badge
                              variant="outline"
                              className="rounded-lg font-bold border-(--brand-success-border) text-(--brand-success)"
                            >
                              At warehouse
                            </Badge>
                          ) : null}
                          {isAdminPanelOrder(order) ? (
                            <Badge
                              variant="outline"
                              className="rounded-lg font-bold border-(--brand-primary)/40 text-(--brand-primary)"
                              title={formatPlacedByAdminBadge(order) ?? undefined}
                            >
                              Placed by admin
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      {showNotes ? (
                        <TableCell className="align-top">
                          <pre className="max-w-[18rem] whitespace-pre-wrap font-sans text-xs leading-relaxed text-(--brand-text-muted)">
                            {order.notes?.replace(/^\[RX Order\]\s*/m, "").trim() ||
                              "—"}
                          </pre>
                        </TableCell>
                      ) : null}
                      <TableCell className="align-top whitespace-nowrap text-sm text-(--brand-text-muted)">
                        {formatDate(order.createdAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {hasMore ? (
                    <InfiniteScrollSentinel
                      active
                      asTableRow
                      colSpan={colSpan}
                      loadingMore={loadingMore}
                      setSentinelNode={setSentinelNode}
                    />
                  ) : null}
                </>
              )}
            </TableBody>
          </Table>
        </AdminTable>
      )}
    </>
  );
}
