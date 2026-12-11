# Orders context — dual paths today

**Audience:** Engineers  
**Companion:** [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md)

---

## 1. Product lock (this program)

| Lock | Decision |
|------|----------|
| Stockable self-serve + walk-in | **LIVE only** |
| NON_LIVE | **Admin only** (server-enforced) |
| Admin create | Same **web shop** feel + customer + **browser tabs** + UI freeze bubble (no TTL) |
| Wholesale | In scope — attribute remap + compare script + write power ids |
| RX / colour / photo | Out of cutover feature work; do not regress |
| Finance (pair price / GST / money model) | **Deferred** — total change later |
| Legacy data | **Keep** tables + historical FKs; do not delete |
| Customer UX | Same feel; names not SKUs; mobile restore old storefront UI |

---

## 2. Dual Order identity (SoT after PHASE-A)

| Field | Meaning |
|-------|---------|
| `lensId` / `lensType` | Legacy leaf FKs — **historical** and any remaining legacy place |
| `lensProductPowerId` | Catalog power leaf — **new stockable writes** |
| `reservedQuantity` | Catalog reservation on the order row |
| `checkoutBatchId` | Groups multi-line checkout (one Order ≈ one line still) |

New LIVE/NON_LIVE stockable place must set **power id**, not invent legacy `lensId` from power id.

Lists/detail/GST **display** must dual-read: prefer catalog name when power id present, else legacy.

---

## 3. Place paths (backend)

| Path | Entry | Stock | Notes |
|------|-------|-------|-------|
| Catalog | `POST /api/orders/catalog` → `placeCatalogOrder` | `reserveCatalogStockForOrder` | SV/KT/V2 allowlist; LIVE/NON_LIVE |
| Legacy retail | `POST /api/orders` (+ helpers) | Legacy lens decrement / reserve | Still exists; cutover stops **new** stockable self-serve here |
| Wholesale | `POST /api/orders/wholesale` (+ batch) | Today mostly legacy matrix | PHASE-E → power ids |
| RX / colour | Dedicated routes | Hold / lab | Out of cutover |

Core files:

- `app/lib/catalog/place-catalog-order.ts`  
- `app/lib/catalog/catalog-order-stock.ts`  
- `app/lib/cancel-order.ts`  
- `app/lib/order-inventory.ts`  
- `app/lib/procurement-requests.ts`  
- `app/lib/delivery-pack.ts`  
- `app/api/orders/catalog/route.ts`  
- `app/api/orders/route.ts`  
- `app/api/orders/wholesale/**`

---

## 4. Cart / reservation today

- Cart lines may still carry legacy `lensId`  
- Catalog place expects `lensProductPowerId` + qty + LIVE/NON_LIVE  
- `CartReservation` / stock-check freeze must remain respected (`assertCatalogPowersNotFrozen`)  
- Web cart: sequential place + **clear cart on any success** (partial OK) — see PRESERVE §7

---

## 5. Catalog stock availability (summary)

```text
available = quantity - blockedQty - openReserved
openReserved = catalog Orders + WholesaleOrderLineItems with power (after E)
LIVE: need available >= qty
NON_LIVE: reserve min(qty, available); shortage → procurement
```

---

## 6. Admin create order (today vs target)

**Today:** `components/admin-create-order-panel.tsx` + `app/(admin)/orders/new/page.tsx`

- Wizard: Customer → Type → Build → Review → Confirm  
- Channels: CATALOG | RX (no wholesale in panel)  
- CATALOG: power search by SKU/name — **not** storefront shop UX  

**Target (PHASE-D):** same web shop browse→detail→cart + customer select + browser tabs + UI freeze bubble. Replace wizard-as-SoT.

---

## 7. Web app surfaces

| Concern | Paths |
|---------|--------|
| Browse | `lib/lenses-api.ts`, `components/shop/shop-screen.tsx`, `shop-products-screen.tsx`, `storefront-product-card.tsx` |
| Detail / buy (legacy) | `app/(customer)/shop/products/[id]`, `components/shop/lens-product-detail-screen.tsx` |
| Cart | `contexts/cart-context.tsx`, `lib/cart-api.ts`, `lib/orders-api.ts`, `components/cart/cart-screen.tsx` |
| Catalog sidecar | `app/(customer)/shop/catalog`, `lib/catalog-stock-api.ts` — **remove NON_LIVE for customers** |
| Wholesale | `components/wholesale/*`, `lib/wholesale-*.ts`, `contexts/order-mode-context.tsx` |
| On-behalf | `employee-order-on-behalf-screen.tsx`, walk-in panels |

---

## 8. Mobile app surfaces

| Concern | Paths |
|---------|--------|
| Browse | `lib/lenses-api.ts`, `app/(tabs)/shop/products.tsx`, `components/storefront-product-card.tsx` |
| Cart / orders | `lib/cart.tsx`, `lib/cart-api.ts`, `lib/orders-api.ts` |
| Wholesale | `app/wholesale/`, `components/wholesale-qty-matrix.tsx` |
| Catalog sidecar | `app/shop/catalog.tsx`, on-behalf catalog — LIVE only |
| UI restore | PHASE-C — git history; candidate `4095b6320a77c0f28a66731e0fc3bffc1baba46a` |

---

## 9. Roles

| Role | Order behaviour |
|------|-----------------|
| CUSTOMER | Self cart/checkout; own orders; **LIVE only** |
| EMPLOYEE | On-behalf + fulfillment; walk-in; **LIVE only** for place |
| ADMIN | Full ops; **LIVE or NON_LIVE** |

Eligibility: `customer-order-eligibility.ts`, `admin-create-order-eligibility.ts`.  
Walk-in = staff-created (`createdByStaffId`); Path A self-signup ≠ walk-in (`docs/requested-changes.md` Path C).

---

## 10. Pricing / finance hooks (shared — keep calling; redesign later)

- Pair price → `orderTotalFromPairPrice` (`lens-pricing.ts`) — **do not redesign**  
- Tier snapshot → `pricing-tier.ts` on place — keep writing  
- Credit gate → `assertHardCreditAtCheckout` — keep  
- Loyalty redeem → customer self only on catalog route today — keep  
- Invoice → `create-invoice-from-order.ts` — keep call; GST **display** dual-read in F; money model later  

---

## 11. Gaps the phases close

1. Main cart/checkout still legacy → A/B  
2. Shop PDP still legacy → C  
3. Admin create ≠ shop → D  
4. Wholesale never sets power id → E  
5. Labels / alternate power / GST **display** → F (not money redesign)  
6. Mobile UI drift → C  
7. LIVE/NON_LIVE exposed to customers → B/C/D policy  

---

## 12. Explicit non-goals

- Redesigning customer visual language (except restore mobile baseline)  
- Order header + line items table (unless product lead reopens)  
- RX / colour / photo cutover features  
- Deleting historical legacy FKs / legacy tables  
- Finance / pair pricing / GST formula / WAC redesign  
- Migrating every old order row onto `lensProductPowerId` (optional later; not required to ship)

---

## 13. Migration stance

| Action | This program |
|--------|----------------|
| Add dual columns / dual-read | Yes |
| Write new stockable orders with power id | Yes |
| Keep legacy columns on old rows | Yes |
| Drop legacy tables | **No** |
| Backfill all history to power id | **No** (optional later) |
| Feature-flag cutover | Yes (prefer) |
