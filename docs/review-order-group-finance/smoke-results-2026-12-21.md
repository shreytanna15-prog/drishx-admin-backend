# TEST-SMOKE Results — 2026-12-21

**Result: 19/19 Playwright tests passed.** Suite: `tests/smoke/` (config `playwright.config.ts`, run with `npm run test:smoke` in `drishx-admin-backend`). Apps ran locally (`:3000` backend, `:3001` web) against the **live** database with dedicated test accounts — per owner decisions (live + TEST-SMOKE accounts, Admin+Web scope, summary-only report).

## Setup used
- Playwright was **not** installed in any repo (lockfile peer entry only) — installed `@playwright/test` + Chromium into `drishx-admin-backend` for this run.
- Seeded into **existing tables only** (`scripts/seed-smoke-users.ts`, idempotent): admin `test-smoke-admin@drishx.local`, customer `test-smoke-customer@drishx.local` (credit ₹100,000). Password for both: `SmokeTest@123` (also in the seed script).
- **Finding:** live tier **B = 0%** (only A = 10%), so the customer was assigned tier **A (10%)** and expectations use that.
- Test product: SV `BRC-1P6-SV-GREEN` (already has the one live active group, ₹90/pair); leaf SPH 0/CYL 0 (buy ₹75). Repeated runs reserved stock, so the leaf was restocked 10 → 50 (`scripts/smoke-restock.ts`); cleanup restores 10.

## Results by verification-list row
| Rows | Result | Evidence |
|---|---|---|
| A1 (web shop→checkout path, via API + UI browse), A9 cancel, A13 validation, A14 totals/no-SKU (shop payload scan), A18/A19 legacy blocked (customer **and** admin, D4) | ✅ PASS | `finance.spec.ts`, `web-shop.spec.ts` |
| B3 grouped picker, B10 DELETE-active 409, B14 no SKU in picker/resolve, B-health endpoint, I-26 ADD/eye in resolve, I-28 read-only resolve + input validation, admin product page section renders | ✅ PASS | `grouping.spec.ts` |
| C1 negotiation default ON (D3), C2 tier-on-list, C3 override is final, C4 amount off, C5 percent (8 = 10% of charged), C6 amount wins, C7 reason required, C8 below-cost 409→confirm→201 (D7), C10 non-admin 403, C12 legacy negotiation rejected, C13 reprice 409 (PATCH), C14 customer invoice/API+PDF hides list (D6), C15 admin sees list, C16 invoice math from charged price (no double tier; `pricingModelVersion=2` verified on the placed order) | ✅ PASS | `finance.spec.ts` |
| E1/E2 payload leak scans (storefront/catalog + customer invoice) | ✅ PASS | `web-shop.spec.ts`, `grouping.spec.ts`, `finance.spec.ts` |
| F automated gates | ✅ (previous runs) | `test:sku-group-unit` 34/34, `test:unit` 794 pass (5 pre-existing unrelated fails) |

Order/invoice consistency was asserted end-to-end on a live place: order `unitPrice 80 / listUnitPrice 90 / tierDiscountAmount 9 (10% of list) / negotiated 5 / total 75`, invoice line `unitPrice 40 / listUnitPrice 45 / discount 5 / taxable 75` — tier applied exactly once.

## Not covered automatically (manual, by design)
- **Flag drills (D4 section, C11):** flipping env vars needs server restarts — skipped in the suite.
- **A12 concurrent credit race, I-16/I-17 races:** code-reviewed + unit-level only (decision V2).
- **UI-heavy rows:** A2/A3/A5/A6/A7/A8/A11/A15/A17/A21/A22, B4/B5/B9/B11/B12/B13/B15/B16/B17, C18/C19/C20 party-hub UI — the underlying APIs are covered above; the screens themselves were spot-checked only where listed.
- Mobile native app: API parity only (same endpoints proven); no native driving.

## Data created (kept, per instruction)
Dry-run of the cleanup script counted: **2 users, 8 orders, 8 invoices, 29 refresh tokens** (plus their audit/stock rows). All `TEST-SMOKE` data stays in place for review/fixes.

## Cleanup (ready, NOT run)
`scripts/cleanup-smoke-data.ts` — deletes smoke users/orders/invoices/dependents in FK-safe order and restores the leaf quantity to 10. Dry-run verified counts above. Run it only when the owner confirms "all okay":
```powershell
cd drishx-admin-backend
$env:DRY_RUN='1'; npx tsx --env-file=.env scripts/cleanup-smoke-data.ts   # preview
npx tsx --env-file=.env scripts/cleanup-smoke-data.ts                      # real delete
```

## Re-running
```powershell
cd drishx-admin-backend
npx tsx --env-file=.env scripts/seed-smoke-users.ts   # idempotent
npx tsx --env-file=.env scripts/smoke-restock.ts      # if availability runs low
npm run test:smoke
```
