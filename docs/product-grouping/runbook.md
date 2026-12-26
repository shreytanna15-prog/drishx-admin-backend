# Product SKU grouping — ops notes

## How it works (customer)

- **No group** (or inactive) on a product → shop shows the normal power list. Nothing extra.
- **One active group** on that product → product screen shows one SPH/CYL picker (union of member ranges). Same product page — not a new storefront section.
- **Two or more active groups** → picker returns `mode: "cards"` (group cards + leftover ungrouped range×axis cards). Current web/mobile PDP clients only understand `grouped` and `legacy_list`. Do **not** activate a second group on a product used by the live shop until those clients understand `cards`.
- Search / browse unchanged; grouping only appears when the customer opens that product.

## Admin

1. Open the product in **Inventory → Products catalog**.
2. **Grouping** tab lists every SKU group on the parent. A parent may have several groups. A child SKU still belongs to at most one group.
3. Member picker is range × axis. Checking a range attaches every live ADD/eye child SKU of that card.
4. Save → Preview → Activate. Activate needs at least two range cards, matching sell prices, and every active sibling of each selected card. Leftover ungrouped ranges stay sellable.
5. Activate fails with clear messages on overlap, unequal sell price, incomplete range cards, etc.
6. An active group member cannot be deactivated or have its sell price changed until the group is deactivated or the range is removed. Purchase price may still change.
7. Delete group leaves variants and stock alone.

Admin APIs: `GET/POST /api/admin/catalog/lens-products/:id/sku-groups`, then `GET/PUT/DELETE /api/admin/catalog/sku-groups/:groupId` plus activate, deactivate, and preview. The old product-scoped GET returns 409 `MULTIPLE_GROUPS` when more than one group exists.

## Kill-switch (emergency only)

Grouping is **on by default**. To force every product back to the legacy power list:

```text
PRODUCT_SKU_GROUPING=0
```

Restart the backend. Admin can still edit groups while the kill-switch is off.

## Manual smoke (after automated tests)

- [ ] Create group on a multi-range same-price product → preview OK → activate
- [ ] Product PDP (web + mobile): grouped SPH/CYL when active; legacy list when deleted/deactivated
- [ ] Admin create order: same behavior
- [ ] Add to cart / place → order/invoice shows group label snapshot
- [ ] Wholesale / stock matrix still raw SKUs
- [ ] Two groups on one parent: leftover range stays listed; do not activate a second group on a live shop product until web/mobile understand `mode: "cards"`

## Follow-ons (out of this admin slice)

- Shop / mobile range cards and `mode: "cards"` UI
- Wholesale UI
- SV plus plano
- Editable catalog names and supplier map-by-name
- Finance create-bill / non-lens items
