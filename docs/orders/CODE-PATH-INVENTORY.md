# Code-path inventory (closed set)

**Audience:** Engineers  
**Purpose:** Every **known** orders cutover surface in code as of the audit — and every surface found later while implementing.  
If a path is not listed, add it here **and** in ACCEPTANCE in the same PR ([DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md)).  
**Living closed set:** complete relative to what we have coded and audited, not a claim that nothing new can appear.

Finance money redesign is deferred; hooks still listed where they touch place/cancel.

---

## 1. Place / write APIs (backend)

| Route / lib | Stockable identity today | LIVE policy today | Cutover action |
|-------------|--------------------------|-------------------|----------------|
| `POST /api/orders/catalog` | `lensProductPowerId` | Accepts NON_LIVE for CUSTOMER/EMPLOYEE/ADMIN | **Force LIVE** unless ADMIN |
| `POST /api/orders` (power branch) | power from body or `CartReservation.lensProductPowerId` | Same NON_LIVE leak | **Force LIVE** unless ADMIN |
| `POST /api/orders` (legacy branch) | `lensType` + `lensId` | N/A legacy reserve | Keep for history / RX siblings; flag off for SV/KT/V2 self-serve after C |
| `placeCatalogOrder` | power leaf | `live` boolean | SoT place |
| `POST /api/orders/wholesale-checkout` | **legacy `lensId` only** | N/A | PHASE-E → power ids |
| `POST /api/orders/rx` | RX | hold | Out of cutover feature; no regress |
| `POST /api/orders/rx/prescription` | RX | hold | Out of cutover feature; no regress |
| `POST /api/orders/color-lens` | colour | special | Out of cutover feature; no regress |
| `POST /api/orders/photo` | retired | **410** | Keep retired |

### `placeCatalogOrder` error codes (must handle in clients)

| Code | HTTP | When |
|------|------|------|
| `INVALID_QUANTITY` | 400 | qty not positive int |
| `POWER_NOT_PRICED` / missing power | 400 | no priced leaf |
| `DELIVERY_INVALID` | 400 | bad delivery service |
| `CUSTOMER_NOT_FOUND` | 404 | bad customer |
| `CREDIT_LIMIT` | 403 | hard credit fail |
| `FAMILY_UNSUPPORTED` | 400 | not SV/KT/V2 |
| `PRICE_CHANGED` | 409 | sellingPrice moved mid-flight |
| `LOYALTY_INVALID` | 400 | redeem fail |
| `POWER_NOT_FOUND` | 404 | lock miss |
| `VARIANT_INACTIVE` | 409 | product/variant inactive |
| `INSUFFICIENT_CATALOG_STOCK` | 409 | LIVE shortage |
| `LEAF_FROZEN` | (freeze helper) | stock-check freeze |

Stock helper messages without stable code (still must surface): cannot pack unreserved/blocked; insufficient physical stock on pick.

---

## 2. Cart APIs

| Route | Catalog power today | Gap |
|-------|---------------------|-----|
| `GET/POST/PATCH/DELETE /api/cart` | Optional `lensProductPowerId`; **still sets `lensId = legacyLensId ?? powerId`** | PHASE-B: stop fake bridge; require power for cutover lines |
| `POST /api/cart/bulk` | **legacy only** (no power id) | PHASE-B: support power lines or reject for cutover families |
| `POST /api/cart/wholesale` | **legacy lensId** | PHASE-E |

---

## 3. Mutate / cancel / fulfill APIs

| Route / lib | Catalog aware? | Must preserve |
|-------------|----------------|---------------|
| `PATCH/DELETE /api/orders/[id]` cancel | Yes → `cancelOrderInTransaction` | Invoice gate → restore → PR cancel rules → void txn → loyalty → void unpaid → audit |
| `order-modifications` approve | Catalog-only request; **approve cancels old order** then customer re-shops | Keep; new order via catalog |
| `alternate-suggestions` * | Uses `order.lensProductPowerId` | PHASE-F complete for new orders |
| Pick/pack in `[id]/route` | Branches on `lensProductPowerId` → `setOrderPickedQuantity` / catalog pick | No legacy double-decrement |
| Pack + delivery | Catalog packed path + `delivery-pack` | Charge at pack |
| `warehouse-release` | No power-specific branch found | Do not break RX/hold classification |
| `dispatch` / `dispatch-override` | General | Keep for catalog rows |
| `procurement/not-available` | General | Keep |
| `refund` / refund payouts | Finance-adjacent | Do not redesign money; do not break catalog order refund eligibility |
| Returns (`returns.ts`) | Has catalog range helpers | Return stock must hit catalog leaf for power orders (F) |

---

## 4. Admin UI (backend repo)

| Surface | Today | Cutover |
|---------|-------|---------|
| `orders/new` + `admin-create-order-panel.tsx` | Wizard + power search + **NON_LIVE** | PHASE-D shop+tabs; ADMIN may keep NON_LIVE |
| Order detail / list serializers | Partial catalog labels | A + F dual-read |

---

## 5. Web app surfaces

| Surface | Path | Gap |
|---------|------|-----|
| Shop browse | `shop-screen`, storefront cards | Mostly done |
| Shop PDP buy | `lens-product-detail-screen` + legacy fetch | PHASE-C → catalog |
| Customer catalog sidecar | `app/(customer)/shop/catalog` | **NON_LIVE UI** — remove; LIVE only |
| Employee on-behalf catalog | `employee/orders/on-behalf/catalog` | **NON_LIVE UI** — remove |
| Cart checkout | `cart-screen.tsx` | Partial success + clear cart; wire power place |
| `orders-api` build payload | Sends LIVE when power present | OK; server must still force |
| `catalog-stock-api` | Posts to `/api/orders/catalog` with stockMode | Server force |
| Wholesale | `components/wholesale/*` | PHASE-E |
| Change order | `my-orders/[id]/change` | Catalog modification; link to catalog |

---

## 6. Mobile app surfaces

| Surface | Path | Gap |
|---------|------|-----|
| Shop browse | `(tabs)/shop` | UI restore PHASE-C |
| Customer catalog | `app/shop/catalog.tsx` | **NON_LIVE** — remove |
| On-behalf catalog | `app/shop/on-behalf-catalog.tsx` | **NON_LIVE** — remove |
| On-behalf entry | `employee-order-on-behalf.tsx` | LIVE only place |
| Cart / orders-api | `lib/cart*.ts`, `lib/orders-api.ts` | Power + LIVE |
| Wholesale | `app/wholesale/**` | PHASE-E |
| Change order | `app/shop/change-order.tsx` | Catalog modification |
| Baseline SHA | candidate `4095b6320a77c0f28a66731e0fc3bffc1baba46a` | Verify + record |

---

## 7. Stock / reservation math (shared)

| Helper | Behaviour |
|--------|-----------|
| `lockCatalogOrderPower` | `FOR UPDATE` + freeze + active check |
| `calculateCatalogReservation` | LIVE full; NON_LIVE `min(qty, available)` |
| `getCatalogReservedForPowers` | Open catalog orders + wholesale lines with power (after E) |
| Movements | RESERVED / RELEASED / PICKED / RESTORED / RETURNED |

---

## 8. Explicit non-cutover (still regression)

- RX form + prescription routes  
- Colour lens route  
- Photo **410**  
- Historical legacy FK rows (read forever)  
- Finance formula redesign  

---

## 9. How this stays at 100% coverage

1. Before merging any orders cutover PR: grep for new `place` / `cart` / `wholesale` / `NON_LIVE` / `lensProductPowerId` call sites.  
2. If new → add row here + ACCEPTANCE checkbox.  
3. Staging run of ACCEPTANCE is the **runtime** 100% gate ([GO-CRITERIA.md](./GO-CRITERIA.md)).
