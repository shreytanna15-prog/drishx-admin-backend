# Acceptance & edge cases (orders cutover)

**Audience:** Engineers + QA  
**Rule:** Do not call cutover “done” until these pass on staging.  
**100% definition:** [GO-CRITERIA.md](./GO-CRITERIA.md) + closed set [CODE-PATH-INVENTORY.md](./CODE-PATH-INVENTORY.md).  
**Finance:** Money formula / pair pricing / GST redesign are **out**. Still verify today’s **hooks** still fire (credit block, loyalty reverse, void unpaid invoice, invoice create).  
**Current Gate 3 run sheet:** [STAGING-ACCEPTANCE-RUN-2026-12-16.md](./STAGING-ACCEPTANCE-RUN-2026-12-16.md) (interactive boxes pending human QA).

Companion: [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md)

---

## A. Identity & dual-read (PHASE-A)

- [ ] New catalog place writes `lensProductPowerId`; does **not** set fake `lensId = powerId`  
- [ ] Historical order with only legacy FKs still loads in admin + customer order detail  
- [ ] Historical order list shows **customer-facing name** (not raw id / not SKU-only)  
- [ ] Mixed list (legacy + catalog rows) sorts/filters without crash  
- [ ] GST **display** / invoice line **label** dual-read: catalog name when power present, else legacy (amounts may stay old math)  
- [ ] Order search by customer name / order number still finds both identity types  
- [ ] Staff assignment / reassign works on catalog-power orders  
- [ ] Activity / audit rows still create for catalog place  

---

## B. Stock & LIVE / NON_LIVE (PHASE-B + stock)

- [ ] LIVE place with `available >= qty` → reserved; stock movement RESERVED  
- [ ] LIVE place with `available < qty` → 409 `INSUFFICIENT_CATALOG_STOCK`; no order row  
- [ ] Concurrent LIVE places on same power: one succeeds, other fails or both respect lock (no oversell)  
- [ ] Power under stock-check freeze → place blocked with clear error  
- [ ] Inactive product/variant → `VARIANT_INACTIVE`  
- [ ] NON_LIVE (admin only): full stock → reserve qty; no procurement  
- [ ] NON_LIVE (admin only): partial stock → reserve available; `needsProcurement`; PR created  
- [ ] NON_LIVE (admin only): zero stock → reserve 0; PR for full qty  
- [ ] CUSTOMER API with `availabilityMode: NON_LIVE` → **rejected / forced LIVE** (server)  
- [ ] EMPLOYEE on-behalf with NON_LIVE → **rejected / forced LIVE**  
- [ ] ADMIN may place NON_LIVE  
- [ ] Customer shop catalog UI has **no** NON_LIVE control  
- [ ] Employee on-behalf catalog UI has **no** NON_LIVE control (web + mobile)  

---

## C. Cart & checkout batch (PHASE-B)

- [ ] Cart line stores `lensProductPowerId` (not legacy-only) for SV/KT/V2  
- [ ] Checkout sends catalog place (or equivalent) with batch id  
- [ ] Multi-line: shared `checkoutBatchId` on success rows  
- [ ] Partial failure: successes persist; failures reported; **cart clear when successCount > 0** (today’s behaviour)  
- [ ] All fail: cart not cleared; errors shown  
- [ ] Credit hard fail: no order; clear message  
- [ ] Loyalty redeem: customer self only; staff place without redeem unless product says otherwise  
- [ ] Delivery **service** chosen at place; **charge** not wrongfully baked as final until pack  
- [ ] Unsupported family in cart → clear `FAMILY_UNSUPPORTED` (no silent map)  

---

## D. Shop / mobile buy (PHASE-C)

- [ ] Browse cards → product detail uses storefront/catalog identity  
- [ ] Add to cart from detail works without legacy PDP for SV/KT/V2  
- [ ] Customer-facing titles are product/variant names (not SKU-primary)  
- [ ] Mobile UI matches restored baseline (candidate commit documented in PHASE-C)  
- [ ] Mobile place uses storefront/catalog APIs (not accidental legacy-only)  
- [ ] OriVision / unsupported families: either hidden from cutover shop or clear “not available here” — **not** broken place  

---

## E. Admin create + tabs (PHASE-D)

- [ ] Admin create uses shop browse→detail→cart feel (not power-SKU wizard as SoT)  
- [ ] Customer select + walk-in Path C still works  
- [ ] Multiple browser tabs = independent carts/sessions (no shared accidental cart)  
- [ ] UI freeze bubble when stock-check freeze hits (no server TTL invent)  
- [ ] Admin can choose NON_LIVE; employee path cannot  
- [ ] Confirm place creates catalog-power order(s)  
- [ ] RX entry still reachable without breaking catalog path  

---

## F. Wholesale (PHASE-E)

- [ ] Attribute remap table covers current matrix axes (sphere/cyl/add/etc. as product defines)  
- [ ] Compare script: old matrix vs new catalog leaf set — mismatches listed, zero silent drop  
- [ ] Place writes `lensProductPowerId` on wholesale line items  
- [ ] Reserved qty counts in `getCatalogReservedForPowers` / open reserved  
- [ ] LIVE shortage rejects; NON_LIVE (if admin wholesale allows) follows PRESERVE  
- [ ] Partial batch failures surface like retail cart  
- [ ] Customer name / product names on wholesale confirmation — not SKU-only  

---

## G. Cancel & procurement (all phases)

- [ ] Cancel locks order; already CANCELLED → friendly idempotent/error  
- [ ] Paid / allocated / credit-note invoice → **cannot** cancel (`assertOrderInvoiceAllowsCancellation`)  
- [ ] Unpaid invoice → voided on cancel  
- [ ] Catalog reserved/picked stock restored (movements RESTORED / RELEASED as designed)  
- [ ] Unallocated OPEN `ORDER_SHORTAGE` PR → CANCELLED  
- [ ] PR with open PO allocation → **left open** (not cancelled)  
- [ ] Loyalty redemption reversed  
- [ ] Sale transaction voided when linked  
- [ ] Audit `ORDER_CANCELLED` present  

---

## H. Fulfillment / pack / delivery

- [ ] Pick on catalog order moves stock correctly (no legacy double-decrement)  
- [ ] Pack triggers delivery charge path (`delivery-pack.ts`)  
- [ ] Dispatch date / cutoffDeferred still set on place  
- [ ] Warehouse hold / RX lists do not mis-classify stockable catalog retail  
- [ ] Return path restores catalog stock when applicable  

---

## I. Regression (must not break)

- [ ] Old legacy-only orders: view, cancel (if allowed), fulfill still work  
- [ ] RX place + hold still work  
- [ ] Colour specials still work  
- [ ] Photo still 410 / retired  
- [ ] Admin order modification / approval flow still opens  
- [ ] Notifications still fire for new catalog orders  

---

## J. Finance hooks (preserve only — not redesign)

- [ ] Credit gate still blocks over-limit checkout  
- [ ] Invoice still created on successful place (old math OK)  
- [ ] Loyalty redeem + reverse on cancel still work  
- [ ] Void unpaid invoice on cancel still work  
- [ ] **Do not fail cutover** because pair price UI looks “wrong” under future money redesign — track under finance project  

---

## K. Rollback / data safety

- [ ] Feature flag can send self-serve back to legacy place without deleting catalog orders already placed  
- [ ] No migration drops legacy columns  
- [ ] No truncate of historical order tables  

---

## L. Place error codes (every client must handle / not crash)

- [ ] `INVALID_QUANTITY`  
- [ ] `POWER_NOT_PRICED` / missing power  
- [ ] `DELIVERY_INVALID`  
- [ ] `CUSTOMER_NOT_FOUND`  
- [ ] `CREDIT_LIMIT`  
- [ ] `FAMILY_UNSUPPORTED`  
- [ ] `PRICE_CHANGED`  
- [ ] `LOYALTY_INVALID`  
- [ ] `POWER_NOT_FOUND`  
- [ ] `VARIANT_INACTIVE`  
- [ ] `INSUFFICIENT_CATALOG_STOCK`  
- [ ] `LEAF_FROZEN` (stock-check freeze)  
- [ ] Pack: cannot pack unreserved/blocked catalog stock  
- [ ] Pack: insufficient physical catalog stock  

---

## M. Cart bridge / bulk (PHASE-B)

- [ ] After B: cart does **not** rely on `lensId = powerId` fake bridge for cutover lines  
- [ ] `POST /api/cart/bulk` either accepts power lines or refuses cutover families with clear error  
- [ ] Consume cart reservation after successful catalog place (existing `consumeCartReservation` behaviour kept)

---

## N. Modification / alternate / photo

- [ ] Modification request only for catalog-power orders (current rule)  
- [ ] Approve cancels old order (invoice-gated) — customer places new catalog order  
- [ ] Alternate suggest/accept works with `lensProductPowerId`  
- [ ] Photo place still **410**  

---

## O. Inventory completeness gate

- [ ] Every row in [CODE-PATH-INVENTORY.md](./CODE-PATH-INVENTORY.md) either done or explicitly out-of-scope with regression check  
- [ ] Grep before merge: no new `NON_LIVE` customer/employee UI left  
- [ ] Grep before merge: no new place path missing from inventory  

---

## Keeping 100% (plan ↔ code)

This file will **grow**. Docs never claim to have predicted every edge before implementation.  
When coding reveals an edge → add a checkbox here (+ inventory if new surface) **in the same PR** — see [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md).  

Staging run of the **then-current** checklist = runtime Gate 3 ([GO-CRITERIA](./GO-CRITERIA.md)).
