# Must-preserve behaviours (non-finance)

**Audience:** Engineers  
**Rule:** Cutover must keep these behaviours. **Do not remove** legacy tables, historical rows, or old FKs on existing orders. New writes use catalog; old data stays readable forever.

**Deferred (do not redesign in this program):** pair/piece money math, GST/HSN source, invoice amount formulas, WAC — product lead will replace finance later. Still **preserve cancel gates / void unpaid / loyalty reverse / credit gate** as they work today unless a finance project replaces them.

---

## 1. Naming traps (three different “products”)

| Name | What it is | Orders cutover |
|------|------------|----------------|
| `LensProduct` / Variant / Power | **SoT** catalog | New writes |
| `CatalogProduct` / Range / Leaf | Older RW-09 facade over legacy | Do not extend as SoT |
| `CatalogProductLine` | Legacy merchandising / GST name match | Leave until finance project; do not delete |

---

## 2. Family allowlist (catalog place)

`place-catalog-order.ts` maps family codes:

- `SV` → `SINGLE_VISION`
- `KT` → `KRYPTOK`
- `V2` → `PROGRESSIVE`

Anything else → `FAMILY_UNSUPPORTED`.  
OriVision / Magnus / Bifocal / colour specials stay on **legacy or out-of-scope** paths until a later program. Do not silently invent mappings.

---

## 3. Stock reservation (catalog)

File: `app/lib/catalog/catalog-order-stock.ts`

- `FOR UPDATE` lock on `LensProductPower` before available math  
- `assertCatalogPowersNotFrozen` — stock-check freeze blocks place  
- Available = `quantity - blockedQty - openReserved` (`getCatalogReservedForPowers`)  
- **LIVE:** `available < qty` → `INSUFFICIENT_CATALOG_STOCK` (409)  
- **NON_LIVE:** `reservedQuantity = min(qty, available)`; shortage → procurement  
- Inactive variant/product → `VARIANT_INACTIVE`  
- Movements: RESERVED / RELEASED / PICKED / RESTORED / RETURNED + audit  

Open reserved includes catalog `Order` rows **and** `WholesaleOrderLineItem` with power ids (see `catalog-stock-position.ts`). After PHASE-E, wholesale must feed this.

---

## 4. LIVE / NON_LIVE policy (locked)

| Actor | Allowed |
|-------|---------|
| CUSTOMER (web/mobile self) | **LIVE only** — server must force even if client sends NON_LIVE |
| EMPLOYEE on-behalf / walk-in | **LIVE only** |
| ADMIN | LIVE or NON_LIVE |

**Must patch:** `app/api/orders/catalog/route.ts` (today accepts NON_LIVE for customer/employee). Same for any short-circuit in `app/api/orders/route.ts`.  
**Must remove UI:** customer `/shop/catalog`, employee on-behalf catalog (web + mobile) NON_LIVE controls.

---

## 5. Place side-effects to keep (catalog path)

From `place-catalog-order.ts` (and parity for cutover checkouts):

- Credit hard gate `assertHardCreditAtCheckout`  
- Tier snapshot fields on order (keep writing today’s fields even if finance later changes display)  
- Loyalty redeem **only** when `actorRole === CUSTOMER`  
- Delivery **service id** stored at place; **charge computed at pack** (`delivery-pack.ts`) — do not invent charge-at-place  
- `dispatchSlotForNow()` → dispatch date / cutoffDeferred  
- Assignee via `resolveOrderAssigneeId` / `assignmentCreateFields`  
- Attribution `resolveOrderAttribution` → `placedBy` / `orderSource`  
- Invoice create (keep calling today’s helper; finance may replace later)  
- `needsProcurement` when NON_LIVE shortage  
- Original power version create  
- Staff notification / order activity / audit  

---

## 6. Cancel (must preserve rules)

File: `app/lib/cancel-order.ts` (+ callers that gate first)

1. Lock order `FOR UPDATE`  
2. Reject if already CANCELLED  
3. **Before cancel UI/API proceeds:** `assertOrderInvoiceAllowsCancellation` — paid / allocated / credit-note invoices **block** cancel  
4. `restorePickedStock` (catalog or legacy branch)  
5. `cancelUnallocatedOrderDemand`: cancel OPEN `ORDER_SHORTAGE` PRs **only if no open PO allocation** (`hasSupplierCommitment` → **skip**, leave PR)  
6. Void linked sale transaction if present  
7. `reverseRedemption` (idempotent-style loyalty reverse)  
8. Order → CANCELLED; `reservedQuantity = 0`; clear `transactionId`; set `cancelReason`  
9. `voidUnpaidInvoiceOnOrderCancel`  
10. Audit `ORDER_CANCELLED`  

Cutover must run the same pipeline for catalog-power orders.

---

## 7. Cart checkout batch (observed today — keep)

Web `components/cart/cart-screen.tsx` (mobile cart equivalent):

- Builds `checkoutBatchId`  
- Places wholesale then retail lines sequentially  
- **Partial success allowed:** if `successCount > 0`, **clears entire cart** even when some lines failed  
- Surfaces combined success + failure messages  

Wholesale API returns `successCount` / partial failures.  
Document and keep this behaviour unless product lead changes it.

---

## 8. Fulfillment

- Pick/pack: `order-inventory.ts` — catalog power → `changeCatalogOrderPicked`; legacy → old decrement  
- Delivery charge at **PACKED**  
- `warehouseHold` / RX lab lists: **do not break** classification; stockable catalog retail orders are not RX-hold by default  

---

## 9. Employee / admin on-behalf surfaces (must cut over)

| Surface | Path |
|---------|------|
| Admin create | `orders/new` + `admin-create-order-panel.tsx` → PHASE-D shop+tabs |
| Web employee | `employee-order-on-behalf-screen.tsx`, `/employee/orders/on-behalf/catalog` |
| Mobile employee | `employee-order-on-behalf.tsx`, `shop/on-behalf-catalog.tsx` |
| Walk-in | Path C rules in `docs/requested-changes.md` — staff-created only |

All staff on-behalf stockable place → catalog LIVE (admin may NON_LIVE only on admin UI).

---

## 10. Storefront browse vs buy

- Cards/products browse may already be storefront APIs  
- Some cards are **browse-only** until PHASE-C wires detail→cart  
- Do not leave customers on legacy PDP for SV/KT/V2 after C ships  

---

## 11. Bridge / dual-write (today → B)

**Today (debt):** `POST /api/cart` still does `lensId = leaf.legacyLensId ?? powerId` when power id is sent.  
**After PHASE-B:** cutover lines must not depend on that fake bridge; do not decrement legacy on-hand for new catalog orders.  
**Bulk cart:** `POST /api/cart/bulk` is legacy-only today — must gain power support or refuse cutover families.  
Do not delete historical legacy order FKs.

---

## 12. Colour / RX / photo

- Out of cutover feature work  
- **Regression:** existing RX/colour place + hold markers must keep working while catalog cutover ships  
- Photo remains retired (`POST /api/orders/photo` → **410**)

---

## 13. NON_LIVE UI files that must lose customer/employee control

| App | File |
|-----|------|
| web | `app/(customer)/shop/catalog/page.tsx` |
| web | `app/(employee)/employee/orders/on-behalf/catalog/page.tsx` |
| mobile | `app/shop/catalog.tsx` |
| mobile | `app/shop/on-behalf-catalog.tsx` |
| admin | `admin-create-order-panel.tsx` — ADMIN may keep NON_LIVE |

Server must force LIVE even if a stale client still sends NON_LIVE.

---

## 14. Modification approve

Approve path cancels the old catalog order (invoice-gated) — customer places a **new** order. Do not invent silent in-place stock edit as SoT.

---

## 15. Plan ↔ code (perfect fit)

Docs point the work; they do not pretend every edge is known before coding.  
While implementing: discover edge → update inventory + ACCEPTANCE same PR → [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md).  
Runtime proof: [GO-CRITERIA.md](./GO-CRITERIA.md) Gate 3.
