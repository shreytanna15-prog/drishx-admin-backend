# Client follow-ups for admin billing

Admin billing ([billing.md](./billing.md)) shipped in `drishx-admin-backend` only. These items are pending in `drishx-web-app` and `drishx-mobile-app`.

## Bill labels

- [ ] Read `isBill` and `billSummary` on orders and show a "Bill" label instead of the lens type.
- [ ] Use the server `catalogLabel` for bills. An extra-items-only bill stores `SINGLE_VISION` in `lensType`, so clients must not label it from `lensType`.
- [ ] Hide the single header power and price-per-pair on bill orders.

## Extra item lines

- [ ] Render every entry of `billLines` from order detail, including `kind: "EXTRA"` lines with `unitLabel`.
- [ ] Make sure order totals and item counts in the clients include extra item lines.
- [ ] Keep extra items out of the storefront catalog and cart. They are admin-only inventory.

## Returns on bills

- [ ] `POST /api/returns` requires a specific line for bill orders: `lensProductPowerId` or `extraItemLineId`. Add a line picker using `billLines` so customers can request a return on a bill.
- [ ] Offer only credit returns for extra item lines. Replacement is rejected for them.
- [ ] Show `extraItemLineId` items on return detail using the stored `lensLabel`.

## Invoice layout

- [ ] Show the new invoice snapshots: `companyTradeName`, `companyAddress`, `companyPhone`, `companyEmail`, `customerAddress`, `customerPhone`, `customerEmail`, `footerNotes`, `bankDetails`.
- [ ] Show `itemName`, `unitLabel`, and `discountPercent` on invoice lines.
- [ ] Fall back to current company and customer data for older invoices without snapshots.
- [ ] Never show `listUnitPrice` to customers. The customer invoice API already redacts it.
- [ ] The PDF route `/api/invoices/[id]/pdf` already renders the new layout for customers.

## Employee fulfillment on mobile

- [ ] If employees pick orders on mobile, list `billLines` and pick extra item lines with `PUT /api/orders/[id]/extra-item-lines/[lineId]/pick`.
