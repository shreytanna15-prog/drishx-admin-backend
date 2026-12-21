# Verification List — Orders · Grouping · Finance

**Purpose:** one complete list of everything that can be tested, so the **product owner decides what to verify manually** after each wave goes live. This is decision **V3** (2026-12-19).
**How to use:** tick the ✔ column (and date/notes) for the rows you choose to run. Rows marked **Auto** are already proven by unit tests before every deploy — no manual work needed. There is no staging (V1): everything below runs **in production**. Kill-switch drills (Rollback rows) flip a server env var + restart and flip it back — do them one at a time, off-peak.
**Companion sheets:** detailed step-by-step sheets live in `implementation-plan.md` §12.1 (Orders Gate 3), §12.2 (Grouping), §12.3 (Finance). Authoritative Orders sheet: `docs/orders/STAGING-ACCEPTANCE-RUN-2026-12-16.md` (file name kept).

**Legend:** `Manual` = human click-through · `API` = HTTP call/JSON inspection · `Auto` = unit suite covers it · `Rollback` = flag drill · **Wave** = when the row becomes testable.

---

## A. Orders — placing & lifecycle

| # | Check | How | Expected | Wave | Method | ✔ |
|---|---|---|---|---|---|---|
| A1 | Web customer shop → cart → checkout | Buy a grouped Dreamz card (or ungrouped fallback), pick LIVE power, checkout | `POST /api/orders/catalog` → 201; correct power label on order; invoice created | 0 | Manual | |
| A2 | Web employee on-behalf catalog order | Employee create-on-behalf → shop browse → pick customer/power → place | Order placed with `EMPLOYEE` actor + attribution to the customer | 0 | Manual | |
| A3 | Web wholesale matrix batch | Add cells for SV/KT/V2 → `POST /api/orders/wholesale-checkout` | Multi-product batch splits per product; NON_LIVE rejected for non-admin | 0 | Manual | |
| A4 | Mobile shop + cart + place | Same as A1 on mobile app | Shop/cards render; picker works; order + invoice created | 0 | Manual | |
| A5 | Mobile wholesale uses catalog path | Place a wholesale order from mobile | SV/KT/V2 orders go through catalog path, not legacy `product-order` | 0 | Manual | |
| A6 | Admin create panel multi-tab | Two tabs, different customers/carts/stock modes; place in one | Other tab state preserved; freeze bubble shows UI-only warnings | 0 | Manual | |
| A7 | Alternate-power accept (normal) | Order a catalog NA leaf → mark not available → suggestion → accept | New `OrderPowerVersion` with `lensProductPowerId`; fulfillment recommends procurement if short | 0 | Manual | |
| A8 | Alternate-power accept (frozen leaf) — no silent downgrade | Try accepting when the leaf is frozen/inactive | Clear error; suggestion stays PENDING — never silently downgrades LIVE→soft | 2 | Manual (I-15) | |
| A9 | Cancel unpaid catalog order | Admin cancels | Stock restored (`RESTORED` movement), unpaid invoice voided | 0 | Manual | |
| A10 | Cancel paid/allocated invoice blocked | Try cancelling an order whose invoice is paid | Cancel rejected (400); invoice intact | 0 | Manual | |
| A11 | Archive path behaves like cancel | Archive a cancelled/eligible order | Same gate as A9/A10 | 2 | Manual | |
| A12 | Concurrent credit limit (race) | Two checkouts for one customer whose combined total exceeds the limit | Exactly one succeeds, one gets 403 `CREDIT_LIMIT` | 2 | Code review + optional DB test (V2) | |
| A13 | Validation: junk payloads | Send quantity `0/-1/1.5/"2"`, missing stockMode, oversized notes | Structured 400 `VALIDATION_ERROR`, never 500/NaN | 2 | Auto (I-18 tests) | |
| A14 | Shop stock totals & no SKU leak | Search shop by a SKU code; inspect JSON | Product still found; **no `skuCode` in payload**; totals = visible items only | 2 | API | |
| A15 | Mobile shop card tap (SV/KT/V2) | Tap a shop card in mobile app | Lands on buy screen with picker — not a search dead-end | 2 | Manual | |
| A16 | Tax mapping warning | Quote a product with no HSN mapping | `taxIncomplete`/default-rate warning shown; listed in finance settings | 2 | Manual | |
| A17 | Wholesale batch header display | Open wholesale invoice/display | Uses line items; header doesn't show first line's price as order price | 2 | Manual | |
| A18 | Legacy write blocked — CUSTOMER | Legacy cart/order API call as customer | 403 `LEGACY_SELF_SERVE_DISABLED` | 2 | Auto + API | |
| A19 | Legacy write blocked — EMPLOYEE **and ADMIN** (D4) | Legacy write as employee, then as admin | 403 for both (flag off). With `LEGACY_SELF_SERVE_ORDERS=1` it works (rollback) | 2 | API | |
| A20 | Legacy reads unchanged | Open old orders/history in admin + customer views | Old data fully readable (legacy kept for reference, D4) | 2 | Manual | |
| A21 | Minor/fractional quantity rejected | Try `quantity: 1.5` on cart/order APIs | 400; no silent accept | 2 | Auto | |
| A22 | Wholesale legacy dead-end states | Tap unmatched/empty legacy card in wholesale matrix | "not orderable online — contact us" state, not a dead tap | 2 | Manual (I-40) | |

## B. Product grouping

| # | Check | How | Expected | Wave | Method | ✔ |
|---|---|---|---|---|---|---|
| B1 | Create + activate a group | Admin: group 3 equal-price Dreamz SKUs, activate | 200; active group + member order visible | 0 | Manual | |
| B2 | Activation rejections | Try price mismatch / half-grouped / collision | 409 `GROUP_NOT_ACTIVATABLE` with messages; nothing activates | 0 | Auto + Manual | |
| B3 | Grouped PDP (web) | Open product page | One card/one price ₹X/pair; grouped picker with ranges; no per-SKU tabs | 0 | Manual | |
| B4 | Picker snap behavior | Choose an SPH that narrows available CYL | CYL clamps to nearest legal/0 with a notice; never silently switches SKU | 3 | Manual | |
| B5 | Mobile picker parity | Same as B3/B4 on mobile | Same picker, ranges, snap; ADD/eye visible in cart | 3 | Manual | |
| B6 | Admin shop-browse grouped product | Create order → shop browse → grouped product | Resolves to leaf power; line added at group price | 0 | Manual | |
| B7 | Grouped order snapshot | Place retail order for grouped product | `Order.productSkuGroupId/Label` set; `listUnitPrice` = group price; `InvoiceLine.listUnitPrice` = group/2 | 1 | API/Manual | |
| B8 | Price drift doesn't kill orders | Edit a member price in DB so group ≠ variant | Place still works using group list; admin shows drift warning | 1 | Manual (I-10/I-24) | |
| B9 | Corrupt active group is safe | Collide member ranges in DB → open shop picker | Picker falls back to legacy list (no wrong SKU sold); admin red warning | 3 | Manual (I-24) | |
| B10 | DELETE active group blocked | API/UI DELETE on an active group | 409 `GROUP_ACTIVE`; deactivate first, then DELETE works | 3 | Auto + API | |
| B11 | Kill-switch: grouping off | Set `PRODUCT_SKU_GROUPING=0` + restart | Storefront uses legacy lists everywhere; admin CRUD still works; restore to `1` | 3 | Rollback | |
| B12 | Multi-axis preview & picker | Open preview + picker for 90°/180° fixture product | Axes shown separately; picker requires axis choice; no cross-axis color bleed | 3 | Manual | |
| B13 | Minus-sign fixture | Group with negative SPH/CYL ranges | Tiles without collision; sells end to end | 3 | Auto | |
| B14 | No SKU in storefront payloads | Web + mobile network inspection of picker/resolve/shop | No `skuCode` anywhere (D5) | 3 | API | |
| B15 | Member reorder persists | Reorder members with arrows, reload | Order persists; picker unaffected | 3 | Manual | |
| B16 | Locked-CYL display | Product where CYL can only be 0.00 | Visibly disabled "CYL 0.00 (only option)" chip | 3 | Manual | |
| B17 | Flag status visible to ops | Admin grouping section | Shows flag ON/OFF badge + health warnings for invalid groups | 3 | Manual | |

## C. Finance — negotiation, invoices, party hub

| # | Check | How | Expected | Wave | Method | ✔ |
|---|---|---|---|---|---|---|
| C1 | Negotiation works with no env set | After I-06: `GET /api/orders/catalog` as ADMIN | `negotiationEnabled: true` (default ON, D3) — no env var needed | 1 | API | |
| C2 | **Tier math = list first (D1-A)** | Tier B (2%) customer + Dreamz line ₹160/pair ×2, default price | Tier 2% computed on ₹320 list → default charged pair ₹156.80; invoice does NOT subtract tier twice | 1 | Auto (I-04 tests) + Manual | |
| C3 | Admin price override | Set pair ₹150 (below list-after-tier) | Charged gross ₹300 exactly; tier snapshot still recorded (informational) | 1 | Auto + Manual | |
| C4 | Extra discount ₹ | Set unit ₹150 + extra ₹10 | Line total ₹290; persisted as `negotiatedDiscountAmount` | 1 | Auto + Manual | |
| C5 | Extra discount % | Set 5% | ₹15 off ₹300 → ₹285; persisted as `negotiatedDiscountPercent` | 1 | Auto + Manual | |
| C6 | Amount + percent together | Fill both | Amount wins; UI says "Amount applied; percent ignored" | 1 | Auto | |
| C7 | Negotiation requires a reason | Negotiated line with empty reason | Place rejected `NEGOTIATION_REASON_REQUIRED`; with reason → OK | 1 | Auto + API | |
| C8 | Below-cost warn + confirm (D7) | Set unit price < `purchasePrice` | Red warning in quote; place without confirm → 409; with checkbox+reason → 201; audit has `belowCost: true` | 1 | Manual + Auto | |
| C9 | Audit trail complete | Open audit log for the negotiated order from C8 | `ORDER_CREATED` shows list/unit/tier/discounts/reason/below-cost | 1 | Manual | |
| C10 | Non-admin negotiation blocked | Send negotiation fields as non-admin | 403 `NEGOTIATION_FORBIDDEN` | 1 | Auto | |
| C11 | Flag-off semantics | Set `ADMIN_ORDER_NEGOTIATE=0` + restart | Editors hidden; quote 503; place with fields 503; restore → on | 1 | Rollback | |
| C12 | Legacy/RX path rejects negotiation | Send negotiation fields on `/api/orders` legacy branch | 400 `NEGOTIATION_NOT_SUPPORTED` (admin) / 403 (non-admin) | 1 | Auto | |
| C13 | Negotiated order can't be generic-repriced | Edit price of a negotiated order via generic editor | 409 `NEGOTIATED_ORDER_REPRICE_FORBIDDEN`; invoice-gated correction is the only route | 1 | Manual | |
| C14 | Customer invoice hides list price (D6) | Customer session: invoice API + PDF download | No List column / list snapshot; shows qty, rate, GST, total | 1 | Manual + Auto | |
| C15 | Admin invoice keeps list vs charged | Admin session: same invoice | List vs Charged visible | 1 | Manual | |
| C16 | GST always exclusive (D8) | Any invoice | Price + GST added on top; totals consistent; no negative-tax clamp (guard throws instead) | 1 | Auto + Manual | |
| C17 | Old orders keep old math | Invoice an unpaid order created before I-04 (`pricingModelVersion 1`) | Original arithmetic preserved (no double tier) | 1 | Auto | |
| C18 | Party hub complete | Admin client page → finance hub | Credit Limit/Used/Available; invoices/payments/claims/CNs with dates+status; working links; "-" for historical lines | 4 | Manual | |
| C19 | Party hub has no cost/SKU leak | Inspect hub API JSON | No `purchasePrice`; SKU only per admin policy | 4 | API | |
| C20 | Credit warning colors | Customer near/exceeding limit | Amber >80%, red when exceeded | 4 | Manual | |

## D. Flags & environment (one-time + per-release)

| # | Check | How | Expected | Wave | Method | ✔ |
|---|---|---|---|---|---|---|
| D-1 | Live flag values match §13.2 | Server env + `negotiationEnabled` probe | Catalog ON, Legacy OFF, Grouping ON, Negotiate ON (post-I-06) | 0 | API | |
| D-2 | Catalog kill-switch drill | `CATALOG_SELF_SERVE_ORDERS=0` + restart → customer write → restore | 503 on write; existing orders intact; ADMIN still places | 0 | Rollback | |
| D-3 | Legacy rollback drill | `LEGACY_SELF_SERVE_ORDERS=1` → legacy write → restore | Works only while `1`; record why it was used | 0 | Rollback | |
| D-4 | Env matrix doc published | Read `runbook-env-flags.md` (I-03/I-38) | Every flag: default, reader file, effect, rollback value | 0 | Manual | |

## E. Data-leak spot checks (run after Waves 1–4)

| # | Check | How | Expected | Wave | Method | ✔ |
|---|---|---|---|---|---|---|
| E1 | Shop/picker/resolve payloads | Browser/mobile devtools on shop, picker, resolve | No `skuCode`, no `purchasePrice`, no internal cost | 3 | API | |
| E2 | Customer invoice payloads | Customer invoice API + PDF | No list snapshot (D6); no cost | 1 | API | |
| E3 | Wholesale/order responses as customer | Customer-facing order list/detail JSON | No SKU/cost/list internals | 2 | API | |

## F. Automated gates (no manual work — must be green before EVERY deploy)

| # | Gate | Command | Status at audit |
|---|---|---|---|
| F1 | Unit suite | `npm run test:unit` | green (grows with I-04…I-13, I-18, I-34) |
| F2 | Grouping + order display | `npm run test:sku-group-unit` | **29/29 passing** (baseline; grows with I-25, I-29) |
| F3 | Storefront units | `npm run test:storefront-unit` | exists |
| F4 | Client helper tests (web/mobile) | client test scripts (I-36) | to be added |
| F5 | *(optional, V2)* DB integration scripts | `test:*-integration` — **local DB only, never live** | opt-in, not part of DoD |

**Excluded by decision (V2):** DB-writing integration tests and CI DB jobs (I-35/I-37 downgraded to optional). Race fixes I-16/I-17 rely on code review + unit-level proof.

---

**Sign-off row (owner):** date ____ · waves verified ____ · rows ticked ____ · issues filed ____
