import type { AdminCatalogPowerHit } from "@/app/lib/admin-orders";
import type { CreateOrderCustomerCandidate } from "@/app/lib/admin-create-order-eligibility";

export const ADMIN_CREATE_BROWSER_TAB_ID_KEY = "admin-create-browser-tab-id";
export const ADMIN_CREATE_SESSION_VERSION = 1;
export const ADMIN_CREATE_MAX_UI_TABS = 8;

export type AdminCreateCartLine = {
  powerId: string;
  quantity: number;
  power: AdminCatalogPowerHit;
  /** Admin-only pre-tier pair rate / extra discount drafts, scoped to this tab. */
  pairUnitPriceInput?: string;
  negotiatedDiscountInput?: string;
  negotiatedDiscountPercentInput?: string;
};

export type AdminCreateUiTab = {
  id: string;
  label: string;
  customer: CreateOrderCustomerCandidate | null;
  stockMode: "LIVE" | "NON_LIVE";
  lines: AdminCreateCartLine[];
  /** UI-only “claimed in this tab” qty per power (freeze bubble). */
  uiFreezeQty: Record<string, number>;
  deliveryServiceId: string;
  notes: string;
  /** Reason for any negotiated line in this tab (required at place when negotiated). */
  negotiationReason?: string;
  /** Admin confirmed a below-cost line in this tab (D7). */
  belowCostConfirmed?: boolean;
};

export type AdminCreateSession = {
  v: number;
  activeTabId: string;
  tabs: AdminCreateUiTab[];
};

function cartStorageKey(browserTabId: string): string {
  return `admin-create-cart:${browserTabId}`;
}

export function getAdminCreateBrowserTabId(): string {
  if (typeof window === "undefined") return "ssr";
  let id = sessionStorage.getItem(ADMIN_CREATE_BROWSER_TAB_ID_KEY);
  if (!id) {
    id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(ADMIN_CREATE_BROWSER_TAB_ID_KEY, id);
  }
  return id;
}

function newUiTab(label?: string): AdminCreateUiTab {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `ui_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    label: label ?? "Draft 1",
    customer: null,
    stockMode: "LIVE",
    lines: [],
    uiFreezeQty: {},
    deliveryServiceId: "",
    notes: "",
    negotiationReason: "",
    belowCostConfirmed: false,
  };
}

export function createDefaultAdminCreateSession(): AdminCreateSession {
  const tab = newUiTab();
  return { v: ADMIN_CREATE_SESSION_VERSION, activeTabId: tab.id, tabs: [tab] };
}

export function readAdminCreateSession(browserTabId: string): AdminCreateSession {
  if (typeof window === "undefined") return createDefaultAdminCreateSession();
  try {
    const raw = sessionStorage.getItem(cartStorageKey(browserTabId));
    if (!raw) return createDefaultAdminCreateSession();
    const parsed = JSON.parse(raw) as AdminCreateSession;
    if (
      parsed?.v !== ADMIN_CREATE_SESSION_VERSION ||
      !Array.isArray(parsed.tabs) ||
      !parsed.activeTabId
    ) {
      return createDefaultAdminCreateSession();
    }
    return parsed;
  } catch {
    return createDefaultAdminCreateSession();
  }
}

export function writeAdminCreateSession(
  browserTabId: string,
  session: AdminCreateSession
): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(cartStorageKey(browserTabId), JSON.stringify(session));
  } catch {
    /* quota / private mode */
  }
}

export function addAdminCreateUiTab(session: AdminCreateSession): AdminCreateSession | null {
  if (session.tabs.length >= ADMIN_CREATE_MAX_UI_TABS) return null;
  const tab = newUiTab(`Draft ${session.tabs.length + 1}`);
  return {
    ...session,
    activeTabId: tab.id,
    tabs: [...session.tabs, tab],
  };
}

export function closeAdminCreateUiTab(
  session: AdminCreateSession,
  tabId: string
): AdminCreateSession {
  if (session.tabs.length <= 1) {
    const fresh = newUiTab();
    return { ...session, activeTabId: fresh.id, tabs: [fresh] };
  }
  const tabs = session.tabs.filter((t) => t.id !== tabId);
  const activeTabId =
    session.activeTabId === tabId ? tabs[0]!.id : session.activeTabId;
  return { ...session, activeTabId, tabs };
}

export function tabCartLineCount(tab: AdminCreateUiTab): number {
  return tab.lines.reduce((n, l) => n + l.quantity, 0);
}

export function mergeCartLine(
  tab: AdminCreateUiTab,
  power: AdminCatalogPowerHit,
  quantity: number
): AdminCreateUiTab {
  const existing = tab.lines.find((l) => l.powerId === power.id);
  const nextLines = existing
    ? tab.lines.map((l) =>
        l.powerId === power.id
          ? { ...l, quantity: l.quantity + quantity, power }
          : l
      )
    : [...tab.lines, { powerId: power.id, quantity, power }];
  const prevFreeze = tab.uiFreezeQty[power.id] ?? 0;
  return {
    ...tab,
    lines: nextLines,
    uiFreezeQty: { ...tab.uiFreezeQty, [power.id]: prevFreeze + quantity },
  };
}

export function updateUiFreezeAfterPlaceFail(
  tab: AdminCreateUiTab,
  powerId: string,
  available: number | null
): AdminCreateUiTab {
  const line = tab.lines.find((l) => l.powerId === powerId);
  if (!line) return tab;
  const claimed = tab.uiFreezeQty[powerId] ?? line.quantity;
  const nextQty = available != null ? Math.min(claimed, Math.max(0, available)) : claimed;
  return {
    ...tab,
    uiFreezeQty: { ...tab.uiFreezeQty, [powerId]: nextQty },
  };
}
