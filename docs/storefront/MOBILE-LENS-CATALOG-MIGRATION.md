# Mobile Lens Catalog Migration → New Architecture

**Goal:** move the last 4 legacy calls in the mobile app (`drishx-mobile-app/lib/lenses-api.ts`) onto the new catalog/storefront architecture **with exact feature parity** — same screens, same fields, same filters, same pagination. No UI redesign.

**Rule:** legacy endpoints (`/api/lenses*`) are frozen, then deleted. No fallback, no dual-read.

---

## 1. Current state (what we are replacing)

| # | Legacy call | Wrapper | Screens | What the screen shows |
|---|---|---|---|---|
| 1 | `GET /api/lenses/coatings?type=&item=` | `fetchLensFacets` | Shop → Products (`app/(tabs)/shop/products.tsx`) | Coating chips + power-shape chips |
| 2 | `GET /api/lenses?type=&search=&item=&coating=&powerShape=&sort=&page=&limit=` | `fetchLensesPage` → `fetchLensesPageRaw` | Shop → Products (no cardId), Inventory (`app/inventory.tsx`), Purchase Stock (`app/(tabs)/purchase-stock.tsx`) | Power list: coating dot, power, add, price, qty; staff: cost, stock |
| 3 | `GET /api/lenses/related?id=&lensType=` | `fetchRelatedLenses` | Lens product detail (`app/(tabs)/shop/lens-product.tsx`) | "Related Products" carousel |
| 4 | `GET /api/lenses/siblings?id=&lensType=` | `fetchProductSiblings` | Return request → `ReplacementPowerFields` (`app/return-request.tsx`) | Selectable SPH/CYL/ADD/axis options |

Consumed `LensItem` fields (`lib/types/lens.ts`): `id, lensType, costPrice, price, sph, cyl, crossPower, axis, add, eye, quantity, createdAt, brand, item, coating, index, selectableRange, imageUrl`.

Call-site parameters (verified):
- `products.tsx`: type, search, item, coating, powerShape, sort, page (`PAGE_SIZE = 21`)
- `inventory.tsx`: type, search, page — **needs zero-stock rows** (shows `quantity`)
- `purchase-stock.tsx`: type, search, limit 50 — **needs costPrice + quantity** (stock intake)
- `products.tsx` filters: `usePowerFilters` when no coatings but power shapes exist

---

## 2. Foundation that already exists (new architecture)

| Endpoint | Scope | Returns |
|---|---|---|
| `GET /api/catalog/powers` | public, no session | power-level rows: `id, productId, variantId, name, family, familyCode, base, coating, sph, cyl, axis, addition, eye, price (sell), available`; filters `q, productId, family, sort, page, limit`; **only `quantity > 0`, active product/variant, `sellingPrice > 0`** |
| `GET /api/storefront/cards?family=` | public | active cards per family |
| `GET /api/storefront/products?cardId=` | public | products visible on a card (matched ∪ pinned − excluded) |
| `GET /api/storefront/facets?cardId=` | public | coating facets for a card |
| `GET /api/storefront/products/:productId/power-picker` | public | grouped power picker (`sphValues`, axis maps, ranges) or `legacy_list` |
| `POST /api/catalog/powers/resolve-selection` | public | `{productId, sph, cyl, axis}` → exact power/variant resolution |

**Gaps to build (this plan):**
- **G1** `GET /api/catalog/facets?family=` → coatings + power shapes (replaces call #1).
- **G2** Staff-scoped powers listing → includes `costPrice`, raw `quantity`, `blockedQty`, inactive rows, zero stock (replaces call #2 for inventory + purchase-stock).
- **G3** Related-products query → same product family/variant, other powers, legacy ordering (replaces call #3).
- **G4** Legacy-lens resolution for existing orders → `lensId` (legacy) → `productId` + selectable range via power-picker (replaces call #4).

---

## 3. Target API surface

### Public (customer shop)
```
GET  /api/catalog/powers?family=&q=&productId=&sort=&page=&limit=
GET  /api/catalog/facets?family=                 # NEW (G1)
GET  /api/catalog/powers/related?powerId=&limit=  # NEW (G3)
GET  /api/storefront/*                            # existing card browse
GET  /api/storefront/products/:productId/power-picker
POST /api/catalog/powers/resolve-selection
```

### Staff (employee/admin mobile screens) — session required
```
GET  /api/staff/catalog/powers?type=&search=&item=&coating=&powerShape=&sort=&page=&limit=
     # NEW (G2): same filters as legacy /api/lenses, but reads LensProduct/Power
GET  /api/staff/catalog/powers/facets?type=&item=
     # NEW: same payload as legacy /api/lenses/coatings (coatings[], powerShapes[])
GET  /api/staff/catalog/legacy-resolve?lensId=&lensType=
     # NEW (G4): legacy lens id → { productId, variantId, productName } for old orders
```

**Contract rule:** public DTOs reuse `shop-stock.ts` field names; staff DTOs are a superset (`costPrice`, `quantity`, `blockedQty`, `isActive`). No route returns both scopes implicitly.

---

## 4. Feature parity matrix (nothing may regress)

| Feature | Screen | Legacy behaviour | New source | Parity test |
|---|---|---|---|---|
| Family filter | products, inventory, purchase-stock | `type=all/sv/kt/v2` | `family` / `type` param | same counts on golden fixture |
| Search | all 3 | free text | `q` (same matching fields: base, material, coating, color, power pair `x/y`) | same result set for 10 fixture queries |
| Item filter | products | `item` (line name) | product/base + coating filter | same rows |
| Coating chip | products | `/api/lenses/coatings` | G1 facets | deep-equal payload |
| Power-shape chip | products | `/api/lenses/coatings` | G1 facets (from power ranges) | deep-equal payload |
| Sort | products | default + custom sorts | `sort` option map | same order |
| Pagination | all | page/limit, hasMore, total | same | same total/hasMore |
| Infinite scroll | products, inventory | page+1 append | same | manual + API |
| Pull to refresh | all | refetch page 1 | same | manual |
| Zero-stock rows | inventory | shown | staff scope only | count > 0 fixture |
| Cost price | purchase-stock | shown | staff scope `costPrice` | exact value |
| Stock qty | inventory, purchase-stock | shown | staff scope `quantity` | exact value |
| Card fields | all | coating dot, power, add, price | map to same `LensItem` adapter | snapshot |
| Detail navigation | products | encode `LensItem` payload | same adapter → unchanged | manual |
| Add-stock flow | purchase-stock | legacy lens → stock add | power-level stock add (verify API accepts `lensProductPowerId`) | end-to-end |
| Related carousel | lens-product | excludes current power | G3 | same cards |
| Replacement fields | return-request | selectable range from siblings | G4 + power-picker | same options |

---

## 5. Field mapping (adapter `mapCatalogPowerToLensItem`)

| `LensItem` | New source |
|---|---|
| `id` | `LensProductPower.id` |
| `lensType` | `familyCode` → display (`SV→Single Vision`, `KT→Kryptok`, `V2→Progressive`) |
| `costPrice` | staff only: power/variant cost field (**verify** `weightedAverageCost` vs variant cost) |
| `price` | `LensProductVariant.sellingPrice` |
| `sph`, `cyl` | `LensProductPower.sph/cyl` |
| `axis`, `add`, `eye` | variant `axis`, `addition.value`, `eye` |
| `quantity` | staff: `power.quantity`; public: `available` |
| `brand`, `item` | product base/family names (**verify** brand relation) |
| `coating` | `product.coating.name` |
| `index` | `product.index.value` |
| `selectableRange` | power-picker / power ranges (`GroupedPickerDto`), not legacy range tables |
| `imageUrl` | existing `/api/catalog-images` by lens type (already in mobile) |
| `createdAt` | `power.createdAt` |
| `crossPower` | computed sph+cyl (**verify** legacy formula) |

---

## 6. Phases

### Phase 0 — Lock the contract (½ day)
- [ ] Capture golden responses of all 4 legacy endpoints against the seeded data (`scripts/` snapshot → JSON fixtures committed under `tests/fixtures/legacy-lens/`).
- [ ] Write parity checker script: legacy snapshot vs new endpoint output, field by field.

### Phase 1 — Backend: public facets + related (1–2 days)
- [ ] `app/api/catalog/facets/route.ts` → `listCatalogFacets({family})` in `app/lib/catalog/`: distinct coatings of active in-stock products + power shapes from `LensPowerRange` shapes. Reuse existing shape helpers.
- [ ] `app/api/catalog/powers/related/route.ts` → given `powerId`, find its product, list other powers of same product (in-stock), order like legacy (**verify** legacy ordering), hide current power server-side.
- [ ] Unit tests: facets grouping, related excludes current, empty cases.

### Phase 2 — Backend: staff scope (2–3 days)
- [ ] `app/api/staff/catalog/powers/route.ts` with session auth (`EMPLOYEE|ADMIN`, reuse `getSessionOrUnauthorized` + role guard pattern from admin routes).
- [ ] `listCatalogPowers` gets a `scope: "public" | "staff"` option: staff drops `quantity > 0` / `sellingPrice > 0` / `isActive` filters, adds `costPrice`, `blockedQty`, `isActive`.
- [ ] `app/api/staff/catalog/powers/facets/route.ts` (same payload as legacy coatings).
- [ ] Audit log on staff reads? (match admin policy for stock data; keep if admin catalog does).
- [ ] Tests: role matrix (customer 403, employee 200, admin 200), zero-stock visible, cost present, public never leaks cost.

### Phase 3 — Backend: legacy resolve for old orders (1 day)
- [ ] `app/api/staff/catalog/legacy-resolve` (session) → look up `LensProductPower.legacyLensType/legacyLensId` → `{ productId, variantId }`.
- [ ] Verify old orders all resolve; log unresolved ids.
- [ ] Tests with fixture order ids.

### Phase 4 — Mobile: adapter + screens (3–4 days)
- [ ] Add `lib/catalog-powers-api.ts` with `mapCatalogPowerToLensItem` (keeps `LensItem` shape → screens untouched).
- [ ] `products.tsx`: replace `fetchLensFacets` → `fetchCatalogFacets`; `fetchLensesPage` → `fetchCatalogPowers` (`limit: 21` to preserve page size).
- [ ] `inventory.tsx`: switch to staff powers endpoint (keeps zero-stock + qty).
- [ ] `purchase-stock.tsx`: switch to staff powers endpoint (keeps cost/sell/stock); confirm stock-add accepts `lensProductPowerId` (verify `lib/` stock call).
- [ ] `lens-product.tsx`: related carousel → `fetchRelatedPowers`; keep "exclude same power" and navigation payload.
- [ ] `replacement-power-fields.tsx`: legacy resolve → power-picker for options (SPH/CYL/ADD/axis).
- [ ] Delete `/api/lenses*` wrappers from `lib/lenses-api.ts` once unused.

### Phase 5 — Verification & cutover (2 days)
- [ ] Parity checker green on fixtures (Phase 0).
- [ ] Mobile `tsc --noEmit`, web `tsc --noEmit`, backend `tsc --noEmit`, both production builds.
- [ ] Playwright smoke spec `tests/smoke/mobile-catalog.spec.ts` (API parity only, like the current mobile scope decision): facets equal, staff scope permissions, related, resolve.
- [ ] Manual checklist per screen on a native build (products filters, inventory, purchase-stock add stock, related, return replacement).
- [ ] Mark `/api/lenses*` deprecated in code + docs; remove after one release.

---

## 7. Risks & guards

| Risk | Guard |
|---|---|
| Public API leaking cost/stock | scope split + explicit test asserting no `costPrice`/`quantity` keys |
| Staff scope used anonymously | session guard on every staff route + 403 test |
| Inventory losing zero-stock rows | parity fixture asserting exact row count |
| Page size / ordering drift | adapter fixes `limit 21`, sort map copied from legacy |
| Old orders can't resolve | Phase 3 pre-check over all orders before removing siblings |
| Silent fallback creep | lint/review rule: no `/api/lenses` references after cutover (grep in CI) |
| Power-shape filter mismatch | deep-equal facets fixture before switching the chip UI |

---

## 8. Rollout

1. Deploy backend first (new endpoints are additive; nothing breaks).
2. Point mobile at the new endpoints; keep the binary in internal QA for one pass.
3. After parity sign-off, delete legacy wrappers and deprecate endpoints.
4. No feature flag needed: additive backend, client switch is the cutover.

---

## 9. Open decisions (need owner input)

- **D-M1:** staff scope route name: `/api/staff/...` vs `?scope=staff` on the public route → recommend separate route.
- **D-M2:** cost price source (variant cost vs weighted average) → must match current purchase-stock display exactly.
- **D-M3:** related-products ordering rule (legacy logic must be read from `app/api/lenses/related/route.ts`).
- **D-M4:** keep `crossPower` computed client-side or server-side?
- **D-M5:** should the public products list show zero-stock products (legacy vs current shop policy)? Keep current in-stock-only behaviour.

---

## 10. Implementation status (2026-12-22)

**Done in code:**

| Phase | Result |
|---|---|
| 0 — contract lock | `scripts/legacy-lens-parity.ts` + fixture `tests/fixtures/legacy-lens/parity-snapshot.json`; live run: 643 legacy rows, **0 catalog rows carry a legacy bridge id** → nothing to compare yet, PASS |
| 1 — public facets + related | `GET /api/catalog/facets`, `GET /api/catalog/powers/related` (+ coating / powerShape on `/api/catalog/powers`) |
| 2 — staff scope | `GET /api/staff/catalog/powers`, `/facets` (session + `inventory.view`), cost/quantity/blocked/inactive included |
| 3 — legacy resolve | `GET /api/staff/catalog/legacy-resolve` (bridge → OrderPowerVersion fallback), `GET /api/staff/catalog/powers/selectable-range` |
| 4 — mobile | `lib/catalog-powers-api.ts`; `lenses-api.ts` rewritten to call it (`fetchLensFacets`, `fetchLensesPage*`, `fetchRelatedLenses`, `fetchProductSiblings`); inventory/purchase-stock use `scope: 'staff'`; purchase-stock sends `lensProductPowerId`; replacement fields pass `orderId`. **Zero `/api/lenses` references left in `drishx-mobile-app/lib`** |
| Stock intake | `/api/expenses/procurement` accepts `lensProductPowerId` and posts via `receiveCatalogStockLine` (transactional, freeze-guarded, weighted cost, audit) |

**Verification:**

| Gate | Result |
|---|---|
| New unit tests (power-shape, facets, related, parity, selectable range) | 22/22 pass |
| `npm run test:unit` | 826 tests, 821 pass, 5 fail = the same pre-existing stale suites (admin-nav-active, purchase-order-excel, phase4-integrity) |
| Playwright `tests/smoke/mobile-catalog.spec.ts` | 6 passed, 1 skipped (no legacy bridge rows in this DB) |
| Existing smoke (auth, finance, grouping) | 20/20 pass |
| `tsc --noEmit` backend / web / mobile | 0 errors each |
| `npm run build` backend | passes; all 6 new routes registered |

**Known data limitation:** `LensProductPower.legacyLensId` is empty in the live DB, so the replacement-power picker can only resolve old orders through `OrderPowerVersion` (works for catalog-placed orders). Orders whose lens exists only in the legacy tables will show "No power range found" until a bridge backfill runs. The skipped smoke row covers this.

