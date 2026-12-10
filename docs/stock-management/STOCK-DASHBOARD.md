# Stock Dashboard (admin analytics + available-only drill)

**Document type:** Implementation handoff for engineers  
**Status:** Done (shipped / client green-flag Mar 2026) — KPI cards + Top shortage drill; Top selling tab placeholder only  
**Primary surface:** Admin panel only  
**Repos:** `drishx-admin-backend` only (no web/mobile in this slice)

**Related:**
- Power-wise (separate slice): [POWER-WISE-INVENTORY.md](./POWER-WISE-INVENTORY.md)
- Storefront / nav split: [STOREFRONT-CATALOG-AND-NAV-SPLIT.md](./STOREFRONT-CATALOG-AND-NAV-SPLIT.md)
- Stock position math: [CLIENT-PLAN.md](./CLIENT-PLAN.md) §6, [DEVELOPER-GUIDE.md](./DEVELOPER-GUIDE.md) §6.1
- Today's editable hub stays as **Stock Matrix** (`/inventory/stock-matrix`) — do not delete that code

---

## Doc ownership (read first — humans and AI)

**This file** is the implementation brief for **Stock Dashboard**. Implement against **this** doc.

| Who | Original CLIENT-PLAN / DEVELOPER-GUIDE |
|-----|----------------------------------------|
| **Implementing developer / AI** | **Do not rewrite** those originals in the feature PR. Build from this slice. |
| **Doc owner (product lead)** | Syncs living contracts later, slice by slice. |

---

## 0. Why this exists

Client (Naman) wants a **dashboard** that is different from Power-wise:

| Screen | Purpose |
|--------|---------|
| **Power-wise Inventory** | Walk-in / phone: "Do we have this stock?" — read-only 4 states on one range+axis matrix |
| **Stock Dashboard** | Analytics + available-only drill: **cards** (4-state KPIs) + **tables with tabs** (top shortage, top selling, …) → drill into a parent → variant sheet → matrix showing **Available only** per cell |

Power-wise keeps its 4-state matrix (`OH / R / Av / Bl`). Dashboard matrix shows **just Available** (`x` per cell). Run reorder is **not** moved in this slice — Power-wise stays as-is per its own doc.

---

## 1. Locked decisions

| # | Decision |
|---|----------|
| 1 | **Replace** the current `/inventory/stock-dashboard` page entirely (no new route). |
| 2 | **Three levels:** Dashboard (cards + tabs + parent table) → Variant sheet list → Matrix (Available only) |
| 3 | Level 1 = **stat cards** (On-hand · Reserved · Available · Blocked · Active shortages · …) + **tables with tabs** |
| 4 | Table tabs v1: **Top shortage** (active) + **Top selling** (disabled placeholder). No API for Top selling in v1 — tab structure only. |
| 5 | Level 2 = **matrix sheets** of that parent (range+axis) — same grouping as Power-wise / Products / Stock Matrix. Reuse power-wise variant list API. |
| 6 | Level 3 = same catalog matrix shell, but cells show **Available only** — single value `x` per cell. Missing leaf → `0`. Cross/`allowed: false` cells stay `×`. |
| 7 | Matrix cells are **read-only** — no Threshold/Target edit, no Add to Cart, no links back to Stock Matrix for now. |
| 8 | Table rows = **parent rows** with power-wise card columns (On-Hand · Available · Reserved · Active shortages · variant count), modified slightly for a table (add Product name + Family). |
| 9 | **Do not move Run reorder** — Power-wise stays per its own doc; dashboard hosts nothing from Power-wise in this slice. |
| 10 | **Reuse** power-wise backend APIs (`/api/admin/stock/power-wise/*`) — no new backend routes in this slice. |
| 11 | **Admin only** — no web/mobile. |
| 12 | Do not rewrite CLIENT-PLAN / DEVELOPER-GUIDE. |

---

## 2. Where it sits in nav

Under **Stocks** (unchanged nav label):

```
Stocks
  ├── Stock Matrix
  ├── Power-wise Inventory
  ├── Stock Dashboard          ← THIS WORK (replace page)
  └── …
```

---

## 3. Stock math (reuse — do not reinvent)

Same as Dashboard KPIs, Power-wise, and CLIENT-PLAN:

```
available = onHand − reserved − blocked
```

Dashboard Level 3 matrix shows only `available` per cell. The other three values exist in the data (from power-wise API) but are **not displayed** on this screen.

---

## 4. UI overview

Patterns: `AdminPage`, brand tokens, `AdminSelect`, skeletons, lucide. Matrix: reuse `buildCatalogMatrix` layout — **do not** enable Threshold/Target edits, Add to Cart, or export on this screen (keep it focused on Available).

### 4.1 Level 1 — Dashboard page

**Route:** `/inventory/stock-dashboard`

```
┌─────────────────────────────────────────────────────────────┐
│  Stock Dashboard                                        │
│  KPIs + top shortage / top selling analytics                │
├─────────────────────────────────────────────────────────────┤
│  [On-Hand] [Reserved] [Available] [Blocked] [Shortages] …   │  ← stat cards
├─────────────────────────────────────────────────────────────┤
│  Tabs: [Top shortage (active)] [Top selling (disabled)]     │
├─────────────────────────────────────────────────────────────┤
│  Product (attrs) │ Family │ Variants │ On-Hand │ Avail │ R │ Short │  ← parent rows
│  … → Open variants                                          │
└─────────────────────────────────────────────────────────────┘
```

**Stat cards (reuse existing):** On-Hand · Reserved · Available · Blocked · Active Shortages · On Open PO · Stocked Leaves · Catalog Products (from `/api/admin/stock/overview`).

**Table tabs:**
- **Top shortage** (active): parent rows from `productCards`, sorted by `activeShortagesCount` desc, then `totalAvailable` asc. Columns: Product (name + attrs) · Family · Variants · On-Hand · Available · Reserved · Active shortages. Click row → Level 2.
- **Top selling** (disabled v1): tab button present but disabled; no API, no data. Wire later.

**Row click:** `/inventory/stock-dashboard/[productId]`

### 4.2 Level 2 — Variant sheet list

**Route:** `/inventory/stock-dashboard/[productId]`

Same as Power-wise Level 2 — one row per power range + axis sheet. Reuse `fetchPowerWiseVariants`. Columns: Power range · Axis · ADD columns · Eye · Variants · On-hand · Available. Click row → Level 3.

### 4.3 Level 3 — Available-only matrix

**Route:** `/inventory/stock-dashboard/[productId]/[variantId]`

Same catalog matrix shell as Power-wise, but each valid cell shows **only Available**:

```
┌─────────────────────────────────────────────────────────────┐
│  ← Sheets    {range} · Axis · ADD columns summary           │
├─────────────────────────────────────────────────────────────┤
│  Same family sheets as Products / Stock Matrix          │
│  (SPH×CYL stubs; ADD / eye as data columns; colours)        │
│  Cross gap cells = ×                                         │
│                                                             │
│  ┌─────┬──────────────────┬──────────────────┐              │
│  │     │ ADD 1.00         │ ADD 1.50         │              │
│  ├─────┼──────────────────┼──────────────────┤              │
│  │ SPH │ 10               │ 0                │              │
│  │ CYL │                  │                  │              │
│  └─────┴──────────────────┴──────────────────┘              │
└─────────────────────────────────────────────────────────────┘
```

| Behaviour | Detail |
|-----------|--------|
| Read-only | No Threshold/Target inputs; no Add to Cart; no export in v1; no links back to Stock Matrix |
| Cell UI | **Single value** = Available (not `OH / R / Av / Bl`). Missing leaf → `0`. |
| Coverage | Same `buildCatalogMatrix` rules — all ADD/eye variants that share this range+axis |
| Cross/`allowed: false` cells | `×` (no value) |

---

## 5. APIs (reuse — no new routes)

Reuse power-wise backend. No new routes in this slice.

| Method | Path (reused) | Purpose |
|--------|---------------|---------|
| GET | `/api/admin/stock/overview` | Stat cards + `productCards` (parent rows) + `topShortages` |
| GET | `/api/admin/stock/power-wise/products/:productId/variants` | Level 2 sheet list |
| GET | `/api/admin/stock/power-wise/products/:productId/variants/:variantId/matrix` | Level 3 matrix data (cells include available; other states present but not displayed) |

Auth: admin (same as other `/api/admin/stock/*`).

---

## 6. Replace current page

| Today | After |
|-------|--------|
| `app/(admin)/inventory/stock-dashboard/page.tsx` | New dashboard (cards + tabs + parent table) |
| Single route | + `[productId]/page.tsx` + `[productId]/[variantId]/page.tsx` |

Do **not** leave the old leaf-level top-shortages table as default. Replace entirely.

---

## 7. Implementation phases

| Phase | Deliverable | Done when |
|-------|-------------|-----------|
| **P0** | New dashboard page shell: stat cards + tab structure (Top shortage active, Top selling disabled) | Page renders, tabs switch |
| **P1** | Top shortage tab: parent rows from `productCards`, sorted by shortages | Parent table works |
| **P2** | Level 2 variant sheet list page (reuse power-wise variants API) | Can open one sheet |
| **P3** | Level 3 Available-only matrix page (reuse power-wise matrix API) | Available-only cells render |
| **P4** | Polish: empty states, loading skeletons, empty-tab placeholder | Slice complete |

**Do not** rewrite CLIENT-PLAN / DEVELOPER-GUIDE in the implementer PR.

---

## 8. Code touchpoints

| Area | Path |
|------|------|
| Current dashboard (replace) | `app/(admin)/inventory/stock-dashboard/page.tsx` |
| New variant page | `app/(admin)/inventory/stock-dashboard/[productId]/page.tsx` |
| New matrix page | `app/(admin)/inventory/stock-dashboard/[productId]/[variantId]/page.tsx` |
| Available-only matrix panel (new) | `components/catalog/stock-dashboard-matrix-panel.tsx` |
| Power-wise pages (reference, reuse APIs) | `app/(admin)/inventory/power-wise-stock/*` |
| Power-wise client lib (reuse) | `app/lib/admin-power-wise-stock.ts` |
| Stock overview client (reuse) | `app/lib/admin-stock.ts` (`fetchCatalogStockOverview`) |
| Matrix layout | `app/lib/catalog/catalog-matrix.ts` |

Skills: `drishx-repo`, `drishx-nextjs`, `drishx-client-api`.

---

## 9. Acceptance checklist

- [ ] Level 1: stat cards (On-hand · Reserved · Available · Blocked · Active shortages · …) render
- [ ] Level 1: tab bar with **Top shortage** (active) + **Top selling** (disabled v1)
- [ ] Level 1: Top shortage tab shows **parent rows** (not leaf rows) with power-wise card columns
- [ ] Level 1: parent row click → Level 2
- [ ] Level 2: one row per power range + axis sheet (reuse power-wise grouping)
- [ ] Level 3: same catalog matrix as Products / Stock Matrix (ADD columns)
- [ ] Level 3: each valid cell shows **only Available** (single value `x`)
- [ ] Level 3: missing leaf → `0`
- [ ] Level 3: disabled cross cells remain `×`
- [ ] Level 3: no edit / no Add to Cart / no export / no links back
- [ ] Old leaf-level top-shortages table replaced
- [ ] Admin only; no web/mobile changes
- [ ] No CLIENT-PLAN / DEVELOPER-GUIDE rewrite by implementer

### Non-goals (this slice)

- Run reorder on dashboard (stays where it is — not moved)
- Top selling tab API / data (disabled v1)
- Stock Adjustments / Checks / Transactions redesigns
- Threshold/Target bulk row-column (stays on Stock Matrix)
- Export on dashboard matrix (deferred)

---

## 10. One-line brief

> Replace Stock Dashboard with stat cards + tabbed parent tables (Top shortage active, Top selling disabled) → variant sheet list (reuse Power-wise APIs) → Available-only matrix (`x` per cell, missing → `0`, cross ×, read-only, no export/links); admin only; reuse power-wise backend. Implement from **this** file — do not rewrite CLIENT-PLAN / DEVELOPER-GUIDE.
