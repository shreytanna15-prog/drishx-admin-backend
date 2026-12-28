# Group as one product: web and mobile follow-ups

The backend and admin panel now treat an active SKU group as one product. `drishx-web-app` and `drishx-mobile-app` have not been changed yet. This doc lists the API contracts and the client work needed to adopt them.

Until both clients ship, the legacy picker and resolve behavior stay in place. A product can have several active groups. In that case the legacy picker returns `mode: "cards"`, and the current apps fall back to the plain power list.

## API contracts

### Sell picker

`GET /api/storefront/products/:productId/power-picker?view=sell`

When the product has at least one active group, the response is:

```json
{
  "groupingEnabled": true,
  "mode": "sell",
  "products": [
    {
      "kind": "group",
      "key": "sku-group:<groupId>",
      "groupId": "<groupId>",
      "rangeKey": null,
      "label": "Dreamz 1.60 BR +4, +3/+1, +2/+2",
      "sellingPrice": 450,
      "axes": [],
      "axisKeys": ["NA"],
      "additions": [],
      "eyes": [],
      "ranges": [
        {
          "rangeKey": "<powerRangeId>|none",
          "axis": null,
          "axisKey": "NA",
          "sphMin": 0,
          "sphMax": 4,
          "cylMin": 0,
          "cylMax": 0,
          "additions": [],
          "eyes": [],
          "combinations": [{ "addition": null, "eye": null }]
        }
      ],
      "sphMin": 0,
      "sphMax": 4,
      "cylMin": 0,
      "cylMax": 2,
      "sphValues": [0, 0.25],
      "allowedCylBySphByAxis": { "NA": { "0.00": [0] } }
    },
    {
      "kind": "range",
      "key": "<powerRangeId>|<axisId>",
      "groupId": null,
      "rangeKey": "<powerRangeId>|<axisId>",
      "label": "…",
      "sellingPrice": 500
    }
  ],
  "degraded": [
    {
      "reason": "COLLISION",
      "productId": "<productId>",
      "groupId": "<groupId>",
      "label": "…",
      "messages": ["…"]
    }
  ]
}
```

- Groups come first, then ungrouped ranges. Ungrouped ranges without a selling price are omitted.
- `ranges[].blocksPlano` is `true` on plus compound SV ranges. When finding the range that owns a cell, skip such a range if SPH or CYL is 0. `sphValues` and `allowedCylBySphByAxis` already leave blocked cells out.
- `axisKey` is `"NA"` when there is no axis, otherwise the axis number as a string. SPH keys inside `allowedCylBySphByAxis` use two decimals.
- Range entries omit `sphValues` and `allowedCylBySphByAxis` on the first load. Fetch them with `&rangeKey=<rangeKey>` when the buyer opens that range.
- Offer ADD and eye from the `combinations` of the range that covers the chosen SPH/CYL/axis. `sphMin`/`sphMax` and `cylMin`/`cylMax` are always ordered low to high.
- `degraded` lists unhealthy groups. Those groups and their members are not in `products`.
- When no group is active, or grouping is switched off, the same URL returns the legacy `legacy_list` response. Keep handling that mode.

### Resolve a selection

`POST /api/catalog/powers/resolve-selection`

```json
{
  "productId": "<productId>",
  "groupId": "<groupId>",
  "sph": 2,
  "cyl": -1,
  "axis": null,
  "addition": 2,
  "eye": "RIGHT"
}
```

Send `rangeKey` instead of `groupId` for an ungrouped range. Sending both is a validation error.

When the owning range has both a combination with `addition: null` and combinations with an ADD value, offer a **No ADD** option and send `noAddition: true` for it. Sending `noAddition` together with `addition` is a validation error.

Response:

```json
{
  "lensProductPowerId": "<powerId>",
  "variantId": "<variantId>",
  "groupId": "<groupId>",
  "rangeKey": "<powerRangeId>|none",
  "sellingPrice": 450,
  "available": 12,
  "sph": 2,
  "cyl": -1,
  "axis": null,
  "addition": 2,
  "eye": "RIGHT",
  "name": "Dreamz 1.60 BR +4, +3/+1, +2/+2",
  "variantName": "…",
  "skuCode": "…"
}
```

`lensProductPowerId` is `null` when no stock leaf exists yet. `groupId` is `null` for an ungrouped range.

| Code | Status | Meaning |
|------|--------|---------|
| `ADDITION_REQUIRED` | 400 | More than one ADD exists and none was sent |
| `EYE_REQUIRED` | 400 | More than one eye exists and none was sent |
| `ILLEGAL_SELECTION` | 409 | The power or ADD/eye combination does not exist |
| `RANGE_IN_GROUP` | 409 | The `rangeKey` belongs to an active group |
| `NO_ACTIVE_RANGE` | 409 | No active range matches `rangeKey` |
| `NO_ACTIVE_GROUP` | 409 | No active group matches |
| `GROUP_COLLISION` | 409 | The group has overlapping powers |
| `POWER_NOT_PRICED` | 409 | The resolved ungrouped SKU has no selling price |
| `PLANO_NOT_ALLOWED` | 409 | SPH 0 or CYL 0 on a plus compound SV range |

### SV plus-power plano rule

On an `SV` range with a plus SPH band (lowest bound at least 0, highest above 0) and a CYL band with a non-zero value, cells with SPH 0 or CYL 0 are blocked. Minus, spherical-only, cylindrical-only, KT, and V2 ranges are unchanged. Reference: `app/lib/catalog/sv-plano-rule.ts`.

- Picker series, `GET /api/catalog/powers`, related powers, alternate suggestions, and replacement-power options already exclude blocked cells.
- `POST /api/cart`, `/api/cart/bulk`, `/api/cart/wholesale`, order placement, wholesale checkout, change requests, and alternate acceptance return 409 `PLANO_NOT_ALLOWED` for a blocked cell.
- Client wholesale grids that build cells from range bounds should skip blocked cells.

### Catalog powers

`GET /api/catalog/powers`

- New filters: `skuGroupId=<groupId>` and `rangeKey=<rangeKey>`. Send `productId` with `rangeKey`.
- Grouped items return the group label in `name`, the group price in `price`, `skuGroupId`, and the original SKU name in `variantName`.
- `q` also matches group names.
- Related powers use the same item shape.

### Storefront product listings

Each product now has `sellProductCount` next to `variantCount`. It counts each active group once plus each ungrouped range.

### Cart

`GET /api/cart` items include `skuGroupId` and `skuGroupLabel`. Grouped items already carry the group label in `item` and the group price in `price`. `POST /api/cart`, `/api/cart/bulk`, and `/api/cart/wholesale` store the group label and price. A wholesale cart batch is tagged only when all of its powers share one group.

### Orders

- Order list and detail: `productSkuGroupId` and `productSkuGroupLabel`. Detail `catalogLabel` already uses the group label.
- `wholesaleLineItems[]`: `productSkuGroupId` and `productSkuGroupLabel` per line.
- `productSkuGroupLabel` has the form `<group label> · <power parts>`.

### Invoices

`GET /api/invoices/:id` returns `lines[].description`, which is the group label for grouped lines. `powerLabel` still holds the power.

### Staff catalog (mobile inventory and purchase stock)

`GET /api/staff/catalog/powers` items add:

- `skuGroupId`
- `skuGroupLabel`
- `sellingPriceLocked`: `true` when an active group owns the selling price. `price` is then the group price.

`search` also matches group names. `POST /api/expenses/procurement` rejects a selling price that differs from the active group's price with 409 `ACTIVE_GROUP_LOCK`, and rejects two lines that set different selling prices on the same range with 400 `CONFLICTING_RANGE_PRICE`. Different purchase costs on the same range are averaged by quantity on the range card, while each expense line keeps its own cost.

## Checklist: web and mobile

- [ ] Request the picker with `view=sell` and show group and range products with their labels and prices. Open a single product directly. Keep the `legacy_list` fallback.
  - Web: `components/shop/storefront-product-buy-screen.tsx`, `components/shop/grouped-power-picker.tsx`, `lib/modules/product-sku-group/*`, `lib/storefront-buy.ts`
  - Mobile: `app/shop/storefront-product.tsx`, `components/grouped-power-picker.tsx`, `lib/modules/product-sku-group/*`, `lib/storefront-buy.ts`
  - Reference implementation: admin `components/admin-sell-product-picker.tsx` and `components/admin-create-order-shop-browse.tsx`
- [ ] Load range series on demand with `&rangeKey=` and show `degraded` notices.
- [ ] Send `groupId` or `rangeKey`, plus ADD and eye, to resolve. Derive ADD and eye options from the owning range's `combinations` and handle `ADDITION_REQUIRED` and `EYE_REQUIRED`.
- [ ] Offer **No ADD** when a range mixes no-ADD and ADD children, and send `noAddition: true`.
- [ ] Surface `PLANO_NOT_ALLOWED` and `POWER_NOT_PRICED` in picker, cart, and checkout.
- [ ] Use `sellProductCount` where listings show a product count.
- [ ] Group cart and order lines by `skuGroupId` / `productSkuGroupId` and show the group label. Both clients: `lib/cart-display.ts` and the order detail screens.
- [ ] Show the group label on invoice screens using `lines[].description`.
  - Web: `components/profile/invoice-detail-screen.tsx`, `lib/invoices-api.ts`
  - Mobile: `app/invoice-details.tsx`
- [ ] Build the wholesale matrix per sell product. List sell products from the picker, then load powers with `skuGroupId` or `rangeKey`. Skip blocked plano cells when the grid is built from range bounds.
  - Web: `components/wholesale/catalog-wholesale-order-screen.tsx`, `lib/catalog-stock-api.ts`
  - Mobile: `app/wholesale/catalog-order.tsx`, `lib/catalog-stock-api.ts`

## Checklist: mobile only

- [ ] Show `skuGroupLabel` in `app/inventory.tsx` and type the new fields in `lib/catalog-powers-api.ts`.
- [ ] In `app/(tabs)/purchase-stock.tsx`, lock the selling price when `sellingPriceLocked` is true, and surface `ACTIVE_GROUP_LOCK` and `CONFLICTING_RANGE_PRICE` from `lib/procurement-api.ts`.

## After both clients ship

- [ ] Remove the legacy `grouped` and `cards` picker modes from `app/lib/catalog/product-sku-group-picker.ts`.
- [ ] Remove the resolve fallback for callers that send neither `groupId` nor `rangeKey` in `app/lib/catalog/product-sku-group-resolve.ts`.
- [ ] Remove the legacy client picker code.
