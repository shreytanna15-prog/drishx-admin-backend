# Runbook — Grouping ops

**Applies to:** Product SKU grouping (P0–P6), the completed review items I-24…I-32, and the group-as-one-product work. Full ops notes: [../product-grouping/runbook.md](../product-grouping/runbook.md).

## Flags
| Env | Default | Meaning |
|---|---|---|
| `PRODUCT_SKU_GROUPING` | **ON (1)** | Grouping presentation is live (D2). The flag is an **emergency kill-switch only**; set `0` + restart to fall back to legacy power lists. Admin CRUD keeps working either way. |

## Groups list
Inventory → **Product Groups** (`/inventory/product-groups`) lists all groups with search, an All / Active / Draft filter, and paging. Each row opens the group detail page, and the product name opens that product's Grouping tab.

## Setup checklist (admin)
1. Inventory → product → Grouping tab. A parent may have several active groups as long as their powers do not overlap.
2. Select range × axis cards (at least two). Checking a card attaches every active ADD/eye child. Leftover ranges stay ungrouped and sellable. Prices on selected cards must match the group sell price.
3. Keep the generated name or type a custom one. Set the group selling price. The primary member defaults to the first card.
4. Use the up/down arrows to set the member order (`sortOrder`).
5. Preview (per-axis matrix), then Activate. Activate saves pending edits first.

## Activation failures
- `GROUP_NOT_ACTIVATABLE` with messages → fix the listed cause (missing variants, price mismatch, overlapping ranges).
- `CROSS_GROUP_COLLISION` → another active group on the same product covers the same power.
- `STOCK_CHECK_OPEN` → finish or cancel the open stock check on a member sheet. Adding a child to an existing range card is blocked the same way.
- `VARIANT_IN_OTHER_GROUP` → remove the card from the named group first.
- Overlapping cells are shown in red in the preview per axis.

## Other error codes
- `ACTIVE_GROUP_LOCK` → member selling price or deactivation is owned by the active group. Skipped while `PRODUCT_SKU_GROUPING=0`.
- `CONFLICTING_RANGE_PRICE` → one intake sets different selling prices on the same range card. Different purchase costs are averaged by quantity.
- `LAYOUT_CHANGED` → the stock check workbook layout changed. Export a new file.
- `SHEET_CHANGED` → a freeze cart sheet changed since staging. Remove and re-add it.
- `POWER_NOT_PRICED` → the resolved ungrouped SKU has no selling price. Unpriced ranges are hidden from the sell picker.
- `PLANO_NOT_ALLOWED` → SPH 0 or CYL 0 on a plus compound SV range.

## Health
- `GET /api/admin/catalog/sku-groups/health` lists active groups with fewer than 2 range cards, colliding ranges, incomplete cards, price drift, or cross-group overlap.
- The storefront picker never sells a wrong SKU. A corrupt group is reported in `degraded`: the legacy view serves the legacy list, and the sell view omits the group and its members.

## Price drift
- If a member variant's price differs from the group price, orders still place at the group list price and a warning is logged (`[catalog-price-drift]`) plus the admin drift badge.
- Fix by saving the price on the group detail page (`PATCH /api/admin/catalog/sku-groups/:groupId/price`), which rewrites every member's selling price. Changing the price of an active group in the Grouping tab does the same on save.

## Orders and bills
- Retail and wholesale lines snapshot `productSkuGroupId` and `productSkuGroupLabel` at placement and use the group price.
- Accepting an alternate power refreshes the snapshot. Replacement orders keep the original snapshot.
- Invoice descriptions for grouped lines are the group label. `productName` stays unchanged because tax lookup uses it.

## SV plus-power plano rule
Plus compound SV ranges (plus SPH band and a non-zero CYL band) block cells with SPH 0 or CYL 0. Grouping, the matrix, picker, resolve, cart, quotes, and new orders all apply it. In a mixed group the plano cell belongs to the minus or spherical-only member. Details: [../product-grouping/runbook.md](../product-grouping/runbook.md).

## API paths (as shipped)
All groups: `GET /api/admin/catalog/sku-groups`. Admin group CRUD is by group id: `GET/POST /api/admin/catalog/lens-products/:id/sku-groups`, then `GET/PUT/DELETE /api/admin/catalog/sku-groups/:groupId` plus `/activate`, `/deactivate`, `/preview`, and `/price`. Product-scoped `/sku-group` still works when the parent has 0 or 1 group; GET returns 409 `MULTIPLE_GROUPS` when more than one exists. Health remains `GET /api/admin/catalog/sku-groups/health`. The plan's earlier path references are superseded (I-32).

## Rollback
Set `PRODUCT_SKU_GROUPING=0`, restart. Storefront shows legacy lists; group rows are untouched; deactivate/activate still works in admin. Revert to `1` when fixed.
