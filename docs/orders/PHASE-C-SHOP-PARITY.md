# PHASE-C — Shop parity (storefront → buy) + mobile UI restore

**Status:** Done (code) — baseline SHA recorded; SV/KT/V2 buy fenced; staging §D pending Gate 3  
**Depends on:** PHASE-B (cart accepts power lines)  
**Repos:** `drishx-web-app`, `drishx-mobile-app`, `drishx-admin-backend` (storefront/product APIs as needed)  
**Read:** [STOREFRONT-CATALOG-AND-NAV-SPLIT.md](../stock-management/STOREFRONT-CATALOG-AND-NAV-SPLIT.md), [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md), [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md)

**Mobile UI baseline SHA (locked):** `a0ff572d084bd89e2f30b1295a395bc0e9ea1bbd` (`4095b63^` — pre storefront-card redesign). Presentation for list cards + PDP chrome re-applied onto `/api/storefront/*` + catalog powers; SV/KT/V2 buy never lands on legacy `lens-product`.

**Finance:** Show today’s selling price; do not redesign pair money UI.

---

## Goal

Customer shop **buy path** uses new catalog + storefront, with **the same interaction patterns** as today’s retail shop (browse → product detail → pick powers → qty → cart).  
**No redesign.** Customer sees **display names**, never SKU.  
Mobile: **restore pre-storefront-redesign UI** while keeping storefront APIs.

---

## Locked UX rules

1. Do not invent a new shop IA.  
2. Filters that were hardcoded may become attribute/storefront-driven **if the control looks/behaves the same**.  
3. Customer shop shows human names (same class as admin product names).  
4. LIVE only on customer surfaces.  
5. Axis / ADD / eye: same rules as today — rebound to variant + power leaves.  
6. Unsupported families (not SV/KT/V2): hide from cutover buy or clear unavailable — never silent bad place.

---

## In scope

### Browse (already mostly done)

- Level 1 family → Level 2 storefront cards → Level 3 products  
- APIs: `/api/storefront/cards`, `/products`, `/facets`  
- Remove reliance on legacy `/api/lenses/items` for buy once cutover flag on (fallback ok during rollout)

### Product detail → cart (main work)

1. Replace legacy `fetchLensById` / detail **data source** with catalog parent + variants + available powers.  
2. Keep layout/flow of current detail (prescription pickers, qty, add to cart).  
3. Add-to-cart writes **power leaf** (PHASE-B shape).  
4. Availability cues from LIVE available qty.  
5. Web + mobile parity.

### Mobile UI restore (mandatory)

**Candidate redesign commit (verify in `drishx-mobile-app`):** `4095b6320a77c0f28a66731e0fc3bffc1baba46a`

```bash
git show -s --format="%H %s %ci" 4095b6320a77c0f28a66731e0fc3bffc1baba46a
git diff --stat 4095b6320a77c0f28a66731e0fc3bffc1baba46a^..4095b6320a77c0f28a66731e0fc3bffc1baba46a
git log --oneline --all --grep=storefront -i
git log --oneline -- app/(tabs)/shop lib/lenses-api.ts components/storefront-product-card.tsx
```

**Procedure:**

1. Confirm candidate introduced disliked UI.  
2. Baseline = parent of that commit, or last stakeholder-approved “old shop”.  
3. Diff baseline ↔ HEAD on shop **presentation** only.  
4. Re-apply baseline styles/structure; keep storefront fetch from HEAD.  
5. Acceptance: screenshots vs baseline; data from `/api/storefront/*`.

When shipping, record **chosen baseline SHA** at the top of this file.

### Backend APIs (as needed)

- Detail: variants, power options, availability, selling price, attribute labels  
- Expose `lensProductPowerId` for cart; no SKU in customer JSON  

### Sidecar cleanup

- Customer `/shop/catalog` must not offer NON_LIVE (remove or redirect into main shop buy)  
- Do not leave browse-only cards that trap customers on legacy PDP for SV/KT/V2 after C ships  

---

## Out of scope

- Wholesale matrix (PHASE-E)  
- Admin tabs (PHASE-D)  
- RX / colour feature cutover  
- Finance redesign  

---

## Regression

- RX / colour shop paths still work  
- Historical orders unaffected  

---

## Key files

| Repo | Paths |
|------|--------|
| web | `components/shop/lens-product-detail-screen.tsx`, `shop-products-screen.tsx`, `storefront-product-card.tsx`, `lib/lenses-api.ts`, `lib/lens-display.ts` |
| mobile | `app/(tabs)/shop/**`, `components/storefront-product-card.tsx`, `lib/lenses-api.ts`, cart sheets |
| backend | `app/api/storefront/**`, detail under storefront or catalog |

---

## Done when

- [ ] Browse → detail → add power → checkout LIVE without legacy lens tables for SV/KT/V2  
- [ ] Customer payloads have names, not SKUs  
- [ ] Mobile UI matches agreed baseline screenshots; baseline SHA recorded  
- [ ] Legacy buy path unused or flagged off for cutover families  
- [ ] ACCEPTANCE §D checked
