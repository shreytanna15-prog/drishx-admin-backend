# Stock Transactions & Operation Audit (admin ops — combined slice)

**Document type:** Implementation handoff for engineers  
**Status:** Done for current ledger (shipped / client green-flag Mar 2026) — paginated movement ledger with filters. Optional next: product-name column, Excel/PDF export, Operation Audit tab (see phases below; not blocking)  
**Primary surface:** Admin panel only  
**Repos:** `drishx-admin-backend` only (no web/mobile in this slice)

**Related:**
- Product SoT: [`../product-catalog/`](../product-catalog/)
- Stock position math: [CLIENT-PLAN.md](./CLIENT-PLAN.md) §6, [DEVELOPER-GUIDE.md](./DEVELOPER-GUIDE.md) §6.1
- Nav / Storefront (separate slice): [STOREFRONT-CATALOG-AND-NAV-SPLIT.md](./STOREFRONT-CATALOG-AND-NAV-SPLIT.md)
- Power-wise (separate slice): [POWER-WISE-INVENTORY.md](./POWER-WISE-INVENTORY.md)
- Stock Dashboard: [STOCK-DASHBOARD.md](./STOCK-DASHBOARD.md)
- Stock Check & Adjustment: [STOCK-CHECK-ADJUSTMENT.md](./STOCK-CHECK-ADJUSTMENT.md)
- Today's editable hub stays as **Stock Matrix** (`/inventory/stock-matrix`) — do not delete that code

---

## Doc ownership (read first — humans and AI)

**This file** is the implementation brief for **Stock Transactions + Operation Audit**. Implement against **this** doc.

| Who | Original CLIENT-PLAN / DEVELOPER-GUIDE |
|-----|----------------------------------------|
| **Implementing developer / AI** | **Do not rewrite** those originals in the feature PR. Build from this slice. |
| **Doc owner (product lead)** | Syncs living contracts later, slice by slice. |

---

## 0. Why this exists

Client (Naman) in the meeting asked for transactions to be **more human-readable** — not just SKU codes but product **names** (e.g. "Blue Cut KT Violet"). They also want an **audit trail** of operations (freeze sessions, bulk edits, imports) on the same page, but at **session level** (not per-leaf, which would create hundreds of rows per bulk action).

### What exists today

| File | What it does |
|------|--------------|
| `app/(admin)/inventory/stock-transactions/page.tsx` | Paginated ledger table: type filter, date range, SKU search. Shows SKU + family + SPH/CYL. **No** product name, **no** export, **no** audit tab. |
| `app/api/admin/stock/transactions/route.ts` | GET ledger with filters (q, powerId, productId, movementType, from, to, page, limit) |
| `app/lib/catalog/catalog-stock-transactions.ts` | `listCatalogStockTransactions` — Prisma query with include for SKU/family/SPH/CYL |
| `app/lib/modules/stock/query/use-get-catalog-stock-transactions.ts` | React hook wrapping the API |

The **ledger data and API already exist**. This slice improves the UI (product name, export) and adds an **Operation Audit** tab.

---

## 1. Locked decisions

| # | Decision |
|---|----------|
| 1 | **One page** combining both tabs: `/inventory/stock-transactions` (replace current page). |
| 2 | **Tab 1 — Transaction Ledger:** per-leaf movement rows (existing API). Add **product name** (human-readable, not just SKU). Add **Excel + PDF export** of filtered view. |
| 3 | **Tab 2 — Operation Audit:** session-level operation events (freeze, bulk adjust, check session, import). One row per session/action, not per leaf. |
| 4 | **Audit events are session-level** — each row = one operation (freeze batch, bulk adjustment, stock check start/verify, Excel import), with a count summary. |
| 5 | **Product name** must appear in ledger rows (e.g. "Blue Cut · KT · Violet · 1.67") alongside SKU code. |
| 6 | **Filters on ledger tab:** movement type dropdown, date range (from/to), SKU/product search, product ID. |
| 7 | **Filters on audit tab:** action type dropdown, date range, actor (admin). |
| 8 | **Export:** Excel + PDF for the active tab's filtered data. |
| 9 | **Pagination:** 40 rows/page (ledger), 30 rows/page (audit). |
| 10 | **Admin only** — no web/mobile. |
| 11 | **Reuse** existing ledger API + movement types. Audit events may need a new table/API (see §5). |

---

## 2. Where it sits in nav

Under **Stocks**:

```
Stocks
  ├── Stock Matrix
  ├── Power-wise Inventory
  ├── Stock Dashboard
  ├── Stock Adjustments
  ├── Stock Checks
  ├── Stock Transactions          ← THIS WORK (replace page)
  └── …
```

---

## 3. Movement types (existing enum — reuse)

`StockMovementType` enum (from Prisma):

| Type | When it fires | Direction |
|------|---------------|-----------|
| `RECEIVED` | PO receipt confirmed | + |
| `SOLD` | Order placed / sale | − |
| `RESERVED` | Stock reserved for order | − (reserved) |
| `RELEASED` | Reservation released | + (available) |
| `ADJUSTED` | Manual adjustment | ± |
| `PICKED` | Picked for packing/shipping | − |
| `RESTORED` | Returned/restored to stock | + |
| `RETURNED` | Customer return | + |
| `DAMAGED` | Damaged write-off | − |
| `WRITTEN_OFF` | Written off | − |

Each movement records: `quantityDelta`, `quantityBefore`, `quantityAfter`, `sourceType`, `referenceId`, `orderId`, `actorUserId`, `reasonCode`, `reasonText`, `notes`, `createdAt`.

---

## 4. UI overview

### 4.1 Page shell — tabs

**Route:** `/inventory/stock-transactions`

```
┌─────────────────────────────────────────────────────────────────────┐
│  Stock Transactions                                                 │
│  Ledger of stock movements + operation audit                        │
├─────────────────────────────────────────────────────────────────────┤
│  Tabs: [Transaction Ledger] [Operation Audit]                       │
├─────────────────────────────────────────────────────────────────────┤
│  (filtered table based on active tab)                               │
└─────────────────────────────────────────────────────────────────────┘
```

### 4.2 Tab 1 — Transaction Ledger

```
┌─────────────────────────────────────────────────────────────────────┐
│  [Search SKU/name…]  [Movement type ▾]  [From] [To]  [Export ▾]   │
├─────────────────────────────────────────────────────────────────────┤
│  When │ Type │ Product (name + SKU) │ SPH/CYL │ Δ │ Before │ After │
│       │      │ Source │ Ref                                      │
├─────────────────────────────────────────────────────────────────────┤
│  2026-11-30 10:00 · RECEIVED · Blue Cut KT Violet · BC-001 · …   │
│  2026-11-30 09:45 · ADJUSTED · Poly Blue Cut · PBC-002 · …      │
│  … (40/page, pagination)                                          │
└─────────────────────────────────────────────────────────────────────┘
```

**Columns:**
| Column | Source | Notes |
|--------|--------|-------|
| When | `createdAt` | Locale string |
| Type | `movementType` | Badge with color by type |
| Product | `skuCode` + product name | **NEW:** product name (attrs joined). SKU below as muted text. |
| SPH/CYL | `sph` / `cyl` | e.g. "−2.00 / −1.50" |
| Δ | `quantityDelta` | Signed, colored (+green/−red) |
| Before | `quantityBefore` | Tabular nums |
| After | `quantityAfter` | Tabular nums |
| Source | `sourceType` + `reasonCode` | e.g. "PO · ADJUSTED" |
| Ref | `referenceId` / `orderId` | Truncated, tooltip full |

**Filters:**
- Search (SKU, name, leaf id) → `q`
- Movement type dropdown → `movementType`
- Date range → `from` / `to`
- Product ID (optional, hidden behind advanced) → `productId`

**Export:** Excel + PDF of the current filtered view (respecting filters, paginated to current page or full filtered set — recommend current filtered set up to 1000 rows).

**Human-readable name:** The API currently returns `skuCode` and `family`. It does NOT return a full product name (attrs). The implementer should either:
- (a) Extend `listCatalogStockTransactions` to include product name (join `lensProductVariant → product → family/base/material/...`), or
- (b) Show `skuCode · family` as a fallback if product name isn't available.

Recommend (a) — add `productName` to the DTO by joining through `lensProductVariant.product`.

### 4.3 Tab 2 — Operation Audit

```
┌─────────────────────────────────────────────────────────────────────┐
│  [Action type ▾]  [From] [To]  [Actor ▾]  [Export ▾]               │
├─────────────────────────────────────────────────────────────────────┤
│  When │ Action │ Session/Range Ref │ Actor │ Summary │ Status        │
├─────────────────────────────────────────────────────────────────────┤
│  2026-11-30 10:00 · Freeze Started · Batch #FZ-042 · Admin X ·     │
│    5 ranges, 12 leaves · Frozen                                      │
│  2026-11-30 09:45 · Bulk Adjust · 12 cells · Admin X ·              │
│    Reason: Opening stock · Applied                                   │
│  2026-11-30 09:30 · Stock Check Started · #CK-01 · Admin X ·       │
│    3 leaves · Open                                                   │
│  … (30/page, pagination)                                            │
└─────────────────────────────────────────────────────────────────────┘
```

**Columns:**
| Column | Notes |
|--------|-------|
| When | Timestamp |
| Action | Freeze Started / Freeze Ended / Bulk Adjust / Stock Check Started / Stock Check Verified / Stock Check Cancelled / Excel Import |
| Session/Range Ref | Batch ID, check session publicId, or adjustment batch ref |
| Actor | Admin name/email |
| Summary | Human-readable: "5 ranges, 12 leaves", "12 cells · Reason: Opening stock" |
| Status | Frozen / Applied / Verified / Cancelled / etc. |

**Filters:**
- Action type dropdown
- Date range (from/to)
- Actor (admin user)

**Export:** Excel + PDF of filtered audit view.

---

## 5. APIs

### 5.1 Ledger (existing — extend)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/admin/stock/transactions` | Existing. **Extend** to return `productName` (attrs joined). |

No new route. Extend `listCatalogStockTransactions` to include product name.

### 5.2 Operation Audit (new — needed)

The audit events don't exist in a table today. Options:

**Option A (recommended):** Create a new `StockOperationAudit` Prisma model:
```prisma
model StockOperationAudit {
  id          String   @id @default(cuid())
  action      String   // FREEZE_START, FREEZE_END, BULK_ADJUST, CHECK_START, CHECK_VERIFY, CHECK_CANCEL, EXCEL_IMPORT
  sessionRef  String?  // batch id / check session publicId / adjustment batch ref
  actorUserId String
  summary     String   // human-readable summary
  status      String   // FROZEN, APPLIED, VERIFIED, CANCELLED, etc.
  metadata    Json?    // optional extra data (cell count, reason, etc.)
  createdAt   DateTime @default(now())
}
```

**Option B (lighter):** Reuse existing tables — aggregate from `StockMovement` grouped by `referenceId` + `sourceType`. No new table. Less rich but no migration.

Recommend **Option A** if audit is a first-class feature; **Option B** if you want zero schema changes this slice.

**API for audit (if Option A):**
| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/admin/stock/operation-audit` | List audit events (filters: action, from, to, actor, page, limit) |

Auth: admin.

---

## 6. Implementation phases

| Phase | Deliverable | Done when |
|-------|-------------|-----------|
| **P0** | Handoff doc + Tab shell (Ledger / Audit) on page | Tabs switch, empty audit tab |
| **P1** | Ledger: add product name to API + UI column | Product name visible in rows |
| **P2** | Ledger: Excel + PDF export of filtered view | Download matches on-screen |
| **P3** | Audit: decide Option A vs B; implement data source | Audit rows render |
| **P4** | Audit: filters + pagination + export | Full audit tab works |
| **P5** | Polish: empty states, loading skeletons, error handling | Slice complete |

**Do not** rewrite CLIENT-PLAN / DEVELOPER-GUIDE in the implementer PR.

---

## 7. Code touchpoints

| Area | Path |
|------|------|
| Current transactions page (replace) | `app/(admin)/inventory/stock-transactions/page.tsx` |
| Transactions API (extend) | `app/api/admin/stock/transactions/route.ts` |
| Transactions lib (extend) | `app/lib/catalog/catalog-stock-transactions.ts` |
| New audit API (if Option A) | `app/api/admin/stock/operation-audit/route.ts` |
| New audit lib (if Option A) | `app/lib/catalog/stock-operation-audit.ts` |
| Stock overview client (reuse) | `app/lib/admin-stock.ts` |
| Matrix layout | `app/lib/catalog/catalog-matrix.ts` |
| Client stock API | `app/lib/admin-stock.ts` |
| Query hook | `app/lib/modules/stock/query/use-get-catalog-stock-transactions.ts` |

Skills: `drishx-repo`, `drishx-nextjs`, `drishx-client-api`, `drishx-api-auth-audit`, `drishx-prisma`.

---

## 8. Acceptance checklist

### Transaction Ledger tab
- [ ] Ledger table renders with all existing filters (type, date, search)
- [ ] **Product name** column visible (attrs joined, not just SKU)
- [ ] SKU shown as muted secondary text under product name
- [ ] SPH/CYL shown per row
- [ ] Δ colored (+green / −red)
- [ ] Excel export of filtered view
- [ ] PDF export of filtered view
- [ ] Pagination (40/page) works

### Operation Audit tab
- [ ] Tab renders with action type / date / actor filters
- [ ] Session-level rows (one per operation, not per leaf)
- [ ] Columns: When · Action · Session/Range Ref · Actor · Summary · Status
- [ ] Freeze / bulk adjust / check session / import events tracked
- [ ] Excel export of filtered audit view
- [ ] Pagination (30/page) works

### Both
- [ ] Tab switching works without full page reload
- [ ] Admin only; no web/mobile changes
- [ ] No CLIENT-PLAN / DEVELOPER-GUIDE rewrite by implementer

### Non-goals (this slice)
- Security audit logs (those stay in `/audit` sidebar section)
- Stock Transactions redesign of data model (reuse existing)
- Real-time / websocket updates

---

## 9. One-line brief

> Replace Stock Transactions page with tabbed UI: (1) Transaction Ledger — existing per-leaf movements + product name column + Excel/PDF export; (2) Operation Audit — session-level events (freeze, bulk adjust, check session, import) with action/actor/date filters + export. Reuse existing ledger API; new audit table/API (Option A) or aggregate from existing (Option B). Admin only. Implement from **this** file — do not rewrite CLIENT-PLAN / DEVELOPER-GUIDE.
