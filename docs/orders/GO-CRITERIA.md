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

- [ ] Place LIVE success / LIVE shortage / NON_LIVE admin / freeze / inactive / family unsupported / price 409 / credit  
- [ ] Customer/employee NON_LIVE rejected or forced LIVE (API tests)  
- [ ] Cancel: invoice block; unallocated PR cancel; PO-committed PR kept; stock restore  
- [ ] Cart power line without fake `lensId = powerId` after B  
- [ ] Wholesale place writes power ids after E  

---

## Gate 3 — Staging ACCEPTANCE (runtime 100%)

- [ ] Full [ACCEPTANCE-EDGE-CASES.md](./ACCEPTANCE-EDGE-CASES.md) run on staging with real catalog data  
- [ ] Web + mobile + admin all exercised  
- [ ] Wholesale compare script output committed as `WHOLESALE-LEGACY-MAP.md`  
- [ ] Mobile baseline SHA recorded in PHASE-C  

---

## Gate 4 — Rollback proof

- [ ] Feature flag can stop **new** catalog self-serve writes without deleting placed orders or legacy tables  

---

## Verdict table

| Claim | When it is 100% |
|-------|-----------------|
| Docs cover known code | Gate 0 + inventory kept current |
| Code matches contract | Gates 1–2 |
| Product safe to cut over | Gates 0–4 all checked |

Until Gate 3 is done, do **not** claim production cutover is 100% sure — claim “docs + code complete; staging pending.”
