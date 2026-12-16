# 100% sure — definition (no vibes)

**Audience:** Engineers + you  
**Rule:** “100% sure” is **not** a feeling. It means all gates below are checked off.

---

## Gate 0 — Docs as living plan (now)

- [x] Phase docs A–F + CONTEXT + PRESERVE + ACCEPTANCE exist  
- [x] Finance deferred explicitly  
- [x] Legacy data keep explicitly  
- [x] [CODE-PATH-INVENTORY.md](./CODE-PATH-INVENTORY.md) lists known API/UI paths from audit  
- [x] [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md) — docs cannot list every edge up front; code discoveries feed back same PR  

**Docs are the plan + growing checklist.** First draft will miss edges that only appear in code — that is fine. Missing edge after you hit it in code and merge without updating ACCEPTANCE/inventory = **not** fine.

---

## Gate 1 — Implementation complete per phase

Each phase “Done when” + linked ACCEPTANCE sections green in code review.

Order: A → B (incl. LIVE server force) → C / D parallel after B → E → F.

---

## Gate 2 — Automated tests (minimum)

- [x] LIVE shortage / NON_LIVE partial reserve (`catalog-order-reservation-core.test.ts`)  
- [x] Customer/employee NON_LIVE rejected when `rejectNonLive` (`catalog-order-live-policy.test.ts`)  
- [x] Cancel restore + invoice-block wiring smoke (`catalog-order-cancel-wiring.test.ts`)  
- [x] Dual-read labels / no SKU-primary (`order-catalog-display.test.ts`)  
- [x] Alternate catalog identity wiring (`alternate-power-catalog-identity.test.ts`)  
- [ ] Full HTTP integration: freeze / inactive / family unsupported / price 409 / credit (still valuable; not blocking gap-close unit gate)  
- [ ] Cart power line without fake `lensId = powerId` after B (schema nullable; add integration when staging harness ready)  
- [ ] Wholesale place writes power ids after E (covered by map + code path; add API test when harness ready)  

---

## Gate 3 — Staging ACCEPTANCE (runtime 100%)

- [ ] Full [ACCEPTANCE-EDGE-CASES.md](./ACCEPTANCE-EDGE-CASES.md) run on staging with real catalog data — see [STAGING-ACCEPTANCE-RUN-2026-12-16.md](./STAGING-ACCEPTANCE-RUN-2026-12-16.md)  
- [ ] Web + mobile + admin all exercised  
- [x] Wholesale compare script output committed as `WHOLESALE-LEGACY-MAP.md`  
- [x] Mobile baseline SHA recorded in PHASE-C  

---

## Gate 4 — Rollback proof

- [x] Unit: `CATALOG_SELF_SERVE_ORDERS=0` blocks CUSTOMER writes; ADMIN allowed (`catalog-order-feature-flags.test.ts`)  
- [ ] Staging smoke: flag stops **new** catalog self-serve writes without deleting placed orders or legacy tables  

---

## Verdict table

| Claim | When it is 100% |
|-------|-----------------|
| Docs cover known code | Gate 0 + inventory kept current |
| Code matches contract | Gates 1–2 |
| Product safe to cut over | Gates 0–4 all checked |

Until Gate 3 is done, do **not** claim production cutover is 100% sure — claim “docs + code complete; staging pending.”
