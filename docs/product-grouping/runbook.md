# Product SKU grouping — ops notes

## How it works (customer)

- **No group** (or inactive) on a product → shop shows the normal power list. Nothing extra.
- **Active group** on that product → product screen shows one SPH/CYL picker (union of member ranges). Same product page — not a new storefront section.
- Search / browse unchanged; grouping only appears when the customer opens that product.

## Admin

1. Open the product in **Inventory → Products catalog**.
2. **SKU group** → pick same-price ranges (e.g. abutting bands like +2/+2, +3/+1, +4) → Save → Preview → Activate.
3. Activate fails with clear messages on overlap, unequal sell price, half-grouped, etc.
4. Delete group leaves variants and stock alone.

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
