# Admin billing, GST profiles, and extra items

Admin panel and backend only. The existing Create Order page is unchanged. Web and mobile follow-ups are listed in [client-followups.md](./client-followups.md).

## Flow

1. **Finance → Create bill** (`/finance/bills/new`) opens an invoice-style editor.
2. Pick a customer in the side panel. It shows credit, outstanding balance, and previous bills, which open as a read-only preview without losing the draft.
3. Add lenses (power search or shop browse) and extra items. Adding the same item again increases its quantity.
4. The editor previews totals locally with `app/lib/billing/bill-pricing.ts` and confirms them with the server quote.
5. Save creates, in one transaction: a sale transaction, one `Order` with `isBill = true`, lens lines (`WholesaleOrderLineItem`), extra item lines (`OrderExtraItemLine`), stock reservations, shortage requests, one invoice, ledger entry, journal, and audit events.
6. The invoice detail page (`/finance/invoices/[id]`) offers Edit, Record payment, Hand over goods, Create return, Cancel bill, and the PDF.

## APIs

All routes below are ADMIN only.

| Route | Purpose |
|-------|---------|
| `GET /api/finance/bills/context?customerId=&date=` | Company, customer, tier, GST profiles, next invoice number preview |
| `POST /api/finance/bills/quote` | Read-only pricing, tax, and availability |
| `POST /api/finance/bills` | Create a bill |
| `GET /api/finance/bills/[invoiceId]` | Saved bill and allowed actions |
| `PUT /api/finance/bills/[invoiceId]` | Edit an unpaid bill |
| `POST /api/finance/bills/[invoiceId]/handover` | Deduct all stock and complete the order |
| `GET, POST /api/finance/gst-profiles` | List and create GST profiles |
| `PUT, PATCH, DELETE /api/finance/gst-profiles/[id]` | Update, set default, delete |
| `GET, PUT /api/finance/gst-profiles/products` | List lens products and assign an override |
| `GET, POST /api/admin/extra-items` | List and create extra items |
| `GET, PUT, DELETE /api/admin/extra-items/[id]` | Detail with movements, update, delete or archive |
| `POST /api/admin/extra-items/[id]/stock` | Stock adjustment |
| `POST /api/admin/extra-items/[id]/image` | Photo upload |

`PUT /api/orders/[id]/extra-item-lines/[lineId]/pick` picks an extra item line during fulfillment.

## Bill rules

- 1 to 100 lines, positive whole quantities, each lens power or extra item once.
- Due date is on or after the bill date. Dates are stored at noon UTC.
- Company and customer edits on the editor apply to that bill only and are stored on the invoice.
- `requestId` makes create idempotent. A repeated id returns the same bill.
- Invoice number: leaving the preview allocates the next free number at save. A custom number must be unique (409 `INVOICE_NUMBER_TAKEN`). Automatic allocation skips numbers already used. The financial year follows the bill date.
- Place of supply defaults from the customer. A GSTIN prefix is used when the customer has no state. Admin can pick another state.

## Pricing and tax

- Lens quantity is in pieces and the unit price is per pair. `InvoiceLine.unitPrice` stays per piece.
- Lenses: list → customer tier → admin unit price → discount, via `computeNegotiatedOrderLine`.
- Extra items start at their selling price, with no tier.
- Unit price must be above zero and at most list. Discount cannot exceed the line gross. An amount wins over a percent.
- GST is charged after discount at each line's rate. Intra-state splits CGST and SGST; inter-state uses IGST.
- Each line can switch GST profile or override HSN and rate. Values are snapshotted on `InvoiceLine`.
- A price below purchase cost needs confirmation (409 `BELOW_COST_CONFIRM_REQUIRED`).
- The adjustment reason is optional and defaults to "Adjusted on bill".
- The total must be greater than zero.
- `expectedListPrice` on a new line returns 409 `PRICE_CHANGED` when the catalog price moved.
- The customer's credit limit is enforced at save.

## Editing

- Allowed only for bill orders whose invoice is unpaid, with no credit note, pending payment claim, or active return.
- The request carries `updatedAt`. A stale copy returns 409 `BILL_CHANGED`.
- The customer cannot change.
- Header details, descriptions, prices, discounts, and tax can change while unpaid. Existing lines keep their saved list price.
- Adding, removing, or changing quantities is allowed while the order is `PENDING` or `AWAITING_PROCUREMENT` and nothing is picked. Reservations and shortage requests are rebuilt.
- Money changes post only the difference to the customer ledger and journal. An increase is checked against the credit limit.
- Generic order header edits of quantity, price, or power are rejected for bills (409 `BILL_EDIT_REQUIRED`).

## Payment and cancellation

- Payments use the existing finance payment API with mode Cash, UPI, Bank, Card, Cheque, or Other. The UI caps the amount at the outstanding balance.
- Cancel bill uses the existing order cancellation and releases reservations.

## Stock and fulfillment

- Lenses follow the LIVE or NON_LIVE stock mode, as on Create Order. Extra items always need available stock.
- Bills can go through normal picking, packing, and dispatch. Order-level reserved and picked totals include lens and extra lines.
- Hand over goods is for counter sales: when every line is fully reserved, it deducts all stock and completes the order.
- An extra-items-only bill stores `SINGLE_VISION` in the required `lensType` column. Displays use `billSummary`.
- Orders list and overview show "Bill" and have a Bill filter.

## Returns

- Each return item on a bill names either `lensProductPowerId` or `extraItemLineId`.
- Quantity is capped per line. Credit is that line's own tax-inclusive amount.
- Extra items restock into their own inventory and support credit returns only. Lens lines also support replacement.
- A credit note can only reduce the outstanding balance, so a fully paid bill cannot receive one.

## GST profiles

- Managed at `/finance/taxes`. HSN is 4, 6, or 8 digits; rate is 0 to 100.
- Exactly one default profile, kept in sync with the Finance Settings HSN and rate.
- The default profile and profiles in use cannot be deleted.
- Lens lookup order: product override, legacy `CatalogProductLine` mapping, default profile. Grouped products use their parent `LensProduct`.
- Changing a profile does not alter saved invoices.

## Extra items

- Managed at `/inventory/extra-items`. Admin only; no storefront, cart, or catalog API reads them.
- Available stock is on hand minus open reservations on active orders.
- Create records an OPENING movement. Later changes are adjustments with a reason and cannot go below reserved units.
- Delete removes an unused item and archives one that appears on a bill. It is refused while units are reserved.
- Extra item lines are excluded from the power-wise report and included in GST and HSN reports.

## Tests

```bash
npm run test:billing-unit
DRISHX_BILLING_INTEGRATION=1 npm run test:billing-integration
npx playwright test tests/smoke/billing.spec.ts
```
