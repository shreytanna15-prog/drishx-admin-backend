# Product SKU grouping — developer plan

**Read first:** [context.md](./context.md) (locked SoT, non-goals, glossary)  
**Status:** Planned  
**Repos:** `drishx-admin-backend`, `drishx-web-app`, `drishx-mobile-app`

---

## 0. Outcome

Ship **manual `ProductSkuGroup`** so SV (and optional KT) multi-SKU same-price products sell through **one grouped power picker** on:

- Web customer PDP  
- Mobile customer PDP  
- Admin create-order shop flow  

…while **storefront browse**, **wholesale**, and **stock ops** stay ungrouped and visually unchanged.

Cart/place remain catalog-native: **`lensProductPowerId`**.

---

## 1. Sequencing

```text
P0  Schema + admin CRUD + activate validation + matrix preview API
P1  Resolve API (cell → leaf) + feature flag
P2  Web PDP grouped picker
P3  Mobile PDP grouped picker (same contract; keep restored chrome)
P4  Admin create-order shop path uses same picker
P5  Order/invoice display: optional group label
P6  Acceptance on staging (SV sample + optional KT) + flag runbook
```

Do not ship shop picker without activate overlap checks.  
Do not change Level 1–3 storefront UI in P2–P3.

---

## 2. Data model (proposed)

### 2.1 Tables

**`ProductSkuGroup`**

| Field | Notes |
|-------|--------|
| `id` | cuid |
| `productId` | FK → `LensProduct`, required |
| `name` | Optional admin label (defaults to product display name) |
| `isActive` | Shop uses group only when true **and** flag on |
| `primaryVariantId` | FK → member variant; used for default price/label hints |
| `createdAt` / `updatedAt` | |

Constraints:

- At most **one** group row per `productId` in V1 (simplifies PDP: product either has a group or not).  
  - If product lead later wants multiple groups per product, revisit; V1 locked to one.  
- `primaryVariantId` must be a member.

**`ProductSkuGroupMember`**

| Field | Notes |
|-------|--------|
| `id` | cuid |
| `groupId` | FK → `ProductSkuGroup` ON DELETE CASCADE |
| `variantId` | FK → `LensProductVariant` ON DELETE RESTRICT |
| `sortOrder` | Ascending; authorship / tie-break display only (not overlap resolution — overlaps block activate) |

Constraints:

- `variantId` **unique** globally (SKU in at most one group).  
- Variant’s `productId` must equal group’s `productId` (enforce in API).  
- Prefer unique `(groupId, sortOrder)` or compact on reorder.

### 2.2 Optional denormalized display on order (P5)

- `Order.productSkuGroupId` nullable FK — set when place resolved via active group.  
- Do **not** use for stock. Safe to null on historical rows.

Alternatively resolve label at read time from power → variant → group membership; FK is nicer for stable bills if membership later changes. **Prefer storing group id + snapshot label at place** if bills must not drift when ops edits groups later.

**Recommendation:** on place, snapshot:

- `productSkuGroupId` (nullable)  
- `productSkuGroupLabel` (string, optional) — human name at place time  

### 2.3 What we do not add

- No group-level stock qty  
- No group-level sellingPrice master (prices stay on variants; activate requires equality)  
- No changes to `StorefrontCard` schema for grouping  

---

## 3. Feature flag

Env (and/or `AppSetting`):

- `PRODUCT_SKU_GROUPING=1` (default off until staging green)  

Behavior:

| Flag | Group row | Shop / admin create picker |
|------|-----------|------------------------------|
| 0 | Ignored | Legacy per-variant UI |
| 1 | inactive / missing | Legacy per-variant UI |
| 1 | active + valid | Grouped picker |

Admin **CRUD** can work with flag off (ops prepares groups); sell path respects flag.

---

## 4. Domain services (pure + DB)

### 4.1 Cell index

Build from members:

```text
key = `${axis ?? "NA"}|${sph}|${cyl}`  // and ADD/eye if ever needed
value = { variantId, lensProductPowerId? }
```

Use existing catalog grid step (0.25) consistent with `LensProductPower` / range masters.

If leaves are lazy-created elsewhere, resolve path may:

1. Prefer existing `LensProductPower` row  
2. Or call existing ensure/upsert leaf helpers used by stock (same as order place expectations)

**Do not invent a second leaf identity.**

### 4.2 Activate validation (`assertGroupActivatable`)

Fail activate when:

1. Fewer than 2 members (group of 1 is pointless — optional warn; product lead: **require ≥ 2**).  
2. Any member `productId` mismatch.  
3. Any member inactive while group active (either exclude or block — **block**).  
4. **Selling prices differ** among members (Decimal compare).  
5. **Cell collision:** two members claim same axis/SPH/CYL.  
6. **Coverage rule (V1):** every `isActive` variant on the product that is shop-sellable is a member, **or** each non-member is marked not-for-sale via existing `isActive=false` (document in admin UI). Half-grouped active products → **block**.  
7. Primary not in members.

Return structured errors for admin UI (list colliding keys + variant skuCodes).

### 4.3 Picker model API

`GET` (auth as needed) e.g. `/api/.../products/:productId/sku-group/picker`

Response sketch:

```json
{
  "groupingEnabled": true,
  "group": {
    "id": "...",
    "productId": "...",
    "label": "...",
    "primaryVariantId": "...",
    "sellingPrice": 170.0,
    "axes": [90, 180],
    "sphMin": 0,
    "sphMax": 4,
    "cylMin": 0,
    "cylMax": 2,
    "members": [
      { "variantId": "...", "skuCode": "...", "name": "...", "axis": null, "sphMin": 0, "sphMax": 3, "cylMin": 0, "cylMax": 1 }
    ]
  },
  "legalCells": [
    { "axis": null, "sph": 2.25, "cyl": 1.25, "variantId": "...", "lensProductPowerId": "..." }
  ]
}
```

Clients may also receive a compact structure:

- `allowedCylBySph` / `allowedSphByCyl` maps for disable logic without shipping millions of cells when denser — **prefer generating maps server-side from the same cell index**.

### 4.4 Resolve selection

`POST .../resolve` or client uses `legalCells` only:

Input: `{ productId, axis?, sph, cyl }`  
Output: `{ lensProductPowerId, variantId, groupId }` or 409 if illegal.

Shop must not trust client-supplied variant id without re-check against index.

### 4.5 CYL snap helper (shared TS)

Pure function used by web/mobile/admin:

```text
onSphChange(sph, currentCyl, legalSet) -> nextCyl
  if (sph, currentCyl) legal -> currentCyl
  else if any cyl legal for sph -> max |cyl| among legal (sign convention per catalog: usually negative or absolute — match existing shop picker)
  else -> 0
```

Keep sign/step consistent with current storefront PDP (do not invent a new power UX language).

---

## 5. Admin UI (Products & catalog)

Location: **product detail** (same place ranges/SKUs are managed) — not Storefront Catalog.

### Capabilities

1. Create group (if none) for this product.  
2. Add/remove members from this product’s variants.  
3. Drag/reorder `sortOrder`; set primary.  
4. **Preview matrix** — colored legal cells; red highlight on collisions.  
5. Activate / deactivate (activate runs validation).  
6. Delete group → members become normal SKUs again; **no** cascade delete of variants.  
7. Copy-friendly error text for Naman (skuCodes + colliding SPH/CYL).

### Out of admin V1

- Bulk CSV group import (nice-to-have later)  
- Editing range bounds inside the group UI (still edit variant/range on existing product flows)  

Related meeting item **delete power range** stays a **product/range** feature (separate ticket); deleting a range that is a group member should either RESTRICT or auto-remove member + force group inactive — **prefer: block range delete while member of an active group**, with clear message.

---

## 6. Client UX (web + mobile + admin create)

### 6.1 Unchanged

- Storefront Levels 1–3 layout/chrome  
- Mobile restored shop presentation  
- Cart chrome, checkout, LIVE rules from orders cutover  

### 6.2 PDP when grouping active

1. Load product + picker payload.  
2. If `groupingEnabled` → render **one** power picker driven by legal set.  
3. Axis chips/select if `axes.length > 1`.  
4. SPH control → updates allowed CYL; apply snap helper.  
5. Add to cart with resolved `lensProductPowerId` (+ qty, eye/ADD if applicable).  
6. Show single selling price from group (members equal).  

### 6.3 Admin create order

Reuse the **same** picker component pattern (or shared package API types) inside the admin shop-browse detail step already used for catalog create. Tabs / freeze bubble unchanged.

### 6.4 Wholesale

No grouped picker. Existing per-SKU matrix.

---

## 7. API surface (sketch)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/admin/catalog/products/:id/sku-group` | Get group + members |
| PUT | `/api/admin/catalog/products/:id/sku-group` | Upsert members/order/primary/name |
| POST | `/api/admin/catalog/products/:id/sku-group/activate` | Validate + `isActive=true` |
| POST | `/api/admin/catalog/products/:id/sku-group/deactivate` | `isActive=false` |
| DELETE | `/api/admin/catalog/products/:id/sku-group` | Delete group row only |
| GET | `/api/admin/catalog/products/:id/sku-group/preview` | Matrix + collisions |
| GET | `/api/storefront/products/:id/power-picker` or catalog equivalent | Flag-aware picker DTO for web/mobile |
| POST | `/api/catalog/powers/resolve-selection` | Optional server resolve |

Exact path prefixes should match existing admin/catalog/storefront conventions in-repo (follow neighboring routes; do not invent a fourth auth style).

---

## 8. Place / cart integration

1. Client already sends `lensProductPowerId` after resolve.  
2. Server place path **unchanged** for stock math.  
3. Optionally accept `productSkuGroupId` and verify it matches the power’s variant membership; snapshot label.  
4. Reject if client sends a power whose variant is in an **active** group but selection was somehow outside legal set (defense in depth) — only if cheap to check.

---

## 9. Testing

### Unit

- Cell index builder  
- Collision detection  
- Price equality check  
- CYL snap helper  
- Activate assert (happy + each failure mode)  

### Integration / staging

- SV product with three members: scroll bands match Naman Excel mental model  
- Activate blocked on overlap and on unequal price  
- Delete group restores per-variant UI; stock qty untouched  
- Web + mobile + admin create add-to-cart → correct leaf reserved  
- Flag off → legacy picker even if group active  

---

## 10. Acceptance checklist (staging)

- [ ] Admin creates group of ≥2 SKUs on one SV product; preview colors look right  
- [ ] Activate fails on collision / unequal price / half-grouped product  
- [ ] Flag on: web PDP grouped picker; illegal CYL disabled; snap works  
- [ ] Flag on: mobile same behavior; browse chrome unchanged  
- [ ] Admin create order: same picker; place LIVE catalog order  
- [ ] Cart/order line stock leaf matches selected SPH/CYL  
- [ ] Bill/order display shows group-aware label when snapshotted  
- [ ] Wholesale path still ungrouped  
- [ ] Stock matrix / power-wise still show raw SKUs  
- [ ] Delete group: no variant/leaf deletion; picker falls back  
- [ ] Flag off: legacy picker  
- [ ] Spot-check **§15** golden edges: `+3×1` / `+2×2` / `+4` band shrink; no silent remap; leaf shortage; group delete with open cart; price change forces deactivate  

---

## 11. Rollout

1. Migrate schema; deploy admin CRUD (flag off).  
2. Naman builds 1–2 SV golden groups (+ optional hardcode KT).  
3. Enable flag on staging; run §10.  
4. Enable production flag after sign-off.  
5. Expand groups gradually; no big-bang auto-group.

---

## 12. File / ownership map (expected)

| Area | Likely home |
|------|-------------|
| Prisma models | `prisma/schema.prisma` + migration |
| Activate / cell index | `app/lib/catalog/product-sku-group-*.ts` |
| Admin APIs | `app/api/admin/catalog/...` |
| Shop picker API | existing storefront/catalog product detail routes |
| Admin product UI | products detail under Inventory |
| Web PDP | `drishx-web-app` storefront/product buy screen |
| Mobile PDP | `drishx-mobile-app` `storefront-product` (keep chrome) |
| Admin create | `admin-create-order-shop-browse` detail step |

Adjust to real paths during implementation; update this section if they differ.

---

## 13. Open points (resolved for V1 — do not bikeshed)

| Topic | V1 call |
|-------|---------|
| Multiple groups per product | **No** — one group max |
| Overlap at runtime | **Impossible if active** — blocked at activate |
| Cross-product group | **No** |
| Storefront card = group | **No** |
| Member grain | **`LensProductVariant`** |

Anything else → amend [context.md](./context.md) §3 in the same PR as the code change (same feedback discipline as orders docs).

---

## 14. Definition of done

- [context.md](./context.md) decisions implemented  
- P0–P5 landed behind flag  
- §10 staging checklist green for at least one SV golden product on web + mobile + admin create  
- §15 edge cases covered by tests and/or staging spot-checks (at least authoring collisions, band snap, shortage, lifecycle)  
- No storefront browse regression  
- Finance / supplier auto-map / WhatsApp **not** sneak into this PR series  

---

## 15. Edge cases (must handle)

Earlier sections implied some of these; this list is the **closed set** for V1. New edges found in code → add a row here in the same PR.

### A. Authoring / activate (ops + admin)

| ID | Edge | Expected behavior |
|----|------|-------------------|
| A1 | Two members both cover same SPH/CYL(/axis) cell | **Block activate**; preview paints collision; list both `skuCode`s |
| A2 | Adjacent ranges meet on a shared boundary (e.g. both include `2.00`) | Treat as collision unless one bound is exclusive by catalog convention — **document grid inclusivity** and fail activate if both emit the same 0.25 cell |
| A3 | Ops authors full overlapping rectangles instead of “smallest + deltas” | Activate fails on A1; do **not** auto-trim at runtime |
| A4 | Selling prices differ across members | **Block activate** |
| A5 | Purchase prices differ, selling equal | **Allowed** in V1 (stock/finance cost stays per variant) |
| A6 | Only one member | **Block activate** (require ≥ 2) |
| A7 | Half-grouped product (active variants left outside group) | **Block activate** unless outsiders `isActive=false` |
| A8 | Primary not in members / primary cleared | **Block activate** / reject save |
| A9 | Inactive variant still listed as member | **Block activate** |
| A10 | Member variant belongs to another product | Reject on save |
| A11 | Same variant added twice | Unique constraint / reject |
| A12 | Variant already in another product’s group | Reject (global unique member) |
| A13 | Empty group / all members removed while `isActive` | Force **deactivate** or reject remove that would empty an active group |
| A14 | Edit range bounds / axis after group active → new overlap or hole | On next save of variant **or** periodic check: if active group becomes invalid → **auto-deactivate** + admin banner (min: block variant save that breaks active group) |
| A15 | Change selling price on one member while group active | **Block price save** or auto-deactivate group — prefer **block** with message “deactivate group first” |
| A16 | Delete power range / variant that is a member of **active** group | **Block** delete; message to deactivate/remove member first |
| A17 | Delete group | Members remain; leaves/qty untouched; open PDPs fall back on next fetch |
| A18 | Plus-power tiling (`+3×1`, `+2×2`, `+4`) and minus-power tiling (`−6×2` plus rare extra SPH tail) | Same engine; golden fixtures for **both** signs in unit tests |
| A19 | Spherical-only tail (no CYL / CYL forced 0) | Cells only at cyl=0 (or catalog plano convention); picker locks CYL to 0 in that SPH band |
| A20 | KT axis cards grouped by mistake when they should stay separate | Allowed only if activate validation passes; **no** special auto-merge of 90/180/45/135 |

### B. Picker UX (web / mobile / admin create)

| ID | Edge | Expected behavior |
|----|------|-------------------|
| B1 | User raises SPH so current CYL becomes illegal | Snap per context §3.21 — **never** jump SKU/product |
| B2 | User is in spherical-only band | CYL control disabled / fixed at 0; cannot add non-zero CYL |
| B3 | User changes CYL first, then SPH (or vice versa) | **Bidirectional** legality: both dimensions constrained by legal set |
| B4 | Client asked “remap uncolored cell to previous SKU” | **Forbidden** — disable / cannot proceed only |
| B5 | Axis required but not selected | Cannot resolve / add to cart |
| B6 | Axis selected with zero legal cells (misconfigured) | Show empty state; cannot add; admin should have failed activate — treat as 409/soft error |
| B7 | Rapid scroll / debounce | Final SPH/CYL pair must still be in legal set before add |
| B8 | Decimal / 0.25 grid (2.249999) | Normalize to catalog step before lookup |
| B9 | Plano `0.00` SPH/CYL vs null | Follow existing catalog picker conventions; one canonical zero |
| B10 | ADD / eye on progressive members | V1 not focus; if present, include in cell key or **exclude** such variants from V1 groups (prefer exclude / block activate if ADD/eye differs across members) |
| B11 | Feature flag flips while PDP open | Next fetch/add re-evaluates; stale client must re-resolve on add (server validates) |
| B12 | Group deactivated while PDP open | Add fails with clear “refresh”; UI refetch falls back to per-variant |
| B13 | Display of member SKU codes on customer PDP | **Do not** primary-SKU the customer UI; names + powers only (staff may see sku in admin) |

### C. Resolve / cart / stock / orders

| ID | Edge | Expected behavior |
|----|------|-------------------|
| C1 | Client tampers `variantId` / power id | Server resolve or place checks power ∈ legal index for active group |
| C2 | Legal cell but leaf row missing | Use existing ensure/upsert leaf path; then reserve — same as catalog place |
| C3 | LIVE shortage on **resolved** leaf only | Normal `INSUFFICIENT_CATALOG_STOCK`; do not auto-pick another member’s leaf |
| C4 | Other members have stock; chosen leaf empty | Still fail for that selection — availability is per leaf |
| C5 | Stock-check freeze / blocked qty on leaf | Existing catalog place gates apply unchanged |
| C6 | NON_LIVE admin place via grouped picker | Same LIVE policy as orders cutover (admin may NON_LIVE) |
| C7 | Item in cart; ops deletes/deactivates group | Cart line remains valid if `lensProductPowerId` still exists; checkout does not require group active |
| C8 | Item in cart; ops deletes variant/leaf | Existing cart invalidation / place errors |
| C9 | Alternate-power NA on order placed via group | Catalog alternate path uses `lensProductPowerId`; group label snapshot may stay on order |
| C10 | Change-order / power modify | Must re-run resolve rules if grouping still active; no legacy lens remap |
| C11 | Order bill after group renamed/deleted | Use **place-time snapshot** label; do not blank historical invoices |
| C12 | Wholesale checkout of same catalog product | Ungrouped path; ignore group |
| C13 | Employee on-behalf catalog | If it uses product PDP picker, same grouped behavior when flag on; if power-search only, out of V1 unless wired to same API |
| C14 | Multi-line cart: two lines different leaves under same group | Allowed; two reservations |
| C15 | Qty > 1 on one leaf | Normal reservation math on that leaf only |

### D. Listing / search / storefront (must not break)

| ID | Edge | Expected behavior |
|----|------|-------------------|
| D1 | Product appears under multiple storefront cards | Unchanged; PDP still one grouped picker |
| D2 | Search matches member `skuCode` | Land on **product** PDP (grouped if active) — no new group card |
| D3 | Storefront Level 2/3 chrome | Unchanged by this program |
| D4 | Product with inactive group | Per-variant UI as today |

### E. Concurrency / lifecycle

| ID | Edge | Expected behavior |
|----|------|-------------------|
| E1 | Two admins edit members simultaneously | Last write wins or version check; activate always re-validates full index |
| E2 | Activate while preview showed old members | Activate loads fresh members from DB |
| E3 | Admin create: two tabs, same product | Each tab independent selection; same picker API |
| E4 | `PRODUCT_SKU_GROUPING=0` with active rows in DB | Sell path ignores groups; admin CRUD still available |

### F. Explicit non-edges (out of V1 — do not “fix invent”)

- Auto-tiling / auto-subtract ranges from supplier Excel  
- Merging stock qty across members  
- Customer price history / discount memory  
- Supplier bill line collapsing (alias/finance)  
- WhatsApp natural-language power parse  

---

### Golden fixtures (minimum unit tests)

1. **SV+:** members approximating `+2×2`, `+3×1`, `+4` spherical-only — assert CYL max by SPH band and unique cell→variant map.  
2. **Collision:** two full rectangles overlapping → activate error lists keys.  
3. **Snap:** SPH move from 1.75@1.25 → 2.25 → CYL becomes 1.00 (or max legal), not SKU switch.  
4. **Shortage:** resolve leaf with qty 0 LIVE → place error; sibling leaf with qty ignored.  
5. **Lifecycle:** active group → detach member → cannot stay active / deactivate path.  
