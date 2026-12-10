# Stock management & procurement — Developer guide

**Companion:** [CLIENT-PLAN.md](./CLIENT-PLAN.md) (product contract — do not contradict without updating both)  
**Catalog:** [../product-catalog/DEVELOPER-GUIDE.md](../product-catalog/DEVELOPER-GUIDE.md) + [CLIENT-PLAN.md](../product-catalog/CLIENT-PLAN.md)  
**Notes:** [../stock-management-notes.md](../stock-management-notes.md)  
**Legacy tracker:** [../remaining-work.md](../remaining-work.md) → RW-08 (keep **rules**; identity = catalog stock leaf)  
**Slice specs:** Storefront / Power-wise / Dashboard / Check-Adjustment / Transactions docs in this folder  
**Status:** Synced to **shipped code** (client green-flag Mar 2026). S1–S5 + Storefront nav are in production use; optional polish listed under §7.

**Repos:** `drishx-admin-backend` (shop browse also `drishx-web-app` + `drishx-mobile-app` for Storefront)  
**Data note:** Prefer clean identity under catalog; dual-write to legacy lens rows only if shop/orders still require `lensType`+`lensId` until buy/detail cutover.

**Locked stock identity:** `(lensProductVariantId, sph, cyl)` — axis / ADD / eye / parent attrs / range come from the variant (+ parent). Do **not** key stock by parent + duplicated optical dims.

**Source of truth:** multi-layer catalog (`LensProduct` / variants / `catalog-matrix.ts` + `CatalogMatrixPanel`). Catalog detail (`/inventory/products-catalog/[id]`) stays **setup / read-only** for live triad edit; ops edit at **`/inventory/stock-matrix/[id]`** (Cross Style B `allowed: false` → disabled ×). Legacy grid remains at `/inventory/stock-matrix/legacy` — do not extend.

---

## 0. How to use this doc

1. Read **CLIENT-PLAN.md** for the product experience.  
2. Read **product-catalog** docs for parent / variant / matrix shell.  
3. For screen-level UX, prefer the **slice handoff** docs; this guide is the code map + rules.  
4. **Reuse** PO / receive / open-power-lock / Confirm-only post — do not rewrite from scratch.  
5. Follow `drishx-api-auth-audit`, `drishx-client-api`, `drishx-prisma`.  
6. Never add a free-edit `quantity` field in UI. Stock moves only via audited events (CLIENT-PLAN §5).  
7. New work: extend catalog leaf FKs — do not revive legacy `lensType`+`lensId` as SoT.

---

## 1. Target architecture

```
LensFamily / Base / Material? / Index? / Coating? / Color? / Diameter? / ProgressiveType?
                    │
                    ▼
              LensProduct                 (parent — attrs only)
                    │ 1 → many
                    ▼
           LensProductVariant             (sellable: range × axis? × ADD? × eye? · SKU)
                    │ 1 → many (lazy)
                    ▼
           LensProductPower               (stock leaf — shipped)
              @@unique([lensProductVariantId, sph, cyl])
              quantity, blockedQty, minStock, targetStock
                    │
        ┌───────────┼───────────┬──────────────┐
        ▼           ▼           ▼              ▼
  StockMovement  Reorder on   PO Line      CatalogStockAdjustment
  (ledger)       LensProduct  + Receipt    + CheckSession
                 Power        + OpenPOLock
```

Also: **StorefrontCard** (+ pin/exclude overrides) for shop presentation — not stock qty.

**Warehouse v1:** `warehouseCode = "MAIN"` (already on PO / receipt).

**Lazy leaves:** Parent matrix renders every 0.25 cell covered by sibling variants (same `buildCatalogMatrix` coverage). Cross Style B: gap-fail cells stay on the sheet as `allowed: false` — no leaf, no triad edit. Missing `LensProductPower` on an allowed cell → display current `0`. Insert/update leaf on first adjustment, Confirm Receipt, threshold/target save, or sheet ensure-leaves.

**Labels:** Resolve `variant → product` for parent attrs; use `variant.skuCode` / `name` + SPH/CYL (+ variant.axis / addition / eye) on PO, power-wise, and adjustment screens.

---

## 2. What exists in code (shipped map)

### 2.1 Catalog + Storefront

| Area | Path |
|------|------|
| `LensProduct` + `LensProductVariant` + `LensProductPower` + attributes | `prisma/schema.prisma` |
| Admin catalog UI | `/inventory/attributes`, `/inventory/products-catalog`, `/new`, `/[id]`, `/variants/[id]` |
| Catalog APIs | `/api/admin/catalog/attributes/*`, `/api/admin/catalog/power-ranges/*`, `/api/admin/catalog/lens-products/*` |
| Matrix shell | `app/lib/catalog/catalog-matrix.ts`, `CatalogMatrixPanel` |
| Storefront Catalog UI | `/inventory/storefront-catalog` |
| Storefront APIs | `/api/admin/storefront/**`, `/api/storefront/cards|products|facets` |
| Storefront migrate | `app/lib/storefront/migrate-from-catalog-product-lines.ts`, `scripts/migrate-storefront-cards-from-legacy.ts` |
| Shop browse | `drishx-web-app` + `drishx-mobile-app` → storefront APIs |

### 2.2 Stocks ops UI

| Area | Path |
|------|------|
| Stock Matrix hub + Run reorder | `app/(admin)/inventory/stock-matrix/page.tsx` |
| Live triad matrix | `app/(admin)/inventory/stock-matrix/[id]/page.tsx` |
| Power-wise (3-level + export) | `app/(admin)/inventory/power-wise-stock/**` |
| Stock Dashboard | `app/(admin)/inventory/stock-dashboard/**` |
| Stock Adjustments | `app/(admin)/inventory/stock-adjustments/**` |
| Stock Checks + freeze cart | `app/(admin)/inventory/stock-checks/**`, `freeze-cart/page.tsx` |
| Stock Transactions ledger | `app/(admin)/inventory/stock-transactions/page.tsx` |
| Legacy grid (do not extend) | `app/(admin)/inventory/stock-matrix/legacy/` |

### 2.3 Stock / procurement APIs & libs

| Area | Path |
|------|------|
| Power-wise / overview / matrix | `/api/admin/stock/power-wise/**`, `/api/admin/stock/overview`, powers/rules |
| Adjustments + Check Excel | `/api/admin/stock/adjustments/**`, `/api/admin/stock/check-export/**`, check-sessions |
| Sheet ensure leaves | `/api/admin/stock/sheet-leaves/ensure` |
| Transactions | `/api/admin/stock/transactions` |
| Reorder | `/api/admin/stock/reorder-check` |
| PO / receipts / cart | `/api/procurement/**`, `app/(admin)/procurement/**` |
| Supplier → catalog maps | `app/lib/supplier-catalog-map.ts`, `/api/procurement/suppliers/[id]/product-aliases/**`, `.../phrase-maps/**` — see [SUPPLIER-CATALOG-MAPPING.md](./SUPPLIER-CATALOG-MAPPING.md) |
| Shared workbook | `app/lib/catalog/stock-matrix-workbook.ts`, `stock-check-count-export.ts` / import |
| Position / rules | `app/lib/catalog/power-wise-stock*.ts`, `procurement-rules.ts` |
| Sidebar | `components/admin-sidebar.tsx` — Stocks / Procurement / Inventory |

### 2.4 Identity (resolved)

| Was (legacy) | Now (shipped) |
|--------------|---------------|
| `lensType` + `lensId` as stock SoT | **`lensProductPowerId`** = variant + sph + cyl |
| String-group stock matrix | **`LensProduct`** parent Stock Matrix |
| Display-only catalog matrix | Live C / T / Target on Stock Matrix `[id]` |
| Flat product language | Parent attrs + **variants**; SKU on variant; stock on cell |
| Scattered modules | Stocks / Procurement / Inventory nav |

**Still dual-path where needed:** some order/shop flows may still touch legacy leaves until buy/detail cutover — keep bridges; do not invent a new parent-only optical unique key.

---

## 3. Schema (shipped — keep extending carefully)

### 3.1 `LensProductPower` (shipped — semantics fixed)

```prisma
model LensProductPower {
  id                    String   @id @default(cuid())
  lensProductVariantId  String
  lensProductVariant    LensProductVariant @relation(...)
  /// Exact cell inside the variant’s power range (0.25 grid)
  sph                   Decimal  @db.Decimal(6, 2)
  cyl                   Decimal  @db.Decimal(6, 2)
  quantity              Int      @default(0)   // on hand
  /// reserved: derive from open orders OR store — pick one and document in code
  blockedQty            Int      @default(0)   // discrepancy hold until Admin adjusts
  minStock              Int      @default(0)   // threshold
  targetStock           Int      @default(0)
  /// Optional bridge while shop still uses legacy leaves
  legacyLensType        LensType?
  legacyLensId          String?
  createdAt             DateTime @default(now())
  updatedAt             DateTime @updatedAt

  @@unique([lensProductVariantId, sph, cyl])
  @@index([lensProductVariantId])
  @@index([legacyLensType, legacyLensId])
}
```

**Do not** put `add` / `axis` / `eye` on the leaf for identity — they live on `LensProductVariant`. Denormalize for query/display only if a list screen needs it without joins (optional later).

Add `powers LensProductPower[]` on `LensProductVariant`.

### 3.2 Related models (in schema)

| Model | Notes |
|-------|--------|
| `LensProductPower` | Also `preferredSupplierId`, `weightedAverageCost` |
| `PurchaseOrderLine` | `lensProductVariantId`, `lensProductPowerId`, `sph`, `cyl` |
| `OpenPurchaseOrderPower` | Lock by `lensProductPowerId` |
| `GoodsReceiptLine` | Same leaf FK |
| `ReorderRule` | Legacy-only (`lensType` + `lensId`); catalog threshold/target live on `LensProductPower` |
| `ProcurementRequest` | `lensProductPowerId` + `supplierId` |
| `StockMovement` | Prefer `lensProductPowerId`; legacy columns only if dual-writing |
| `CatalogStockAdjustment` | Audited ± with reason |
| `CatalogStockCheckSession` / `Line` | Freeze + count / verify |

### 3.3 Leaf creation

1. Create leaves under variants as ops use them (lazy).  
2. Leave legacy lens `quantity` alone until shop cutover.  
3. Optional dual-write leaf ↔ legacy row via `legacyLensId` if shop still needs it.

### 3.4 Catalog attribute lock (hook)

When parent-attr edit is introduced: if any variant of the parent has related `LensProductPower` with activity (or any orders), reject parent attr changes. See product-catalog CLIENT-PLAN §6.7.

---

## 4. APIs (shipped + reuse)

### 4.1 Catalog stock

| Method | Path | Purpose |
|--------|------|---------|
| GET/PATCH | catalog lens-product matrix / rules routes | Family sheets + current/min/target; upsert leaf by variantId+sph+cyl |
| GET | `/api/admin/stock/power-wise/products` (+ variants, matrix, export) | Power-wise + Dashboard drill data |
| GET | `/api/admin/stock/powers` · `/powers/:id` · `/powers/:id/rules` | Leaf list / position / threshold-target |
| GET | `/api/admin/stock/transactions` | Movement ledger |
| POST/GET | `/api/admin/stock/adjustments` (+ import, sheet export) | Controlled adjust + Check workbook import |
| GET | `/api/admin/stock/overview` | Dashboard KPIs / shortages / cards |
| * | `/api/admin/stock/check-sessions/**` · `check-export/**` | Freeze / verify / Excel zip |
| POST | `/api/admin/stock/reorder-check` | Manual Run reorder (§6.1) |
| POST | `/api/admin/stock/sheet-leaves/ensure` | Materialize allowed leaves at qty 0 |
| * | `/api/storefront/**` · `/api/admin/storefront/**` | Cards / membership / facets |
| * | `/api/procurement/requests` · purchase-orders · receipts | Cart + PO + Confirm Receipt |

Matrix builders reuse `buildCatalogMatrix` so SV/KT/V2 sheet layout stays identical across Stock Matrix / Power-wise / Dashboard / Check / Adjustment.

### 4.2 Procurement (do not fork)

- Lines / locks / receipt lines use `lensProductPowerId` (+ variant/sph/cyl as needed)  
- Confirm Receipt: accepted qty only → leaf `quantity` + `StockMovement`  
- Open PO lock prevents second requirement for the same leaf  

### 4.3 Client wrappers

- `app/lib/admin-stock.ts`, `admin-power-wise-stock.ts`, `admin-storefront.ts`, `admin-procurement.ts`, `admin-lens-catalog.ts`

---

## 5. Admin UI & navigation (shipped)

Sidebar groups in `components/admin-sidebar.tsx`:

| Screen | Route | Spec |
|--------|-------|------|
| **Stock Dashboard** | `/inventory/stock-dashboard` | KPIs + Top shortage → Available-only matrix ([STOCK-DASHBOARD.md](./STOCK-DASHBOARD.md)) |
| **Power-wise Inventory** | `/inventory/power-wise-stock` | 3-level read-only OH/R/Av/Bl + Excel/PDF ([POWER-WISE-INVENTORY.md](./POWER-WISE-INVENTORY.md)) |
| **Stock Matrix** | `/inventory/stock-matrix` | Parent cards; **Run reorder**; Active shortages filter |
| **Stock Matrix (live)** | `/inventory/stock-matrix/[id]` | Editable Current/Threshold/Target; bulk select; Add to Cart |
| **Stock Adjustments** | `/inventory/stock-adjustments` | 3-level matrix edit + import ([STOCK-CHECK-ADJUSTMENT.md](./STOCK-CHECK-ADJUSTMENT.md)) |
| **Stock Checks** | `/inventory/stock-checks` (+ `freeze-cart`) | Freeze cart + export/verify |
| **Stock Transactions** | `/inventory/stock-transactions` | Movement ledger ([STOCK-TRANSACTIONS.md](./STOCK-TRANSACTIONS.md)) |
| **Storefront Catalog** | `/inventory/storefront-catalog` | Filters + pin/exclude ([STOREFRONT-CATALOG-AND-NAV-SPLIT.md](./STOREFRONT-CATALOG-AND-NAV-SPLIT.md)) |
| **Products & catalog** / **Attributes** | `/inventory/products-catalog`, `/inventory/attributes` | SoT create/edit |
| **Procurement Cart** | `/procurement/requests` | Multi-product shortage cart → supplier PO |
| **Purchase Orders** / **Suppliers** | `/procurement/purchase-orders`, `/procurement/suppliers` | Lifecycle + vendors |

### 5.1 Power matrix
- Live triad on Stock Matrix `[id]` only; Products & catalog parent stays setup-oriented.  
- Missing leaf → Current `0`. Cross gap-fail → ×.  
- Bulk Threshold/Target + Add to Cart on Stock Matrix sheets.

### 5.2 Procurement cart
- Queue at `/procurement/requests`; group by supplier; one multi-line PO.

**UI styles:** `AdminPage`, brand tokens, `AdminSelect`, shared matrix panels — no separate visual system.

---

## 6. Behaviour rules (must preserve)

From RW-08 / CLIENT-PLAN — do not regress:

1. Manual Run reorder only; consolidated queue; draft editable before approve.  
2. Leaf-wise stock truth; variant/range for grouping/bills/SKU label.  
3. Current not free-editable.  
4. Open PO → no second PO for same leaf; expose **incoming** on UI/API.  
5. On-hand posts: Confirm Receipt (**accepted** only) + Stock Adjustment / stock check + pack deduct + return/reversal. Available also changes via reserve/release / blocked. Never free-edit qty.  
6. Close outstanding with reason list.  
7. Incoming = outstanding qty on open PO lines for that leaf.  
8. Reorder math per **§6.1** (available + incoming; never double-count reserved).  
9. Reject adjustments that would make available < 0.  
10. Stock check: Employee API must **not** return system qty; Admin verifies.  
11. Open count session → **freeze** stock mutations on those leaves until complete.  
12. Pick short → blocked/discrepancy until Admin adjusts.  
13. Full audit on every stock-affecting mutation.  
14. Two variants that cover similar powers remain **separate** leaves (keyed by `variantId`).

Client follow-ons: [CLIENT-FOLLOW-ONS.md](./CLIENT-FOLLOW-ONS.md) — full order/returns/finance UX after stock.

### 6.1 Reorder calculation (implement exactly)

Align with [CLIENT-PLAN §8.1](./CLIENT-PLAN.md). Existing helpers in `app/lib/procurement-rules.ts` already use:

- gate: `available <= minStock` (`isAtOrBelowMinimum`)
- need: `required = trunc(targetStock - available - incoming)` (`computeRecommendedQuantity` base)

**Definitions (stock leaf):**

```
available = onHand - reserved - blocked
incoming  = sum(outstanding open-PO qty for this leaf)   // OPEN / SENT / PARTIALLY_RECEIVED
```

**Run reorder per leaf:**

```
if openPoExists(leaf):
  skipNewRequirement = true   // still return position for UI
else if available <= threshold:
  required = max(0, target - available - incoming)
  required = max(required, max(0, unreservedShortage - incoming))
  // NEVER add `reserved` into required
  enqueue consolidated queue with required
else:
  skip
```

**Code touchpoints:** `procurement-rules.ts`, `/api/admin/stock/reorder-check`, `OpenPurchaseOrderPower` (`lensProductPowerId`), Stock Matrix hub Run reorder + incoming on PO/cart UIs.

---

## 7. Phases (status)

| Phase | Outcome | Status |
|-------|---------|--------|
| **S1** | Live Stock Matrix C/T/Target on `LensProductPower` | **Shipped** |
| **S2** | Adjustments + movements + negative-available guard | **Shipped** |
| **S2b** | Stock Check freeze cart + Excel roundtrip + verify | **Shipped** |
| **S3** | PO / Confirm Receipt on catalog leaf | **Shipped** |
| **S4** | Dashboard, Power-wise, reserved/blocked, Run reorder on Stock Matrix hub | **Shipped** |
| **S5** | Reports + polish; pick-discrepancy blocked | **Mostly shipped** (continue as needed) |
| — | Storefront Catalog + nav + shop browse | **Shipped** (buy/detail cutover = follow-on) |

**Optional next (not blocking client green-flag):** Transactions product-name column, Excel/PDF export, Operation Audit tab; Top selling dashboard data; further report polish.

---

## 8. Testing checklist

Regression checklist (client green-flagged current admin; keep green):

- [x] Matrix cell coverage matches catalog family sheets; missing leaf shows 0 current  
- [x] Leaf unique on `(variantId, sph, cyl)`; axis/ADD/eye not required on leaf row  
- [x] Cannot PATCH quantity directly via a public “set qty” admin field  
- [x] Adjustment: before/after + reason + actor; available cannot go negative  
- [x] Frozen leaves reject concurrent stock posts  
- [x] Confirm Receipt posts accepted only; rejected stays out  
- [x] Confirm Receipt idempotent (`confirmationKey`)  
- [x] Second PO for same leaf while open → rejected  
- [x] Reorder: `required = max(0, target - available - incoming)` (+ unreserved shortage max); reserved not added again  
- [x] Open PO → no second requirement; API/UI returns **incoming** where wired  
- [x] Two variants with overlapping numeric powers keep separate stock piles  
- [ ] Legacy shop order path still works until explicit cutover (monitor)  
- [ ] Employee stock-check response has no system qty (where employee role used)

---

## 9. Follow-on work (optional)

1. Transactions polish — product name, export, Operation Audit tab ([STOCK-TRANSACTIONS.md](./STOCK-TRANSACTIONS.md)).  
2. Dashboard Top selling data (tab exists; API placeholder).  
3. Reports / cleanup leftovers under S5.  
4. Shop buy/detail/cart cutover to catalog leaves ([CLIENT-FOLLOW-ONS.md](./CLIENT-FOLLOW-ONS.md)).  

---

## 10. Open engineering decisions

1. **Reserved (resolved):** Derived from open `Order` and `WholesaleOrderLineItem` rows via `getCatalogReservedForPowers` in `app/lib/catalog/catalog-stock-position.ts`.
2. **Dual-write (resolved):** Default `false` in `receiveCatalogStockLine` (`catalog-stock-receive.ts`).
3. **Freeze granularity (resolved):** Scoped to the leaves listed on the `CatalogStockCheckSession` (`CatalogStockCheckLine`).
4. **Stock Matrix hub (resolved):** `/inventory/stock-matrix` is the catalog parent card facade; live triad at `/inventory/stock-matrix/[id]`; legacy under `/legacy`.  
5. When shop/cart switch fully to `lensProductPowerId` (separate cutover).  
6. Order/returns/WAC follow-ons — see CLIENT-FOLLOW-ONS.md.  
7. Matrix cell → covering variant resolution when UI paints parent sheets (must pick the variant that owns the cell for live qty).
