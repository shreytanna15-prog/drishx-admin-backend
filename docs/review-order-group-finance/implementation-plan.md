# Orders · Product Grouping · Finance V1 — Implementation Plan

**Document type:** Developer execution plan (engineer/AI-agent facing)
**Folder:** `docs/review-order-group-finance/`
**Created:** 2026-12-19
**Companion file:** [`context.md`](./context.md) — the full as-built state, gap register (`O-xx`, `G-xx`, `F-xx`, `X-xx`) and decision table (`D1`–`D8`)
**Source plans (read-only while implementing):** `docs/orders/**`, `docs/product-grouping/**`, `docs/finance/**`, `docs/stock-management/**`
**Repo:** primary work in `drishx-admin-backend`; client work in `drishx-web-app` and `drishx-mobile-app` where stated.

> **How to read this file**
> 1. §1 ground rules → §2 decision gates → §3 traceability matrix.
> 2. Pick a wave (§4–§10). Each item is `I-xx` with: closes gaps, files, exact change, tests, acceptance, estimate.
> 3. When you finish an item: tick it in §14, update the matching gap in `context.md` to `CLOSED (<commit>)`, and do **not** edit `CLIENT-PLAN.md`, `DEVELOPER-GUIDE.md`, `CLIENT-FOLLOW-ONS.md` (doc owner's job — see I-38).
> 4. If code and plan disagree and no decision is recorded in §2, **stop and ask** — do not silently pick a behaviour.

---

## 1. Ground rules for implementers

### 1.1 Before touching code
- Read the matching repo skills in `drishx-admin-backend/.agents/skills/` per `AGENTS.md`: `drishx-repo`, `drishx-nextjs`, `drishx-prisma`, `drishx-api-auth-audit`, `drishx-client-api` (and `node_modules/next/dist/docs/` for Next APIs that may have changed).
- Read the plan doc for the area you are changing (`docs/product-grouping/developer-plan.md` §3.4, §8, §14, §15; `docs/finance/developer-plan.md` §3–§5, §13; `docs/orders/PHASE-*.md`).
- `drishx-admin-backend` is the primary codebase. Web/mobile changes are listed per item.

### 1.2 Rules
| Rule | Why |
|---|---|
| **One workstream (`I-xx`) per PR** (or a coherent subset of one wave), with tests in the same PR | Keeps money/policy changes reviewable and bisectable |
| **No schema migration unless the item explicitly says so** (only I-04 may add a column depending on D1) | All three plans' tables already exist and are migrated |
| If schema or `prisma/schema.prisma` changes → run `npx prisma generate` and commit the migration | Stale Prisma client has caused 500s in this repo before |
| **Never write negotiation back to catalog/group/variant** | Locked decision (Finance plan) |
| **Never trust client-sent `listUnitPrice`** | Server resolves list/group snapshot at place |
| **Customer-facing payloads never include SKU codes, purchase price, or internal cost** | O-09, G-05, X-02 |
| **Every new money/policy rule gets a pure-math unit test** (integration test only where a disposable DB is locally available — per decision V2, DB tests are not acceptance) | O-14, F-04; source-text tests are not proof |
| Feature flags stay as env kill-switches; document each value per environment in §13 | X-03 |
| Do not rewrite the four living plan docs; write runbooks + review docs instead | Doc-ownership rule; I-38 |
| Client-facing wording stays plain (client is non-technical) | No jargon in any UI copy added |

### 1.3 Per-repo commands
```powershell
# drishx-admin-backend
npx prisma generate
npm run test:unit                     # broad pure-math/unit suite
npm run test:sku-group-unit           # grouping + order display + place source tests (29 tests today)
npm run test:sku-group-integration    # opt-in DB test (needs a LOCAL DATABASE_URL — never live)
npm run test:sku-group-e2e            # script scripts/e2e-product-sku-group.mjs
npm run test:storefront-unit
npm run test:storefront-integration
npm run test:finance-integration      # opt-in DB finance integrity
```
> **Decision V2 (2026-12-19): acceptance = unit tests only.** Integration/e2e scripts need their own disposable/local database — never production (`DATABASE_URL` here points at live). They are optional developer tools, not gates.

### 1.4 Status legend used in this file
`[ ] TODO` · `[~] BLOCKED ON DECISION (Dn)` · `[x] DONE (when merged)`
> **2026-12-19: all D-decisions are answered (§2). No item is blocked anymore.**

---

## 2. Decision gates — ALL ANSWERED (2026-12-19)

**Every decision below was answered by the product owner on 2026-12-19.** No item is blocked on a decision any more. Answers are also recorded in `context.md` §12. Keep the behaviour behind a clearly named constant/flag so reversing stays cheap.

| ID | Decision | Owner's answer (2026-12-19) | Affects | Reversal cost |
|---|---|---|---|---|
| **D1** | **Tier vs negotiation order** (F-01) | **Option A (plan-faithful)** — tier computed on LIST gross; admin unit price is the final per-pair price (defaults to list-after-tier); extra discount ₹/% comes off that. The `pricingModelVersion` migration in I-04 is approved. | I-04, I-05, I-07, I-34 | Medium (money math + invoice mapping + migration; see I-04) |
| **D2** | **Grouping flag default** (G-01) | **ON, permanently.** "Whatever we build must be live immediately" — there is no staging. The flag exists only as an emergency kill-switch; I-24 health surfacing still required. | I-24, I-39 | Low |
| **D3** | **Negotiation flag** (F-02) | **Default ON in code — always working, no on/off button.** Flip I-06 to change the default to `"1"`. `ADMIN_ORDER_NEGOTIATE=0` stays possible only as a hidden emergency rollback via env, never a UI toggle. | I-06, I-39 | Low |
| **D4** | **Staff legacy writes** (O-02) | **Legacy ordering is retired for new orders.** Keep legacy tables/rows and all reads for reference, but block legacy **writes for every role including ADMIN**. `LEGACY_SELF_SERVE_ORDERS=1` remains the emergency rollback switch only. | I-14 | Low |
| **D5** | **SKU exposure** (O-09/G-05/X-02) | **Remove `skuCode` from all customer payloads** (shop list, picker DTO, resolve). SKU search still matches server-side without echoing. Admin payloads keep SKU. | I-19, I-26, I-28, I-33 | Low |
| **D6** | **Customer invoice list price** (F-07) | **Admin-only.** Customers see charged price + GST; List vs Charged stays on the admin invoice view and party hub. | I-11 | Low |
| **D7** | **Below-cost negotiation** (F-08) | **Warn + confirmation + reason + audit.** Red warning in quote, confirm checkbox + reason required at place, recorded in audit. Never hard-block a valid admin sale. | I-08 | Low–Medium |
| **D8** | **GST inclusive/exclusive** (F-11) | **Exclusive (current behaviour) — inclusive mode out of scope for V1.** GST is added on top of the quoted price everywhere; only fix the silent negative-tax clamp (I-12). | I-12 | High if reversed (schema/settings/invoice redesign) |

### 2.1 Environment & verification decisions (2026-12-19)

| # | Topic | Owner's answer |
|---|---|---|
| **V1** | Staging environment | **There is no staging/non-staging split — everything ships to production immediately.** Wherever this plan said "verify/accept on staging", it now means: verify in production after deploy. |
| **V2** | DB-writing integration tests | **Unit tests only, no DB tests** as acceptance proof. `prisma migrate deploy` goes straight to live; integration/e2e scripts (`test:*-integration`, `test:sku-group-e2e`) stay opt-in, run only against local/throwaway DBs, and are **not** part of the Definition of Done. I-35/I-37 are downgraded to optional. Race fixes (I-16/I-17) are proven by code review + unit-level tests only. |
| **V3** | Verification ownership | The owner wants **one complete verification list** (`verification-list.md` in this folder) covering every feature/behaviour; **the owner decides what to run manually** after each wave. Automated gate = unit suites green before deploy. |

---

## 3. Traceability matrix (gap → plan item)

| Gap | Item(s) | Gap | Item(s) | Gap | Item(s) |
|---|---|---|---|---|---|
| O-01 | I-01, I-39 | G-01 | I-24 | F-01 | I-04 |
| O-02 | I-14 | G-02 | I-25 | F-02 | I-06 |
| O-03 | I-15 | G-03 | I-26 | F-03 | I-05 |
| O-04 | I-16 | G-04 | I-27 | F-04 | I-34, I-38 |
| O-05 | I-17 | G-05 | I-28 | F-05 | I-07 |
| O-06 | I-40 | G-06 | I-24 | F-06 | I-33 |
| O-07 | I-14 | G-07 | I-29 | F-07 | I-11 |
| O-08 | I-18 | G-08 | I-30 | F-08 | I-08 |
| O-09 | I-19, I-28 | G-09 | I-31 | F-09 | I-09 |
| O-10 | I-19 | G-10 | I-29, I-36 | F-10 | I-10 |
| O-11 | I-20 | G-11 | I-32, I-38 | F-11 | I-12 |
| O-12 | I-21 | X-01 | I-04, I-10 | F-12 | I-05 (quote parity), I-10 |
| O-13 | I-22 | X-02 | I-19, I-28, I-33 | F-13 | I-13 |
| O-14 | I-35, I-37 | X-03 | I-03, I-06, I-24 | F-14 | I-38 |
| O-15 | I-23 | X-04 | I-01, I-02, I-39 | F-15 | I-33, I-38 |
| O-16 | I-23 | X-05 | I-38 | | |
| O-17 | I-01, I-39 | | | | |

---

## 4. Wave map, sequencing and exit criteria

```
Wave 0  Verify & baseline (do first)
  I-01 Gate 3 run  ·  I-02 grouping/finance acceptance sheets  ·  I-03 env/flag matrix
        │            (all run IN PRODUCTION after deploy — no staging; see verification-list.md)
        ├──► Wave 1  Money correctness (Finance)          [D1 answered: Option A]
        │      I-04 tier order · I-05 percent · I-06 flag · I-07 audit · I-08 below-cost
        │      I-09 legacy/RX contract · I-10 group list authority · I-11 invoice list price
        │      I-12 GST guard · I-13 reprice path
        │
        ├──► Wave 2  Orders policy holes & concurrency     [D4 answered: block all legacy writes]
        │      I-14 staff legacy gate · I-15 alternate-accept errors · I-16 credit-in-tx
        │      I-17 cancel gate-in-tx · I-18 Zod validation · I-19 shop stock · I-20 wholesale header
        │      I-21 mobile fence · I-22 tax map · I-23 minor semantics · I-40 wholesale data map
        │
        ├──► Wave 3  Grouping completion                    [D2 answered: flag ON; D5 answered: remove SKU]
        │      I-24 flag+health · I-25 axis-aware preview · I-26 resolve ADD/eye + pickers
        │      I-27 DELETE/upsert guards · I-28 picker auth/DTO · I-29 fixtures+e2e
        │      I-30 reorder UI · I-31 picker parity · I-32 API path
        │
        └──► Wave 4  Party hub & shared cleanup
               I-33 party hub + SKU redaction · I-35 orders integration tests (optional, V2) · I-34 finance tests
               I-36 web/mobile grouping tests · I-37 CI wiring (optional, V2)
                         │
                         ▼
               Wave 5  Runbooks, doc sync (I-38) → final production sign-off + rollback drill (I-39)
```

**Exit criteria per wave**
| Wave | Exit |
|---|---|
| 0 | Gate 3 run sheet §12.1 executed in production (failures ticketed); env matrix in I-03 verified live; `verification-list.md` published for the owner |
| 1 | All `F-xx` P0/P1 closed or explicitly accepted; finance unit tests green; finance sheet §12.3 passed live |
| 2 | All `O-xx` P0 closed; orders unit tests green; §12.1 rows re-run live for affected surfaces |
| 3 | All `G-xx` P0/P1 closed; `test:sku-group-unit` extended (minus/Darkolite/preview/axis) green; grouping sheet §12.2 passed live |
| 4 | Party hub reviewed; no customer payload contains SKU/cost/list leak; (optional V2: CI integration tests on disposable Postgres) |
| 5 | Runbooks exist; doc drift items handed to doc owner; final sign-off on all three sheets + rollback drill evidence |

**Suggested human effort (rough):** Wave 0 ≈ 1–2 days (live run of Gate 3); Wave 1 ≈ 4–6 days; Wave 2 ≈ 4–5 days; Wave 3 ≈ 4–5 days; Wave 4 ≈ 3–4 days; Wave 5 ≈ 1–2 days. Items I-34…I-37 should be written alongside their code, not after.

---

## 5. Wave 0 — Verify & baseline

### I-01 — Gate 3 production acceptance run + rollback smoke  `[ ]` · closes O-01, O-17 · 1–2 days (QA + eng)
**Files:** `docs/orders/STAGING-ACCEPTANCE-RUN-2026-12-16.md` (tick boxes, sign-off table — file name kept, it is the authoritative sheet), `docs/orders/ACCEPTANCE-EDGE-CASES.md`, `docs/review-order-group-finance/verification-list.md` (owner's checklist).
**Why:** architecture code is present but zero runtime proof exists. All 18 boxes in the run sheet are unchecked.
**Note:** no staging exists (V1) — this run happens **in production** after deploy. Prefer admin-only / low-traffic checks; kill-switch smokes are done with env flips + restart as in step 3.

**Steps**
1. Confirm production flags: `CATALOG_SELF_SERVE_ORDERS=1`, `LEGACY_SELF_SERVE_ORDERS=0`, `PRODUCT_SKU_GROUPING=1`, `ADMIN_ORDER_NEGOTIATE=1` (D3 answer: default now ON in code — verify it is not overridden to `0`), `DATABASE_URL` = live DB with the real catalog (§11.1 fixtures are for local tests only).
2. Run every row of `ACCEPTANCE-EDGE-CASES.md` across the nine surfaces in §12.1; capture order/invoice IDs in the run sheet's evidence column.
3. Run the kill-switch smoke exactly as written: set `CATALOG_SELF_SERVE_ORDERS=0` in prod env, restart, verify a CUSTOMER catalog write gets `503 CATALOG_SELF_SERVE_DISABLED`, an existing order is readable and unchanged, ADMIN can still place; set back to `1`.
4. Run the rollback spot-check for `LEGACY_SELF_SERVE_ORDERS=1` (legacy path becomes reachable again) and revert to `0`.
5. Fill Engineer + QA sign-off rows; attach one screenshot per surface (web shop, web on-behalf, web wholesale, mobile shop, mobile wholesale, admin create tabs) plus the command output for the flag smoke.
6. File every failure as a ticket referencing the failing box + screenshot.

**Acceptance**
- [ ] Every box in `STAGING-ACCEPTANCE-RUN-2026-12-16.md:24-41` is checked or has a linked ticket.
- [ ] Sign-off table has names and dates; **Gate 3 status** updated from `PENDING`.
- [ ] Rollback smoke evidence attached (this also closes O-17).

**Special attention rows (known risk from audit):** mobile shop list SV/KT/V2 tap (see I-21 — if the dead end reproduces, it is a known gap, mark the box failed and link I-21); alternate-power accept on a LIVE-uncovered leaf (see I-15 — if it silently downgrades, link I-15 rather than passing the row); mixed staff legacy path (I-14).

---

### I-02 — Grouping and Finance acceptance sheets  `[ ]` · closes X-04 · 0.5 day
**Files (new):** `docs/review-order-group-finance/grouping-acceptance.md`, `docs/review-order-group-finance/finance-acceptance.md` — or fold into `verification-list.md` (preferred, V3: the owner wants ONE list). Use §12.2 and §12.3 in this file as the starting content.
**Change:** create checklists mirroring the Gate 3 style (surface → step → expected → evidence → passed-by/date), all executed **in production**. Do **not** overwrite `docs/product-grouping/runbook.md` or `docs/finance/*`; link to them.
**Acceptance:** sheets exist (or are folded into `verification-list.md`), are filled once live, and are linked from `context.md` §8.

---

### I-03 — Environment / feature-flag matrix  `[ ]` · closes X-03 (part) · 0.25 day
**Files (new):** `docs/review-order-group-finance/runbook-env-flags.md` (or fold into I-38's runbooks and link from here).
**Change:** publish the §13.1 table (flag, default, reader file, effect, live value) and verify each environment's actual values using `GET /api/orders/catalog` (returns `negotiationEnabled`) plus the documented env name. Add the readers:
- `CATALOG_SELF_SERVE_ORDERS` → `app/lib/catalog/catalog-order-feature-flags.ts:10`
- `LEGACY_SELF_SERVE_ORDERS` → same file `:37`
- `PRODUCT_SKU_GROUPING` → `app/lib/catalog/product-sku-group-feature-flags.ts:13`
- `ADMIN_ORDER_NEGOTIATE` → `app/lib/finance/admin-order-negotiate-feature-flags.ts:9`
**Acceptance:** matrix committed; someone who has never seen the repo can tell which env var turns each feature on/off and what the safe rollback value is.

---

## 6. Wave 1 — Money correctness (Finance)

### I-04 — Tier vs negotiation order (D1) + invoice mapping  `[ ]` · closes F-01, X-01 (money side) · 1–1.5 days
> **D1 ANSWERED: Option A (tier on list first).** Implement the Option A branch below; the `pricingModelVersion` migration is approved. Option B is recorded for history only.
**Files:**
- `app/lib/finance/negotiate-line-math.ts`
- `app/lib/finance/create-invoice-from-order.ts` (retail branch `:201-260`, line snapshot `:290-330`)
- `app/lib/finance/quote-admin-catalog-cart.ts` (uses the same helper — will follow automatically)
- `app/lib/catalog/place-catalog-order.ts` (calls the helper at `:75-82`, `:123-127`; writes snapshots `:157-163`)
- `components/admin-create-order-panel.tsx:885-909` (labels)
- `prisma/schema.prisma` + migration **only if** Option A needs the pricing-model discriminator (below)
- tests: new `app/lib/finance/negotiate-line-math.test.ts`

**Option B (keep shipped math — lowest effort, requires plan amendment):**
- No code change; change the UI label at `admin-create-order-panel.tsx:888` if needed ("Unit / pair, tier applied after"); record the deviation + owner sign-off in `context.md` §12 D1 and have the doc owner amend `docs/finance/developer-plan.md` §4.2. Note the business consequence: lowering unit price also shrinks the tier discount (customer gets tier on the discounted gross).

**Option A (plan-faithful — recommended):**
1. Rework `computeNegotiatedOrderLine`:
```ts
// 1. List gross and tier snapshot are computed from LIST, never from the admin edit.
const listPairPrice = roundMoney(Number(input.listPairPrice));
const listGross = orderTotalFromPairPrice(listPairPrice, input.pieceQuantity);
const tier = buildOrderTierSnapshot(input.tier, listGross);        // tier on list
// 2. Default charged pair = list pair less tier (plan §4.1 step 3).
const defaultPairPrice = roundMoney(tier.totalAfterTier / (input.pieceQuantity / 2));
// 3. Admin override (final charged pair) — defaults to the tier-adjusted pair.
const pairUnitPrice = roundMoney(input.pairUnitPrice == null ? defaultPairPrice : Number(input.pairUnitPrice));
// 4. Validate: 0 < pairUnitPrice <= listPairPrice (keep the above-list 400).
// 5. Line gross uses the charged pair, not the list gross.
const gross = orderTotalFromPairPrice(pairUnitPrice, input.pieceQuantity);
// 6. Extra negotiated discount is off `gross` (amount wins over percent — keep existing rule).
const discountAmount = roundMoney(providedAmount ?? (gross * (percent ?? 0)) / 100);
if (discountAmount > gross) throw new NegotiatedPriceError("Discount cannot exceed the charged amount.");
return {
  listPairPrice, pairUnitPrice, listGross, gross, tier,
  negotiatedDiscountAmount: discountAmount,
  negotiatedDiscountPercent: providedAmount !== null ? null : percent,
  taxableBeforeLoyalty: roundMoney(gross - discountAmount),
};
```
   Keep the returned field names `listPairPrice`, `pairUnitPrice`, `gross`, `tier`, `negotiatedDiscountAmount`, `negotiatedDiscountPercent`, `taxableBeforeLoyalty` and add `listGross`/`defaultPairPrice` so callers/tests can assert the layers.
2. Update `placeCatalogOrder`:
   - `Order.unitPrice = pricing.pairUnitPrice` (final charged pair) — unchanged.
   - `Order.totalAmount = pricing.taxableBeforeLoyalty` — now `chargedGross − negotiated` (tier already inside the default pair).
   - `Order.tierCode / tierDiscountPercent / tierDiscountAmount` = `pricing.tier.*` (snapshot on list gross, history only).
   - Wholesale continues to pass `null`/`0` for negotiation fields (`:161-163`).
3. Update `createInvoiceFromOrder` retail branch so tier is **not subtracted a second time**: `grossAmount` and line `unitPrice` come from `order.unitPrice` × qty; `discountAmount` = negotiated (+ loyalty) only; keep `listUnitPrice = order.listUnitPrice / 2` on the line. The tier snapshot stays on the order for history/reporting.
   - **Discriminator for pre-change orders:** add `Order.pricingModelVersion Int @default(1)` (migration `..._order_pricing_model_version`), set `2` in `placeCatalogOrder` for all non-wholesale catalog places. `createInvoiceFromOrder` uses the old formula (`tier + negotiated + loyalty` subtracted from `unitPrice × qty`) when `pricingModelVersion < 2`, so any old unpaid order that reaches re-invoicing keeps its original arithmetic. Export the version as a constant (`ORDER_PRICING_MODEL_V2 = 2`) next to the helper. `npx prisma generate` after the migration.
   - Alternative if a migration is rejected: gate on `order.negotiatedDiscountPercent === null && ...` — **not reliable**, prefer the column.
4. Labels in `admin-create-order-panel.tsx:888`: change **"Unit / pair (pre-tier)"** → **"Unit / pair (final after tier)"** under Option A (or leave accurate wording under Option B). Quote row should show `List`, `Tier`, `Unit charged`, `Extra discount`, `GST`, `Total`.
5. Freeze the arithmetic with tests (I-34):
   - Dreamz list ₹160/pair, qty 2, tier 2%: tier snapshot = ₹6.40 on ₹320; default pair = ₹156.80; charged gross = ₹313.60.
   - Admin sets pair ₹150, qty 2, tier 2% → charged gross ₹300 (not ₹300 − ₹6.40); tier snapshot still ₹6.40 (informational); total before loyalty ₹300.
   - Admin sets pair ₹150 + extra ₹10 → ₹290.
   - Percent 5% + pair ₹150 → ₹15 discount → ₹285. Both amount and percent → amount wins.
   - Pair > list → `NEGOTIATED_PRICE_INVALID`; pair ≤ 0 → invalid; percent outside 0–100 → invalid; discount > charged gross → invalid.
   - Invoice mapping: gross ₹300, line discount = negotiated only (₹0 if none), taxable ₹300 (+GST), header discount matches; v1 order path still subtracts tier.

**Acceptance:** D1 answer recorded (done, §2); unit tests above green; finance sheet §12.3 passes "default = list after tier" and "override" rows live; no invoice double-counts tier.

---

### I-05 — Percent discount end-to-end (API, quote lib, place, UI)  `[ ]` · closes F-03 · 0.5–1 day
**Files:** `app/api/orders/catalog/quote/route.ts:23-36`, `app/lib/finance/quote-admin-catalog-cart.ts:13-90`, `components/admin-create-order-panel.tsx` (quote state + editor rows `:885-909`), `app/lib/catalog/place-catalog-order.ts`/`app/api/orders/catalog/route.ts` (already forward `negotiatedDiscountPercent` via `readAdminNegotiationFields` — verify), link-side types.

**Change**
1. `quoteAdminCatalogCart` input line type adds `negotiatedDiscountPercent?: number`. Forward it into `computeNegotiatedOrderLine({... discountPercent: line.negotiatedDiscountPercent})`.
2. `POST /api/orders/catalog/quote` accepts `negotiatedDiscountPercent` as a finite number (0–100) alongside amount; rejects wrong types with `NEGOTIATED_PRICE_INVALID` (400).
3. Quote response per item adds `negotiatedDiscountPercent: number | null` and `discountAmount` (negotiated) so the UI can show which one won.
4. Admin create-order panel: add a third compact input **"Extra discount (%)"** next to ₹ amount. UX rule (matches helper): if both are filled, amount wins and the UI shows "Amount applied; percent ignored" — do not send both from the client (clear the other input on edit). The client still lets the admin preview via `/api/orders/catalog/quote`.
5. The `Place catalog batch` payload sends whichever of `negotiatedDiscountAmount` / `negotiatedDiscountPercent` is set (`:402-405` spread — verify mapping names match the API: `negotiatedDiscountAmount`, `negotiatedDiscountPercent`, `unitPrice`).

**Tests (I-34):** quote with percent only → item totals match `computeNegotiatedOrderLine`; quote with percent > 100 / negative / NaN → 400; both provided → amount wins and `negotiatedDiscountPercent` returned null (matches what is persisted).

**Acceptance:** finance sheet §12.3 percent row passes live; placing with percent persists `Order.negotiatedDiscountPercent` and the amount on `Order`/`InvoiceLine.discountAmount`.

---

### I-06 — Negotiation flag: default ON (D3)  `[ ]` · closes F-02 · 0.25 day
**Files:** `app/lib/finance/admin-order-negotiate-feature-flags.ts:8-12`, prod env config (outside repo).
**Change (D3 ANSWERED: always working, no on/off button)**
1. Flip the code default from `"0"` to `"1"`: `process.env.ADMIN_ORDER_NEGOTIATE ?? "1"`. Update the doc comment: "Negotiation is ON by default. `ADMIN_ORDER_NEGOTIATE=0` exists only as an emergency env rollback; there is no UI toggle."
2. Verify after deploy: `GET /api/orders/catalog` returns `{ negotiationEnabled: true }` for an ADMIN session; admin create panel shows the editors; quote API returns 200 (not 503); with env set to `0` + restart, panel hides editors, quote and place with negotiation fields return 503 `NEGOTIATION_DISABLED`, non-admin with fields returns 403 `NEGOTIATION_FORBIDDEN`; restore/unset → back on.
3. Add `ADMIN_ORDER_NEGOTIATE` to the env matrix (I-03) and the deploy checklist (I-38) with the rollback semantics above.

**Acceptance:** live flag on by default with no env set; rollback direction verified once; a note in `context.md` records the final default.

---

### I-07 — Negotiation audit trail + reason  `[ ]` · closes F-05 (trail side) · 0.5 day
**Files:** `app/lib/catalog/place-catalog-order.ts:220-240` (audit context `:233`), `app/api/orders/catalog/route.ts` & `app/api/orders/route.ts` (read optional `negotiationReason`), `components/admin-create-order-panel.tsx` (reason field shown only when a line is negotiated), `app/lib/finance/admin-order-negotiate-feature-flags.ts` (read only — `negotiationReason` is metadata, do not treat as a money field).
**Change**
1. When any line is negotiated (`pairUnitPrice !== list` or discount > 0), require a short reason (max 300 chars) in the admin UI; send `negotiationReason` in the place payload. Server: in `placeCatalogOrder`, if `requestedNegotiation` and `negotiationReason?.trim()` is empty → `NegotiatedPriceError("A reason is required for a negotiated price.", "NEGOTIATION_REASON_REQUIRED", 400)` (after the admin/flag guard so non-admins still get 403 first).
2. Extend the `ORDER_CREATED` audit `context` to include:
   `{ listUnitPrice, unitPrice, tierCode, tierDiscountAmount, negotiatedDiscountAmount, negotiatedDiscountPercent, negotiationReason, groupId: productSkuGroupId ?? null, groupLabel: productSkuGroupLabel ?? null }`.
3. Keep `negotiationReason` in the order's audit event only (no schema change); optionally prefix/annotate `Order.notes` — **no**, notes are customer-facing; keep it in audit only.

**Tests:** unit/integration test that placing a negotiated order writes `ORDER_CREATED` with the fields above and that a negotiated request without a reason is rejected; non-negotiated order needs no reason and audit shows zero discount.
**Acceptance:** audit log row for a negotiated order shows the before/after numbers and the reason (verify in the live admin audit UI).

---

### I-08 — Below-cost negotiation policy (D7)  `[ ]` · closes F-08 · 0.5 day
**Files:** `app/lib/finance/quote-admin-catalog-cart.ts:81` (`belowCost`), `app/lib/catalog/place-catalog-order.ts` (compute-before-tx and inside tx), `components/admin-create-order-panel.tsx` (confirm gate), API routes (`negotiationBelowCostConfirmed?: boolean`).
**Change (D7 ANSWERED: warn + confirm + audit)**
1. Server computes `belowCost = compare charged net (pairUnitPrice after discounts, or per-line taxable basis) against the variant's `purchasePrice`` from the leaf's variant inside the tx; if `purchasePrice <= 0` treat as unknown (warn flag `costKnown: false`, do not block).
2. Place: if `belowCost` and `negotiationBelowCostConfirmed !== true` → throw `NegotiatedPriceError("This price is below purchase cost. Confirm to proceed.", "BELOW_COST_CONFIRM_REQUIRED", 409)`. `readAdminNegotiationFields` passes through the boolean (only when negotiation is requested and actor is ADMIN).
3. Admin panel: when quote returns `belowCost`, show a red inline warning and a confirmation checkbox ("I understand this line sells below purchase cost"); the Place button stays disabled until ticked + reason entered (I-07). Send `negotiationBelowCostConfirmed: true`.
4. Audit context (I-07) adds `belowCost: true/false`.
**Tests:** helper-level test for belowCost; route test: place below cost without confirm → 409, with confirm → 201 and audit `belowCost: true`; at/above cost → no confirmation needed.
**Acceptance:** finance sheet §12.3 "below cost" row (F5).

---

### I-09 — Negotiation contract on legacy / RX / quick-power branches  `[ ]` · closes F-09 · 0.5 day
**Files:** `app/api/orders/route.ts:320-632` (legacy branch), `components/admin-create-order-panel.tsx:473-505` (quick-power single line) & RX wizard entry, `app/lib/place-order.ts` / `wholesale-checkout-batch.ts` (verify they do not accept negotiation).
**Change**
1. In `POST /api/orders`, before the legacy branch runs, call `readAdminNegotiationFields(body, session.role)` purely to enforce the contract: any of the four negotiation fields on a non-catalog path → if non-ADMIN `403 NEGOTIATION_FORBIDDEN`; if ADMIN and fields present on legacy/RX path → `400 NEGOTIATION_NOT_SUPPORTED` ("Negotiated pricing is only available for catalog retail lines."). Do not silently ignore.
2. Quick-power / RX admin flows that create catalog lines should either go through `placeCatalogOrder` with the negotiation fields when the flag is on, or the admin panel must hide negotiation editors on those flows and state "Negotiation available in Shop browse lines only". Pick the first if the path already calls `placeCatalogOrder`; otherwise the second (no new pricing features on RX).
3. Add tests for: legacy branch with `unitPrice` → 400/403; customer with negotiation field anywhere → 403; quick-power flow hides editors.
**Acceptance:** staged manual check of each branch + unit tests for the guard.

---

### I-10 — Group list price authority at retail place + quote  `[ ]` · closes F-10, X-01 (and F-12 partly) · 0.5 day
**Files:** `app/lib/catalog/place-catalog-order.ts:59-82` (pre-tx quote) & `:115-127` (in-tx recompute), `app/lib/finance/quote-admin-catalog-cart.ts:51-55`, `app/lib/catalog/product-sku-group-order-snapshot.ts` (source of group snapshot).
**Problem:** both quote and place reject with `409 PRICE_CHANGED` whenever group `sellPrice !== variant.sellingPrice`, turning a data drift into a dead order. Plan §10 / Finance plan §3.4 say grouped lines use the group's selling price as `listUnitPrice`.
**Change**
1. Single rule, one helper (e.g. in `product-sku-group-order-snapshot.ts`): the list pair price for a catalog line = active group snapshot price if present, else `variant.sellingPrice`; it must be `> 0`. Do **not** compare group price against variant price at place.
2. Keep the mid-flight drift check against what the **admin quote displayed** (the quote API's `listPairPrice`/`pairUnitPrice`). If the client echoes `expectedListPairPrice` (optional, server-validated) and it no longer matches the recomputed list inside tx → 409 `PRICE_CHANGED`. Without it, the server-authoritative recompute simply uses the current list (admin sees final totals on the place response) — recommended: require `expectedListPairPrice` from the panel so an admin never silently charges a changed price.
3. Update `quoteAdminCatalogCart` to use the same rule (`listPairPrice = group?.listPairPrice ?? variant.sellingPrice`; no equality-with-variant check).
4. Add a drift-health signal so ops sees group price mismatches: when `resolveOrderSkuGroupSnapshot` sees `group.sellingPrice !== variant.sellingPrice`, record a non-blocking warning (admin UI product page badge per I-24, and audit/log line) rather than a 409.
**Tests:** unit test helper with group price == variant, group price != variant (list comes from group), missing group (variant), zero price (error). Integration test in `place-catalog-order` for the drift case (DB test, I-35).
**Acceptance:** live: create a group, place a retail order → `Order.listUnitPrice` = group price, `InvoiceLine.listUnitPrice` = group/2; edit variant price drift in DB → place still works and admin page shows warning.

---

### I-11 — Customer invoice list-price exposure (D6)  `[ ]` · closes F-07 · 0.25 day
**Files:** `app/api/invoices/[id]/route.ts:44,59` (returns `lines` with `listUnitPrice`), `app/api/invoices/[id]/pdf/route.ts:47-65` (customer-facing HTML columns), web/mobile invoice views if they render `listUnitPrice`/`discountAmount` (grep both repos).
**Change (D6 ANSWERED: admin-only)**
1. In `GET /api/invoices/[id]`, when `session.role === "CUSTOMER"`, strip `listUnitPrice` from each line (map to an object without it) and, if the owner confirms, keep `discountAmount`/`unitPrice`/`lineTotal` as-is. Do not strip for ADMIN/EMPLOYEE roles that are allowed to view.
2. PDF `GET /api/invoices/[id]/pdf`: for CUSTOMER sessions, omit the "List" column and the list-derived discount display (plan: customer sees description, qty, rate, GST, total); ADMIN PDF keeps it. Simplest: build `columns` array conditionally (`isStaff = session.role !== "CUSTOMER"`).
3. Add a test for the route serializer with a CUSTOMER vs ADMIN session (unit test on the pure redaction helper + HTTP integration if harness exists).
**Acceptance:** live: customer downloads invoice → no list snapshot; admin sees list vs charged.

---

### I-12 — Negative taxable guard + GST inclusive decision (D8)  `[ ]` · closes F-11 · 0.25 day (guard) + decision
**Files:** `app/lib/finance/tax-calc.ts:38-75`, `app/lib/finance/negotiate-line-math.ts` (already blocks discount > gross), `docs/finance/developer-plan.md` (owner amends per D8).
**Change**
1. Replace the silent `Math.max(0, ...)` clamp in `tax-calc.ts:46` with an explicit `TaxCalcError`/`TaxError` (or return `{ ok: false }` depending on existing style) when taxable becomes negative, so `discount > gross` on legacy/wholesale paths surfaces as a 400 instead of silently zeroing tax. Add callers' handling where they catch errors.
2. If D8 = out of scope: add a one-line note in I-38 runbook + `context.md` D8 answer. Do not build inclusive-tax mode unless the owner asks; it would touch `computeInvoicePricingFromOrder`, invoice totals, settings, PDF, and all money tests.
**Tests:** unit tests in `tax-calc.test.ts` for negative taxable → throws; negotiated line always keeps taxable ≥ 0.
**Acceptance:** unit suite green; D8 recorded.

---

### I-13 — Generic re-price path vs negotiated snapshots  `[ ]` · closes F-13 · 0.5 day
**Files:** `app/api/orders/[id]/route.ts:867-888` (block exists), `app/lib/finance/sync-order-invoice-pricing.ts`, `app/lib/order-inventory.ts`/`order-modifications.ts` (any reprice callers).
**Change**
1. Audit every caller of `syncOrderInvoicePricing` / `sync-order-invoice-pricing.ts` and confirm the negotiated-order block at `orders/[id]` covers PUT and PATCH and the order-modification approval path. Add the same guard inside the sync function itself (defense in depth): if the order is negotiated (`negotiatedDiscountAmount > 0 || negotiatedDiscountPercent !== null || (listUnitPrice !== null && unitPrice !== listUnitPrice)`), throw `409 NEGOTIATED_ORDER_REPRICE_FORBIDDEN`.
2. For non-negotiated orders re-priced via the generic editor, keep current behaviour (preserve `invoice.discountAmount`); ensure `listUnitPrice` is untouched and note in a code comment that tier/loyalty are not recomputed there (pre-existing narrow path).
3. Add tests: PUT/PATCH on a negotiated order with price/quantity change → 409 (existing route test or new integration); sync function directly on a negotiated order → throws; non-negotiated unpaid order reprice still works.
**Acceptance:** tests green; note in runbook that negotiated orders must use the invoice-gated correction workflow.

---

## 7. Wave 2 — Orders policy holes & concurrency

### I-14 — Staff legacy write gating + legacy surface cleanup (D4)  `[ ]` · closes O-02, O-07 (and X-03 partly) · 1 day
**Files:**
- `app/lib/catalog/catalog-order-feature-flags.ts:49-58` (`assertLegacySelfServeAllowed` early-returns for any non-CUSTOMER)
- callers: `app/api/cart/route.ts:236-240`, `app/api/cart/bulk/route.ts:131-169`, `app/api/cart/wholesale/route.ts:298-304`, `app/api/orders/route.ts:341`, `app/api/orders/wholesale-checkout/route.ts:232-329`
- `components/employee-on-behalf-lens-client.tsx`, `components/employee-on-behalf-screen.tsx:437` (on web), stock-select / white-catalog imports of legacy `LensProductDetailScreen`
- web `components/employee-on-behalf-screen.tsx` (legacy entries)

**Change (D4 ANSWERED: legacy retired for new orders — keep tables/reads for reference, block ALL legacy writes)**
1. Change the gate semantics so **legacy writes require explicit opt-in for every role, including ADMIN**:
```ts
// app/lib/catalog/catalog-order-feature-flags.ts
export function assertLegacySelfServeAllowed(actorRole: string, context = "order"): void {
  if (isLegacySelfServeWriteEnabled()) return;       // LEGACY_SELF_SERVE_ORDERS=1 emergency rollback only
  throw legacyDisabledError(context);                // 403 LEGACY_SELF_SERVE_DISABLED — every role, ADMIN included
}
```
   Keep the 403 code/message mapping in the routes (they already catch `code === "LEGACY_SELF_SERVE_DISABLED"`). `actorRole` stays in the signature for audit context but no longer grants access.
2. Make sure every route that accepts a legacy line calls the gate: `cart/bulk` resolve line loop (after parsing a legacy line, before upserting), `cart/wholesale` legacy branch, `orders` legacy branch (already at `:341`), `wholesale-checkout` **legacy fallback branch** at `:232-329` (add `assertLegacySelfServeAllowed(session.role, "order")`), `cart/route.ts` legacy branch (present).
3. Legacy **reads** (order history, old tables, displays) stay untouched — only writes are gated. When the flag is on (rollback), record the actor + entry point (`legacyEscapeHatch: true` audit context) so rollback usage is visible.
4. Cleanup of reachable-but-dead surfaces: remove the legacy `LensProductDetailScreen` import from employee on-behalf (route employees to `/shop` catalog browse + `placeCatalogOrder` on-behalf path). Stock-select/white-catalog: keep only if they place through catalog or are read-only; otherwise same gate.
5. Add tests: for each legacy write endpoint, EMPLOYEE → 403; CUSTOMER → 403; ADMIN → 403 (all with flag off); flag on → legacy write allowed (rollback path).

**Acceptance:** live: employee AND admin cannot place a legacy line while `LEGACY_SELF_SERVE_ORDERS=0`; with `=1` (rollback) it works again; web on-behalf routes to catalog browse.

---

### I-15 — Alternate-power accept: no bare catch, no silent LIVE→soft downgrade  `[ ]` · closes O-03 · 0.5 day
**Files:** `app/lib/alternate-power-workflow.ts:452-485` (accept path; see also any other `calculateCatalogReservation(..., false)` fallbacks in the file).
**Change**
1. Replace the bare `try { calculateCatalogReservation(tx, id, qty, true) } catch { calculateCatalogReservation(tx, id, qty, false) }` with a typed catch that only retries soft for **insufficient stock** (`err instanceof CatalogOrderStockError && err.code === "INSUFFICIENT_CATALOG_STOCK"` or the `computeCatalogReservation` error code `INSUFFICIENT_CATALOG_STOCK`), and only when the accept policy allows NON_LIVE for the actor (reuse `resolveCatalogLiveMode`/the live-policy helper). Every other error (`POWER_NOT_FOUND`, `VARIANT_INACTIVE`, `LEAF_FROZEN`, `FAMILY_UNSUPPORTED`, `INVALID_QUANTITY`) propagates and aborts the accept.
2. If LIVE coverage is partial (`LIVE` allowed quantity < requested), the retry with `live=false` is fine only when the order/actor policy permits NON_LIVE; for actors/settings where LIVE is mandatory, throw a clear 409 (`CATALOG_STOCK_UNAVAILABLE` with details) instead.
3. Make sure the tx re-reads the leaf/order state under lock as it already does (`FOR UPDATE`) and that `catalogReserved/catalogNeedsProcurement/catalogStatus` are written consistently (existing writes below `:485`).
4. Tests: unit-test the catch-classifier via an extracted pure helper `shouldRetryAlternateAcceptAsSoft(error, livePolicy)`; optional DB test (I-35, per V2 not acceptance): frozen leaf accept → throws and suggestion stays PENDING; shortage-only → soft retry succeeds with `AWAITING_PROCUREMENT` and reservation snapshot.
**Acceptance:** unit classifier tests green; live alternates check (verification-list row): no silent downgrade when the leaf is frozen/inactive.

---

### I-16 — Credit check inside the transaction  `[ ]` · closes O-04 · 0.5 day
**Files:** `app/lib/catalog/place-catalog-order.ts:83-89` (pre-tx credit) and `:105-135` (tx), `app/lib/finance/credit-limit.ts:52-70` (`assertHardCreditAtCheckout` accepts `db`? add optional db param if missing).
**Change**
1. Make `assertHardCreditAtCheckout(customer, amount, db = prisma)` accept a `Prisma.TransactionClient`.
2. Move the hard credit check inside `prisma.$transaction` and make it serialized per customer: at the top of the tx take a per-customer advisory/row lock, e.g.
```ts
await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${input.customerId} FOR UPDATE`;
```
   then compute pricing/reservation and call `assertHardCreditAtCheckout(customer, pricing.taxableBeforeLoyalty, tx)`. The check reads invoices/outstanding inside the same tx so two concurrent checkouts for one customer cannot both pass.
3. Keep the pre-tx fetch of `customer` for cheap 404 only; authoritative values (creditLimit, creditAllowed, accountAction) are read inside the tx or after the lock.
4. `api/orders/route.ts:450` and `lib/place-order.ts:141` legacy paths: apply the same inside-tx credit check when touching them (or note they are gated by I-14). Wholesale batch already checks inside its tx (`place-catalog-wholesale-batch.ts:144`).
5. Test: two concurrent places with a limit that fits only one → exactly one 201 and one 403 `CREDIT_LIMIT` (optional DB integration test, I-35 — per V2 not acceptance; the inside-tx placement + `FOR UPDATE` lock is verified by code review).
**Acceptance:** code review confirms credit check runs after the per-customer lock inside the tx; unit tests for `assertHardCreditAtCheckout` with a mocked `db` client green.

---

### I-17 — Cancel invoice gate inside the cancelling transaction  `[ ]` · closes O-05 · 0.5 day
**Files:** `app/api/orders/[id]/route.ts:513-517` (PUT cancel) and `:1039-1042` (archive/PATCH), `app/lib/order-modifications.ts:74-77`, `app/lib/cancel-order.ts:15-65` (`cancelOrderInTransaction`), `app/lib/finance/void-unpaid-invoice.ts:36-62` (`assertOrderInvoiceAllowsCancellation`), `voidUnpaidInvoiceOnOrderCancel` (`:85-100` already checks inside the tx but too late relative to side effects).
**Change**
1. In `cancelOrderInTransaction`, immediately after the `Order ... FOR UPDATE` lock and the order fetch, **before** `restorePickedStock` (the first write), do:
```ts
await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "orderId" = ${orderId} FOR UPDATE`;
const gate = await assertOrderInvoiceAllowsCancellation(orderId, tx);
if (!gate.ok) throw new OrderInvoiceCancellationError(gate.error);
```
   (`OrderInvoiceCancellationError` already exists in `void-unpaid-invoice.ts`; routes already map it to 400.)
2. Since the invoice row is locked after this check, a payment landing concurrently waits on the invoice row and then sees the voided/cancelled state (and its own logic re-validates) — no window where a paid invoice is voided.
3. Remove the pre-transaction duplicate gate calls in `api/orders/[id]/route.ts:513-517` & `:1039-1042` and `order-modifications.ts:74-77` (or leave them as fast-fail but the inside-tx check is authoritative — avoid confusion: remove them).
4. Ensure callers that open the tx have raised limits (`maxWait`/`timeout`) as today (archive already uses `{maxWait: 10_000, timeout: 60_000}`; check the PUT cancel path).
5. Tests: concurrent payment-allocate + cancel on the same unpaid invoice → exactly one wins (payment succeeds → cancel 400) or (cancel voids → payment allocate rejects against void invoice). Optional DB test (I-35, per V2 not acceptance); minimum proof = unit test that the gate is invoked before the first write (e.g. inject a paid invoice and confirm cancel is rejected).
**Acceptance:** gate provably inside the tx before `restorePickedStock`; §12.1 cancel row (row 8) run live.

---

### I-18 — Zod validation for catalog order / cart routes  `[ ]` · closes O-08 · 1–1.5 days
**Files:** `app/api/orders/catalog/route.ts`, `app/api/orders/catalog/quote/route.ts`, `app/api/orders/route.ts` (catalog branch), `app/api/orders/wholesale-checkout/route.ts`, `app/api/cart/route.ts`, `app/api/cart/bulk/route.ts`, `app/api/cart/wholesale/route.ts`, `app/api/catalog/powers/resolve-selection/route.ts` (I-28), `app/api/orders/[id]/route.ts` (price/status fields at minimum).
**Change**
1. Add Zod schemas in a shared file per area, e.g. `app/lib/catalog/catalog-order-schemas.ts`:
   - `CatalogPlaceSchema`: `{ lensProductPowerId: string.min(1), quantity: int.positive(), stockMode: enum("LIVE","NON_LIVE"), userId?: string, notes?: string.max(500), deliveryServiceId?: string.nullable(), redeemPoints?: number.nonneg().nullable(), checkoutBatchId?: string.max(64).nullable(), unitPrice?: number.positive(), negotiatedDiscountAmount?: number.nonneg(), negotiatedDiscountPercent?: number.min(0).max(100), negotiationReason?: string.max(300), negotiationBelowCostConfirmed?: boolean, expectedListPairPrice?: number.positive(), redeemPoints... }` with `.strict()` or passthrough only for known legacy keys.
   - `CatalogQuoteSchema`, `CartLineSchema` (power vs legacy union: power line requires `lensProductPowerId`; legacy line requires `lensType+lensId+unitPrice`), `WholesaleLineSchema`.
   - Keep contract differences explicit: `/api/orders/catalog` **requires** `stockMode`; `/api/orders` catalog branch **defaults** stockMode as today.
2. Parse with `safeParse` at the top of each handler; on failure return `400 { error, code: "VALIDATION_ERROR", details: flatten().fieldErrors }` (or the API's existing error envelope — match `errorResponse` helper used in admin routes; order routes use `NextResponse.json({ error, code })`, so use that).
3. Replace hand-rolled coercions in the catalog paths (`Number(body.quantity)`, `typeof ... === "string"` checks) with parsed data. Do **not** change accepted shapes for existing clients except where accidental (e.g. numeric strings that used to coerce — keep `z.coerce` only if web/mobile actually send strings; check web/mobile request bodies first).
4. Do negotiation presence checks after parsing on raw object (I-09 needs to see whether a field was present) — simplest: keep an `.passthrough()` on the schema or check `Object.prototype.hasOwnProperty` before parse, then parse.
5. Tests: route-level/unit tests for valid + invalid bodies (quantity 0/-1/1.5/"2", missing stockMode, unknown enum, oversized notes, both power+legacy keys, negotiation on legacy) → expected 400 codes; existing happy-path bodies unchanged.
**Acceptance:** invalid payloads return structured 400 instead of 500/NaN errors; no regression in I-01 run rows.

---

### I-19 — Shop stock: SKU leak, pagination total, search contract  `[ ]` · closes O-09 (shop part), O-10 · 0.5 day
**Files:** `app/lib/catalog/shop-stock.ts` (`buildVariantSearchFilters` `:5-35`, `total` count `:86-87`, mapping `:124-151`, return `:153-159`), callers of `listShopCatalogPowers` (`app/api/storefront/**`, search route).
**Change**
1. Remove `skuCode` from the returned item (line 130). Per D5, keep SKU-based matching server-side in `buildVariantSearchFilters` (so typing a SKU still finds the product) but never echo the code. Check other storefront serializers by grepping `skuCode` in `app/api/storefront` and `app/lib/catalog/shop-stock.ts` and web/mobile types.
2. Fix `total` to count **available** rows, not all matching rows. Because availability depends on reserved sums (`getCatalogReservedForPowers`), the simplest correct approach:
   - Fetch candidate rows (id, quantity, blockedQty) matching `where` (no `skip/take` yet) in the same query shape, compute reserved for all candidates, filter `available > 0`, then `total = filtered.length`, `items = filtered.slice((page-1)*limit, page*limit)`. For large catalogs, cap the candidate set with the existing product/family filters (they already narrow by product/family/q) or switch to a raw SQL aggregate with a subquery over open reservations; given shop volumes, the JS filter is acceptable but document the bound.
   - Ensure `hasMore = page * limit < total`.
3. Keep the filter that drops unavailable rows (UX parity) and add a test for a fully-reserved leaf: page total excludes it; `hasMore` accurate.
**Tests:** extract the availability/total filter into a pure helper `applyShopAvailability(rows, reservedMap, page, limit)` and unit-test it (empty, all reserved, mixed, page boundaries).
**Acceptance:** live shop search for a SKU still finds the product but payload has no SKU; totals match visible items (verification-list row).

---

### I-20 — Wholesale batch header identity  `[ ]` · closes O-11 · 0.25 day
**Files:** `app/lib/catalog/place-catalog-wholesale-batch.ts:174-188` (header `Order.create`), serializers reading header power fields (`app/lib/order-catalog-display.ts`, invoices, reports, `catalog-stock-position.ts:97-100`).
**Change**
- Keep `Order.lensProductPowerId` null on the header (reserved math relies on it to avoid double counting), but stop writing misleading identity/pricing fields on the header: set `unitPrice` to the batch average or leave it as a computed per-piece figure — **decide one** and add a code comment + doc line: recommended keep `unitPrice` as `lines[0]`? No — better: set `unitPrice: 0` would break reports; compute `unitPrice = roundMoney(snapshot.totalAfterTier / totalQuantity)` (per-piece average) and keep explicit `sph: null, cyl: null, axis: null` (already default). Also ensure any header-only serializer checks `lineType === "WHOLESALE" && wholesaleLineItems.length > 0` and reads line items, never the header. Add an audit note in the serializer helper; add a unit test for `order-catalog-display` wholesale header without power id.
- Update `place-catalog-wholesale-batch.ts` comments and `context.md` note if the average conflicts with existing reports (check reports that use `Order.unitPrice` for wholesale — grep first, keep consistent).
**Acceptance:** wholesale invoice/display uses line items; header no longer shows the first line's price as if it were the order price.

---

### I-21 — Mobile shop fence dead end  `[ ]` · closes O-12 · 0.5 day
**Files:** `drishx-mobile-app/app/(tabs)/shop/products.tsx` (~`:563-568`), product tap handling in shop list; server `/api/storefront/products/[productId]` detail.
**Change**
- Replace the `router.push('/shop/search?q=' + brand)` cutover branch with navigation to the storefront product buy route (`/shop/storefront-product?...` or the exact existing route used by `storefront-product.tsx`) passing `productId` (and family if needed). The buy screen already renders the grouped picker (`storefront-product.tsx:242-265`) and handles products without an active group via its legacy list / family fence. If a specific product cannot be bought (no catalog powers/priced variants), route to a neutral "not available online" state, not to search.
- Verify parity on web: `storefront-product-buy-screen.tsx` and the shop list link already use the buy route.
- Test: add a unit test for the route-target helper (product tap → target route) in mobile's test setup if present; otherwise a manual step in verification-list.md / sheet §12.1.
**Acceptance:** mobile check: tapping an SV/KT/V2 shop card lands on its buy screen with picker, no search page.

---

### I-22 — Product tax mapping instead of silent 9001/5%  `[ ]` · closes O-13 · 0.5 day
**Files:** `app/lib/finance/company-settings.ts:28-52` (`resolveProductTax`), `docs/` note, callers (`quote-admin-catalog-cart.ts:60-63`, `create-invoice-from-order.ts`, wholesale).
**Change**
1. Stop matching only legacy `CatalogProductLine` by exact name. Build the lookup from the catalog hierarchy: family/base (+ maybe coating/index where the company config distinguishes) → HSN/GST rate mapping, with the legacy map as fallback for legacy lens types.
2. If no mapping matches, still use the default HSN 9001 / 5% but mark `fromDefault: true` (exists as `taxIncomplete`) AND log a one-time warning + surface it in the admin quote/finance settings ("Tax uses default 5% for N products"). Do not silently pick a rate with no signal.
3. Add unit tests for: exact base match, case/whitespace differences, product with coating, no match → default with `fromDefault=true`.
**Acceptance:** live quote shows `taxIncomplete` only when truly unmapped; finance settings page lists unmapped products (or link the audit log).

---

### I-23 — Minor order semantics  `[ ]` · closes O-15, O-16 · 0.25 day
**Files:** `prisma/schema.prisma` (Order/Cart `quantity Float` — leave schema as-is), `app/lib/catalog/catalog-order-stock.ts:40-42`, `drishx-web-app/components/employee-on-behalf-screen.tsx` (~`:460` add-to-cart).
**Change**
- **O-15:** no schema change (Float stays for historical data). Confirm every write path validates integer quantity at the API boundary (I-18 covers catalog; add the same integer check to `cart` routes where pieces are stored) and document in the helper that Float is legacy tolerance.
- **O-16:** in the web employee on-behalf add handler, if the product is a cutover family (SV/KT/V2) and has no `lensProductPowerId`, show a toast/error and do **not** silently `return`. For non-cutover legacy families keep the legacy path (gated by I-14).
**Acceptance:** no silent no-op on web on-behalf; invalid fractional quantities rejected at the API.

---

### I-40 — Wholesale legacy coverage (data ops, not code)  `[ ]` · closes O-06 · ops-dependent
**Files:** `docs/orders/WHOLESALE-LEGACY-MAP.md`, `scripts/compare-wholesale-legacy-to-catalog.ts` (read-only script).
**Change**
1. Re-run the compare script against the live DB to refresh the lists (20/66 legacy facets unmatched, 14/24 legacy cards empty at audit time).
2. For each unmatched legacy facet/card: either add the missing catalog `LensProductPower` rows (catalog ops data entry) or hide the empty legacy card from the wholesale matrix (tiny UI/data change in the matrix source) so customers don't hit dead ends. Record the disposition per row.
3. Until then, the wholesale matrix should show an explicit "not orderable online — contact us" state for empty cards instead of a dead tap.
**Acceptance:** compare script shows 0 silent dead ends (either mapped or explicitly marked); `WHOLESALE-LEGACY-MAP.md` updated by its owner.

---

## 8. Wave 3 — Grouping completion

### I-24 — Grouping flag default (D2) + corrupt-group health surfacing  `[ ]` · closes G-01, G-06 · 0.5 day
**Files:** `app/lib/catalog/product-sku-group-feature-flags.ts:13-17`, `app/lib/catalog/product-sku-group-picker.ts:96-115` (silent legacy fallback on <2 active members or collisions), `app/lib/catalog/product-sku-group-resolve.ts:95-112` (409 on collision), `components/catalog/product-sku-group-section.tsx`, admin product page `app/(admin)/inventory/products-catalog/[id]/page.tsx:527-531`, optional admin API `GET /api/admin/catalog/sku-groups/health`.
**Change**
1. D2 ANSWERED: **ON, permanently** — keep the default `"1"`; the flag is an emergency kill-switch only. Update the flag's doc comment to say so and hand the plan-amendment note to the doc owner via I-38. The env var stays `PRODUCT_SKU_GROUPING`.
2. Replace silent fallbacks with observable ones:
   - `getProductPowerPicker`: when `group.isActive` but members < 2 or collisions exist, still return the safe `legacy_list` (never sell a wrong SKU) but include `degraded: { reason: "COLLISION" | "INSUFFICIENT_MEMBERS", productId, groupId }` in the DTO, `console.warn` once, and record an audit/health row (e.g. reuse audit log or a tiny `ProductSkuGroupHealth` query computed on demand: admin list endpoint scans active groups with members, re-runs `validateProductSkuGroupActivation`-equivalent checks and returns bad ones).
   - Admin product page section shows a red banner "This group is active but invalid — picker is falling back" with the failure messages when `degraded` / health says invalid.
   - Admin catalog list (optional) shows a badge count of unhealthy active groups.
3. Also surface price-drift warnings from I-10 in the same section.
4. Tests: picker with colliding active group (pure/index-level test using mocked group or unit on a helper `classifyGroupHealth(group)`), returns `legacy_list` + degraded reason; health list helper unit tests.
**Acceptance:** unit test on `classifyGroupHealth` green; live check: corrupt a group (direct DB edit of a member range so it collides) → shop still safe (legacy list), admin page shows the warning.

---

### I-25 — Axis-aware preview  `[ ]` · closes G-02 · 0.5 day
**Files:** `app/lib/catalog/product-sku-group-preview.ts:115-168` (cells built only for `"NA"` key + `endsWith` suffix scan; `allowedCylBySph` from `"NA"`), preview API `app/api/admin/catalog/lens-products/[id]/sku-group/preview/route.ts` (accepts `memberVariantIds`), admin section preview rendering `components/catalog/product-sku-group-section.tsx:427-509`.
**Change**
1. Compute the distinct axes present in candidate members (numbers → `axisKeyFor(a)`; none → `"NA"`). Return per-axis data:
```ts
return {
  axes: axes.map(a => ({ axis: a, allowedCylBySph: allowedCylBySphFromIndex(index, axisKeyFor(a)) })),
  sphValues, cylValues,
  legend: ...,                 // unchanged
  cells: cellsPerAxis,         // [{ axis, sph, cyl, variantId | null, status: "ok"|"collision"|"empty", skuCodes? }]
  collisions: index.collisions,
};
```
   Build each axis's cells by exact key lookup (`cellKey(axisKeyFor(a), sph, cyl)`) for `a` in that axis's own members/axes; no `endsWith` scan. For groups with members that have `axis = null` only, emit one entry with `axis: null` keyed `"NA"`. Do **not** render cross-axis cells (mixing 90° and 180° ranges is what caused the conflation).
2. `allowedCylBySph` legacy field: keep for backwards compatibility when there is a single axis, or update the admin component to iterate `axes`. Prefer updating the component (it's the only consumer — verify with grep) and make `allowedCylBySphByAxis` the canonical shape.
3. Admin section: if more than one axis exists show a small axis tab/selector above the matrix (default first axis); show collisions in red with SKU list (existing behavior).
4. Tests: new `product-sku-group-preview.test.ts` — single-axis plus fixture (axes `[{axis: null}]`), two-axis group (90° and 180°) shows distinct cells and no cross-axis owner, collision fixture marks collision on the right axis only, allowed CYL per CYL band per axis.
**Acceptance:** preview unit tests green; live preview of a mixed-axis product matches cell-index ownership; no color bleed between axes.

---

### I-26 — Resolve returns ADD/eye (+ other leaf facts) and client pickers use them (D5)  `[ ]` · closes G-03 · 0.5–1 day
**Files:** `app/lib/catalog/product-sku-group-resolve.ts:146-181` (return object — add fields from `member.variant`), picker DTO `product-sku-group-picker.ts` (members may need per-member ADD/eye only if the picker displays them; check), web `drishx-web-app/components/shop/grouped-power-picker.tsx` (~`:122-123`), web buy screen, mobile `drishx-mobile-app/components/grouped-power-picker.tsx` (~`:147-148`), mobile buy screen, admin `components/admin-create-order-shop-browse.tsx:349-474` (check what it uses), web/mobile cart line types.
**Change**
1. Resolve response adds `addition: number | null`, `eye: string | null`, `name: string | null` (and per D5 remove `skuCode` from the response — see I-28). Keep other fields unchanged.
2. Web picker: replace hardcoded `addition: null, eye: null` with the resolve result's fields when building the cart item; make sure the cart display and order payload carry them. Check the resolve→add flow: the picker calls `/api/catalog/powers/resolve-selection` then adds to cart with `lensProductPowerId`. Include whatever `addition/eye` the cart API accepts (it already accepts `add`/`eye` optionally; the leaf also has them, so this is display fidelity).
3. Mobile picker: same replacement; verify the shop buy screen and cart line types include `addition`/`eye` (optional fields where missing).
4. Tests: unit test assertion on resolve return shape is DB-bound (I-35 / I-29 integration test); web/mobile picker mapping function unit tests (I-36).
**Acceptance:** a shared-ADD/eye group resolves with ADD/eye visible in picker/cart; the placed order has ADD/eye from leaf (server-authoritative either way).

---

### I-27 — DELETE active guard + upsert `primaryVariantId` validation  `[ ]` · closes G-04 · 0.25 day
**Files:** `app/lib/catalog/product-sku-group-crud.ts:314-324` (`deleteProductSkuGroup`), `:140-160` (`upsert` primaryVariantId default; verify exact lines), route `app/api/admin/catalog/lens-products/[id]/sku-group/route.ts:78-88`.
**Change**
1. `deleteProductSkuGroup`: load `{ id, isActive }`; if `isActive` throw `ProductSkuGroupError("Deactivate the group before deleting it.", 409, "GROUP_ACTIVE")`. (Matches UI which already blocks deleting an active group.)
2. Upsert: if `primaryVariantId` is provided it must be one of the member `variantId`s, else `400 INVALID_PRIMARY_VARIANT`. If omitted: do **not** silently default to the first member — either leave null (schema allows null) or explicitly set the first member only if the plan says so; plan edge A8 expects rejection of invalid value, so: omitted → keep existing primary if still a member, else `null` (or first member with a documented note — choose `null` and let picker use member order). Record the choice in the API test.
3. Route DELETE maps `ProductSkuGroupError` status/code through (already returns via errorResponse — verify code field is included).
4. Tests: pure CRUD-level unit tests need DB; cover via integration (I-29 test file) — add cases: DELETE active → 409; DELETE inactive → ok; upsert with non-member primary → 400.
**Acceptance:** route/unit tests for the guards green; UI/API consistent (DELETE active → 409).

---

### I-28 — Customer picker/resolve routes: auth/purpose + DTO redaction (D5)  `[ ]` · closes G-05, X-02 (picker side) · 0.5–1 day
**Files:** `app/api/storefront/products/[productId]/power-picker/route.ts`, `app/api/catalog/powers/resolve-selection/route.ts`, `app/lib/catalog/product-sku-group-picker.ts:165-173` (`members[].skuCode`), `app/lib/catalog/product-sku-group-resolve.ts:170-181` (`skuCode`), `app/api/admin/catalog/lens-products/[id]/sku-group/preview/route.ts` (verify preview skuCodes are fine — admin-only).
**Change**
1. **Picker DTO:** remove `members[].skuCode` from the storefront picker payload (it's used only as an internal identity/fallback; return `variantId` only). Grep web/mobile for `members` usage to confirm nothing displays `skuCode`.
2. **Resolve DTO:** remove `skuCode` (and `name` if not needed by clients) from the resolve result per D5; keep `variantId`, `lensProductPowerId`, `sellingPrice`, `available`, `sph`, `cyl`, `axis`, `addition`, `eye`, `groupId`.
3. **Auth question:** these are public storefront browse APIs (the shop is public). Do not add a login requirement to the picker (customers browse before login). For `resolve-selection`: it calls `ensureCatalogPowerLeaf` which **creates a DB row** — convert it to a read-only resolve (look up the existing leaf; if none exists, either compute availability 0/`available: false` or create only from a rate-limited, validated path) **or** require a session. Recommended: make resolve read-only; the leaf is created at add-to-cart / place by `ensureCatalogPowerLeaf` where the quantity is real and auth exists. If a leaf is missing at resolve, return `lensProductPowerId: null`, `available: 0` (the picker can still show the range; add-to-cart creates the leaf as it already does inside the cart path — verify the cart/place path ensures the leaf; `placeCatalogOrder` expects a powerId, so cart add must call ensure). Add a unit test that resolve does not call create when missing (mock/prisma check or extract the ensure call behind a flag).
4. Rate-limiting/validation: `productId` string length/format checks (`cuid`/max 64), reject non-finite sph/cyl/axis (400).
5. Tests: update integration test for removed fields; route tests for invalid input; manual check web/mobile shop picker still works after DTO change.
**Acceptance:** storefront picker/resolve responses contain no SKU (unit + live payload check); resolve performs no writes; picker + add-to-cart + place happy path live.

---

### I-29 — Grouping fixtures: minus-sign, Darkolite, multi-axis, collision + run DB integration/e2e  `[ ]` · closes G-07, G-10 (part) · 0.5–1 day
**Files:** `app/lib/catalog/product-sku-group-cell-index.test.ts`, `product-sku-group-activate.test.ts`, `product-sku-group-snap.test.ts`, `product-sku-group-preview.test.ts` (new from I-25), `app/lib/catalog/product-sku-group.integration.test.ts` (opt-in DB), `scripts/e2e-product-sku-group.mjs`.
**Change**
1. Add pure fixtures:
   - **Minus-sign tiling (A18):** e.g. `-1.00/-3.00` style ranges (or the plan's exact fixture — see `docs/product-grouping/developer-plan.md` §15 A18) → cells tile without collision, snap/clamp rule works with negative SPH/CYL, ownership is correct at boundaries.
   - **Darkolite-named fixture:** the named product fixture from plan §15; assert the same golden numbers and that name is irrelevant to tiling.
   - Multi-axis: members on 90 and 180 axis → distinct cells, no cross-axis collision.
   - Shared ADD/eye group: members all with the same ADD/eye and one with differing ADD/eye → activation block message from `activate.ts` (verify it already blocks mixed ADD/eye) and resolve returns them (I-26).
   - Price-drift / half-grouped negative tests: add any missing activate cases.
2. Extend `product-sku-group.integration.test.ts` with the new CRUD rules (I-27) and drift warning (I-10). Per V2 it stays opt-in/local — run it only if a disposable Postgres is available (document env vars in the file header); not part of acceptance.
3. Run `npm run test:sku-group-e2e` against a **local seeded DB** only (never live); attach output if run.
**Acceptance:** `test:sku-group-unit` passes with the new fixtures (this is the gate); integration + e2e runs optional and recorded only if performed.

---

### I-30 — Member reorder UI + `sortOrder` persistence  `[ ]` · closes G-08 · 0.5 day
**Files:** `components/catalog/product-sku-group-section.tsx:100-113` (checkbox order = sortOrder), `app/lib/catalog/product-sku-group-crud.ts` (upsert accepts `memberVariantIds` order — verify), API route PUT body.
**Change**
1. Add up/down arrow controls next to each selected member in the admin section; the list order is the `sortOrder` sent to PUT `/api/admin/catalog/lens-products/[id]/sku-group` (existing contract already maps array index → `sortOrder` — confirm in `crud.ts:226-232`).
2. Show the order as the picker/primary preference hint; if a `primaryVariantId` is set, mark it and keep it when reordering.
3. Accessible button labels ("Move {sku/name} up/down"), disabled at ends; no drag-and-drop dependency needed.
4. Tests: pure order helper (`moveMember(list, index, direction)`) unit test or component test if the admin repo has a component test setup; else the existing integration test asserts PUT order persists.
**Acceptance:** reordering persists after reload (live check); resolve/picker unaffected functionally.

---

### I-31 — Picker UI parity polish  `[ ]` · closes G-09 · 0.5–1 day
**Files:** `components/catalog/product-sku-group-section.tsx` (flag status, loading), `drishx-web-app/components/shop/grouped-power-picker.tsx`, `drishx-mobile-app/components/grouped-power-picker.tsx`, `components/admin-create-order-shop-browse.tsx`.
**Change**
1. Admin section: show grouping flag status (`PRODUCT_SKU_GROUPING` on/off) as a small badge with tooltip ("Grouping is disabled by kill-switch — customers see the legacy list"); use the admin `DetailSkeleton`/loading pattern instead of a plain spinner (per `drishx-nextjs` skill).
2. Web/mobile pickers:
   - Axis: do not silently pre-select the first axis if multiple axes exist — show chips with a clear "choose axis" default or pre-select only when there is exactly one axis (plan B5). If single axis, auto-select it.
   - CYL locked at 0: render a visibly disabled "CYL 0.00 (only option)" chip rather than a normal selectable chip (plan B2).
   - SPH options remain full range and snap CYL down when the chosen SPH narrows CYL (plan B3 — already snap-based; verify with a test/manual step). Add helper text "CYL adjusted to the closest available power" when snapping occurs.
3. Add tests for the pure option/snap computation helpers (I-36).
**Acceptance:** live walkthrough of multi-axis and locked-CYL products; disabled state is visibly clear.

---

### I-32 — Grouping API path naming (docs/decision)  `[ ]` · closes G-11 · 0.1 day
**Files:** `app/api/admin/catalog/lens-products/[id]/sku-group/**`, plan doc (owner), `context.md`.
**Change:** keep the shipped path `/api/admin/catalog/lens-products/:id/sku-group` (consistent with the rest of the admin catalog API) and have the doc owner amend the grouping developer plan's path references in I-38. Do **not** add an alias route. Record the decision in `context.md`.
**Acceptance:** path noted as shipped-and-accepted in `context.md`; no code change.

---

## 9. Wave 4 — Party hub, shared cleanup, tests & CI

### I-33 — Finance party hub completion + SKU redaction in hub  `[ ]` · closes F-06, F-15 · 1 day
**Files:** `app/api/admin/clients/[id]/finance-party/route.ts:53-80`, `components/admin-customer-finance-party.tsx:14-58`, `app/(admin)/clients/[id]/page.tsx:1066` (mount), finance list/detail pages as link targets.
**Change**
1. API additions:
   - `availableCredit`: compute from customer `creditLimit`, `creditAllowed`, `accountAction`, and outstanding invoices (reuse `assessCheckoutCreditSync`/`checkCreditLimitWarning` logic from `credit-limit.ts`/`credit-limit-gate.ts` — don't re-implement). Return `{ creditLimit, creditUsed, availableCredit, creditAllowed, onHold }`.
   - Invoice rows: add `issueDate`, `dueDate` (or `createdAt`), `status`, `amountOutstanding`; keep `listUnitPrice`/`unitPrice` (admin-only endpoint) but never `purchasePrice`/SKU.
   - Payments: add `date`, `reference`, `status`, `amount`; claims: `date`, `status`, `invoiceNumber`; credit notes: `date`, `status`, `amount`, `reason`.
   - Credit-note select options: only CNs with remaining balance / status eligible (match the invoice detail page's filter) — check the invoice detail select source and reuse.
2. UI (`admin-customer-finance-party.tsx`):
   - Credit summary row: Limit / Used / Available (amber when > 80%, red when exceeded).
   - Invoice rows link to `/finance/invoices/[id]`; payment rows link to the payments page/filter; "View all receivables"/"View payments" links.
   - Empty states for zero invoices/payments (plan N12) and "-" for historical lines without `listUnitPrice` (plan N13).
   - Keep display-only "list price resets next order" copy; no sticky price.
3. Tests: pure serializer helper for the hub response (unit); route integration if harness exists (I-35 pattern). Check `select` clauses to ensure no `skuCode`/`purchasePrice` leaks into this admin payload (SKU codes actually fine for ADMIN, but keep consistent — no purchase cost unless intended).
**Acceptance:** live client page shows complete history with working links and credit summary; no N+1 visible latency on a client with many invoices (check query shape).

---

### I-34 — Finance unit tests for all new money code  `[ ]` · closes F-04 (tests side) · 0.5–1 day (done alongside I-04…I-13)
**Files (new):** `app/lib/finance/negotiate-line-math.test.ts`, `app/lib/finance/quote-admin-catalog-cart.test.ts` (pure parts / mocked prisma if feasible), `app/lib/finance/finance-party.test.ts` (serializer), plus additions to `app/lib/finance/invoice-order-pricing.test.ts`/`sync-order-invoice-pricing.test.ts` for I-13, and `admin-order-negotiate-feature-flags.test.ts` (flag on/off, non-admin → 403, malformed fields → 400, client `listUnitPrice` ignored).
**Test matrix (minimum):**
- `computeNegotiatedOrderLine` per I-04 list.
- Percent vs amount precedence, validation bounds, negative/NaN.
- Feature-flag guard: env unset/0/1/true variants; non-ADMIN with any negotiation field → 403 `NEGOTIATION_FORBIDDEN`; flag off → 503 `NEGOTIATION_DISABLED`; `listUnitPrice` in body is validated-but-discarded.
- Invoice mapping v1 vs v2 (I-04 discriminator): old order stays old math, new order no double tier.
- `quote route` field forwarding (unit-test the mapping function extracted from the route).
- Credit limit pure math already tested — leave.
**Commands:** add the new files to the `test:unit` script in `package.json` (and a `test:finance-unit` alias if helpful).
**Acceptance:** all new tests green under `npm run test:unit`; coverage of `negotiate-line-math.ts` branches complete.

---

### I-35 — Orders DB/HTTP integration tests  `[~ OPTIONAL — deferred by decision V2]` · closes O-14 (only if run) · 1–1.5 days
> **V2 (2026-12-19): unit tests are the acceptance gate; DB tests are NOT.** Keep this item as an optional developer tool against a disposable/local Postgres only. O-14 closes via the unit-test coverage in I-34 + live verification rows instead.
**Files (new):** `app/lib/catalog/place-catalog-order.integration.test.ts` (opt-in, `DATABASE_URL` guard like `product-sku-group.integration.test.ts`), `scripts/test-orders-integration.ts` or add to `test:storefront-integration`; `package.json` script `test:orders-integration`.
**What to cover (against a disposable Postgres with seeded fixtures):**
1. Happy path retail catalog place: order + invoice + reservation + stock movement + audit (assert `listUnitPrice`, `unitPrice`, discounts, invoice line `listUnitPrice`, `ORDER_CREATED` context).
2. Price drift inside tx → 409 `PRICE_CHANGED` (simulate by updating variant price between quote and tx, or directly call `placeCatalogOrder` after changing price; verify the pre-tx quote mismatch path and the in-tx recompute path).
3. Concurrent credit: two placements whose sum exceeds the limit → one 201, one 403 (I-16).
4. Concurrent payment + cancel → one wins, invoice gate (I-17).
5. LIVE shortage on `/api/orders/catalog` or non-admin policy → rejects/creates procurement per `resolveCatalogLiveMode` (match existing live-policy tests).
6. Frozen leaf → 409 `LEAF_FROZEN`.
7. Alternate accept classifier: frozen leaf throws and keeps suggestion pending; shortage-only soft retry succeeds (I-15).
8. Wholesale catalog batch: line items have power ids, header kept neutral, invoice built from lines (I-20).
9. Cancel catalog order restores stock and voids unpaid invoice; cancelling a paid/allocated invoice is blocked.
10. Legacy gate per role (I-14): EMPLOYEE/CUSTOMER 403 when `LEGACY_SELF_SERVE_ORDERS` unset; ADMIN allowed.
11. Negotiation: non-admin field → 403; flag off → 503; admin negotiate place persists snapshots and audit (I-07), below-cost needs confirm (I-08), percent (I-05), negotiation not supported on legacy/RX (I-09).
12. Grouped price authority (I-10): group price ≠ variant price still places with group list; group snapshot label on order/invoice.
> Do not assert source text via regex as the primary proof; keep the existing source-text tests (they're cheap) but integration must exercise runtime behaviour.
**Env:** document required vars in the test file header (mirror `product-sku-group.integration.test.ts`); tests must refuse to run when `DATABASE_URL` is unset or looks like production (check hostname contains `prod`/`production`) — add a guard helper.
**Acceptance:** `npm run test:orders-integration` passes on disposable DB; command documented in `context.md` §11.

---

### I-36 — Web/mobile grouping & picker tests  `[ ]` · closes G-10 (client side) · 0.5–1 day
**Files:** check whether `drishx-web-app` / `drishx-mobile-app` have test runners (package.json scripts); if none, add `node:test + tsx` unit tests for pure helper modules extracted from the pickers (option computation, snap display, resolve→cart mapping including ADD/eye from I-26, product-tap route target from I-21).
**Cases:** option lists from `sphValues`/`allowedCylBySphByAxis`; disabled CYL at 0; single vs multi axis default; snap notice flag; resolve→cart line mapping; mobile shop card target route; web cutover family fence mapping.
**Acceptance:** tests run in the default client test command (or a documented new script) and pass; no picker logic left only in JSX without a testable helper.

---

### I-37 — CI wiring for integration tests  `[~ OPTIONAL — deferred by decision V2]` · closes O-14/G-10/F-04 (CI side, only if run) · 0.5 day
> **V2 (2026-12-19):** optional. CI must at minimum run the unit suites (`test:unit`, `test:sku-group-unit`, client tests). DB-service integration jobs only if a disposable Postgres is wired later.
**Files:** CI config (repo/CI service), `package.json`.
**Change**
- Add a CI job with a Postgres service container running `test:sku-group-integration`, `test:orders-integration`, `test:finance-integration` (after I-35), plus `test:unit`, `test:sku-group-unit`, client tests. Production-like data seeded by the test files themselves (no shared DB, never live).
- Guard scripts: refuse `NODE_ENV=production` or non-local `DATABASE_URL` unless `ALLOW_NONLOCAL_TEST_DB=1` is set.
- Keep acceptance runs (I-01/I-02/I-39) manual in production; CI is for code-level proof (unit suites mandatory, DB tests optional per V2).
**Acceptance:** CI green on a PR touching money/grouping code; integration tests fail loudly (not skipped) when CI DB is unavailable.

---

## 10. Wave 5 — Runbooks, docs, final sign-off

### I-38 — Runbooks + doc-drift handoff  `[ ]` · closes F-04 (runbook), F-14, G-11, X-05 · 0.5–1 day
**Files (new):**
- `docs/review-order-group-finance/runbook-finance-negotiation.md`: flag, how to enable, rollback, correction workflow for negotiated orders (invoice-gated corrections), below-cost policy, GST model, how to read audit trail (links to I-07 fields).
- `docs/review-order-group-finance/runbook-grouping.md` (or reuse `docs/product-grouping/runbook.md` if its owner updates it — link, don't fork): group setup checklist, activation failures, price-drift/corruption health, kill-switch, API paths as shipped (I-32).
- `docs/review-order-group-finance/runbook-env-flags.md`: the env matrix (I-03).
**Doc-drift handoff list (give to the doc owner; do not edit the plan docs yourself):**
| Doc | Stale statement | Correct state |
|---|---|---|
| `docs/finance-deferred.md` | hard credit block deferred / warn-only | hard block shipped: `app/lib/finance/credit-limit.ts:52-70`, `assertHardCreditAtCheckout` |
| `docs/finance/developer-plan.md` §13 | default 1 on staging | code default now **1** (D3: always working, no toggle); env `ADMIN_ORDER_NEGOTIATE=0` exists only as emergency rollback |
| `docs/finance/developer-plan.md` §4.2 | list → tier → admin override | shipped math deviated (tier on edited gross); resolved per D1 (amendment wording from I-04) |
| `docs/product-grouping/developer-plan.md` §3.4/§14 | flag default 0 + staging gate | shipped default 1 (kill-switch); D2 decision amendment |
| `docs/product-grouping/developer-plan.md` routes | `/api/admin/products/:id/...` | `/api/admin/catalog/lens-products/:id/sku-group/...` |
| `docs/orders/WHOLESALE-LEGACY-MAP.md` | counts 20/66, 14/24 | refresh after I-40 |
**Acceptance:** three runbooks exist and are linked from `context.md`; handoff list delivered (issue/comment or PR note) without editing the living docs.

---

### I-39 — Final production sign-off + rollback drill  `[ ]` · closes O-01 (final), O-17, X-04 (final) · 0.5–1 day (after Waves 1–4)
**Steps**
1. Confirm env values in §13.2 are as intended on the live server (`ADMIN_ORDER_NEGOTIATE` unset or `1` per D3; grouping `1` per D2; legacy `0` per D4).
2. Re-run §12.1 (orders Gate 3), §12.2 (grouping), §12.3 (finance) live; tick boxes and sign.
3. Rollback drill in production (evidence: order IDs + screenshots): (a) `ADMIN_ORDER_NEGOTIATE=0` → editors hidden, quote 503, existing negotiated orders intact and readable, generic re-price still blocked; (b) `PRODUCT_SKU_GROUPING=0` → storefront pickers fall back to legacy lists, deactivate/activate admin still works; (c) `CATALOG_SELF_SERVE_ORDERS=0` → customer catalog write 503, existing orders intact, ADMIN still able to place; (d) `LEGACY_SELF_SERVE_ORDERS=1` → legacy rollback path reachable (I-14); (e) restore all values and re-verify on.
4. Update `context.md` §0/§8 statuses, §11 verification evidence; record final live flag values.
**Acceptance:** all three sheets signed; rollback drill evidence attached; `context.md` updated; `verification-list.md` rows the owner chose are ticked.

---

## 11. Detailed test plan & fixtures

### 11.1 Fixtures (local test DB only — live checks use the real catalog)
| Fixture | Shape | Used by |
|---|---|---|
| **Dreamz golden** | `Dreamz 1.60 BR` variants: SPH +2.00..+4.00 / CYL +2.00/+2.25 (+2), +3.00/+1.50 (+3), +4.00/+2.00 (+2); all same `sellingPrice` (e.g. ₹160/pair), `purchasePrice` set | grouping unit tests (exists), I-04 (list/tier/override), I-10, live check |
| **Minus-sign tiling** | members covering negative SPH/CYL (e.g. SPH −1.00..−4.00, CYL −0.50..−3.00) tiled across ≥2 SKUs; verified ranges from plan §15 A18 | I-29, snap tests |
| **Darkolite-named** | named product fixture per plan §15; same math as golden | I-29 |
| **Multi-axis** | members with `axis = 90` and `axis = 180` under one product | I-25, I-29, live I-31 |
| **Shared ADD/eye** | SV product with ADD 1.50 + eye RIGHT on all members; plus one member with differing ADD/eye for the activation-block test | I-26, I-29 |
| **Collision** | two members covering the same cell | I-25, I-24, activate tests |
| **Price drift** | active group whose `sellingPrice` ≠ one member variant's `sellingPrice` (DB edit) | I-10, I-24 |
| **Tiered customer** | CUSTOMER with `PricingTier` B = 2% (verify current tier seed helper), `creditLimit` set; second customer with limit low enough to trigger concurrent-credit test | I-04, I-16, live check |
| **No-mapping product** | catalog product whose base name is not in `CatalogProductLine` | I-22 |

### 11.2 New/updated test files
| File | Type | Item |
|---|---|---|
| `app/lib/finance/negotiate-line-math.test.ts` | pure math | I-04, I-05 |
| `app/lib/finance/admin-order-negotiate-feature-flags.test.ts` | pure | I-06, I-09 |
| `app/lib/finance/finance-party.test.ts` | serializer pure | I-33 |
| `app/lib/finance/quote-admin-catalog-cart.test.ts` | pure/mocked | I-05, I-10 |
| `app/lib/catalog/product-sku-group-preview.test.ts` | pure | I-25 |
| `app/lib/catalog/product-sku-group-cell-index.test.ts` (+cases) | pure | I-29 |
| `app/lib/catalog/product-sku-group-activate.test.ts` (+cases) | pure | I-29 |
| `app/lib/catalog/product-sku-group-snap.test.ts` (+cases) | pure | I-29 |
| `app/lib/catalog/shop-stock.test.ts` (new) | pure helper | I-19 |
| `app/lib/catalog/product-sku-group.integration.test.ts` (+cases) | DB opt-in | I-27, I-29, I-10 |
| `app/lib/catalog/place-catalog-order.integration.test.ts` (new) | DB opt-in | I-35 |
| `app/lib/finance/credit-limit`/`void-unpaid-invoice` concurrency additions | DB opt-in | I-16, I-17 |
| client helper tests (web + mobile) | pure | I-36 |
| route validation tests (`safeParse` helper) | pure | I-18 |

### 11.3 How to decide a test is "real"
- Pure math: no DB/network, deterministic.
- Route/serializer: calls the exported handler or a pure mapping function with fake session; asserts status/code/body.
- Integration (DB): creates its own rows, cleans up, runs against disposable Postgres in CI (I-37). **A regex over source files is never the acceptance proof for a runtime behaviour** (the existing `catalog-order-cancel-wiring.test.ts` pattern stays only as a cheap guard).

---

## 12. Acceptance sheets (run in production after deploy — content for I-01/I-02)

### 12.1 Orders Gate 3 — authoritative list lives in `docs/orders/STAGING-ACCEPTANCE-RUN-2026-12-16.md:24-41`
Run the nine surfaces and seven sections exactly as listed there. Supporting step detail per surface (write results into the sheet):
1. **Web customer shop → cart → checkout:** open shop, pick a grouped Dreamz card (or ungrouped fallback), pick power (LIVE), add to cart, checkout `/api/orders/catalog` → 201; order shows proper power label; invoice created.
2. **Web employee on-behalf catalog:** employee opens create-on-behalf → browses shop → picks customer/power → places through catalog path (or, if I-14 done, catalog-only); verify `EMPLOYEE` actor + attribution.
3. **Web wholesale matrix:** add catalog cells for SV/KT/V2, checkout → `/api/orders/wholesale-checkout` catalog batch; multi-product batch splits per product; live rejection for NON_LIVE by non-admin.
4. **Mobile shop (restored UI) + cart + place:** same as (1) on mobile; shop and card browsing render; picker works.
5. **Mobile wholesale catalog path:** confirm the mobile `product-order` legacy path is not used for SV/KT/V2; catalog path places.
6. **Admin create (2+ tabs):** two tabs with different customers/carts/stock modes; place one tab; other tab state preserved; freeze bubble shows UI-only warnings; quick-power collapsed.
7. **Alternate power:** order a pure catalog NA leaf → mark not available → suggestion appears → accept → new `OrderPowerVersion` with `lensProductPowerId`; fulfillment recommends procurement if short; LIVE policy respected (I-15).
8. **Cancel catalog order:** cancel from admin → stock restored (`RESTORED` movement), unpaid invoice voided; a paid/allocated invoice blocks cancel; archive path behaves the same.
9. **Kill-switch smoke:** `CATALOG_SELF_SERVE_ORDERS=0` → customer catalog write 503; existing order readable/unchanged; admin still allowed; restore.

### 12.2 Grouping acceptance sheet (new)
| # | Step | Expected | Evidence |
|---|---|---|---|
| G1 | Admin creates group on Dreamz fixture (3 SKUs, equal price) and activates | 200; admin section shows active group + members order | |
| G2 | Try activating with price mismatch / half-grouped set / collision | 409 `GROUP_NOT_ACTIVATABLE` with messages; nothing activates | |
| G3 | Web PDP for the product | One card/one price ₹X/pair; grouped picker shows ranges; no per-SKU tabs | |
| G4 | Picker snap: choose SPH that narrows CYL | CYL clamps to nearest legal or 0; notice shown; never switches SKU silently | |
| G5 | Mobile PDP picker parity | Same picker, ranges, snap, ADD/eye shown in cart (I-26) | |
| G6 | Admin create shop browse grouped product | Resolves to leaf power, line added at group price | |
| G7 | Place retail order for grouped product | `Order.productSkuGroupId`/`Label` set; `listUnitPrice` = group price; `InvoiceLine.listUnitPrice` = group/2; label on invoice/party hub | |
| G8 | Place with price drift (edit member price in DB) | Still places with group list; admin section shows drift warning (I-10/I-24) | |
| G9 | Corrupt active group (collide ranges in DB) → open shop picker & admin product page | Picker safely falls back to legacy list, no wrong SKU sold; admin warning shown (I-24) | |
| G10 | DELETE active group via API/UI | 409 `GROUP_ACTIVE`; deactivate then DELETE succeeds | |
| G11 | `PRODUCT_SKU_GROUPING=0` | Storefront pickers everywhere use legacy list; admin CRUD still works; restore | |
| G12 | Multi-axis preview & picker (90/180 fixture) | Preview shows axes separately; picker requires axis choice (or shows axis chips clearly) | |
| G13 | Minus-sign fixture product | Group sells correctly end to end | |
| G14 | Storefront payload inspection (web + mobile network) | No `skuCode` in picker/resolve/shop payloads | |

### 12.3 Finance acceptance sheet (new, F5)
| # | Step | Expected | Evidence |
|---|---|---|---|
| F1 | `GET /api/orders/catalog` as ADMIN, flag `ADMIN_ORDER_NEGOTIATE=1` | `negotiationEnabled: true` | |
| F2 | Admin create → tier B (2%) customer → add Dreamz line | Default unit = list after tier (D1-A) or list (D1-B); tier shown; quote totals match | |
| F3 | Edit unit price below list | Quote recomputes; Place enabled only when quote fresh/valid; label matches D1 | |
| F4 | Enter extra discount ₹ and separately % | Each recomputes; both filled → amount wins and UI says so; server persists matching fields | |
| F5 | Set unit price below `purchasePrice` | Warning; Place requires confirmation + reason (D7); server 409 without confirm | |
| F6 | Place negotiated order | 201; Order `listUnitPrice`, `unitPrice`, `negotiatedDiscountAmount/Percent`, `tier*` snapshots; invoice line `listUnitPrice`, `unitPrice`, `discountAmount`; totals = subtotal − discounts + GST | |
| F7 | Audit log for that order | `ORDER_CREATED` shows before/after numbers, reason, below-cost flag | |
| F8 | Non-admin user tries negotiation fields (API) | 403 `NEGOTIATION_FORBIDDEN` (flag on) | |
| F9 | Flag off (400/403/503 semantics: quote 503, place with fields 503, panel hidden) | Matches I-06 | |
| F10 | Legacy/RX path with negotiation fields | 400 `NEGOTIATION_NOT_SUPPORTED` for ADMIN (or 403 non-admin) | |
| F11 | Negotiated order via generic order editor price edit | 409 blocked; invoice-gated correction path is the only route | |
| F12 | Customer invoice detail + PDF | No list snapshot shown to customer (D6 default) | |
| F13 | Admin invoice detail + party hub | List vs charged visible; credit available shown; links to invoice/payment/receivable work; historical lines without list show "-" | |
| F14 | Unmapped-tax product quote | Shows `taxIncomplete` / default tax warning (I-22) | |
| F15 | Quote vs place with zero stock LIVE | Quote flags unavailable/place rejects consistently (I-05/I-10) | |

---

## 13. Flags, environments and rollout

### 13.1 Flag matrix
| Env var | Code default | Reader | `0/false/off/no` | `1/true/on/yes` | Rollback meaning |
|---|---|---|---|---|---|
| `CATALOG_SELF_SERVE_ORDERS` | **1 (ON)** | `app/lib/catalog/catalog-order-feature-flags.ts:10` | CUSTOMER/EMPLOYEE catalog writes → 503 `CATALOG_SELF_SERVE_DISABLED`; ADMIN still allowed | catalog writes allowed | instant kill-switch for catalog placement |
| `LEGACY_SELF_SERVE_ORDERS` | **0 (OFF)** | same file `:37` | legacy writes blocked for **every role incl. ADMIN** (D4, after I-14) | legacy writes re-enabled | emergency rollback to old ordering only |
| `PRODUCT_SKU_GROUPING` | **1 (ON)** | `app/lib/catalog/product-sku-group-feature-flags.ts:13` | storefront picker falls back to legacy lists; admin CRUD still works | grouped picker active for active groups | kill-switch grouping presentation |
| `ADMIN_ORDER_NEGOTIATE` | **1 (ON)** (D3, after I-06) | `app/lib/finance/admin-order-negotiate-feature-flags.ts:9` | negotiation fields → 503 `NEGOTIATION_DISABLED`; quote 503; editors hidden | negotiation enabled (ADMIN only) — this is the normal state | disable new negotiations; existing snapshots remain |

### 13.2 Environment values (no staging — one live environment, V1)
| Env | CATALOG_SELF_SERVE | LEGACY_SELF_SERVE | PRODUCT_SKU_GROUPING | ADMIN_ORDER_NEGOTIATE |
|---|---|---|---|---|
| Local dev | unset (1) | unset (0) | unset (1) | unset → **1** after I-06 (D3) |
| **Production (live)** | unset (1) | unset (0) | unset (1) | unset → **1** after I-06 (D3); `0` only as emergency rollback |
> Any change to these values requires an app restart/redeploy on the current hosting setup.

### 13.3 Deploy sequence
1. Deploy each wave straight to production (V1 — there is no staging). Unit suites green first; then run the wave's rows from `verification-list.md` + §12 sheets live. Fix failures before the next wave.
2. After I-06, `ADMIN_ORDER_NEGOTIATE` default is 1 in code — no env needed; verify `negotiationEnabled: true` once live.
3. Monitor `AuditLog` for `ORDER_CREATED` negotiated entries and 4xx rates on `/api/orders/catalog*` after Wave 1 ships.
4. Set `LEGACY_SELF_SERVE_ORDERS=1` only as a temporary rollback action; record the incident and revert when fixed.

### 13.4 Rollback playbook (must be drilled in I-39)
| Symptom | Action | What stays safe |
|---|---|---|
| Bad negotiation behaviour / money dispute | Set `ADMIN_ORDER_NEGOTIATE=0` and redeploy/restart | Existing negotiated orders keep snapshots; generic re-price stays blocked for them; no new negotiations |
| Grouping picker misbehaves | Set `PRODUCT_SKU_GROUPING=0` | Storefront shows legacy lists; group rows intact; admin CRUD still available |
| Catalog ordering incident | Set `CATALOG_SELF_SERVE_ORDERS=0` | Customer/employee catalog writes 503; existing orders unaffected; ADMIN can still place to serve customers |
| Need old self-serve temporarily | `CATALOG_SELF_SERVE_ORDERS=0` + `LEGACY_SELF_SERVE_ORDERS=1` (+ `ADMIN_ORDER_NEGOTIATE=0`) | Legacy paths work for non-admins; record incident; revert both after fix |

---

## 14. Sequencing, PR checklist, Definition of Done

### 14.1 Suggested PR sequence
| Order | PR | Contents | Depends on |
|---|---|---|---|
| 1 | Docs/scripts | I-03 env matrix draft; I-34 flag tests |
| 2 | Grouping guards | I-24, I-27, I-32 (small, low risk) | — |
| 3 | Grouping preview/picker API | I-25, I-28, I-10 (helper) | — |
| 4 | Grouping clients + tests | I-26, I-29, I-30, I-31 | I-25/I-28 |
| 5 | Orders concurrency | I-16, I-17 | — |
| 6 | Orders alternate accept | I-15 | — |
| 7 | Orders legacy gate + cleanup | I-14, I-23 | D4 |
| 8 | Orders validation + shop stock | I-18, I-19, I-20, I-21, I-22 | — |
| 9 | Finance money math | I-04, I-05, I-34 (finance tests) | D1 |
| 10 | Finance negotiation completion | I-06, I-07, I-08, I-09, I-10 (place side), I-11, I-12, I-13 | D1, D6, D7 |
| 11 | Party hub | I-33 | — |
| 12 | Integration tests + CI | I-35, I-36, I-37 | PRs 3–11 |
| 13 | Runbooks + handoff | I-38 | all |
| 14 | Acceptance & sign-off | I-01, I-02, I-39, I-40 (parallel data ops) | all |

(PR order is a suggestion; items within a wave are independent unless noted.)

### 14.2 Per-PR checklist
- [ ] Matching `I-xx` referenced in PR title/body; gap IDs (`O/G/F/X-xx`) listed.
- [ ] Decision gate (if any) linked in PR body.
- [ ] Unit tests for new pure logic + integration/route test for new runtime behaviour.
- [ ] `npx prisma generate` run if schema/migration changed; migration committed.
- [ ] No `skuCode` / `purchasePrice` in customer-facing payloads; grep `skuCode` on touched serializers.
- [ ] Flags/env documented if behaviour is flag-dependent.
- [ ] `context.md` gap status updated with commit hash; this plan's item checkbox ticked.
- [ ] No edits to `CLIENT-PLAN.md`, `DEVELOPER-GUIDE.md`, `CLIENT-FOLLOW-ONS.md`, or source plan docs.
- [ ] UI copy plain-language for a non-technical client; no new jargon.

### 14.3 Definition of Done for the whole stream
- [ ] Every P0 and P1 gap in `context.md` §8 is `CLOSED (<commit>)` or has a written owner acceptance recorded in `context.md` §12.
- [ ] Gate 3 run sheet, grouping sheet, finance sheet executed and signed **in production**; rollback drill evidence attached.
- [ ] `npm run test:unit`, `test:sku-group-unit`, and client tests green (mandatory gate, V2). Integration scripts green only if run — optional, never against live.
- [ ] Prod flags at intended values per §13.2 (`ADMIN_ORDER_NEGOTIATE` default 1 per D3, grouping 1 per D2, legacy writes 0 per D4); env matrix published.
- [ ] Runbooks published (finance negotiation, grouping ops, env flags, rollback).
- [ ] Doc-owner handoff list delivered and acknowledged.
- [ ] No customer payload leaks SKU, purchase price, or list snapshot (per D6).

---

## 15. Traps & gotchas (read before coding)

1. **`calculateCatalogReservation` throws different error types** — LIVE shortage is `CatalogOrderStockError`/`INSUFFICIENT_CATALOG_STOCK`; freeze is `CatalogStockFreezeError`; check actual classes in `catalog-order-stock.ts` & `catalog-stock-freeze.ts` before writing the I-15 classifier; never catch bare `Error`.
2. **`Order.lensProductPowerId` is intentionally NULL on wholesale batch headers** (`catalog-stock-position.ts` reserved math depends on it) — I-20 must not "fix" that by setting it.
3. **Tier/invoice math is coupled**: `createInvoiceFromOrder` computes invoice gross from `Order.unitPrice × qty` and subtracts `tierDiscountAmount + negotiatedDiscountAmount + loyalty` (`:207-243`). Any change to `computeNegotiatedOrderLine` that bakes tier into `unitPrice` must change this in the same PR or invoices double-subtract tier (I-04).
4. **`InvoiceLine.listUnitPrice` is `Decimal(12,4)`** (per-piece, half-paise) and `createInvoiceFromOrder` writes `order.listUnitPrice / 2` (`:316-317`) — keep using `/ 2` for pair→piece; do not round to 2 decimals.
5. **Static legacy tests** (`place-catalog-order.test.ts`, `catalog-order-cancel-wiring.test.ts`) read source text — if you move/rename code they must be updated, but they do not prove the change; add real tests.
6. **`ensureCatalogPowerLeaf` creates rows** — used by resolve (customer browse). See I-28 before removing/keeping; cart add + place must still guarantee a leaf exists.
7. **Group activation requires ALL customer-facing variants of the product in the group** (`activate.ts`) and equal prices — half-grouped sets fail by design; don't "fix" that in preview.
8. **Negative CYL/SPH**: clamp logic is `Math.max(0, ...)` in availability math only; pricing/power math uses signed numbers — check `orderTotalFromPairPrice` and cell keys for sign handling when adding minus fixtures.
9. **There is no staging DB (V1)** — live checks run against the real catalog; integration/e2e scripts must only ever target a local/throwaway DB and create their own rows with cleanup.
10. **Never run integration/e2e scripts against the production DB** — add the prod-host guard (I-35/I-37) before anyone wires CI; live verification is manual, per `verification-list.md`.
11. **Admin create panel state is per-tab** (`admin-create-order-panel.tsx`) — any negotiation input state (unit price, amount, percent, reason, below-cost confirm) must live inside the tab state so multi-tab editing doesn't leak (plan N11).
12. **`readAdminNegotiationFields` presence check** uses `hasOwnProperty` on the raw body before coercion — with Zod (I-18) keep validating raw presence first so non-admins sending `unitPrice: null` still hit the 403/503 guard (plan N6).
13. **Wholesale negotiation is rejected** — keep `placeCatalogOrder` guard at `:53-57` and the UI (no negotiation inputs on wholesale).
14. **Reserved/available math**: available = `quantity − blockedQty − openOrderReserved`; never compute availability from `quantity` alone in new UI/tests.
