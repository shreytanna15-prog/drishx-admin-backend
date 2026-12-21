# Orders · Product Grouping · Finance V1 — Implementation Review (Context)

**Document type:** Review + state-of-the-union for humans and AI agents (engineer-facing, not client copy)
**Folder:** `docs/review-order-group-finance/`
**Created:** 2026-12-19
**Companion file:** [`implementation-plan.md`](./implementation-plan.md) — where/what/how to close the gaps
**Audited against:** plan docs in `docs/orders/`, `docs/product-grouping/`, `docs/finance/`
**Audit mode:** code reading only. No builds, no DB runs, no staging run. Exception: the grouping sub-audit ran `npm run test:sku-group-unit` → 29/29 pass.

> **Read me first (humans):** §0 gives the verdict. §8 is the complete gap list. §9 says what is deliberately NOT needed. §12 has **all decisions answered (2026-12-19)** — D1–D8 plus environment decisions V1–V3 (no staging; unit tests only; owner-run verification list).
>
> **Read me first (AI agents):** read §1–§6 before touching code — they describe what is actually shipped (not what the plan hoped). Then read the gap IDs you are asked to fix in §8 and jump to the matching `I-xx` item in `implementation-plan.md`. Do not rewrite `CLIENT-PLAN.md`, `DEVELOPER-GUIDE.md`, `CLIENT-FOLLOW-ONS.md` (doc owner's job). When code and plan disagree, **this doc records the deviation — do not "fix" it blindly**; several deviations need product sign-off (§12).

---

## 0. TL;DR verdict

| Module | Plan source | Shipped code (audit estimate) | Runtime proof | One-line status |
|---|---|---|---|---|
| **Orders cutover** | `docs/orders/` Phases A–F | **~75%** (all 6 phases have real code) | **Gate 3 = 0%** (every box in `STAGING-ACCEPTANCE-RUN-2026-12-16.md` unchecked) | Architecture is genuinely implemented. What is missing is runtime proof plus 3 policy holes (alternate accept fallback, staff legacy paths, SKU payload) and 2 TOCTOU races |
| **Product grouping** | `docs/product-grouping/` P0–P6 | **~85%** (engine, 3 clients, admin CRUD, snapshot) | 29/29 unit tests pass; DB integration test is opt-in and not run | Strongest module. Material gaps: feature flag defaults **ON** (plan: default 0 + staging gate), axis-naive preview, ADD/eye dropped in client picker, DELETE-active unguarded at API, customer picker routes unauthenticated, SKU leak |
| **Finance V1** | `docs/finance/` F1–F5 | **~68%** (F1 done, F2/F3/F4 partial, F5 missing) | Zero tests for new code | Spine is real (snapshots → before-place negotiation → party hub) but **tier/negotiation order deviates from plan (money formula)**, `%` discount has no UI, flag defaults **OFF**, no audit trail, no runbook/tests, customer invoice exposes list price |

**Working tree:** `drishx-admin-backend` clean on `main`; latest commit `c473cd6` (Add gated admin order negotiation and party billing history); `e33da6c` (grouping); `8583c1d` (orders audit gaps). Web latest `6061bc0` (grouped picker). Mobile latest `9c8c2b7` (catalog search errors).

---

## 1. Scope, repos, baseline

| Repo | Path | Role in this review |
|---|---|---|
| `drishx-admin-backend` | `C:\app-project\drishx\drishx-admin-backend` | Primary: schema, `/api/*`, admin UI, finance libs, grouping libs, catalog/order libs |
| `drishx-web-app` | `C:\app-project\drishx\drishx-web-app` | Customer shop: PDP grouped picker, cutover fence, on-behalf catalog |
| `drishx-mobile-app` | `C:\app-project\drishx\drishx-mobile-app` | Customer shop parity: grouped picker, cutover fence, shop list |

**Not in scope of these three plans:** shop/mobile Home, landing pages, WhatsApp AI, analytics, stock/procurement redesign (already shipped separately under `docs/stock-management/`).

**No schema migrations missing per audits** — all new columns/tables for all three plans are present with migrations:
- `product_sku_group` (`20261217120000`), `order_product_sku_group_snapshot` (`20261217130000`)
- `cart_reservation_lens_id_nullable` (`20261216120000`), `catalog_order_stock_identity` (`20261125110000`), `alternate_power_catalog_identity` (`20260316120000`)
- `finance_negotiation_snapshots` (`20261218120000`)

---

## 2. Source-of-truth plan docs (do not edit while implementing)

| Module | Files |
|---|---|
| Orders | `docs/orders/README.md`, `00-CONTEXT.md`, `00-PRESERVE-BEHAVIOURS.md`, `PHASE-A-IDENTITY.md` … `PHASE-F-SATELLITES.md`, `GO-CRITERIA.md`, `ACCEPTANCE-EDGE-CASES.md`, `CODE-PATH-INVENTORY.md`, `STAGING-ACCEPTANCE-RUN-2026-12-16.md`, `WHOLESALE-LEGACY-MAP.md` |
| Grouping | `docs/product-grouping/context.md`, `developer-plan.md` (P0–P6, §15 edges A–F), `runbook.md` |
| Finance | `docs/finance/context.md`, `developer-plan.md` (F1–F5, edges N1–N15), `docs/finance-deferred.md` (partly stale — see §11) |
| Stock (context only) | `docs/stock-management/*` — shipped; untouched by this review except where linked by orders/grouping/finance |

**Doc ownership rule (from the plan docs):** implementers/AI build from slice plans and must **not** rewrite `CLIENT-PLAN.md`, `DEVELOPER-GUIDE.md`, `CLIENT-FOLLOW-ONS.md` or broad READMEs. This review folder is the product owner's audit artifact and may be updated.

---

## 3. Domain model — what you must know before changing code

```
LensFamily (SV/KT/V2)
  └─ LensProduct (parent; attributes: family, base, material, index, coating, color, diameter, progressiveType)
       └─ LensProductVariant (SKU sheet: axis, eye, addition, sellingPrice [customer list], purchasePrice [admin cost], skuCode)
            └─ LensProductPower (LEAF: exact sph + cyl, quantity (on-hand), blockedQty, thresholds)
```

- **Stock identity = `LensProductPower.id`** (`lensProductPowerId` on `Order`, `CartReservation`, `OrderPowerVersion`, `AlternatePowerSuggestion`, `WholesaleOrderLineItem`).
- **Available** = `quantity − blockedQty − openOrderReserved` (`getCatalogReservedForPowers`).
- **`ProductSkuGroup`** = manual sell-card grouping of ≥2 `LensProductVariant` members **under one `LensProduct`**, with its own `sellingPrice` equal to every member's `sellingPrice`, one active group per product, one group per variant (`variantId @unique`). Grouping changes **presentation/picker only** — cart/order still resolve to one leaf `lensProductPowerId`.
- **Group cell rules:** member ranges tile a SPH×CYL(/axis) grid; the smallest range carries base cells, later ranges add deltas; overlapping cells are collisions (activate blocked). Picker snap rule: keep CYL if legal → else clamp to max legal |CYL| in that SPH band → else 0. Never silently switch SKU.
- **Legacy family tables** (`SingleVisionLens`, `KryptokLens`, `ProgressiveLens`, `OriVisionLens`, `MagnusLens`, `BifocalLens`) remain for history/legacy orders. Catalog-native orders never write them.
- **Money snapshots on Order/InvoiceLine** (Finance V1): `listUnitPrice` (server list at place), `unitPrice` / `pairUnitPrice`, `negotiatedDiscountAmount`, `negotiatedDiscountPercent`, tier snapshot fields, `InvoiceLine.listUnitPrice` `Decimal(12,4)`, `InvoiceLine.discountAmount` (tier + negotiated + loyalty conflated).
- **Tier** = `PricingTier` per customer. **Negotiated** = admin-only, per-line, per-order, one-off; never written back to catalog/group/variant.
- **Note on units:** catalog prices are per **pair**; `pieceQuantity` is pieces; `orderTotalFromPairPrice(pairUnitPrice, qty)` converts (qty/2 × pair price — see `app/lib/lens-pricing.ts`).

---

## 4. As-built: Orders cutover

### 4.1 Identity & place pipeline
- `app/lib/catalog/place-catalog-order.ts` — the single catalog place path:
  - derives `lensType` from family code (`SV→SINGLE_VISION`, `KT→KRYPTOK`, etc.; unsupported → 400 `FAMILY_UNSUPPORTED`) (`:25-29`, `:109-110`).
  - price snapshot + recompute inside tx; 409 `PRICE_CHANGED` if variant price moved (`:111-122`).
  - group snapshot: `resolveOrderSkuGroupSnapshot(leaf.id, tx)` → `productSkuGroupId` / `productSkuGroupLabel` on `Order` (`:117-118`, `:156-158`).
  - money: `computeNegotiatedOrderLine` inside tx (`:123-126`); writes `listUnitPrice`, `negotiatedDiscountAmount`, `negotiatedDiscountPercent` (`:161-163`); wholesale passes `null`/`0` for all three (`:161-163` conditionals).
  - legacy FKs never written; `OrderPowerVersion` v1 with `lensProductPowerId` created inside tx.
  - stock reservation inside tx: `calculateCatalogReservation` (locks leaf `FOR UPDATE`, checks freeze, variant/product active, computes LIVE/soft) (`app/lib/catalog/catalog-order-stock.ts:19-69`).
  - credit check **before tx** at `:88` (`assertHardCreditAtCheckout`), tx begins `:105` — see gap `O-04`.
  - audit `ORDER_CREATED` context only `{ orderNumber, lensProductPowerId, quantity, reservedQuantity }` (`:233`) — no money snapshot in audit (gap `F-05`).
- `app/lib/catalog/catalog-order-stock.ts` — reservation/cancel/restore primitives, all lock the leaf row `FOR UPDATE`; writes `StockMovement` + audit (`RESERVED/RELEASED/PICKED/RESTORED/RETURNED`).
- `app/lib/catalog/place-catalog-wholesale-batch.ts` — catalog-native wholesale batch; locks sorted leaves, atomic all-cells; writes `lensProductPowerId` on lines; header `Order` has **no** `lensProductPowerId`/sph/cyl and `unitPrice = lines[0].price` (`:174-188`).
- `app/lib/order-inventory.ts` — cancel/restore wires `cancelCatalogOrderStock` / `cancelCatalogWholesaleLineStock`.
- `app/lib/alternate-power-workflow.ts` — alternate power accept; contains the bare-catch fallback (gap `O-03`).

### 4.2 Feature flags (verified in code)
| Flag | File | Default | Behaviour |
|---|---|---|---|
| `CATALOG_SELF_SERVE_ORDERS` | `app/lib/catalog/catalog-order-feature-flags.ts:10-23` | **`1` (ON)** | `0/false/off/no` → CUSTOMER/EMPLOYEE catalog writes return 503 `CATALOG_SELF_SERVE_DISABLED`; ADMIN bypasses |
| `LEGACY_SELF_SERVE_ORDERS` | same file `:35-58` | **`0` (OFF/blocked)** | `1/true/on/yes` re-enables legacy self-serve. `assertLegacySelfServeAllowed(actorRole)` **returns immediately for any role ≠ `CUSTOMER`** (`:53`) — so the flag only blocks customers; staff legacy writes are not gated |
| `PRODUCT_SKU_GROUPING` | `app/lib/catalog/product-sku-group-feature-flags.ts:13-17` | **`1` (ON)** | kill-switch to force legacy picker everywhere; admin CRUD still allowed |
| `ADMIN_ORDER_NEGOTIATE` | `app/lib/finance/admin-order-negotiate-feature-flags.ts:8-11` | **`0` (OFF)** | when off: negotiation fields → 503 `NEGOTIATION_DISABLED`, quote API → 503, admin editors hidden (UI); non-admin sending negotiation fields → 403 `NEGOTIATION_FORBIDDEN` |

### 4.3 DB (orders)
- `Order`: `lensProductPowerId` nullable + `@@index([lensProductPowerId, status])`; `productSkuGroupId` / `productSkuGroupLabel` (string snapshot, no FK — `schema.prisma:695-697`); `listUnitPrice`, `negotiatedDiscountAmount`, `negotiatedDiscountPercent`, tier snapshot columns (`:712-720`+); `quantity Float`.
- `CartReservation.lensId String?` nullable (`schema.prisma:634`), `lensProductPowerId` present, fake empty-string bridge removed (`app/api/cart/route.ts:203-204`).
- `OrderPowerVersion.lensProductPowerId`, `AlternatePowerSuggestion.lensProductPowerId`, `WholesaleOrderLineItem.lensProductPowerId` present.
- Migrations listed in §1. No missing columns found.

### 4.4 APIs
- `POST /api/orders/catalog` (catalog place; requires explicit `stockMode`; rejects NON_LIVE via `rejectNonLive: true`; ADMIN negotiation guard `readAdminNegotiationFields`).
- `POST /api/orders` — catalog power branch (line has power id) + legacy retail branch.
- `POST /api/orders/catalog/quote` (ADMIN only; 503 when `ADMIN_ORDER_NEGOTIATE` off; currently **drops `%` discount**, only forwards `negotiatedDiscountAmount` — `quote/route.ts:27-34`).
- `POST /api/cart`, `POST /api/cart/bulk`, `POST /api/cart/wholesale` — cart writes; legacy gating only in `cart/route.ts:236-240`.
- `POST /api/orders/wholesale-checkout` — catalog path with LIVE reject (`:144-155`) + legacy ADMIN fallback (`:232-329`).
- `PATCH /api/orders/[id]` — blocks re-price of negotiated orders: 409 at `app/api/orders/[id]/route.ts:868-875`; non-negotiated orders still re-priceable via legacy sync path.
- Alternate accept: `app/lib/alternate-power-workflow.ts:457-485` (see `O-03`).

### 4.5 Clients
- **Web:** `components/shop/storefront-product-buy-screen.tsx` (cutover family fence `:111-124`, grouped picker wired `:150-158`, legacy list hidden when grouped `:160`), `components/shop/grouped-power-picker.tsx` (reuses `PrescriptionWheelPicker`). Legacy PDP route redirects to search (`lens-product-detail-client.tsx:8-29`).
- **Mobile:** `app/shop/storefront-product.tsx` (grouped picker `:242-265`, legacy hidden `:267`), `components/grouped-power-picker.tsx`. Legacy shop list fence at `app/(tabs)/shop/products.tsx:563-568` routes SV/KT/V2 tap to `/shop/search?q=brand` (gap `O-12`).
- **Admin:** `components/admin-create-order-panel.tsx` — multi-tab (per-tab cart/customer/stockMode, `:585-640`), shop browse default (`:710-721`), quick-power collapsed (`:745-759`), freeze bubble `admin-create-order-freeze-bubble.tsx`, negotiation editors `:885-909`, quote preview `:901-907`, place payload `:402-405`.
- Legacy `LensProductDetailScreen` (~900 ln) still imported by employee-on-behalf, procurement, white-catalog (`components/employee-on-behalf-lens-client.tsx`, etc.).

### 4.6 Tests (orders)
- `app/lib/catalog/place-catalog-order.test.ts` — **source-text/AST-level** ("full DB place covered later").
- `app/lib/catalog/catalog-order-live-policy.test.ts`, `catalog-order-reservation-core.test.ts` — pure math.
- `catalog-order-cancel-wiring.test.ts` — **reads source files and regex-matches** (verified: `readFileSync` + `assert.match`).
- `app/lib/catalog/catalog-order-feature-flags.test.ts`, `order-catalog-display.test.ts`, `alternate-power-catalog-identity.test.ts`, `admin-create-order-eligibility.test.ts`, `customer-order-eligibility.test.ts`, `order-attribution.test.ts`.
- **No HTTP/DB execution test; web and mobile have zero order tests.**

---

## 5. As-built: Product grouping

### 5.1 Schema (matches plan §3)
- `ProductSkuGroup` (`schema.prisma:1597-1612`): `productId @unique`, `name?`, `sellingPrice Decimal(12,2)` (required), `isActive @default(false)`, `primaryVariantId?` SetNull, cascade on product.
- `ProductSkuGroupMember` (`:1614-1625`): `variantId @unique`, `sortOrder`, `@@unique([groupId, sortOrder])`, variant `onDelete: Restrict`.
- Migrations: `20261217120000_product_sku_group`, `20261217130000_order_product_sku_group_snapshot`.
- Order snapshot: `Order.productSkuGroupId` / `productSkuGroupLabel` (label string, no FK — bills stay stable after rename/delete).

### 5.2 Libs (`app/lib/catalog/product-sku-group-*.ts`)
| File | Purpose |
|---|---|
| `cell-index.ts` | builds SPH×CYL(/axis) cell index from members (inclusive stepped grid, key includes axis) |
| `activate.ts` | activation guard: ≥2 members, same product, active variants, price equality group↔every member, half-grouped block (all customer-facing variants must be in group), no collisions, mixed ADD/eye block |
| `crud.ts` | get/upsert/deactivate/delete; `assertVariantNotLockedByActiveGroup(variantId, "price"|"delete")` (`:327-346`) used by `lens-product-service.ts:1678-1687` |
| `preview.ts` | colored preview matrix for admin; **axis-naive** (keys `"NA"`, suffix scan — `:124-143`) |
| `snap.ts` | pure snap rule (keep → clamp max legal CYL → 0), 0.25 rounding, plano normalization (`:20-38`) |
| `picker.ts` | `getProductPowerPicker(productId)` — returns grouped vs legacy DTO |
| `resolve.ts` | `resolveGroupedPowerSelection({productId, sph, cyl, axis})` → leaf; 409 on collision/out-of-grid; ensures leaf (`ensureCatalogPowerLeaf`) on resolve |
| `order-snapshot.ts` | `resolveOrderSkuGroupSnapshot(leafId, tx)` → `{productSkuGroupId, productSkuGroupLabel, listPairPrice}`; short-circuits when flag off |
| `feature-flags.ts` | `PRODUCT_SKU_GROUPING` (default ON) |

### 5.3 APIs
- Admin (`ADMIN` role): `GET/PUT/DELETE /api/admin/catalog/lens-products/[id]/sku-group`, `POST .../activate`, `POST .../deactivate`, `GET .../preview?memberVariantIds=`.
- Public/storefront: `GET /api/storefront/products/[productId]/power-picker` — **no auth check** (it's a public catalog read, same as storefront browse); `POST /api/catalog/powers/resolve-selection` — **no auth check** (`app/api/catalog/powers/resolve-selection/route.ts` has no session read).
- Note: plan path was `/api/admin/products/:id/...`; shipped `/api/admin/catalog/lens-products/:id/...` (cosmetic).

### 5.4 Clients
- **Web:** `grouped-power-picker.tsx`; hides per-SKU list when grouped; axis auto-selected to first; ADD/eye hardcoded null in resolve result (`:122-123`).
- **Mobile:** `grouped-power-picker.tsx` (chip rows, allowed per plan §8); ADD/eye null (`:147-148`).
- **Admin:** `components/catalog/product-sku-group-section.tsx` mounted on product page `app/(admin)/inventory/products-catalog/[id]/page.tsx:527-531`; members checkbox order acts as sortOrder; no reorder control; no flag status; no standalone preview component (inline `:427-509`); DELETE blocked in UI for active group (`:419`) but not API-side.
- **Admin create-order:** `components/admin-create-order-shop-browse.tsx:349-474` grouped SPH/CYL selects + axis chips + snap, resolve→pick.

### 5.5 Tests
- `cell-index.test.ts` (Dreamz golden `+2/+2, +3/+1, +4`; `:10-35`), `activate.test.ts`, `snap.test.ts`, `feature-flags.test.ts`, `place-catalog-order.test.ts`, `order-catalog-display.test.ts` — `npm run test:sku-group-unit` → **29/29 pass** (run by audit).
- `product-sku-group.integration.test.ts` — opt-in DB test (`npm run test:sku-group-integration`), CRUD→activate→picker→resolve→deactivate→delete + price-lock; **not run in this audit**.
- `scripts/e2e-product-sku-group.mjs` — e2e script, not run.
- Missing: minus-sign tiling fixture (A18), Darkolite-named fixture, preview color test, web/mobile tests.

---

## 6. As-built: Finance V1

### 6.1 Schema / snapshots
- `Order` money snapshot columns (`schema.prisma:712-716`): `listUnitPrice Decimal? (12,2)`, `negotiatedDiscountAmount Decimal default 0 (12,2)`, `negotiatedDiscountPercent Decimal? (5,2)`, tier snapshot (`tierCode`, `tierDiscountPercent`, ...).
- `InvoiceLine.listUnitPrice` `Decimal(12,4)` (intentional half-paise fidelity, vs plan 12,2) + `InvoiceLine.discountAmount`. Migration `20261218120000_finance_negotiation_snapshots`.
- Pre-existing finance models all present: `PricingTier`, `Invoice`/`InvoiceLine`, `Payment`/`PaymentAllocation`/`PaymentClaim`, `CreditNote`/`Allocation`, `CustomerLedgerEntry`, `PurchaseBill`/`Line`, `SupplierPayment`/`LedgerEntry`, `CashAccount`/`CashLedgerEntry`, `ExpenseRequest`, `ChartAccount`/`JournalEntry`/`JournalLine`, `CompanyFinanceSettings`, WAC `weightedAverageCost` on variant.

### 6.2 Money pipeline
- `app/lib/finance/negotiate-line-math.ts`:
  - validates qty positive integer, pair price >0 and **≤ list** (`:31-32`), percent 0–100, amount ≥0 and ≤ after-tier.
  - **currently:** `gross = orderTotalFromPairPrice(pairUnitPrice, qty)` where `pairUnitPrice = admin override ?? list` (`:25-34`); `tier = buildOrderTierSnapshot(tier, gross)` (`:35`); discount = amount ?? afterTier × percent (`:46-48`); returns `{listPairPrice, pairUnitPrice, gross, tier, negotiatedDiscountAmount, negotiatedDiscountPercent, taxableBeforeLoyalty}` (`:52-60`).
  - **deviation:** tier % is applied to the *admin-edited* gross, not to list gross (plan: list → tier → admin override). See `F-01`.
- `app/lib/finance/create-invoice-from-order.ts` — snapshots list/charged into `InvoiceLine` (`:316-317`), sums tier+negotiated+loyalty into `Invoice.discountAmount` (`:209-210`).
- `app/lib/finance/quote-admin-catalog-cart.ts` — quote: returns `belowCost` flag (`:81`), pricing; quote API **drops percent** (`app/api/orders/catalog/quote/route.ts:27-34`); **no stock check** in quote (preview can succeed where place fails).
- `app/lib/finance/tax-calc.ts` — ex-GST only; **no GST inclusive/exclusive mode exists** in settings/schema. Negative taxable is silently clamped to 0 (`:46`).
- `app/lib/finance/credit-limit.ts` / `credit-limit-gate.ts` — hard block is already shipped (`assertHardCreditAtCheckout`, `credit-limit.ts:52-70`) — contradicts stale `docs/finance-deferred.md` ("warn-only").
- `app/api/orders/[id]/route.ts:868-875` — negotiated order cannot be re-priced from generic editor (409). Non-negotiated orders still sync-reprice via `sync-order-invoice-pricing.ts` (pre-existing narrow-unpaid path; doesn't recompute tier/loyalty or touch `listUnitPrice`).
- `InvoiceLine` list price exposure: `GET /api/invoices/[id]` returns lines incl. `listUnitPrice` to CUSTOMER (`:44,59`); customer invoice PDF prints list + discount (`app/api/invoices/[id]/pdf/route.ts:47-49`). Purchase price is never exposed.

### 6.3 Flags
- `ADMIN_ORDER_NEGOTIATE` default **OFF** (`admin-order-negotiate-feature-flags.ts:10`). `readAdminNegotiationFields` (`:35-58`) treats presence of any of `unitPrice | negotiatedDiscountAmount | negotiatedDiscountPercent | listUnitPrice` as "requested": 403 non-ADMIN, 503 if flag off; validates finite numbers; deliberately discards client `listUnitPrice`.

### 6.4 APIs & admin UI
- `GET /api/admin/clients/[id]/finance-party` (`app/api/admin/clients/[id]/finance-party/route.ts:53-80`) — returns customer totals, invoices (with negotiatedDiscountAmount), payments, claims, CN; **no `availableCredit`**, no dates on many rows, CN select lacks status.
- UI: `components/admin-customer-finance-party.tsx:14-58` embedded on client page `app/(admin)/clients/[id]/page.tsx:1066`; display-only with explicit "list price resets next order" copy (`:17`).
- `components/admin-create-order-panel.tsx:885-909` — per-line unit price + ₹ discount editor, quote preview `:901-907`, percent field absent, label says "Unit/pair (pre-tier)" `:888`.
- Finance pages all real (not stubs): `app/(admin)/finance/{invoices,purchases,expenses,payments,receivables,payables,pricing-tiers,settings}`, `/reports` redirects to `/reports` hub. Payables read-only. Invoice **list** page untouched by `c473cd6`. Party hub has no links to invoices/payments/receivables.
- `app/lib/finance/sync-order-invoice-pricing.ts` — pre-existing reprice path; not negotiation-aware beyond the `[id]` block.
- `pricing-tiers` UI + `pricing-tier.ts` existing.

### 6.5 Tests (finance)
- Pre-existing: `tax-calc.test.ts`, `pricing-tier.test.ts`, `credit-limit.test.ts`, `invoice-order-pricing.test.ts`, `sync-order-invoice-pricing.test.ts`, `void-unpaid-invoice.test.ts`, `order-refund-math.test.ts`, `payment-claim-allocation.test.ts`, `phase4-integrity.test.ts`, `finance-integrity.integration.test.ts` (opt-in DB).
- **Zero tests reference `negotiate-line-math`, `computeNegotiatedOrderLine`, `quoteAdminCatalogCart`, `finance-party`.**

---

## 7. DONE inventory (what is genuinely finished — do not rebuild)

### Orders
- Catalog-native place pipeline with leaf identity, price 409, LIVE force/reject, freeze/inactive checks, FOR UPDATE locking, atomic reservation + order + invoice + loyalty + audit.
- Legacy self-serve gate for **CUSTOMER** (default blocked) via `LEGACY_SELF_SERVE_ORDERS`; catalog kill-switch `CATALOG_SELF_SERVE_ORDERS`.
- Cart schema nullable `lensId`, power lines accepted in cart + bulk cart.
- Web + mobile cutover fence to storefront buy / catalog; legacy PDP redirects; shop browse on storefront APIs.
- Admin multi-tab create-order with shop browse default, per-tab customer/cart/stockMode, freeze bubble.
- Wholesale catalog-native batch with power ids + compare script + map doc; mobile wholesale matrix catalog path.
- Cancel/restore pipeline (FOR UPDATE, restore picked qty, release hold, void unpaid, reverse loyalty), dual-read display labels, alternate-power identity on power ids, invoice label from catalog line.
- Cancel-wiring / feature-flag / live-policy / display / eligibility unit tests.

### Grouping
- All schema + migrations above.
- Full lib suite (cell index, activate guards, snap, crud, picker, resolve, preview, order snapshot, flags).
- Admin CRUD/activate/deactivate/preview APIs + product-page section UI.
- Web + mobile grouped picker with wheels/chips, snap, availability, qty, no per-SKU tabs when grouped.
- Admin create-order grouped picker.
- Order snapshot label + list price at place; wholesale explicitly excluded; delete-group safe (`Restrict` on member variant); member price/deactivate locked while active.
- 29 passing unit tests incl. Dreamz golden.

### Finance
- Snapshot schema + migrations; place persists `listUnitPrice` + negotiated fields; invoice line snapshots list; presentation route for party hub; list/discount columns on invoice detail.
- Server-authoritative negotiation math with bounds; ADMIN-only guards on catalog place routes + quote + config; client `listUnitPrice` discarded.
- Before-place editors + quote preview in admin create-order; block on generic re-price for negotiated orders.
- Soft-history (A) semantics: new carts start from catalog price; party hub is display-only; no sticky price engine.
- Full pre-existing finance modules wired to real APIs (invoices, purchases, expenses, payments, receivables, payables, pricing tiers, settings, reports hub).
- Deferred features genuinely absent (no e-Invoice/e-Way, gateway, bank CSV, CN GST reverse journal, sticky price).

---

## 8. OPEN GAPS (complete list)

Severity legend: **P0** = blocks trusting launch / money or policy incorrect; **P1** = correctness/UX hole that will bite ops or clients; **P2** = polish / hygiene.
"Evidence" line numbers verified directly where possible; items marked *(audit)* come from the deep sub-audit and should be re-confirmed at implementation time.

### 8.1 Orders gaps

| ID | Sev | Gap | Evidence |
|---|---|---|---|
| **O-01** | P0 | **Gate 3 staging acceptance never executed.** All boxes in `STAGING-ACCEPTANCE-RUN-2026-12-16.md` (lines 24–41) unchecked, sign-off blank. No runtime proof across web+mobile+admin. | `docs/orders/STAGING-ACCEPTANCE-RUN-2026-12-16.md:24-52` |
| **O-02** | P0 | **Staff legacy paths still reachable.** `assertLegacySelfServeAllowed` returns early for any role ≠ CUSTOMER (`:53`) → legacy BULK cart, legacy wholesale cart, and ADMIN legacy wholesale-checkout fallback accept legacy lines. Customer retail is gated; staff (EMPLOYEE on-behalf, ADMIN) can still place legacy rows against legacy stock tables. Plan PRESERVE §9 said staff on-behalf should be catalog-native. | `catalog-order-feature-flags.ts:49-58`; `api/cart/bulk/route.ts:131-169`; `api/cart/wholesale/route.ts:298-304`; `api/orders/wholesale-checkout/route.ts:232-329` |
| **O-03** | P0 | **Alternate-power accept swallows all errors and silently downgrades to NON_LIVE soft reserve.** Bare `catch {}` around `calculateCatalogReservation(..., live=true)` then retries with `live=false`; this catches `VARIANT_INACTIVE`, frozen, `POWER_NOT_FOUND`, `INVALID_QUANTITY` as well as ordinary shortage, bypassing the LIVE-only policy (non-admin actors included) and masking real failures. | `app/lib/alternate-power-workflow.ts:462-484` |
| **O-04** | P0 | **Credit check TOCTOU.** `assertHardCreditAtCheckout` runs before the transaction/lock (line 88; tx starts 105), so two concurrent checkouts can both pass the limit. Wholesale batch already checks inside tx. | `app/lib/catalog/place-catalog-order.ts:83-89,105` |
| **O-05** | P0 | **Cancel invoice gate TOCTOU.** `assertOrderInvoiceAllowsCancellation` runs outside the cancelling transaction (in `orders/[id]/route.ts:513-517` and `order-modifications.ts:75`); `cancelOrderInTransaction` (`cancel-order.ts`) never re-checks. A payment landing in the gap can be voided. | `app/api/orders/[id]/route.ts:513-517`; `app/lib/order-modifications.ts:75` |
| **O-06** | P1 | **Wholesale legacy coverage holes:** map shows **20/66** legacy facets unmatched and **14/24** legacy cards with zero products — customer/staff browse→buy dead ends; needs catalog-ops data fix, not code redesign. | `docs/orders/WHOLESALE-LEGACY-MAP.md:15-17,25-67` |
| **O-07** | P1 | **Legacy legacy-branch / dead code:** `place-catalog-order.ts:174-190` single-cell WHOLESALE branch has no caller; legacy `LensProductDetailScreen` still imported by on-behalf/stock-select/white-catalog; legacy retail place branch `api/orders/route.ts:320-632` remains staff-reachable (see O-02). | see paths |
| **O-08** | P1 | **No Zod in any order/cart route.** Hand-rolled coercion (`Number(body.quantity)`) → generic 400s; contract already diverged: `/api/orders/catalog` requires explicit `stockMode`, `/api/orders` defaults LIVE. | audit grep: 0 hits `zod|safeParse` in `app/api/orders` |
| **O-09** | P1 | **SKU leaked to customer shop payload:** `listShopCatalogPowers` returns `skuCode` (`shop-stock.ts:130`) and it is searchable (`:7,31-33`) → violates "names, not SKUs" contract. Also **picker DTO** ships `members[].skuCode` (grouping audit B13). | `app/lib/catalog/shop-stock.ts:130`; `product-sku-group-picker.ts:165-173` *(audit)* |
| **O-10** | P1 | **Shop pagination `total` counts before available filter** → page counts lie when leaves are fully reserved. | `app/lib/catalog/shop-stock.ts:86-87` vs `:145-151` |
| **O-11** | P1 | **Wholesale catalog batch header has no power identity:** header `Order` has null `lensProductPowerId`/sph/cyl and `unitPrice = lines[0].price`; any header-only serializer/report will mislabel. Reserved math depends on the `order.lensProductPowerId: null` convention to avoid double counting (`catalog-stock-position.ts:97-100`). | `place-catalog-wholesale-batch.ts:174-188` |
| **O-12** | P1 | **Mobile fence dead end:** tapping SV/KT/V2 row in shop list routes to `/shop/search?q=brand` instead of a buyable detail; loses product context. | `mobile app/(tabs)/shop/products.tsx:563-568` *(audit)* |
| **O-13** | P2 | **GST interim = exact-name match to legacy `CatalogProductLine` else silent HSN 9001 / 5%** (`company-settings.ts:28-52`) — not a real name-map; wrong tax silently possible. | audit |
| **O-14** | P2 | **Test suite only source-text/pure-math** — cancel-wiring test regexes source; no DB/HTTP integration; web/mobile zero order tests. Gate 2 has 3 explicitly unchecked items. | `catalog-order-cancel-wiring.test.ts`; `GO-CRITERIA.md:35-37` |
| **O-15** | P2 | **`quantity Float`** on Order/Cart leaks fractional-pair semantics; place rejects non-integers only at place time. Minor. | `schema.prisma:640,704`; `catalog-order-stock.ts:40-42` |
| **O-16** | P2 | Web employee on-behalf: `addCatalogLine` silently returns when `lensProductPowerId` missing (`employee-on-behalf-screen.tsx:437`) — silent no-op on legacy-flow products. | audit |
| **O-17** | P2 | Gate 4 staging rollback smoke unchecked; baseline SHA recorded but no screenshots/evidence of restored mobile chrome. | `GO-CRITERIA.md:53`; `STAGING-ACCEPTANCE-RUN-2026-12-16.md` |

### 8.2 Grouping gaps

| ID | Sev | Gap | Evidence |
|---|---|---|---|
| **G-01** | P0 | **Flag default inverted vs plan.** `PRODUCT_SKU_GROUPING` defaults **ON**; plan §3.4/§14 default 0 + staging gate. Any active group row goes live to customers with no staging sign-off. Code/runbook says this is intentional ("opt-out kill-switch") → either amend plan or flip default until Gate. | `product-sku-group-feature-flags.ts:13-17` |
| **G-02** | P1 | **KT/multi-axis preview is axis-naive.** Preview builds keys only with `"NA"` axis and then suffix-scans any other axis (`ck.endsWith(...)`), so different axes' cells/colors/collisions are conflated in the admin preview. Activate/cell-index itself is axis-correct, so risk is ops deciding on wrong colors (not bad data). | `product-sku-group-preview.ts:124-143` |
| **G-03** | P1 | **ADD/eye dropped from client resolve result.** `resolveGroupedPowerSelection` returns no `add`/`eye`; web and mobile hardcode `addition: null, eye: null` → cart line display loses ADD/eye for shared-ADD/eye groups; order recovers from leaf at place. | `product-sku-group-resolve.ts:170-181`; web `grouped-power-picker.tsx:122-123`; mobile `:147-148` *(audit)* |
| **G-04** | P1 | **DELETE API deletes an active group without guard** (UI blocks active delete only). Upsert also silently defaults `primaryVariantId` to first member instead of rejecting (A8). | `product-sku-group-crud.ts:314-324`; `:152-155` *(audit)* |
| **G-05** | P1 | **Public picker/resolve routes have no auth/session** (maybe acceptable as storefront browse, but resolve **creates a leaf** via `ensureCatalogPowerLeaf` on browse). Also picker DTO leaks `members[].skuCode` to customers; resolve error returns skuCode. | `api/storefront/products/[productId]/power-picker/route.ts`; `api/catalog/powers/resolve-selection/route.ts`; `resolve.ts:155-163`; `picker.ts:165-173` *(audit)* |
| **G-06** | P1 | **Silent legacy fallback on corrupt active group** — picker/resolve downgrade to legacy/409 when an active group fails validation (e.g. member price changed by direct DB change). Safe, but masks corruption from ops; no admin health indicator/alert. | `picker.ts:112-115`; `resolve.ts:106-112` *(audit)* |
| **G-07** | P2 | Missing **minus-sign tiling fixture** (A18) and **Darkolite-named** fixture; no preview-color unit test. Golden Dreamz is plus-only; engine is sign-agnostic but unproven. | `cell-index.test.ts`, `activate.test.ts`, `snap.test.ts` |
| **G-08** | P2 | **No reorder UI** — `sortOrder` is just checkbox order (`section.tsx:100-113`); plan §3.15 promised member reorder. | audit |
| **G-09** | P2 | **UI parity gaps:** admin section shows no flag status (plan §6.2), loading spinner not `DetailSkeleton`; axis auto-selected to first and not unselectable (B5); CYL locked at 0 rendered as a single "0" option rather than visibly disabled (B2); SPH options not filtered by CYL (B3 is snap-based, not bidirectional disable). | audit |
| **G-10** | P2 | **Web/mobile have zero grouping tests**; integration/e2e scripts are opt-in, not run in CI. | `package.json` scripts |
| **G-11** | P2 | Doc path mismatch: plan `/api/admin/products/:id/...`, shipped `/api/admin/catalog/lens-products/:id/...` (cosmetic; update plan or alias). | routes |

### 8.3 Finance gaps

| ID | Sev | Gap | Evidence |
|---|---|---|---|
| **F-01** | P0 | **Tier vs negotiation order reversed (money formula).** Plan §4.2: `list → tier → admin unit/discount override`. Code: admin pair price replaces list as the gross, then tier % is computed on that edited gross (`gross = pairUnitPrice × qty`, `tier = buildOrderTierSnapshot(tier, gross)`), so lowering unit price also shrinks the tier discount — the customer gets admin markdown **plus** tier on the marked-down amount. UI labels the unit price "pre-tier". Needs CA/product decision or fix. | `negotiate-line-math.ts:25-35`; `admin-create-order-panel.tsx:888` |
| **F-02** | P0 | **Feature flag default OFF** (`ADMIN_ORDER_NEGOTIATE ?? "0"`): without env var, negotiation UI hidden, API 503, quote 503. Plan F5 wanted default-on after F2 sign-off. If env unset in staging/prod the whole F2/F3 spine is dead. | `admin-order-negotiate-feature-flags.ts:8-11`; `api/orders/catalog/quote/route.ts:13-15` |
| **F-03** | P0 | **`%` discount has no UI and is dropped server-side by quote API** — quote route only forwards `negotiatedDiscountAmount`, so the "both unit price and discount" requirement (incl. percent alternative) is half-shipped. | `api/orders/catalog/quote/route.ts:27-34` *(audit)* |
| **F-04** | P0 | **Zero tests for new money code** — `negotiate-line-math`, `computeNegotiatedOrderLine`, `quoteAdminCatalogCart`, `finance-party` are untested; no `docs/finance/runbook.md` (F5 missing). | grep `*.test.*` = 0 hits |
| **F-05** | P1 | **No negotiation audit trail.** `ORDER_CREATED` audit context only order number/power/qty/reserved — who negotiated list→charged, amount/percent, reason is not audited. Disputed discounts rely solely on Order snapshots. | `place-catalog-order.ts:232-233` |
| **F-06** | P1 | **Party hub is thin vs wireframe:** no `availableCredit`, no links to invoices/receivables/payments, invoice rows lack date/outstanding due, payments/claims/CN lack dates/status/ref, CN select lacks status. | `api/admin/clients/[id]/finance-party/route.ts:53-80`; `admin-customer-finance-party.tsx:14-58` |
| **F-07** | P1 | **Customer-visible `listUnitPrice`**: customer invoice API returns line `listUnitPrice` and customer PDF prints List + Discount. Internal list-vs-charged disclosure (purchase price correctly hidden). Decide per business: probably admin-only, or a setting. | `api/invoices/[id]/route.ts:44,59`; `api/invoices/[id]/pdf/route.ts:47-49` *(audit)* |
| **F-08** | P1 | **Below-cost (N1) warn-only in preview, never at place** — quote computes `belowCost`, place path never selects `purchasePrice` and never warns/audits. | `quote-admin-catalog-cart.ts:81`; `place-catalog-order.ts` |
| **F-09** | P1 | **RX/legacy branch of `POST /orders` silently ignores negotiation fields** instead of 403 (price is server-sourced so no tamper, but contract inconsistent); quick-power single-line place and RX wizard bypass negotiation entirely even when enabled. | `api/orders/route.ts` legacy branch ~`:320+` *(audit)*; `admin-create-order-panel.tsx:473-505` |
| **F-10** | P1 | **Group list divergence = hard 409 at retail place** — `place-catalog-order.ts:117-121` rejects when group `listPairPrice` ≠ member variant `sellingPrice` instead of using group list per plan §10; one drifted row breaks retail place. | `place-catalog-order.ts:117-121` |
| **F-11** | P2 | **No GST inclusive/exclusive mode anywhere** — everything is ex-GST + GST added; plan wording implied tax recalculation modes; confirm scope. `tax-calc.ts:46` also silently clamps negative taxable to 0 (masks discount>gross on legacy/wholesale paths). | `tax-calc.ts:38-75` |
| **F-12** | P2 | **Quote has no stock check** — preview can show success while place fails LIVE/availability. | `quote-admin-catalog-cart.ts` *(audit)* |
| **F-13** | P2 | **Pre-existing generic re-price path** (`sync-order-invoice-pricing.ts`) still allows non-negotiated unpaid order edits; preserves `invoice.discountAmount` but never recomputes tier/loyalty nor touches `listUnitPrice`. Narrow unpaid path by plan, but interacts with new snapshots — document/test. | `api/orders/[id]/route.ts`; `sync-order-invoice-pricing.ts` |
| **F-14** | P2 | **Stale doc:** `docs/finance-deferred.md` says hard credit block deferred/warn-only, but hard block is shipped (`credit-limit.ts:52-70`). Not a code gap; doc sync item. | see paths |
| **F-15** | P2 | **Invoice list page untouched** by negotiation commit (detail only), and `/finance/reports` is a redirect to `/reports` hub (intentional, not a gap, but party-hub/UX polish remains). | audit |

### 8.4 Cross-module gaps

| ID | Sev | Gap | Evidence |
|---|---|---|---|
| **X-01** | P0 | **Group × Finance price coupling** (same as F-10): grouping's list price check at place is a second money authority. Any decision on group pricing must be made jointly with Finance rules (tier order). | `place-catalog-order.ts:117-127` |
| **X-02** | P1 | **SKU leakage across storefront payloads** (O-09 + G-05): fix once in storefront serializers/DTOs, not per module. | `shop-stock.ts:130`; `picker.ts:165-173` |
| **X-03** | P1 | **Env/flag defaults are inconsistent:** catalog orders ON, legacy OFF, grouping ON, negotiation OFF. No single env matrix doc for staging/prod. Rollback story (`CATALOG_SELF_SERVE_ORDERS=0`) never smoke-tested (O-17). | §4.2 flags |
| **X-04** | P1 | **Runtime proof missing for all three modules at once** — Gate 3 run sheet covers orders only; grouping and finance have no staging acceptance sheet. | `STAGING-ACCEPTANCE-RUN-2026-12-16.md`; grouping P6; finance F5 |
| **X-05** | P2 | **Plans and code drifted without amendments** (flag defaults, tier order, path names, hard-credit doc). Follow doc-owner process: amend plan docs with dated notes rather than silent divergence. | all |

---

## 9. What is NOT needed / explicitly out of scope (do not build)

| Area | Not needed in V1 |
|---|---|
| **Finance** | Sticky client-based price history / auto-apply last price (V2); e-Invoice / e-Way; payment gateway; bank CSV/OFX reconcile; CN GST reverse journal (needs CA policy); full CA CoA UI; analytics dashboards; WhatsApp AI ordering; pair/piece money redesign beyond what is shipped; rebuilding the pre-existing finance modules (they are already wired). The hard credit block already exists — do not "add" it again. |
| **Grouping** | Auto-grouping from supplier tokens / phrases; cross-product groups; one SKU in multiple groups; new storefront card type or new browse IA (StorefrontCatalog stays as-is); coating chips / card CRUD; progressive-first grouping (SV/KT focus); grouping in wholesale / stock matrix / power-wise / procurement; extra group image/description chrome. |
| **Orders** | RX naming cosmetic changes (parked); dispatch redesign; finance redesign; deleting legacy tables / backfilling all history; removing legacy order rows; rebuilding shop UI. |
| **Doc ownership** | Rewriting `CLIENT-PLAN`, `DEVELOPER-GUIDE`, `CLIENT-FOLLOW-ONS`, or broad READMEs inside fix PRs (doc owner syncs later). |
| **Rollback** | No feature flag exists that needs removal; keep all kill-switches in place. |

---

## 10. Flags & environment reference

| Env var | Default (as of D-decisions) | Where read | Effect when flipped | Live value per decisions (2026-12-19) |
|---|---|---|---|---|
| `CATALOG_SELF_SERVE_ORDERS` | `1` | `catalog-order-feature-flags.ts` | `0` → 503 for CUSTOMER/EMPLOYEE catalog writes; ADMIN still allowed | leave ON |
| `LEGACY_SELF_SERVE_ORDERS` | `0` | same | `1` → re-enables legacy customer self-serve (rollback switch) | leave OFF |
| `PRODUCT_SKU_GROUPING` | `1` | `product-sku-group-feature-flags.ts` | `0` → legacy picker everywhere; admin CRUD still works | leave ON unless G-01 decision changes default |
| `ADMIN_ORDER_NEGOTIATE` | `0` → **`1` after I-06 (D3)** | `admin-order-negotiate-feature-flags.ts` | `1` → enables negotiation editors, quote API, place overrides | **default ON, always working**; `0` = emergency rollback only |

There is no single `.env` matrix doc in the repo for these; add the table above to the runbook(s) created by the implementation plan.

---

## 11. Verification status & confidence

**Directly re-verified by reading files while writing this doc:**
- All four flags + line numbers + `assertLegacySelfServeAllowed` role early-return.
- `negotiate-line-math.ts` full content (tier-on-edited-gross confirmed).
- `product-sku-group-preview.ts:100-159` axis `"NA"` + suffix scan.
- `shop-stock.ts:75-154` `skuCode` in items, `total` counted before `available > 0` filter.
- `product-sku-group-crud.ts:314-346` delete with no active guard + `assertVariantNotLockedByActiveGroup`.
- `place-catalog-order.ts`: credit at `:88`, tx at `:105`, group snapshot/list price `:117-121`, snapshot fields `:157-163`, audit context `:233`.
- `alternate-power-workflow.ts:430-499` bare catch + soft reserve retry.
- `catalog-order-stock.ts` full file (locking, reservation, cancel/restore, wholesale line picked).
- `catalog-order-cancel-wiring.test.ts` is `readFileSync` + regex.
- `api/orders/[id]/route.ts:868-875` negotiated reprice block.
- `api/storefront/products/[productId]/power-picker/route.ts` and `api/catalog/powers/resolve-selection/route.ts` contain no auth/session check.
- Schema: `ProductSkuGroup`, `ProductSkuGroupMember`, `Order` snapshot/group fields + line numbers.
- Package scripts incl. `test:sku-group-unit`, `test:sku-group-integration`, `test:sku-group-e2e`, `test:finance-integration`, `test:unit`.
- `docs/orders/STAGING-ACCEPTANCE-RUN-2026-12-16.md` has every acceptance box unchecked.

**From sub-audits (evidence given, not independently re-read line-by-line here):**
- Phase A–F per-item line evidence; counts 20/66 and 14/24 from `WHOLESALE-LEGACY-MAP.md`; mobile `products.tsx:563-568`; web/mobile picker files; `picker.ts:165-173`; `resolve.ts:170-181`; resolve creates leaf; quote dropping percent; invoice API/PDF `listUnitPrice`; party hub fields; credit-limit shipped; no Zod in orders; GST exact-name match; test file results.

**Not verified at all (must be done in Wave 0 — in production, V1):**
- Any runtime behaviour (Gate 3, grouping e2e, finance flow, rollback smoke) — no staging run exists or is planned.
- DB integration tests were not executed (grouping/finance integration scripts exist but are opt-in; per V2 they stay optional/local).
- Whether the live env vars override any flag defaults (esp. `ADMIN_ORDER_NEGOTIATE` after I-06 makes the code default 1).

**Doc drift observed:**
- `docs/finance-deferred.md` — hard credit block now shipped (warn-only statement stale).
- Grouping plan §14 "default flag 0 + staging gate" vs code/runbook default ON.
- Grouping plan API path prefix vs shipped path.
- Finance plan §4.2 tier order vs shipped math; plan §13 "default 1 on staging" vs code default OFF.

---

## 12. Product decisions — ALL ANSWERED (2026-12-19)

**Owner answered every decision on 2026-12-19.** The "Answer" column is now binding; the original options/recommendation columns are kept for history. Do not delete rows.

| # | Decision | Owner's answer (2026-12-19) | Context / consequence |
|---|---|---|---|
| D1 | **Tier vs negotiation order (F-01)** | **Option A — plan-faithful:** tier computed on LIST gross; admin unit price is the final per-pair price (defaults to list-after-tier); extra discount ₹/% comes off that. `pricingModelVersion` migration approved. | Implemented by I-04 (money math + invoice mapping + migration). Doc owner to amend `docs/finance/developer-plan.md` §4.2 note only if wording differs. |
| D2 | **Grouping flag default (G-01)** | **ON, permanently** — "whatever we build must be live immediately"; there is no staging. Flag = emergency kill-switch only. | G-01 resolves as *shipped code correct, plan amended*. I-24 health surfacing still required. |
| D3 | **Negotiation flag (F-02)** | **Default ON in code — always working, no on/off button.** `ADMIN_ORDER_NEGOTIATE=0` exists only as hidden emergency rollback via env; no UI toggle anywhere. | I-06 flips the default `"0"` → `"1"`. |
| D4 | **Staff legacy writes (O-02)** | **Legacy retired for new orders:** keep legacy tables/rows and all reads for reference, but block legacy **writes for every role including ADMIN**. `LEGACY_SELF_SERVE_ORDERS=1` = emergency rollback only. | I-14 removes the ADMIN bypass. No legacy UI removal — screens can stay, they just 403 on write. |
| D5 | **SKU exposure (O-09/G-05/X-02)** | **Remove `skuCode` from all customer payloads** (shop list, picker DTO, resolve); SKU search still matches server-side without echoing. Admin payloads keep SKU. | I-19, I-26, I-28, I-33. |
| D6 | **Customer invoice showing list price (F-07)** | **Admin-only.** Customers see charged price + GST; List vs Charged stays on admin invoice view + party hub. | I-11 (API + PDF). |
| D7 | **Below-cost negotiation (F-08)** | **Warn + confirmation + reason + audit.** Red warning in quote, checkbox + reason required at place, recorded in audit. Never hard-block. | I-08. |
| D8 | **GST inclusive mode (F-11)** | **Exclusive (current behaviour) confirmed — inclusive mode OUT of scope for V1.** GST is added on top of the quoted price everywhere. | I-12 only fixes the silent negative-tax clamp. Reversal would touch invoice math, settings, PDF, reports (High cost). |

### 12.1 Environment & verification decisions (2026-12-19)

| # | Topic | Owner's answer |
|---|---|---|
| V1 | Staging | **There is no staging/non-staging split — everything ships to production immediately.** All "staging" wording in the review docs now means *production after deploy*. |
| V2 | DB-writing tests | **Unit tests only, no DB tests as acceptance.** Migrations go live via `prisma migrate deploy`; integration/e2e scripts stay opt-in against local/throwaway DBs only, never part of the DoD. |
| V3 | Verification ownership | Owner wants **one complete verification list** (`verification-list.md`) covering every feature/behaviour across the three modules; **the owner decides what to test and how**. Gate before deploy = unit suites green. |

### 12.2 Implementation progress (2026-12-19, code execution round)

**Done (code + unit tests, backend type-check clean):** I-04, I-05, I-06, I-07, I-08, I-09, I-10, I-11, I-12, I-13 (finance); I-14, I-15, I-16, I-17, I-19, I-20, I-22, I-23 (orders); I-18 (catalog place + quote routes); I-24 (picker degraded DTO + health API), I-25, I-26, I-27, I-28, I-29 (fixtures), I-30, I-31 (web/mobile pickers); I-33; I-34 (finance math/flag/redaction tests); I-38 (three runbooks). I-32 path decision documented in `runbook-grouping.md`.

**Not done / deferred:**
- I-01, I-02, I-39, I-40 runtime/acceptance work (owner deferred manual verification; `verification-list.md` is ready).
- I-21 mobile shop tap: blocked on a lens→product mapping the mobile `/api/lenses` response does not expose; not guessed.
- I-18 remaining routes (cart/bulk/wholesale, orders legacy, order PATCH) still hand-validated; schemas exist in `catalog-order-schemas.ts`.
- I-24/I-31 admin-page badges (server DTO/health exist; page banner not yet wired).
- I-35/I-36/I-37 DB/client/CI tests: optional per V2.

---

## 13. File map (where to look)

**Orders**
- Place: `app/lib/catalog/place-catalog-order.ts`, `catalog-order-stock.ts`, `place-catalog-wholesale-batch.ts`, `catalog-order-reservation-core.ts`, `catalog-order-live-policy.ts`, `catalog-order-feature-flags.ts`
- Alternate: `app/lib/alternate-power-workflow.ts`
- Cancel: `app/lib/order-inventory.ts`, `app/lib/cancel-order.ts`, `app/lib/order-modifications.ts`, `app/api/orders/[id]/route.ts`
- Routes: `app/api/orders/**`, `app/api/cart/**`, `app/api/orders/wholesale-checkout/route.ts`, `app/api/orders/catalog/quote/route.ts`
- Admin UI: `components/admin-create-order-panel.tsx`, `components/admin-create-order-shop-browse.tsx`, `components/admin-create-order-freeze-bubble.tsx`
- Display: `app/lib/order-catalog-display.ts`, `app/lib/catalog/shop-stock.ts`
- Web: `components/shop/storefront-product-buy-screen.tsx`, `components/shop/grouped-power-picker.tsx`
- Mobile: `app/shop/storefront-product.tsx`, `components/grouped-power-picker.tsx`, `app/(tabs)/shop/products.tsx`
- Docs: `docs/orders/**`

**Grouping**
- Libs: `app/lib/catalog/product-sku-group-{cell-index,activate,crud,preview,snap,picker,resolve,order-snapshot,feature-flags,errors}.ts`
- Routes: `app/api/admin/catalog/lens-products/[id]/sku-group/**`, `app/api/storefront/products/[productId]/power-picker/route.ts`, `app/api/catalog/powers/resolve-selection/route.ts`
- Admin UI: `components/catalog/product-sku-group-section.tsx`, `app/(admin)/inventory/products-catalog/[id]/page.tsx`
- Web: `components/shop/grouped-power-picker.tsx`, `components/shop/storefront-product-buy-screen.tsx`
- Mobile: `components/grouped-power-picker.tsx`, `app/shop/storefront-product.tsx`
- Tests: `product-sku-group-*.test.ts`, `product-sku-group.integration.test.ts`, `scripts/e2e-product-sku-group.mjs`
- Docs: `docs/product-grouping/{context,developer-plan,runbook}.md`

**Finance**
- Libs: `app/lib/finance/{negotiate-line-math,quote-admin-catalog-cart,create-invoice-from-order,tax-calc,credit-limit,credit-limit-gate,pricing-tier,pricing-tier-math,sync-order-invoice-pricing,admin-order-negotiate-feature-flags,company-settings,void-unpaid-invoice,payments,journal}.ts`
- Routes: `app/api/orders/catalog/quote/route.ts`, `app/api/admin/clients/[id]/finance-party/route.ts`, `app/api/invoices/[id]/route.ts`, `app/api/invoices/[id]/pdf/route.ts`, `app/api/admin/finance/**`
- UI: `components/admin-create-order-panel.tsx` (negotiation), `components/admin-customer-finance-party.tsx`, `app/(admin)/finance/**`, `app/(admin)/clients/[id]/page.tsx`
- Docs: `docs/finance/{context,developer-plan}.md`, `docs/finance-deferred.md`

**Tests / commands**
- `npm run test:sku-group-unit` (source-text/unit for grouping + order display + place source test)
- `npm run test:sku-group-integration` (opt-in DB; needs env)
- `npm run test:sku-group-e2e` (script)
- `npm run test:storefront-unit` / `:storefront-integration` / `:storefront-e2e`
- `npm run test:unit` (broad unit set incl. order/finance pure math)
- `npm run test:finance-integration` (opt-in DB)
- `npm run db:generate` after any schema change (stale Prisma client has caused 500s before)

---

## 14. Risk register (ranked)

| Rank | Risk | Source gap |
|---|---|---|
| 1 | Gate 3 never ran; production cutover unproven across all 3 clients | O-01, X-04 |
| 2 | Money formula deviation (tier on edited gross) — silent over/under discount | F-01, X-01 |
| 3 | Alternate accept hides errors and downgrades LIVE policy | O-03 |
| 4 | Staff legacy writes + legacy wholesale fallback can diverge stock | O-02 |
| 5 | Finance negotiation dead in any env without `ADMIN_ORDER_NEGOTIATE=1` | F-02, X-03 |
| 6 | Wholesale catalog coverage holes = dead-end cards / lost range | O-06 |
| 7 | Grouping flag ON without staging gate + axis-naive preview misleads ops | G-01, G-02 |
| 8 | Two TOCTOU races (credit, cancel invoice gate) | O-04, O-05 |
| 9 | SKU leakage in customer payloads; list price shown to customer | O-09, G-05, F-07, X-02 |
| 10 | Untested new money code + source-text "tests" give false confidence | F-04, O-14, G-10 |

---

## 15. How to keep this doc current

- When an `I-xx` item ships, tick its acceptance in `implementation-plan.md` and change the matching gap's status here to `CLOSED (<commit>)` with a one-line evidence note.
- If a plan doc is amended by the doc owner, record the amendment date here under §11 "Doc drift".
- Never delete a gap row; mark it closed with the resolving commit so the history of divergences stays auditable.
