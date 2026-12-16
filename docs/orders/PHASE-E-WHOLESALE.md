# PHASE-E — Wholesale matrix → catalog power leaves

**Status:** Done (code) — compare script + WHOLESALE-LEGACY-MAP; catalog-native wholesale cart; mobile fence; staging §F pending Gate 3  
**Depends on:** PHASE-B; ideally PHASE-C for naming  
**Repos:** `drishx-admin-backend`, `drishx-web-app`, `drishx-mobile-app`  
**Read:** [00-CONTEXT.md](./00-CONTEXT.md), [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md), [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md)

**Finance:** Keep today’s wholesale money hooks; do not redesign pair pricing.

---

## Goal

Keep **the same wholesale UX** (order mode retail|wholesale, category → product → range → qty matrix → cart → wholesale-checkout).  
Rebind data and checkout expansion to **catalog attributes + `LensProductPower` cells**.  
Every filled matrix cell must write/reserve via **`lensProductPowerId`**.

Legacy wholesale historical rows stay as-is.

---

## What wholesale is (today)

- Customer fills SPH/CYL/(ADD) grid with pairs per cell  
- Spec JSON: `wholesaleSpec` (`ranges`, `gridMode`, `qtyOverrides`, …)  
- APIs: `POST /api/cart/wholesale`, `POST /api/orders/wholesale-checkout`  
- Expansion: `wholesale-checkout-batch.ts` — **legacy lensId only today**  
- UI: web `components/wholesale/*`, mobile `app/wholesale/` + qty matrix  
- Access: eligible CUSTOMER / staff on-behalf — not a separate tier  

---

## Migration method (required)

Do **not** guess attribute mapping. Run a **one-off compare script** first:

1. Export legacy shapes: categories / product lines / coatings / matrix modes / range endpoints / sample SKUs  
2. Export catalog: families, storefront cards, parents, variants, power coverage  
3. Mapping table: legacy facet → family / attributes / card filters  
4. Only then change APIs/UI  

Script: `scripts/compare-wholesale-legacy-to-catalog.ts` → `tmp/`  
Commit mapping summary as `WHOLESALE-LEGACY-MAP.md` in this folder when done.

UI structure stays list → list → matrix even if “categories” map to families/cards.

---

## In scope

1. Compare script + mapping doc  
2. Wholesale list/detail from storefront/catalog (same screens)  
3. Matrix from variant power coverage (allowed cells only — match stock matrix rules)  
4. Cart wholesale line: checkout resolves each qty cell → `lensProductPowerId`  
5. `wholesale-checkout-batch.ts` sets power id on parent and/or `WholesaleOrderLineItem`  
6. LIVE for customer/employee; ADMIN may NON_LIVE if wholesale from admin  
7. Open reserved must include wholesale catalog lines (`catalog-stock-position.ts`)  
8. Web + mobile parity; **no matrix UX redesign**  
9. Partial batch failures: match observed cart/wholesale behaviour (PRESERVE §7)

---

## Out of scope

- Changing grid interaction patterns  
- Admin wholesale tab required (nice-to-have after customer wholesale works)  
- RX  
- Finance redesign  
- Deleting legacy wholesale history  

---

## Key files

| Area | Paths |
|------|--------|
| backend | `app/api/cart/wholesale/route.ts`, `app/api/orders/wholesale-checkout/route.ts`, `app/lib/wholesale-cart.ts`, `app/lib/wholesale-checkout-batch.ts`, `catalog-stock-position.ts` |
| web | `lib/wholesale-*.ts`, `components/wholesale/*`, `contexts/order-mode-context.tsx` |
| mobile | `app/wholesale/**`, `lib/order-mode.tsx`, wholesale matrix |

---

## Edge cases

- Empty cells / default pairs per cell  
- Compound vs sph-only vs cyl-only modes  
- Axis fixed from product → from variant  
- Partial LIVE failure mid-batch — keep today’s behaviour after documenting it  
- Large matrices (existing yieldToUi)  
- Reserved qty on wholesale lines in available math  
- Cancel wholesale parent restores catalog reserves  

---

## Done when

- [ ] Mapping script run; `WHOLESALE-LEGACY-MAP.md` committed  
- [ ] Wholesale checkout writes catalog power ids on all qty cells  
- [ ] Customer web + mobile wholesale place LIVE works E2E  
- [ ] No legacy lens FK required for **new** wholesale orders  
- [ ] Available/reserved math includes wholesale catalog lines  
- [ ] ACCEPTANCE §F checked
