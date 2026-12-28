# Product SKU grouping — ops notes

An active `ProductSkuGroup` is shown as **one product** in the admin catalog, create-order, orders, bills, stock views, and the matrix. Stored SKUs, `LensProductVariant`, and `LensProductPower` stock identity do not change. Draft groups only appear in the Grouping tab.

## How it works (customer)

- **No active group** on a product → the normal power list.
- **Sell view** (`GET /api/storefront/products/:productId/power-picker?view=sell`) → `mode: "sell"` with one entry per active group and one per ungrouped range × axis. Admin create-order uses this view.
- **Legacy view** (no `view` param) → `legacy_list`, `grouped`, or `cards`, kept for today's web and mobile. See [client-followups.md](./client-followups.md).
- Unhealthy groups are left out of the sell list and reported in `degraded`. Their member ranges are not offered separately.
- The buyer picks SPH, CYL, axis, ADD, and eye. `POST /api/catalog/powers/resolve-selection` maps that to one `LensProductPower`.

## Naming

- The default name is the product attributes followed by every member range, largest SPH first: `Dreamz 1.60 BR +4, +3/+1, +2/+2`.
- Keeping the generated name stores `null`, so the name follows membership. A typed custom name is stored and wins.

## Admin

1. Open the product in **Inventory → Products catalog**.
2. **Grouping** tab lists every SKU group on the parent. A range card belongs to at most one group, drafts included.
3. Member picker is range × axis. Checking a card attaches its active ADD/eye children. Fully inactive cards cannot be selected.
4. Save needs at least two range cards. The primary member defaults to the first card.
5. Activate saves pending edits first. It re-syncs membership to the current active children, then validates.
6. Several groups on one product can be active together as long as their powers do not overlap.
7. Open a group from the catalog list or the Ranges tab to see its detail page (`/inventory/products-catalog/groups/:groupId`) with members, price edit, and the combined matrix.
8. Change an active group's selling price on the group detail page. This updates every member in one transaction. Purchase price stays per range.
9. Delete group leaves variants and stock alone.

### Error codes

| Code | Meaning |
|------|---------|
| `MIN_MEMBERS` | Fewer than two range cards |
| `INACTIVE_RANGE_CARD` | A selected card has no active SKU |
| `VARIANT_IN_OTHER_GROUP` | A card is already held by another group, named in the message |
| `CROSS_GROUP_COLLISION` | Another active group on the product covers the same SPH/CYL/axis |
| `GROUP_NOT_ACTIVATABLE` | Overlap, price mismatch, or missing members |
| `STOCK_CHECK_OPEN` | A member sheet has an open stock check |
| `ACTIVE_GROUP_LOCK` | Selling price or deactivation on a member of an active group, including stock intake |
| `CONFLICTING_RANGE_PRICE` | Two intake lines set different prices on the same range card |

Admin APIs: `GET/POST /api/admin/catalog/lens-products/:id/sku-groups`, then `GET/PUT/DELETE /api/admin/catalog/sku-groups/:groupId` plus activate, deactivate, preview, and `PATCH …/price`. The old product-scoped GET returns 409 `MULTIPLE_GROUPS` when more than one group exists.

## Where the group shows up

- **Catalog:** flat and grid views show each active group once. The parent hub Ranges tab has one expandable row per group.
- **Add range:** a new child on an existing card inherits that card's prices and status and joins its group.
- **Stock intake:** purchase cost updates the whole range card. A selling price different from the active group's price is rejected.
- **Cart, orders, wholesale:** grouped lines use the group label and price and store `productSkuGroupId` / `productSkuGroupLabel`.
- **Invoices:** grouped lines use the group label as the description. `productName` is unchanged for tax lookup.
- **Matrix:** sheets of the same group, kind, and axis merge into one sheet titled with the group name. Each cell keeps its own variant.
- **Stock:** power-wise, stock check, stock adjustment, and stock dashboard show one row per group with summed stock. The sheet key is `sku-group:<id>`. Older range-level stock check sessions and workbooks keep working on their original range.
- **Procurement:** purchase orders, procurement requests, and supplier catalog maps stay per SKU.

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
- SV plus plano
- Editable catalog names and supplier map-by-name
- Finance create-bill / non-lens items
