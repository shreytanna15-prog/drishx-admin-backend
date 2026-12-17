# Product SKU grouping — developer plan (full build guide)

**Read first:** [context.md](./context.md) (locked SoT, non-goals, glossary)  
**Status:** Planned — implement against this doc  
**Repos:** `drishx-admin-backend`, `drishx-web-app`, `drishx-mobile-app`  
**Finance:** [../finance/](../finance/) **after** this program’s staging acceptance  

This file is the **implementation SoT**: schema, APIs, business logic, UI wireframes (markdown), codebase DNA, tests, acceptance. If code disagrees with [context.md](./context.md) §3, **amend context in the same PR**.

---

## 0. Outcome (one sentence)

Ship **manual `ProductSkuGroup`** so a product like **Dreamz 1.60 BR** with ranges **`+4`, `+3/+1`, `+2/+2`** sells as **one product card** with **one SPH/CYL picker** (union of ranges), while stock/orders stay on **`lensProductPowerId`**, and storefront browse / wholesale / stock ops stay ungrouped.

```text
ONE PRODUCT CARD — select multiple ranges
Dreamz 1.60 BR +4, +3/+1, +2/+2
  members: +4  |  +3/+1  |  +2/+2
  → one ProductSkuGroup, one sellingPrice, one PDP picker
```

---

## 1. Codebase DNA (must match — do not invent a new design system)

### 1.1 Admin (`drishx-admin-backend`)

| Rule | Do |
|------|-----|
| Chrome | `AdminPage` from `components/admin-shell.tsx`; route under `app/(admin)/` |
| Loading | `DetailSkeleton` / `TableSkeleton` — no bare `"Loading…"` for page body |
| Fetch | `adminFetch` + `app/lib/admin-*.ts` (or extend `admin-lens-catalog.ts`) |
| Tokens | `text-(--brand-text)`, `border-(--brand-card-border)`, `bg-(--brand-card)`, `bg-(--brand-primary)`, `rounded-xl` / `rounded-2xl` |
| Inputs | `Input` + `h-10 rounded-xl border-(--brand-input-border)` pattern from product detail |
| Errors | Red banner: `rounded-md border border-red-300 bg-red-50 …` (same as products-catalog detail) |
| Icons | `lucide-react` only |
| Tables | `AdminTable` / shadcn `Table` already used on product detail |
| Matrix DNA | Reuse concepts from `components/catalog/catalog-matrix-panel.tsx` + `app/lib/catalog/catalog-matrix.ts` for preview grid (SPH×CYL cells, stub columns) — **read-only colored coverage** for groups, not stock edit |

**Home for group UI:**  
`app/(admin)/inventory/products-catalog/[id]/page.tsx` — new **“SKU group”** section below variants / beside matrix. **Not** Storefront Catalog.

### 1.2 Web shop (`drishx-web-app`)

| Today (ungrouped / flag off) | Grouped (flag on + active group) |
|------------------------------|----------------------------------|
| `StorefrontProductBuyScreen` — filter + **paginated power list** (`PowerList`) | Same header/chrome; **replace list** with **grouped SPH/CYL picker** |
| Tokens: `var(--brand-*)`, `rounded-2xl`, primary selected border | Same |
| Add to cart → `lensProductPowerId` via existing cart helpers | Same — resolve leaf then add |

**Picker DNA to reuse:** `components/shop/lens-product-detail-screen.tsx` — `PrescriptionWheelPicker`, SPH/CYL grid chrome (`rounded-2xl border border-[var(--brand-card-border)]`), eye chips if needed. Prefer extracting a shared `GroupedPowerPicker` used by catalog buy screen rather than forking wholesale UI.

**Do not:** change `shop-products-screen` Level 1–3 browse, cards, or restored mobile chrome.

### 1.3 Mobile (`drishx-mobile-app`)

| Today | Grouped |
|-------|---------|
| `app/shop/storefront-product.tsx` — power search + list | Same shell; swap list for grouped picker |
| Brand via `useBrandColors` / `useThemedStyles` | Same |
| Expo Router params `productId`, `cardId`, `category` | Unchanged |

Match web contract 1:1 (same picker DTO). Keep restored shop presentation.

### 1.4 Admin create order

`components/admin-create-order-shop-browse.tsx` — steps `family → cards → products → powers`.  
When product has active group + flag: **powers step** uses the same grouped picker (admin tokens `text-(--brand-*)`), not the flat power list. Tabs / freeze bubble / cart unchanged.

### 1.5 What not to touch

- Wholesale matrices  
- Stock power-wise / check / adjust / PO receive  
- `StorefrontCard` schema / Level 2 filters  
- Finance negotiated discounts ([../finance/](../finance/))

---

## 2. Sequencing

```text
P0  Prisma + lib (cell index, activate, snap) + admin APIs + admin UI section + preview
P1  Feature flag + storefront/admin picker API + resolve endpoint
P2  Web: GroupedPowerPicker on StorefrontProductBuyScreen
P3  Mobile: same picker on storefront-product
P4  Admin create-order shop powers step
P5  Place snapshot: productSkuGroupId + label (order display)
P6  Staging acceptance (Dreamz golden) + flag runbook
```

**Gate:** Do not enable shop flag until activate overlap + price equality tests are green.  
**Finance code:** after P6.

---

## 3. Database changes (exact)

### 3.1 New models (Prisma)

Add to `prisma/schema.prisma` (near `LensProduct` / `LensProductVariant`):

```prisma
model ProductSkuGroup {
  id                String   @id @default(cuid())
  productId         String   @unique
  product           LensProduct @relation(fields: [productId], references: [id], onDelete: Cascade)
  name              String?
  /// Customer-facing list price for the sell card. Required to activate.
  sellingPrice      Decimal  @db.Decimal(12, 2)
  isActive          Boolean  @default(false)
  primaryVariantId  String?
  primaryVariant    LensProductVariant? @relation("ProductSkuGroupPrimary", fields: [primaryVariantId], references: [id], onDelete: SetNull)
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt
  members           ProductSkuGroupMember[]

  @@index([isActive])
}

model ProductSkuGroupMember {
  id        String   @id @default(cuid())
  groupId   String
  group     ProductSkuGroup @relation(fields: [groupId], references: [id], onDelete: Cascade)
  variantId String   @unique
  variant   LensProductVariant @relation(fields: [variantId], references: [id], onDelete: Restrict)
  sortOrder Int      @default(0)
  createdAt DateTime @default(now())

  @@unique([groupId, sortOrder])
  @@index([groupId])
}
```

Also wire reverse relations on:

- `LensProduct` → `skuGroup ProductSkuGroup?`  
- `LensProductVariant` → `skuGroupMember ProductSkuGroupMember?` + `primaryForGroups ProductSkuGroup[] @relation("ProductSkuGroupPrimary")`

### 3.2 Order display snapshot (P5)

On `Order` (nullable — historical rows stay null):

```prisma
  productSkuGroupId    String?
  productSkuGroupLabel String?
  // optional FK if you want referential integrity:
  // productSkuGroup ProductSkuGroup? @relation(..., onDelete: SetNull)
```

**Prefer snapshot label at place** so bills do not drift when ops renames/deletes groups later. FK optional; label string is required for stable bills.

### 3.3 Migration rules

| Do | Do not |
|----|--------|
| `npx prisma migrate dev` with descriptive name e.g. `product_sku_group` | Drop variants / powers |
| Default `isActive=false` | Backfill all products into groups |
| `ON DELETE CASCADE` group→members; `RESTRICT` member→variant | Cascade-delete variants when group deleted |
| Decimal(12,2) for `sellingPrice` like variants | Float for money |

### 3.4 Env / settings

- `PRODUCT_SKU_GROUPING=0|1` (default **0**)  
- Optional mirror in `AppSetting` if other flags live there — follow existing flag pattern in-repo.

---

## 4. Business logic (backend)

### 4.1 File map (create)

| File | Responsibility |
|------|----------------|
| `app/lib/catalog/product-sku-group-cell-index.ts` | Build `axis\|sph\|cyl → { variantId, lensProductPowerId? }` from members |
| `app/lib/catalog/product-sku-group-activate.ts` | `assertGroupActivatable` — all failure modes |
| `app/lib/catalog/product-sku-group-snap.ts` | Pure `onSphChange` / legality helpers (shareable to clients via copy or small package) |
| `app/lib/catalog/product-sku-group-picker.ts` | DTO builder for shop/admin picker |
| `app/lib/catalog/product-sku-group-crud.ts` | Upsert members, reorder, set primary, delete |
| Tests co-located `*.test.ts` | Fixtures: Dreamz bands, collision, unequal price |

Follow existing catalog lib style (`place-catalog-order.ts`, `catalog-matrix.ts`). Auth: admin routes use same session/permission gates as `/api/admin/catalog/products/*`.

### 4.2 Grid / cell index algorithm

```text
STEP = 0.25  // match LensProductPower / catalog matrix

for each member variant (active):
  for sph in [sphMin .. sphMax] step STEP:      // inclusive both ends — document & test
    for cyl in [cylMin .. cylMax] step STEP:
      key = `${axis ?? "NA"}|${sph.toFixed(2)}|${cyl.toFixed(2)}`
      if key already claimed by another member → collision
      else map[key] = { variantId, lensProductPowerId: existing leaf or null }

Inclusive bounds: if two members both emit the same 0.25 cell → collision (A2).
Do not auto-trim ranges at runtime.
```

Leaf resolve: prefer existing `LensProductPower`; if missing, use **same ensure/upsert** path catalog place already uses (do not invent a second leaf identity).

### 4.3 Activate validation (`assertGroupActivatable`)

Fail (structured error list) when:

1. Members &lt; 2  
2. Any member `productId` ≠ group `productId`  
3. Any member `!isActive`  
4. `group.sellingPrice` missing / ≤ 0  
5. Any member `sellingPrice` ≠ `group.sellingPrice` (Decimal compare)  
6. Cell collision (two members, same key)  
7. Half-grouped: an `isActive` shop-sellable variant on product is not a member (unless product lead documents inactive outsiders)  
8. `primaryVariantId` not in members  

On success: set `isActive=true`.

### 4.4 CYL snap (shared)

```text
onSphChange(sph, currentCyl, legalForSph: Set<cyl>):
  if currentCyl ∈ legalForSph → keep
  else if legalForSph non-empty → max |cyl| among legal (sign per existing shop convention)
  else → 0
```

Never change product/SKU silently (B1 / B4).

### 4.5 Price band rule

- Same sell price → eligible for one group (Dreamz three ranges).  
- Higher power / higher price → **other SKU**, not in this group (A4c).  
- `purchasePrice` may differ across members (A5) — no group purchase field.

### 4.6 Feature flag behavior

| Flag | Group row | Sell picker |
|------|-----------|-------------|
| 0 | Ignored | Legacy power list |
| 1 | inactive / missing | Legacy power list |
| 1 | active + valid | Grouped picker |

Admin CRUD works with flag **off** (ops prepares Dreamz before go-live).

---

## 5. API contracts

Auth: same as neighboring catalog admin / storefront routes (session cookie / JWT — **copy, don’t invent**).

### 5.1 Admin — get / upsert

`GET /api/admin/catalog/products/:productId/sku-group`

```json
{
  "group": null
}
```

or

```json
{
  "group": {
    "id": "…",
    "productId": "…",
    "name": "Dreamz 1.60 BR +4, +3/+1, +2/+2",
    "sellingPrice": 170.0,
    "isActive": false,
    "primaryVariantId": "…",
    "members": [
      {
        "id": "…",
        "variantId": "…",
        "skuCode": "…",
        "name": "… +2/+2",
        "sortOrder": 0,
        "sellingPrice": 170.0,
        "purchasePrice": 120.0,
        "sphMin": 0, "sphMax": 2, "cylMin": 0, "cylMax": 2,
        "axis": null, "isActive": true
      }
    ]
  }
}
```

`PUT /api/admin/catalog/products/:productId/sku-group`

```json
{
  "name": "Dreamz 1.60 BR +4, +3/+1, +2/+2",
  "sellingPrice": 170,
  "primaryVariantId": "…",
  "memberVariantIds": ["v2x2", "v3x1", "v4"]
}
```

- Creates group if missing (one per product).  
- Replaces membership set; assigns `sortOrder` 0..n-1 from array order.  
- If currently `isActive`, re-run activate assert; on fail → keep previous members **or** deactivate — **prefer: reject PUT with errors** (no silent corrupt active group).

### 5.2 Activate / deactivate / delete

- `POST .../sku-group/activate` → validate + `isActive=true`  
- `POST .../sku-group/deactivate` → `isActive=false`  
- `DELETE .../sku-group` → delete group + members only  

Error body example:

```json
{
  "error": "GROUP_NOT_ACTIVATABLE",
  "messages": [
    "Selling price mismatch: SKU DREAMZ-3X1 has 180.00, group has 170.00",
    "Collision at SPH 2.00 / CYL 1.00 between DREAMZ-2X2 and DREAMZ-3X1"
  ],
  "collisions": [{ "sph": 2, "cyl": 1, "skuCodes": ["…", "…"] }]
}
```

### 5.3 Preview matrix

`GET /api/admin/catalog/products/:productId/sku-group/preview`

```json
{
  "sphValues": [0, 0.25, …, 4],
  "cylValues": [0, 0.25, …, 2],
  "legend": [
    { "variantId": "…", "skuCode": "…+2/+2", "color": "#FDE68A" },
    { "variantId": "…", "skuCode": "…+3/+1", "color": "#FDBA74" },
    { "variantId": "…", "skuCode": "…+4", "color": "#93C5FD" }
  ],
  "cells": [
    { "sph": 1.5, "cyl": 1.25, "variantId": "…", "status": "ok" },
    { "sph": 2.0, "cyl": 1.0, "variantId": null, "status": "collision", "skuCodes": ["a","b"] },
    { "sph": 3.5, "cyl": 0.5, "variantId": null, "status": "empty" }
  ]
}
```

Colors: fixed palette in lib (3–6 distinct); collision = red tint. Match Excel mental model (Dreamz colored regions).

### 5.4 Shop / create-order picker

`GET /api/storefront/products/:productId/power-picker`  
(or extend existing storefront product detail — **prefer one dedicated picker route** used by web, mobile, admin)

Query: none required; auth as storefront/admin create already does.

```json
{
  "groupingEnabled": true,
  "mode": "grouped",
  "group": {
    "id": "…",
    "productId": "…",
    "label": "Dreamz 1.60 BR",
    "primaryVariantId": "…",
    "sellingPrice": 170.0,
    "axes": [],
    "sphMin": 0,
    "sphMax": 4,
    "cylMin": 0,
    "cylMax": 2,
    "members": [ /* compact bounds for debug */ ]
  },
  "allowedCylBySph": {
    "0.00": [0, 0.25, …, 2],
    "2.25": [0, 0.25, …, 1],
    "3.25": [0],
    "4.00": [0]
  },
  "resolveTable": [
    { "sph": 2.25, "cyl": 1.0, "variantId": "…", "lensProductPowerId": "…" }
  ]
}
```

When flag off or no active group:

```json
{ "groupingEnabled": false, "mode": "legacy_list" }
```

Client then keeps today’s `useGetCatalogPowers` list UI.

### 5.5 Resolve (server)

`POST /api/catalog/powers/resolve-selection`

```json
{ "productId": "…", "sph": 2.25, "cyl": 1.0, "axis": null }
```

→ `{ "lensProductPowerId", "variantId", "groupId", "sellingPrice", "available" }` or **409** illegal.

Shop must re-resolve on add (do not trust only client table) when cheap.

### 5.6 Place / cart

- Cart/place still send **`lensProductPowerId`** (orders cutover unchanged for stock).  
- Optional body fields: `productSkuGroupId` — server verifies membership; snapshots `productSkuGroupLabel`.  
- Price for new lines: still from variant/group list rules already used by place — **do not** invent finance negotiation here.

---

## 6. Admin UI — how it should look

### 6.1 Placement

On **Product parent detail** (`/inventory/products-catalog/[id]`):

```text
┌ AdminPage: {product.name} ─────────────────────────────┐
│ ← Back to products                                      │
│ [attributes / coating]                                  │
│                                                         │
│ ▼ Variants (existing table: sku, range, sell, buy…)     │
│                                                         │
│ ▼ SKU group (NEW) ───────────────────────────────────  │
│   … see wireframe below …                               │
│                                                         │
│ ▼ Stock matrix (existing CatalogMatrixPanel)            │
└─────────────────────────────────────────────────────────┘
```

### 6.2 Wireframe — inactive / drafting

```text
┌ SKU group ──────────────────────────────────────────────┐
│ Title: SKU group                                        │
│ Hint: Merge same-price ranges into one shop card.       │
│       Golden: Dreamz 1.60 BR +4, +3/+1, +2/+2           │
│                                                         │
│ Name  [ Dreamz 1.60 BR +4, +3/+1, +2/+2            ]    │
│ Sell  [ 170.00 ] ₹ / pair   (group sellingPrice)        │
│                                                         │
│ Members                                                 │
│  ☑  … +2/+2   sell 170.00   buy 120.00   [Primary]     │
│  ☑  … +3/+1   sell 170.00   buy 120.00                 │
│  ☑  … +4      sell 170.00   buy 118.00                 │
│  ☐  … other band sell 220.00  (leave unchecked)         │
│                                                         │
│ [ Save group ]   [ Preview matrix ]                     │
│                                                         │
│ Status: Inactive · Flag PRODUCT_SKU_GROUPING=0|1        │
│ [ Activate ]  (disabled until ≥2 members + validation)  │
│ [ Delete group ]                                        │
└─────────────────────────────────────────────────────────┘
```

UI DNA:

- Section title: `text-sm font-bold` / uppercase muted like existing catalog sections  
- Checkboxes + `SkuChip` for sku codes  
- Money: `formatMoney` like existing page  
- Primary: radio or “Set primary” button on one row  
- Buttons: `Button` `rounded-xl`; primary activate uses `bg-(--brand-primary)`  

### 6.3 Wireframe — preview matrix

```text
┌ Preview — legal cells by member ────────────────────────┐
│ Legend:  ■ +2/+2   ■ +3/+1   ■ +4   ■ collision         │
│                                                         │
│        CYL→  0   0.25  0.50 …  1.00 …  2.00             │
│  SPH↓                                                   │
│  0.00    ■    ■     ■        ■        ■                 │
│  …                                                      │
│  2.25    ■    ■     ■        ░(empty for high cyl)      │
│  3.25    ■(cyl0 only)                                   │
│  4.00    ■(cyl0)                                        │
│                                                         │
│ Collisions: (none) | list SPH/CYL + skuCodes            │
└─────────────────────────────────────────────────────────┘
```

Implement with a slim read-only grid (can fork display-only mode from `CatalogMatrixPanel` or a new `SkuGroupPreviewMatrix`). Horizontal scroll OK for wide CYL.

### 6.4 Wireframe — activate errors

```text
┌ Cannot activate ────────────────────────────────────────┐
│ • Selling price mismatch: …+3/+1 has 180, group 170     │
│ • Collision at SPH 2.00 / CYL 1.00 between A and B      │
│ Fix membership or prices, then try again.               │
└─────────────────────────────────────────────────────────┘
```

Use existing `errorBannerClass` on product detail page.

### 6.5 Active state

```text
Status badge: Active (green/neutral Badge)
[ Deactivate ]  [ Preview ]  [ Save ] (save may reject if would break active rules)
Shop: when flag=1, PDP uses grouped picker.
```

### 6.6 Empty state (no group yet)

```text
No SKU group on this product.
[ Create SKU group ]
→ creates draft with sellingPrice = primary variant sell or 0; user fills members.
```

---

## 7. Web shop UI — how it should look

### 7.1 Unchanged browse

Family → card → product grid (`shop-products-screen` + `StorefrontProductCard`) — **no group chrome on cards**. One Dreamz card already = one `LensProduct`.

### 7.2 PDP — flag off / no group (keep today)

```text
← Back
┌ Header: product name, coating, family ─┐
└────────────────────────────────────────┘
[ Filter powers… ] [ Apply ]
┌ Power tile ┐ ┌ Power tile ┐
│ SPH/CYL    │ │ …          │
│ ₹ price    │ │            │
└────────────┘ └────────────┘
┌ Selected: …  qty  [ Add to cart ] ─┐
└────────────────────────────────────┘
```

### 7.3 PDP — grouped mode (Dreamz)

```text
← Back
┌ Header: Dreamz 1.60 BR, coating, family ─────────────┐
│ ₹170.00 / pair   (from group.sellingPrice)             │
│ One card · powers across +2/+2, +3/+1, +4              │
└────────────────────────────────────────────────────────┘

(optional) Axis:  (only if axes.length > 1)
  [ 90 ] [ 180 ]

┌ Prescription ──────────────────────────────────────────┐
│  SPH          CYL                                      │
│  (wheel)      (wheel — options filtered by SPH)        │
│                                                        │
│  Hint: Higher SPH may reduce available CYL.            │
│  Illegal CYL not in wheel / disabled.                  │
└────────────────────────────────────────────────────────┘

Availability: 12 available   (for resolved leaf)
Qty (pairs) [ 1 ]
[ Add to cart ]   → resolve → lensProductPowerId → cart
```

DNA:

- Header card: same as `StorefrontProductBuyScreen` header (`rounded-2xl border … bg-[var(--brand-card)]`)  
- Wheels: reuse `PrescriptionWheelPicker` from `lens-product-detail-screen.tsx`  
- On SPH change: run snap helper; update CYL options from `allowedCylBySph`  
- Do **not** show three range tabs  
- Do **not** show raw member skuCodes as primary UI (B13)

### 7.4 Illegal / empty

```text
Selected SPH has no CYL → show muted “No powers in this band” + disable Add
Resolve 409 → toast/alert with server message
```

---

## 8. Mobile UI — how it should look

Same information architecture as web §7.3 inside `storefront-product.tsx`:

```text
[ bleed / back ]
Product title + coating + ₹ group price
Axis chips (if any)
SPH / CYL controls (RN: reuse existing stepper patterns or port wheel)
Qty + Add to cart
```

- Styles: `useThemedStyles` + brand colors — no new palette  
- Loading: existing `ActivityIndicator` patterns  
- Errors: `appAlert` as today  

---

## 9. Admin create-order UI

In `admin-create-order-shop-browse.tsx` powers step:

**Before (legacy):** filter + list of powers.  
**Grouped:**

```text
Dreamz 1.60 BR
₹170.00 / pair
[SPH control] [CYL control]
Available: n
Qty [ 1 ]  [ Add to cart ]
```

Tokens: `border-(--brand-card-border)`, selected `border-(--brand-primary)`, `rounded-xl`.  
On add: call same resolve → `onPickPower(power, qty)` with resolved `AdminCatalogPowerHit`.

---

## 10. Frontend implementation notes

### 10.1 Shared types

Prefer a small shared type module (duplicate OK if monorepo not shared):

```ts
type GroupedPickerDto = {
  groupingEnabled: boolean;
  mode: "grouped" | "legacy_list";
  group?: { id; label; sellingPrice; axes; … };
  allowedCylBySph: Record<string, number[]>;
  // optional compact resolveTable
};
```

### 10.2 Web components (suggested)

| Component | Repo |
|-----------|------|
| `GroupedPowerPicker` | `drishx-web-app/components/shop/grouped-power-picker.tsx` |
| Wire into | `storefront-product-buy-screen.tsx` |
| Hook | `useGroupedPowerPicker(productId)` → fetch picker DTO |

### 10.3 Mobile

| Component | Repo |
|-----------|------|
| `GroupedPowerPicker` | `components/grouped-power-picker.tsx` or inline in storefront-product |
| Same DTO | `lib/modules/...` fetch |

### 10.4 Admin

| Component | Repo |
|-----------|------|
| `ProductSkuGroupSection` | `components/catalog/product-sku-group-section.tsx` |
| `SkuGroupPreviewMatrix` | `components/catalog/sku-group-preview-matrix.tsx` |
| Mount in | `products-catalog/[id]/page.tsx` |
| API client | extend `app/lib/admin-lens-catalog.ts` |

### 10.5 React / performance DNA

- Follow repo React Compiler guidance — no unnecessary `useMemo`/`useCallback` unless already the file’s style  
- Prefer `useApiQuery`-style modules where the repo already uses them (`drishx-client-api` skill)  
- Admin: match existing `useEffect` + `adminFetch` on product detail if that’s the local pattern  

---

## 11. Place / cart / display (P5)

1. After resolve, cart line identity = `lensProductPowerId` (unchanged).  
2. On place, if active group covers that power’s variant: set `productSkuGroupId` + `productSkuGroupLabel` snapshot.  
3. Admin order detail / invoice line: show snapshot label when present (e.g. “Dreamz 1.60 BR · SPH 2.25 CYL 1.00”).  
4. Stock UIs: still raw SKU / leaf — no group merge of qty.

---

## 12. Testing

### Unit

- Cell index: Dreamz `+2/+2`, `+3/+1`, `+4` — unique map + CYL max by SPH  
- Collision rectangles  
- Price equality / group.sellingPrice  
- Snap helper  
- Activate each failure mode  

### Integration / staging

- Admin create Dreamz group → preview colors → activate  
- Flag on: web + mobile + admin create add-to-cart → correct leaf reserved  
- Flag off: legacy list even if group active  
- Delete group: variants remain; picker falls back  

---

## 13. Acceptance checklist (staging)

- [ ] Admin creates **Dreamz 1.60 BR** group: members `+4`, `+3/+1`, `+2/+2`; group `sellingPrice` set; preview colors look right  
- [ ] Activate fails on collision / unequal price / half-grouped / missing group price  
- [ ] Flag on: **one** product card; web grouped picker; illegal CYL disabled; snap works  
- [ ] Flag on: mobile same; browse chrome unchanged  
- [ ] Admin create order: same picker; LIVE catalog place  
- [ ] Cart/order stock leaf matches selected SPH/CYL  
- [ ] Bill/order shows group-aware label when snapshotted  
- [ ] Wholesale still ungrouped  
- [ ] Stock matrix / power-wise still raw SKUs  
- [ ] Delete group: no variant/leaf deletion  
- [ ] Flag off: legacy picker  
- [ ] §15 edges spot-checked  

---

## 14. Rollout

1. Migrate + deploy admin CRUD (flag **0**).  
2. Naman builds Dreamz golden (+ optional second).  
3. Flag **1** on staging → §13.  
4. Production flag after sign-off.  
5. Expand groups gradually — no auto-group.

---

## 15. Edge cases (must handle)

Earlier sections implied some of these; this list is the **closed set** for V1. New edges found in code → add a row here in the same PR.

### A. Authoring / activate (ops + admin)

| ID | Edge | Expected behavior |
|----|------|-------------------|
| A1 | Two members both cover same SPH/CYL(/axis) cell | **Block activate**; preview paints collision; list both `skuCode`s |
| A2 | Adjacent ranges meet on a shared boundary (e.g. both include `2.00`) | Treat as collision unless one bound is exclusive by catalog convention — **document grid inclusivity** and fail activate if both emit the same 0.25 cell |
| A3 | Ops authors full overlapping rectangles instead of “smallest + deltas” | Activate fails on A1; do **not** auto-trim at runtime |
| A4 | Selling prices differ across members, or ≠ `group.sellingPrice` | **Block activate** |
| A4b | Group `sellingPrice` unset / zero on activate | **Block activate** |
| A4c | Two power bands, different list prices (“price increases with power”) | Keep as **separate SKUs**; only same-price bands may share a group |
| A5 | Purchase prices differ, selling equal | **Allowed** in V1 (stock/finance cost stays per variant; no group purchase field) |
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
| A18 | Plus-power tiling (**Dreamz** `+2/+2`, `+3/+1`, `+4`) and minus-power tiling (`−6×2` plus rare extra SPH tail) | Same engine; golden fixtures for **both** signs in unit tests |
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

1. **SV+ Dreamz:** members `+2/+2`, `+3/+1`, `+4` (spherical-only) under one group — assert one picker, CYL max by SPH band, unique cell→variant map. Label fixture: `Dreamz 1.60 BR +4, +3/+1, +2/+2`.  
2. **Collision:** two full rectangles overlapping → activate error lists keys.  
3. **Snap:** SPH move from 1.75@1.25 → 2.25 → CYL becomes 1.00 (or max legal), not SKU switch.  
4. **Shortage:** resolve leaf with qty 0 LIVE → place error; sibling leaf with qty ignored.  
5. **Lifecycle:** active group → detach member → cannot stay active / deactivate path.  
6. **Same-price Darkolite-style:** two members (plus band + minus band) equal `group.sellingPrice` → activate OK; change one member price → block while active.  
7. **Unequal price bands:** yellow vs orange list prices → activate fails (A4 / A4c).  
8. **Preview colors:** each member paints distinct cells; no shared cell without collision error.  

---

## 16. Dependency for finance

Finance V1 (Vyapar admin billing, negotiated line discounts, customer billing history) **starts after** this program’s staging acceptance (§13) for at least one same-price multi-range product (Dreamz golden).

Full finance build guide (same depth as this doc): [../finance/developer-plan.md](../finance/developer-plan.md) · SoT [../finance/context.md](../finance/context.md).

---

## 17. Definition of done

- [context.md](./context.md) decisions implemented  
- P0–P5 landed behind flag  
- §13 staging checklist green for Dreamz on web + mobile + admin create  
- §15 edge cases covered by tests and/or staging spot-checks  
- No storefront browse regression  
- Finance / supplier auto-map / WhatsApp **not** in this PR series  

**Ops runbook:** [runbook.md](./runbook.md) (flag, Dreamz authoring, acceptance ticks, kill switch).

---

## 18. Open points (resolved for V1 — do not bikeshed)

| Topic | V1 call |
|-------|---------|
| Multiple groups per product | **No** — one group max |
| Overlap at runtime | **Impossible if active** — blocked at activate |
| Cross-product group | **No** |
| Storefront card = group | **No** |
| Member grain | **`LensProductVariant`** |
| Group `sellingPrice` | **Yes** — required on activate |
| PDP when grouped | SPH/CYL wheels (DNA from `lens-product-detail-screen`), not multi-tabs |

Anything else → amend [context.md](./context.md) §3 in the same PR as the code change.
