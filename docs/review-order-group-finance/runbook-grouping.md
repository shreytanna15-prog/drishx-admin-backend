# Runbook — Grouping ops

**Applies to:** Product SKU grouping (P0–P6), the completed review items I-24…I-32, and the group-as-one-product work. Full ops notes: [../product-grouping/runbook.md](../product-grouping/runbook.md).

## Flags
| Env | Default | Meaning |
|---|---|---|
| `PRODUCT_SKU_GROUPING` | **ON (1)** | Grouping presentation is live (D2). The flag is an **emergency kill-switch only**; set `0` + restart to fall back to legacy power lists. Admin CRUD keeps working either way. |

## Setup checklist (admin)
1. Inventory → product → Grouping tab. A parent may have several active groups as long as their powers do not overlap.
2. Select range × axis cards (at least two). Checking a card attaches every active ADD/eye child. Leftover ranges stay ungrouped and sellable. Prices on selected cards must match the group sell price.
3. Keep the generated name or type a custom one. Set the group selling price. The primary member defaults to the first card.
4. Use the up/down arrows to set the member order (`sortOrder`).
5. Preview (per-axis matrix), then Activate. Activate saves pending edits first.

## Activation failures
- `GROUP_NOT_ACTIVATABLE` with messages → fix the listed cause (missing variants, price mismatch, overlapping ranges).
- `CROSS_GROUP_COLLISION` → another active group on the same product covers the same power.
- `STOCK_CHECK_OPEN` → finish or cancel the open stock check on a member sheet.
- `VARIANT_IN_OTHER_GROUP` → remove the card from the named group first.
- Overlapping cells are shown in red in the preview per axis.

## Health
- `GET /api/admin/catalog/sku-groups/health` lists active groups with fewer than 2 range cards, colliding ranges, incomplete cards, price drift, or cross-group overlap.
- The storefront picker never sells a wrong SKU. A corrupt group is reported in `degraded`: the legacy view serves the legacy list, and the sell view omits the group and its members.

## Price drift
- If a member variant's price differs from the group price, orders still place at the group list price and a warning is logged (`[catalog-price-drift]`) plus the admin drift badge.
- Fix by saving the price on the group detail page (`PATCH /api/admin/catalog/sku-groups/:groupId/price`), which rewrites every member's selling price.

## Orders and bills
- Retail and wholesale lines snapshot `productSkuGroupId` and `productSkuGroupLabel` at placement and use the group price.
- Accepting an alternate power refreshes the snapshot. Replacement orders keep the original snapshot.
- Invoice descriptions for grouped lines are the group label. `productName` stays unchanged because tax lookup uses it.

## API paths (as shipped)
Admin group CRUD is by group id: `GET/POST /api/admin/catalog/lens-products/:id/sku-groups`, then `GET/PUT/DELETE /api/admin/catalog/sku-groups/:groupId` plus `/activate`, `/deactivate`, `/preview`, and `/price`. Product-scoped `/sku-group` still works when the parent has 0 or 1 group; GET returns 409 `MULTIPLE_GROUPS` when more than one exists. Health remains `GET /api/admin/catalog/sku-groups/health`. The plan's earlier path references are superseded (I-32).

## Rollback
Set `PRODUCT_SKU_GROUPING=0`, restart. Storefront shows legacy lists; group rows are untouched; deactivate/activate still works in admin. Revert to `1` when fixed.
