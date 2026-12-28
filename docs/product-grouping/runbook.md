# Product SKU grouping — ops notes

An active `ProductSkuGroup` is shown as **one product** in the admin catalog, create-order, orders, bills, stock views, and the matrix. Stored SKUs, `LensProductVariant`, and `LensProductPower` stock identity do not change. Draft groups appear in the Grouping tab and on the Product Groups page.

## How it works (customer)

- **No active group** on a product → the normal power list.
- **Sell view** (`GET /api/storefront/products/:productId/power-picker?view=sell`) → `mode: "sell"` with one entry per active group and one per ungrouped range × axis. Admin create-order uses this view.
- **Legacy view** (no `view` param) → `legacy_list`, `grouped`, or `cards`, kept for today's web and mobile. See [client-followups.md](./client-followups.md).
- Unhealthy groups are left out of the sell list and reported in `degraded`. Their member ranges are not offered separately.
- Ungrouped ranges without a selling price are left out of the sell list.
- The buyer picks SPH, CYL, axis, ADD, and eye. `POST /api/catalog/powers/resolve-selection` maps that to one `LensProductPower`. When a range has both a child without ADD and children with ADD, admin create-order offers **No ADD**, which sends `noAddition: true`.

## Naming

- The default name is the product attributes followed by every member range, largest SPH first: `Dreamz 1.60 BR +4, +3/+1, +2/+2`.
- Keeping the generated name stores `null`, so the name follows membership. A typed custom name is stored and wins.

## Admin

**Inventory → Product Groups** (`/inventory/product-groups`) lists every group across products. Search by group name or product attribute, filter by All / Active / Draft, and open a group or its product's Grouping tab from the row.

1. Open the product in **Inventory → Products catalog**.
2. **Grouping** tab lists every SKU group on the parent. A range card belongs to at most one group, drafts included.
3. Member picker is range × axis. Checking a card attaches its active ADD/eye children. Fully inactive cards cannot be selected.
4. Save needs at least two range cards. The primary member defaults to the first card.
5. Activate saves pending edits first. It re-syncs membership to the current active children, then validates.
6. Several groups on one product can be active together as long as their powers do not overlap.
7. Open a group from the catalog list or the Ranges tab to see its detail page (`/inventory/products-catalog/groups/:groupId`) with members, price edit, and the combined matrix.
8. Change an active group's selling price on the group detail page or in the Grouping tab. Saving updates every member in one transaction and records a price audit event. Purchase price stays per range.
9. Delete group leaves variants and stock alone.

### Error codes

| Code | Meaning |
|------|---------|
| `MIN_MEMBERS` | Fewer than two range cards |
| `INACTIVE_RANGE_CARD` | A selected card has no active SKU |
| `VARIANT_IN_OTHER_GROUP` | A card is already held by another group, named in the message |
| `CROSS_GROUP_COLLISION` | Another active group on the product covers the same SPH/CYL/axis |
| `GROUP_NOT_ACTIVATABLE` | Overlap, price mismatch, or missing members |
| `STOCK_CHECK_OPEN` | A member sheet has an open stock check. Also returned when adding a child to an existing range card whose sheet or group is being counted |
| `ACTIVE_GROUP_LOCK` | Selling price or deactivation on a member of an active group, including stock intake. Skipped while `PRODUCT_SKU_GROUPING=0` |
| `CONFLICTING_RANGE_PRICE` | Two intake lines set different selling prices on the same range card |
| `LAYOUT_CHANGED` | A stock check count workbook no longer matches the sheet layout. Export a new file |
| `SHEET_CHANGED` | A sheet staged in the freeze cart changed since it was added. Remove it and add it again |
| `POWER_NOT_PRICED` | The resolved ungrouped SKU has no selling price |
| `PLANO_NOT_ALLOWED` | SPH 0 or CYL 0 on a plus compound single vision range |

Admin APIs: `GET /api/admin/catalog/sku-groups?q=&status=all|active|draft&page=&limit=` for the groups list, `GET/POST /api/admin/catalog/lens-products/:id/sku-groups`, then `GET/PUT/DELETE /api/admin/catalog/sku-groups/:groupId` plus activate, deactivate, preview, and `PATCH …/price`. The old product-scoped GET returns 409 `MULTIPLE_GROUPS` when more than one group exists.

## Where the group shows up

- **Catalog:** flat and grid views show each active group once. The parent hub Ranges tab has one expandable row per group.
- **Add range:** a new child on an existing card inherits that card's prices and status and joins its group.
- **Stock intake:** purchase cost updates the whole range card. Different purchase costs on the same card in one intake are combined into a quantity-weighted average. Expense records keep each line's own cost. A selling price different from the active group's price is rejected.
- **Cart, orders, wholesale:** grouped lines use the group label and price and store `productSkuGroupId` / `productSkuGroupLabel`.
- **Invoices:** grouped lines use the group label as the description. `productName` is unchanged for tax lookup.
- **Matrix:** sheets of the same group, kind, and axis merge into one sheet titled with the group name. Each cell keeps its own variant.
- **Stock:** power-wise, stock check, stock adjustment, and stock dashboard show one row per group with summed stock. The sheet key is `sku-group:<id>`. Older range-level stock check sessions and workbooks keep working on their original range.
- **Stock check workbooks:** exports carry a `layoutHash`. Import rejects a changed layout with `LAYOUT_CHANGED`. Older workbooks without a hash are accepted only when their titles, headers, and row labels still match.
- **Freeze cart:** entries are keyed by product and sheet key, so a group is staged once. Starting sends `expectedGroupKey`.
- **Procurement:** purchase orders, procurement requests, and supplier catalog maps stay per SKU.

## SV plus-power plano rule

On a single vision (`SV`) range whose SPH band is plus (lowest bound at least 0, highest above 0) and whose CYL band has a non-zero value, every cell with SPH 0 or CYL 0 is blocked. Minus, spherical-only, cylindrical-only, KT, and V2 ranges are unchanged. The rule lives in `app/lib/catalog/sv-plano-rule.ts`.

- Group activation, preview, health, picker, and resolve skip blocked cells. In a mixed group, a plano cell belongs to the minus or spherical-only member.
- The matrix marks blocked cells as not allowed, so leaf creation and stock sheets skip them.
- Creating a new blocked leaf through purchase orders, procurement, or stock adjustment fails with 409 `PLANO_NOT_ALLOWED`. Existing leaves can still be adjusted.
- Shop powers, related powers, alternate suggestions, and replacement-power options leave blocked cells out. Staff inventory listings still show existing stock.
- Cart, quote, retail and wholesale orders, change requests, and alternate acceptance reject blocked cells with 409 `PLANO_NOT_ALLOWED`. Existing orders can still be picked or cancelled.

## Flags

| Env | Default | Meaning |
|-----|---------|---------|
| `PRODUCT_SKU_GROUPING` | on | Emergency kill-switch. Set `0` and restart to force legacy presentation. Admin can still edit groups. |

## Manual smoke (after automated tests)

- [ ] Create group on a multi-range same-price product with the generated name → preview OK → activate
- [ ] Catalog flat view shows the group as one row
- [ ] Admin create order lists the group and leftover ranges
- [ ] Add to cart / place → order and invoice show the group label
- [ ] Matrix and stock views show one combined group
- [ ] Product PDP (web + mobile): legacy grouped SPH/CYL still works

## Follow-ons

- Web and mobile client work: [client-followups.md](./client-followups.md)
- Editable catalog names and supplier map-by-name
- Finance create-bill / non-lens items
