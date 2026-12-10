# Stock Check & Stock Adjustment (admin ops — combined slice)

**Document type:** Implementation handoff for engineers  
**Status:** Done (shipped / client green-flag Mar 2026) — 3-level Check/Adjustment, freeze cart, shared Excel roundtrip  
**Primary surface:** Admin panel only  
**Repos:** `drishx-admin-backend` only (no web/mobile in this slice)

**Related:**
- Product SoT: [`../product-catalog/`](../product-catalog/)
- Stock position math: [CLIENT-PLAN.md](./CLIENT-PLAN.md) §6, [DEVELOPER-GUIDE.md](./DEVELOPER-GUIDE.md) §6.1
- Nav / Storefront (separate slice): [STOREFRONT-CATALOG-AND-NAV-SPLIT.md](./STOREFRONT-CATALOG-AND-NAV-SPLIT.md)
- Power-wise (separate slice): [POWER-WISE-INVENTORY.md](./POWER-WISE-INVENTORY.md)
- Stock Dashboard: [STOCK-DASHBOARD.md](./STOCK-DASHBOARD.md)
- Today's editable hub stays as **Stock Matrix** (`/inventory/stock-matrix`) — do not delete that code

---

## Doc ownership (read first — humans and AI)

**This file** is the implementation brief for **Stock Check + Stock Adjustment**. Implement against **this** doc.

| Who | Original CLIENT-PLAN / DEVELOPER-GUIDE |
|-----|----------------------------------------|
| **Implementing developer / AI** | **Do not rewrite** those originals in the feature PR. Build from this slice. |
| **Doc owner (product lead)** | Syncs living contracts later, slice by slice. |

---

## 0. Why this exists

Client (Naman) clarified two distinct jobs that share the same find-flow:

| Screen | Purpose |
|--------|---------|
| **Stock Check** | Physical audit: freeze range(s) → download shared Available/Counted Excel (PDF companion) → staff fills Counted offline → import that file on Adjustment Level 2 |
| **Stock Adjustment** | Edit on-hand qty with reason — single cell or bulk row/column — plus **sheet-scoped** Excel import of the Stock Check workbook |

Both use the same `Filter card → Parent list → Variant sheets → Matrix` skeleton. Only the matrix behaviour differs.

### Shared Excel roundtrip (locked)

```
Stock Check L3 ──export xlsx──► Available/Counted matrix workbook
                                      │ staff fills Counted
                                      ▼
Stock Adjustment L2 ──import──► diff vs DB Available → report → adjustments
```

- **One file format** for Check export and Adjustment import (byte-compatible layout).
- Header: row 1 product name (merged, centered); row 2 SKU; row 3 machine meta (`productId`, `variantId`, `groupKey`, `rangeLabel`, `axis`).
- Body: exact `buildCatalogMatrix` geometry; each data column splits into **Available** + **Counted**. Disallowed cells = `×` in both.
- Import lives on **Adjustment Level 2** (per sheet row), not parent Level 1. Reason defaults to `physical_mismatch`.
- Skip cells where Counted is blank or equals current Available; apply only diffs. Return a human-readable report (`label`, before, after, Δ).
- Shared lib: `app/lib/catalog/stock-matrix-workbook.ts`. Check export route: `GET /api/admin/stock/check-export/:productId/:variantId`. Import: `POST /api/admin/stock/adjustments/import` with `file` + `productId` + `variantId`.

### Current code state (what exists today)

| File | What it does today |
|------|--------------------|
| `app/(admin)/inventory/stock-adjustments/page.tsx` | Leaf-level search form + single/bulk queue + history table. **No** matrix browse, no parent/variant flow. |
| `app/(admin)/inventory/stock-checks/page.tsx` | Session list + detail with leaf-level count inputs. **No** matrix browse, no freeze-batch cart, no Excel download. |
| `app/api/admin/stock/adjustments/route.ts` | Create single/bulk adjustments (existing) |
| `app/api/admin/stock/check-sessions/*` | Freeze/check/verify/cancel sessions (existing) |
| `app/lib/admin-stock.ts` | `fetchCatalogStockPowers`, `fetchCatalogStockAdjustments`, `createCatalogStockAdjustmentRequest`, `createBulkCatalogStockAdjustmentsRequest`, check-session helpers |

The **business logic and audit trail already exist**. This slice replaces the **UI shell** to match the new 3-level find-flow and adds matrix download/freeze-batch UX.

---

## 1. Locked decisions

| # | Decision |
|---|----------|
| 1 | **Two separate routes/pages**, same layout skeleton. |
| 2 | **3 levels:** Filter + parent list → Variant sheet list → Matrix |
| 3 | Level 1 = big attribute filter card (Family/Base/Material/Index/Coating/Color/Diameter/Progressive + text search) + parent list rows |
| 4 | Level 2 = one row per power range + axis sheet (same grouping as Power-wise/Dashboard) |
| 5 | Level 3 matrix = same catalog matrix shell (SPH×CYL stubs + ADD columns) |
| 6 | **Stock Check matrix cells:** Available only (live) + blank actual column for download (`x / _`). Cross/`allowed: false` cells = `×`. |
| 7 | **Stock Adjustment matrix cells:** Available (live, read-only reference) + editable on-hand input. No per-cell reason text. |
| 8 | **Freeze cart (sheet-scoped):** Level 2 Add to cart → localStorage staging → Freeze cart page freezes each sheet as its own server session (`productId` + `groupKey` + `seedVariantId`). States: `OPEN` → `RESOLVING` → `VERIFIED`, or `CANCELLED`. Excel zip optional. No TTL. Floating bubble when staging or active freezes exist. Freeze needs existing `LensProductPower` leaves; on `NO_LEAVES`, freeze cart offers **Create those leaves** (ensure API materializes allowed cells at qty 0 — not part of freeze start). |
| 9 | **Stock Adjustment edit modes:** (a) single cell click → type qty + reason → save; (b) bulk row/column select → one reason + qty → applies to all selected cells; (c) **sheet-scoped Excel import** of the shared Stock Check Available/Counted workbook on Level 2 |
| 10 | **Reason:** one reason per save action (not per cell). Import reason = `physical_mismatch`. |
| 11 | **Audit:** each leaf change creates an audited adjustment record (qty before → after, reason, user, timestamp). |
| 12 | **Finance link:** deferred (not this phase). |
| 13 | **Admin only** — no web/mobile. |
| 14 | Reuse existing APIs (`/api/admin/stock/adjustments`, `/api/admin/stock/check-sessions/*`, power-wise matrix APIs). |

---

## 2. Where it sits in nav

Under **Stocks**:

```
Stocks
  ├── Stock Matrix
  ├── Power-wise Inventory
  ├── Stock Dashboard / Audit
  ├── Stock Adjustments          ← THIS WORK (replace page)
  ├── Stock Checks               ← THIS WORK (replace page)
  └── …
```

---

## 3. Stock math (reuse — do not reinvent)

Same as Dashboard / Power-wise / CLIENT-PLAN:

```
available = onHand − reserved − blocked
```

Stock Check matrix shows only `available` (live) per cell.  
Stock Adjustment matrix shows `available` as reference + editable on-hand.

---

## 4. UI overview

### 4.1 Level 1 — Filter card + parent list (both modules)

**Routes:** `/inventory/stock-adjustments` and `/inventory/stock-checks`

```
┌─────────────────────────────────────────────────────────────────────┐
│  Stock Adjustments  (or Stock Checks)                               │
│  Modify on-hand quantities  (or Physical stock count)                │
├─────────────────────────────────────────────────────────────────────┤
│  ┌── FILTER CARD ────────────────────────────────────────────────┐  │
│  │  Search products…                                              │  │
│  │  Family ▾  Base ▾  Material ▾  Index ▾  Coating ▾              │  │
│  │  Color ▾  Diameter ▾  Progressive type ▾                       │  │
│  └────────────────────────────────────────────────────────────────┘  │
├─────────────────────────────────────────────────────────────────────┤
│  Parent rows (table) → Open sheets                                  │
│  Floating freeze-cart bubble (when staging or OPEN/RESOLVING > 0)   │
└─────────────────────────────────────────────────────────────────────┘
```

**Parent list columns:** Product (name + attr line) · Family · **Sheets** · On-Hand · Available · Reserved · Active shortages · Open sheets →.

**Filter card:** same attribute set as Power-wise Level 1 + text search. `shortageOnly` toggle optional.

**Freeze entry:** Level 2 **Add to freeze cart** (not product-wide select). Bubble → `/inventory/stock-checks/freeze-cart`.

### 4.2 Level 2 — Variant sheet list (both modules)

**Routes:** `/inventory/stock-adjustments/[productId]` and `/inventory/stock-checks/[productId]`

Same as Power-wise Level 2 — one row per power range + axis sheet. Columns: Power range · Axis · ADD · Eye · Variants · On-hand · Available · **Add to cart** / status · Open matrix →.

Click Open matrix → Level 3. Sheets already `OPEN`/`RESOLVING` cannot be re-staged.

### 4.3 Level 3 — Stock Check matrix

**Route:** `/inventory/stock-checks/[productId]/[variantId]`

```
┌─────────────────────────────────────────────────────────────────────┐
│  ← Sheets    {range} · Axis · ADD columns summary                   │
│  Status: [Frozen 2026-11-30 10:00]  or  [Not frozen]              │
│  [ Freeze this sheet ]  [ Unfreeze ]  [ Download Excel ]  [ PDF ]  │
├─────────────────────────────────────────────────────────────────────┤
│  Cells: Available (live) / blank actual                             │
│  Cross gap cells = ×                                                │
│                                                                     │
│  ┌─────┬──────────────────┬──────────────────┐                      │
│  │     │ ADD 1.00         │ ADD 1.50         │                      │
│  ├─────┼──────────────────┼──────────────────┤                      │
│  │ SPH │ 10 / _           │ 0 / _            │                      │
│  │ CYL │                  │                  │                      │
│  └─────┴──────────────────┴──────────────────┘                      │
└─────────────────────────────────────────────────────────────────────┘
```

| Behaviour | Detail |
|-----------|--------|
| Read-only | No edit on screen |
| Cell UI | `available / _` (Available live + blank actual slot) |
| Missing leaf | `0 / _` |
| Cross/`allowed: false` | `×` |
| Freeze | Freeze this range+axis sheet (snapshot on-hand). Show "Frozen" badge + timestamp. Unfreeze available. |
| Download | Excel = shared Available/Counted matrix workbook (`stock-check-{sku}-{date}.xlsx`). PDF companion uses `available / _` text cells. |
| Roundtrip | Staff fills Counted in Excel; admin imports that file on **Adjustment Level 2** for the same sheet |

**Freeze batch flow (Level 1):**
1. Select multiple parents/variant sheets via checkboxes
2. Click "Freeze selected" → creates a freeze batch (snapshot on-hand for all selected leaves)
3. Download all sheets (Excel/PDF) for the batch
4. Staff counts offline (Excel optional)
5. Admin opens Verify… on freeze cart: Cancel / Verify same / Change manually / Import Excel
6. Manual or Import moves session to `RESOLVING`; Adj/import allowed with `freezeSessionId`; then **Complete freeze**

### 4.4 Level 3 — Stock Adjustment matrix

**Route:** `/inventory/stock-adjustments/[productId]/[variantId]`

```
┌─────────────────────────────────────────────────────────────────────┐
│  ← Sheets    {range} · Axis · ADD columns summary                   │
│  [ Bulk select ]  12 selected   New qty: [___]  Reason: […]  Save  │
├─────────────────────────────────────────────────────────────────────┤
│  Cells: Av: x (muted) + editable on-hand input                     │
│  Cross gap cells = ×                                                │
│                                                                     │
│  ┌─────┬──────────────────┬──────────────────┐                      │
│  │     │ ADD 1.00         │ ADD 1.50         │                      │
│  ├─────┼──────────────────┼──────────────────┤                      │
│  │ SPH │ Av:10 [ 5___ ]   │ Av:0  [____]    │                      │
│  │ CYL │                  │                  │                      │
│  └─────┴──────────────────┴──────────────────┘                      │
└─────────────────────────────────────────────────────────────────────┘
```

| Behaviour | Detail |
|-----------|--------|
| Read-only ref | `Av: x` shown as muted text per cell |
| Editable | Input field per valid cell for new on-hand qty |
| Selection | Same pattern as Stock Matrix: **Bulk select** toggle → click cell / SPH row stub / ADD column header to toggle; Done selecting clears multi-select. Outside bulk select, type qty in cells and Save those dirty cells. |
| Save (single) | One adjustment record per selected cell (qty before → after, reason) |
| Save (bulk row/col) | N adjustment records, same reason for all |
| Leaf identity | Adj L3 save and Excel import both resolve by `variantId + sph + cyl` (server upsert if missing). Freeze still needs existing leaves (ensure API). |
| After save | Cell shows new Available, selection clears, toast with count |
| Export | Excel/PDF: shared matrix shell + **Available only** per cell (reference dump; not the Check Available\|Counted roundtrip file) |
| Import | **Level 2 only:** upload filled Stock Check Available/Counted workbook for that sheet → skip unchanged → apply diffs as `physical_mismatch` → show report |

**History section (below matrix):** adjustment history table (ID, When, Leaf, Before, Δ, After, Reason) — reused from existing page.

---

## 5. APIs

Reuse adjustment/check-session + power-wise matrix APIs, plus the shared Check↔Adj Excel routes.

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/admin/stock/power-wise/products` | Parent stock cards (Level 1) |
| GET | `/api/admin/stock/power-wise/products/:productId/variants` | Level 2 sheet list |
| GET | `/api/admin/stock/power-wise/products/:productId/variants/:variantId/matrix` | Level 3 matrix data |
| GET | `/api/admin/stock/check-export/:productId/:variantId?format=xlsx\|pdf` | Shared Available/Counted workbook (or PDF companion) |
| POST | `/api/admin/stock/check-export/zip` | Zip of per-sheet Available/Counted workbooks (`sheets: [{ productId, variantId }]`) |
| POST | `/api/admin/stock/adjustments/import` | Sheet-scoped import (`file` + `productId` + `variantId` + optional `freezeSessionId` when RESOLVING) |
| POST | `/api/admin/stock/adjustments` | Create single/bulk adjustments; pass `freezeSessionId` while RESOLVING |
| GET | `/api/admin/stock/adjustments` | Adjustment history (existing) |
| POST | `/api/admin/stock/check-sessions` | Sheet freeze: `{ productId, seedVariantId }` or batch `{ sheets: [{ productId, variantId }] }` |
| POST | `/api/admin/stock/sheet-leaves/ensure` | Materialize missing **matrix-allowed** SPH×CYL leaves for a sheet at qty/thresholds 0 (`{ productId, variantId, preview? }`). Not part of freeze start — used when freeze returns `NO_LEAVES`. |
| GET | `/api/admin/stock/check-sessions?activeOnly=1` | List OPEN+RESOLVING (bubble + freeze cart) |
| GET | `/api/admin/stock/check-sessions/:id` | Session detail (existing) |
| POST | `/api/admin/stock/check-sessions/:id/resolve` | OPEN → RESOLVING |
| POST | `/api/admin/stock/check-sessions/:id/complete` | RESOLVING → VERIFIED |
| POST | `/api/admin/stock/check-sessions/:id/verify-same` | OPEN → VERIFIED (no qty change) |
| POST | `/api/admin/stock/check-sessions/:id/cancel` | Cancel + unfreeze (OPEN or RESOLVING) |
| POST | `/api/admin/stock/check-sessions/:id/counts` | Employee count path (legacy; keep) |
| POST | `/api/admin/stock/check-sessions/:id/verify` | Legacy verify+adjust (keep) |

Auth: admin (same as other `/api/admin/stock/*`).

**Client helpers:**
- `downloadStockCheckCountExport`, `importStockCheckCountWorkbookRequest`
- `fetchCatalogStockPowers`, `fetchCatalogStockAdjustments`
- `createCatalogStockAdjustmentRequest`, `createBulkCatalogStockAdjustmentsRequest`
- Check-session helpers: `fetchCatalogStockCheckSessions`, `startCatalogStockCheckRequest`, `cancelCatalogStockCheckRequest`, …
- `ensureCatalogSheetLeavesRequest` — preview/create missing allowed leaves after `NO_LEAVES`

---

## 6. Implementation phases

| Phase | Deliverable | Done when |
|-------|-------------|-----------|
| **P0** | Handoff doc + Level 1 filter card + parent list for both modules | Pages render with filter + parent rows |
| **P1** | Level 2 variant sheet list for both (reuse power-wise API) | Can open one sheet |
| **P2** | Stock Check Level 3: Available/blank matrix + shared Available/Counted Excel/PDF | Download is roundtrip workbook |
| **P3** | Sheet freeze cart: staging localStorage, bubble, freeze-cart page, RESOLVING, verify dialog, zip | Sheet-scoped freeze/complete works |
| **P4** | Stock Adjustment Level 3: single-cell edit + save (audited record) | Single adjustment record created |
| **P5** | Stock Adjustment: bulk row/column select + multi non-contiguous + bulk save | Multi-record save works |
| **P6** | Stock Adjustment: Excel export (shared shell + Available only) | Export matches on-screen Available |
| **P7** | Stock Adjustment L2: import shared Check workbook + diff report | Import applies only changed cells |
| **P8** | Polish: empty states, loading skeletons, error handling, history table | Slice complete |

**Do not** rewrite CLIENT-PLAN / DEVELOPER-GUIDE in the implementer PR.

---

## 7. Code touchpoints

| Area | Path |
|------|------|
| Current adjustments page (replace) | `app/(admin)/inventory/stock-adjustments/page.tsx` |
| Current checks page (replace) | `app/(admin)/inventory/stock-checks/page.tsx` |
| New adjustment variant page | `app/(admin)/inventory/stock-adjustments/[productId]/page.tsx` |
| New check variant page | `app/(admin)/inventory/stock-checks/[productId]/page.tsx` |
| New adjustment matrix page | `app/(admin)/inventory/stock-adjustments/[productId]/[variantId]/page.tsx` |
| New check matrix page | `app/(admin)/inventory/stock-checks/[productId]/[variantId]/page.tsx` |
| Available/blank matrix panel (check) | `components/catalog/stock-check-matrix-panel.tsx` |
| Editable matrix panel (adjustment) | `components/catalog/stock-adjustment-matrix-panel.tsx` |
| Power-wise pages (reference, reuse APIs) | `app/(admin)/inventory/power-wise-stock/*` |
| Power-wise client lib (reuse) | `app/lib/admin-power-wise-stock.ts` |
| Stock overview client (reuse) | `app/lib/admin-stock.ts` |
| Matrix layout | `app/lib/catalog/catalog-matrix.ts` |
| Shared Check↔Adj workbook | `app/lib/catalog/stock-matrix-workbook.ts` |
| Check count export | `app/lib/catalog/stock-check-count-export.ts` + `app/api/admin/stock/check-export/...` |
| Check count import | `app/lib/catalog/stock-check-count-import.ts` + `app/api/admin/stock/adjustments/import` |
| Adjustment API | `app/api/admin/stock/adjustments/route.ts` |
| Check session APIs | `app/api/admin/stock/check-sessions/*` |

Skills: `drishx-repo`, `drishx-nextjs`, `drishx-client-api`, `drishx-api-auth-audit`.

---

## 8. Acceptance checklist

### Stock Check
- [x] Level 1: filter card + parent list (no product-wide freeze toolbar)
- [x] Level 2: Add to freeze cart per sheet; disable when OPEN/RESOLVING
- [x] Freeze cart page: staging Freeze all, OPEN Verify…, RESOLVING Complete
- [x] Verify dialog: Cancel / Verify same / Change manually / Import Excel
- [x] Floating bubble when staging or active freezes > 0
- [x] Official multi-sheet Excel zip + UI lock during download
- [x] Level 3: sheet-scoped freeze badge + Cancel freeze (not product-wide)
- [x] Level 3: Excel = shared Available/Counted workbook; PDF companion `available / _`
- [x] Admin only; no web/mobile changes
- [x] No TTL / expiry jobs on freeze sessions

### Stock Adjustment
- [ ] Level 1: filter card + parent list (no freeze; **no** parent bulk SKU import)
- [x] Level 2: one row per range+axis sheet + **Import** (shared Check workbook) + diff report
- [ ] Level 3: Available (muted) + editable on-hand input per cell
- [x] Level 3: edit cell qty + Save dirty cells (audited)
- [x] Level 3: Bulk select (Stock Matrix pattern) — cell / row / column toggle
- [x] Level 3: bulk New qty + one reason per save
- [x] Level 3: one reason input per save action (not per cell)
- [x] Level 3: Excel export (shared shell + Available only per cell)
- [x] Level 2: Excel import rejects product/SKU/group mismatch; skips equal Available; applies diffs as `physical_mismatch`
- [ ] Level 3: history table below matrix (ID, When, Leaf, Before, Δ, After, Reason)
- [ ] Admin only; no web/mobile changes

### Shared workbook
- [x] Build → parse roundtrip preserves Available; Counted blank on export
- [x] Import plan: skip-when-equal / apply-when-diff
- [x] Meta mismatch rejection

### Both
- [ ] No CLIENT-PLAN / DEVELOPER-GUIDE rewrite by implementer

### Non-goals (this slice)
- Finance integration for bulk purchases (deferred)
- Stock Transactions redesign
- Threshold/Target bulk row-column (stays on Stock Matrix)
- Run reorder (stays on Stock Dashboard)

---

## 9. One-line brief

> Shared filter → sheets → matrix. Stock Check: Available/blank + **sheet freeze cart** (local staging → server OPEN/RESOLVING/VERIFIED, verify dialog, optional Excel zip, no TTL). Stock Adjustment: editable on-hand + bulk select + L2 import of Check Excel (`freezeSessionId` while RESOLVING); audited per leaf; admin only. Implement from **this** file — do not rewrite CLIENT-PLAN / DEVELOPER-GUIDE.
