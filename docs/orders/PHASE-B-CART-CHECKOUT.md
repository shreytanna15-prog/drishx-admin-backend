# PHASE-B — Cart + retail checkout cutover

**Status:** Done (code) — `lensId` nullable; LIVE reject unified; staging §B/§C pending Gate 3  
**Depends on:** PHASE-A  
**Repos:** `drishx-admin-backend`, `drishx-web-app`, `drishx-mobile-app`  
**Read:** [00-CONTEXT.md](./00-CONTEXT.md), [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md), [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md)

**Finance:** Keep credit gate + loyalty + invoice create. Do not redesign pair money.

---

## Goal

Retail cart and checkout use **catalog power leaf** as line identity. Same UX (add, qty, checkout batch, delivery, loyalty, credit). **LIVE** for customer self-serve and employee on-behalf; **NON_LIVE only when actor is ADMIN** (UI only on admin — PHASE-D).

---

## In scope

### Backend cart

1. `CartReservation` (or successor):
   - Required `lensProductPowerId` for new retail stockable lines  
   - Stop requiring real legacy `lensId` (drop fake `powerId-as-lensId` bridge in `app/api/cart/route.ts` — today `legacyLensId ?? powerId`)  
   - Keep sph/cyl/axis/add/eye / price snapshot / `cartLineKey` uniqueness  
2. Cart APIs accept/return power id + **display names** (family, powers) — **no SKU** on customer payloads  
3. **`POST /api/cart/bulk`:** today legacy-only — add power lines or refuse cutover families with clear error  
4. Checkout:
   - Line with `lensProductPowerId` → always `placeCatalogOrder`  
   - **Server force LIVE** for CUSTOMER and EMPLOYEE even if client sends NON_LIVE  
   - ADMIN may send NON_LIVE  
5. **Must patch both** `app/api/orders/catalog/route.ts` **and** power branch of `app/api/orders/route.ts` (both allow NON_LIVE today)  
6. Batch: preserve `checkoutBatchId`; one Order ≈ one line  
7. Eligibility unchanged (`customer-order-eligibility.ts`)  
8. Keep `consumeCartReservation` after successful catalog place
### Observed cart batch behaviour (keep)

Web `components/cart/cart-screen.tsx`:

- Places wholesale then retail sequentially  
- Partial success allowed  
- If `successCount > 0` → **clear entire cart** even with some failures  
- Surface combined messages  

Mobile must match. Document if product lead changes this later.

### Web + mobile clients

1. Cart / `orders-api` send `lensProductPowerId`  
2. Until C finishes PDP, catalog sidecar lines must already be power-id based  
3. Hide NON_LIVE from customer + employee UIs (including `/shop/catalog` and on-behalf catalog)  

### On-behalf (must cut over here or with C/D — do not leave legacy-only)

| Surface | Action |
|---------|--------|
| Web `employee-order-on-behalf-screen.tsx` | Catalog LIVE place |
| Web `/employee/orders/on-behalf/catalog` | Remove NON_LIVE |
| Mobile `employee-order-on-behalf.tsx` / on-behalf catalog | Same |
| Walk-in | Path C; LIVE only |

### Inventory

- Place = reserve via catalog stock helpers  
- No cart-level DB stock hold (tab freeze is UI-only in D)  
- Respect `assertCatalogPowersNotFrozen`

---

## Out of scope

- PDP / storefront buy wiring (PHASE-C)  
- Wholesale matrix (PHASE-E)  
- Admin tab chrome (PHASE-D)  
- Finance redesign  

---

## Key files

| Repo | Paths |
|------|--------|
| backend | `app/lib/cart-reservations.ts`, `app/api/cart/**`, `app/api/orders/route.ts`, `app/api/orders/catalog/route.ts`, `place-catalog-order.ts` |
| web | `lib/cart-api.ts`, `contexts/cart-context.tsx`, `lib/orders-api.ts`, `components/cart/cart-screen.tsx`, on-behalf screens |
| mobile | `lib/cart-api.ts`, `lib/cart.tsx`, `lib/orders-api.ts`, on-behalf |

---

## Edge cases (must handle)

- Expired cart lines  
- Price change between add and place (409 + refresh)  
- Credit fail mid-batch → **match today’s cart behaviour** (partial vs abort — observe and keep)  
- Loyalty redeem customer-only  
- Concurrent LIVE place on same power  
- Unsupported family → `FAMILY_UNSUPPORTED`  
- Mixed legacy+catalog batch once cutover flag on: reject or convert all first — pick one, test both paths during rollout  
- Delivery service at place; charge at pack  

---

## Done when

- [ ] New retail cart lines persist `lensProductPowerId` without legacy FK requirement  
- [ ] Customer/employee cannot place NON_LIVE via API (forced/rejected)  
- [ ] Customer/employee UIs have no NON_LIVE control  
- [ ] Checkout creates catalog orders with reserve movements  
- [ ] Partial batch + cart clear behaviour preserved  
- [ ] Web + mobile + on-behalf green  
- [ ] ACCEPTANCE §B + §C checked
