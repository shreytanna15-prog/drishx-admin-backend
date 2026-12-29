# Finance V1 — developer plan (full build guide)

**Read first:** [context.md](./context.md) (locked SoT, non-goals, glossary)  
**Status:** Planned — **implement after** [../product-grouping/](../product-grouping/) staging acceptance (Dreamz golden)  
**Repos:** primarily `drishx-admin-backend`; web/mobile only for existing payment claims / My Orders  
**Inspiration:** Vyapar-style ops (parties, sales/purchase, cash, ledgers, reports) — full admin finance, not a pixel clone  
**Do not rewrite:** existing `app/lib/finance/*` AR stack — **extend** it  

This file is the **implementation SoT** for Finance V1: schema, APIs, business logic, UI wireframes, codebase DNA, tests, acceptance. If code disagrees with [context.md](./context.md) §3, **amend context in the same PR**.

Docs may be written while grouping ships. **Code order: grouping → finance.**

---

## 0. Outcome

Ship **full admin finance** that ops can use daily, with three spine features:

1. **Before-place negotiation** on admin create-order / on-behalf: per cart line edit **unit price and discount**; tax/total preview; place freezes money → order + invoice.  
2. **Soft customer billing history** (party hub): invoices / payments / credits with **list vs charged** so staff see “last time we gave off” without sticky auto-price.  
3. **Respect catalog money:** `sellingPrice` / `ProductSkuGroup.sellingPrice` = list; `purchasePrice` = admin cost only; negotiation **never** writes back to catalog/group.

Existing modules (invoices, payments, receivables, purchases, payables, expenses, reports, pricing tiers, settings) stay — polish + wire + party hub; no second ledger.

**Added later:** Create bill, GST profiles, and extra items. See §18 and [billing.md](./billing.md).

---

## 1. Codebase DNA (must match)

### 1.1 Admin chrome

| Rule | Do |
|------|-----|
| Layout | `AdminPage` + `app/(admin)/finance/*` |
| Loading | `TableSkeleton` / `DetailSkeleton` / `PaginatedListStatusBanner` |
| Lists | `usePaginatedListState` + module hooks (e.g. `useGetInvoices`) where pattern exists |
| Fetch | `adminFetch` + `app/lib/admin-invoices.ts`, `admin-finance-*.ts` |
| Tokens | `text-(--brand-text)`, `border-(--brand-card-border)`, `bg-(--brand-card)`, `rounded-xl` / `rounded-2xl`, primary buttons |
| Icons | `lucide-react` |
| Money | `formatInvoiceMoney` / en-IN patterns already in finance pages |
| Sidebar | `components/admin-sidebar.tsx` Finance group — extend, don’t invent a parallel nav |

### 1.2 Where negotiation lives

| Surface | File today | Change |
|---------|------------|--------|
| Admin create order | `components/admin-create-order-panel.tsx` | Per-line **list / unit / discount** editors + preview total before place |
| Shop browse add | `admin-create-order-shop-browse.tsx` | Still adds powers; negotiation on **cart panel**, not on power pick |
| Place API | `place-catalog-order` / `POST /api/orders` (+ catalog) | Accept optional negotiated pair price + line discount; snapshot list |
| Invoice create | `app/lib/finance/create-invoice-from-order.ts` + `invoice-order-pricing.ts` | Persist list + charged + discount on lines |
| Self-serve web/mobile | cart / checkout | **No** negotiate fields |

**Important DNA:** Admin create places **one catalog order per cart line** (loop in panel). Negotiation is **per line → per Order → per Invoice**, not one multi-line Order row (unless wholesale path — keep wholesale out of V1 negotiate unless already multi-line invoiced).

### 1.3 Party hub home

Prefer deepen **`app/(admin)/clients/[id]/page.tsx`** finance section (already shows credit / links to receivables).  
Optional alias route `/finance/parties/[userId]` that redirects or reuses the same component — Vyapar “party” naming without orphaning Clients.

### 1.4 What not to touch in V1

- Sticky client price engine  
- NIC e-Invoice / e-Way, gateway, hard credit block, bank CSV — [../finance-deferred.md](../finance-deferred.md)  
- CN GST reverse journal without CA policy  
- Customer My Orders redesign  
- Grouping matrix / PDP (consume group list price only)

---

## 2. Sequencing

```text
Blocked on: product-grouping §13 acceptance (Dreamz one-card multi-range)

F0  Inventory gaps vs this plan; confirm sidebar “Coming soon” / empty reports
F1  Schema snapshots (Order + InvoiceLine list/charged/discount) + create-invoice + place path
F2  Admin create-order cart: unit price + discount editors + tax preview + place payload
F3  Party hub on client detail: invoices, lines list-vs-charged, payments, credits
F4  Finance module polish (invoices show discount/list; reports; nav labels) — no stubs
F5  Staging acceptance + runbook; flag if needed (default on for admin negotiate once F2 green)
```

---

## 3. Database changes

### 3.1 Order (retail catalog line)

Today: `unitPrice` (pair), `totalAmount`, `tierCode`, `tierDiscountPercent`, `tierDiscountAmount`.

Add (nullable for history):

```prisma
  /// Pair list price at place (catalog or group sellingPrice) before negotiation.
  listUnitPrice          Decimal?  @db.Decimal(12, 2)
  /// Absolute ₹ discount on this order line after tier (negotiated). Default 0 on new rows.
  negotiatedDiscountAmount Decimal @default(0) @db.Decimal(12, 2)
  /// Optional: percent UI entered (audit); amount is SoT for totals.
  negotiatedDiscountPercent Decimal? @db.Decimal(5, 2)
```

Semantics:

- `unitPrice` = **final pair price charged** (after admin edit; may equal list).  
- `listUnitPrice` = what list was (soft history).  
- Tier fields remain as today (account %).  
- `negotiatedDiscountAmount` = extra absolute discount applied in pricing/invoice (or bake into lower `unitPrice` — **pick one SoT in F1**; recommended below).

**Recommended SoT (lock in F1):**

```text
listUnitPrice     = catalog/group pair list
unitPrice         = admin-edited pair price (defaults to list, or list after tier — see §4)
negotiatedDiscountAmount = optional extra ₹ off line gross before GST
InvoiceLine.unitPrice = piece rate from final pair (existing invoiceLineFromPairPrice)
InvoiceLine.discountAmount = mapped from negotiated (+ loyalty if any)
InvoiceLine.listUnitPrice (new) = piece list for display
```

### 3.2 InvoiceLine

```prisma
  /// Per-piece list at issue (from order listUnitPrice / 2) for party history.
  listUnitPrice   Decimal? @db.Decimal(12, 2)
  // unitPrice, discountAmount already exist
```

Header `Invoice.discountAmount` already exists — keep summing line discounts + loyalty.

### 3.3 Do / do not

| Do | Do not |
|----|--------|
| Migrate nullable snapshots | Rewrite historical invoices |
| Keep `purchasePrice` on variant only | Put purchase on InvoiceLine for customer PDF |
| Extend create-invoice | Parallel “NegotiatedPrice” table for V1 |

### 3.4 Grouping link

If grouping P5 added `productSkuGroupId` / `productSkuGroupLabel` on Order — finance party UI shows that label; list price when grouped = group sell price at place time (also stored in `listUnitPrice`).

---

## 4. Business logic

### 4.1 Price pipeline (admin place)

```text
1. Resolve leaf (lensProductPowerId)
2. listPair =
     active ProductSkuGroup for variant’s product? group.sellingPrice
     : variant.sellingPrice
3. After tier (existing pricing-tier-math):
     suggestedPair = applyTier(listPair, customer.tier)   // or keep tier as order-level only — match today’s place
4. Admin cart line overrides:
     chargedPair = edited unitPrice (default suggestedPair)
     discountAmt = edited discount ₹ (default 0)
     optional discount% → converts to ₹ against line gross
5. Validate:
     chargedPair > 0
     discountAmt >= 0
     discountAmt <= lineGross(chargedPair, qty)   // or <= list gross — document
     warn if chargedPair * conversion < purchasePrice (cost) — allow + warn (N1)
6. Place:
     unitPrice = chargedPair
     listUnitPrice = listPair
     negotiatedDiscountAmount = discountAmt
     tier snapshots as today
7. createInvoiceFromOrder uses charged + discount; snapshots list on lines
```

**Self-serve:** steps 1–3 + existing place only (no step 4).

### 4.2 Tier vs negotiated (locked order)

```text
list → tier (account %) → admin unit/discount overrides → tax
```

Negotiated overrides win for final charged amounts. Soft history still shows `listUnitPrice`.

### 4.3 Tax

Reuse `tax-calc.ts` / `computeInvoicePricingFromOrder` — extend inputs for list snapshot + negotiated discount; do not fork GST math.

HSN and rate come from `resolveProductTax`: the lens product's GST profile override, then a legacy `CatalogProductLine` mapping, then the default GST profile.

### 4.4 File map (extend / add)

| File | Role |
|------|------|
| `app/lib/finance/invoice-order-pricing.ts` | Extend pure pricing for list + negotiated |
| `app/lib/finance/create-invoice-from-order.ts` | Persist new line fields |
| `app/lib/catalog/place-catalog-order.ts` (or sibling) | Accept negotiate payload; write Order snapshots |
| `app/lib/finance/negotiate-line-math.ts` (new) | Pure validate + %→amount helpers + tests |
| `components/admin-create-order-panel.tsx` | UI editors |
| `app/(admin)/clients/[id]/page.tsx` | Party hub sections |
| `app/lib/admin-client-finance.ts` (new or extend) | Party aggregate fetch |

### 4.5 Soft history (no sticky)

- Party hub **lists** past invoices with list vs charged.  
- New cart line **always** initializes from current list (+ tier), never from last invoice.  
- Optional “hint” text: “Last charged ₹X on INV-…” — **display only**, not auto-fill (if easy; else skip V1).

---

## 5. API contracts

### 5.1 Place catalog (admin)

Extend place body (admin/on-behalf only; ignore/forbid from customer session):

```json
{
  "lensProductPowerId": "…",
  "quantity": 2,
  "unitPrice": 160.0,
  "listUnitPrice": 170.0,
  "negotiatedDiscountAmount": 10.0,
  "negotiatedDiscountPercent": null,
  "productSkuGroupId": "…"
}
```

Server:

- Recompute expected list from DB; if client `listUnitPrice` drifts beyond epsilon → 409 or overwrite with server list (prefer **server list authoritative**).  
- If customer role sends negotiate fields → **400/403**.  
- Mid-flight catalog price change: existing PRICE_CHANGED behavior vs list.

### 5.2 Party hub

`GET /api/admin/clients/:id/finance-party` (or extend existing client finance payload):

```json
{
  "customerId": "…",
  "outstanding": 12000.5,
  "creditLimit": 50000,
  "availableCredit": 37999.5,
  "recentInvoices": [
    {
      "id": "…",
      "invoiceNumber": "…",
      "issuedAt": "…",
      "amount": 5000,
      "amountOutstanding": 0,
      "status": "PAID",
      "lines": [
        {
          "description": "Dreamz 1.60 BR …",
          "powerLabel": "SPH 2.25 / CYL 1.00",
          "listUnitPrice": 85.0,
          "unitPrice": 80.0,
          "discountAmount": 5.0,
          "lineTotal": 160.0
        }
      ]
    }
  ],
  "recentPayments": [ /* claim/payment summaries */ ],
  "recentCreditNotes": [ /* … */ ]
}
```

Paginate if heavy — first page 20 invoices.

### 5.3 Invoice detail

Extend serializer so lines include `listUnitPrice`, `discountAmount` (already partially there — expose in UI).

### 5.4 Existing finance APIs

Keep `/api/finance/*` (receivables, payments, purchases, expenses, reports, settings). F4 = ensure UI not empty/stub; fix gaps found in F0 inventory.

---

## 6. Admin UI — create-order negotiation

### 6.1 Wireframe — cart with 4 lines

```text
┌ Admin create order (tab: Acme Optics) ─────────────────┐
│ Customer: Acme Optics · Tier B (2%) · Credit OK          │
│                                                         │
│ Cart                                                    │
│ ┌─────────────────────────────────────────────────────┐ │
│ │ Dreamz 1.60 BR · SPH 2.25 CYL 1.00                  │ │
│ │ Qty 2 pcs (1 pair)                                  │ │
│ │ List ₹170.00/pair                                   │ │
│ │ Unit  [ 160.00 ] /pair                              │ │
│ │ Disc  [ 0.00  ] ₹   or  [    ] %                    │ │
│ │ Line  ₹320.00 pre-tax (preview)                     │ │
│ │ ⚠ Below cost (purchase ₹120) — optional warn        │ │
│ │                              [ Remove ]             │ │
│ ├─────────────────────────────────────────────────────┤ │
│ │ … line 2 …                                          │ │
│ │ … line 3 …                                          │ │
│ │ … line 4 …                                          │ │
│ └─────────────────────────────────────────────────────┘ │
│                                                         │
│ Subtotal (pre-tax)  ₹ …                                 │
│ Est. GST            ₹ …   (place-of-supply aware if easy)│
│ Est. total          ₹ …                                 │
│                                                         │
│ Stock mode: LIVE ▾                                      │
│ [ Place orders ]                                        │
└─────────────────────────────────────────────────────────┘
```

DNA:

- Same panel chrome as today (`rounded-xl`, brand borders).  
- Inputs: `h-10 rounded-xl`.  
- Default Unit = list (after tier if shown).  
- Changing Unit or Disc recalculates line + footer preview (client-side pure math from `negotiate-line-math` + tax helper).  
- Place loop: each line sends its negotiate fields.

### 6.2 Self-serve

No Unit/Disc fields. Unchanged checkout.

---

## 7. Admin UI — party hub (client detail)

### 7.1 Wireframe

```text
┌ Client: Acme Optics ───────────────────────────────────┐
│ … existing profile …                                    │
│                                                         │
│ ▼ Billing & ledger (Party) ─────────────────────────── │
│ Outstanding ₹12,000.50 · Credit limit ₹50,000           │
│ [ New admin order ]  [ Receivables ]  [ Payments ]      │
│                                                         │
│ Invoices                                                │
│ INV-24-001  12 Dec  ₹5,000  PAID                        │
│   Dreamz …  list ₹85/pc → charged ₹80/pc  disc ₹5     │
│   …                                                     │
│ INV-24-002  10 Dec  ₹3,200  ISSUED · due ₹3,200         │
│                                                         │
│ Payments / claims                                       │
│ …                                                       │
│ Credit notes                                            │
│ …                                                       │
│                                                         │
│ Hint (optional): Last Dreamz leaf charged ₹80 on INV-…  │
│ (does not auto-apply on next bill)                      │
└─────────────────────────────────────────────────────────┘
```

DNA: match existing client detail cards (`rounded-2xl border … bg-(--brand-card)`, uppercase section titles with `text-(--brand-primary)`).

### 7.2 Invoice detail polish

On `/finance/invoices/[id]`:

```text
Lines table columns:
Description | Power | Qty | List | Unit | Discount | Taxable | Line total
```

Show list vs unit clearly for soft history.

The page now renders the shared invoice layout (`InvoiceDocumentView`) and records payments with a selectable mode.

---

## 8. Finance module polish (F4) — Vyapar mental model

Sidebar today already has Invoices, Payments, Receivables, Purchases, Payables, Expenses, Pricing tiers, Settings (+ Reports).

| Area | V1 expectation |
|------|----------------|
| Sales invoices | List + detail + PDF; show discounts/list |
| Payments / claims | Working confirm path (already) |
| Receivables / aging | Working; link into party |
| Purchases / payables | Not “Coming soon”; real data or honest empty |
| Expenses | Working approval path |
| Reports | GST/HSN/power summaries that exist — no fake charts |
| Pricing tiers | Unchanged (≠ negotiation) |
| Settings | Company GSTIN etc. |

**Nav labels (optional):** group sidebar mentally as Sales / Purchase / Cash / Masters without breaking hrefs — e.g. section headers only.

```text
Finance
  Sales …… Invoices, Receivables, Payments
  Purchase … Purchases, Payables
  Cash ……… Expenses (and claims under payments)
  Masters … Pricing tiers, Settings
  Reports …
```

---

## 9. Selling vs purchase (surfaces)

| Price | Where shown |
|-------|-------------|
| Selling / list / charged | Shop, admin cart, invoice, party hub |
| Purchase / cost | Catalog variant admin, PO/receive, optional warn on negotiate below cost |
| Never | Customer invoice PDF / My Orders |

---

## 10. Grouping interaction

| Event | Finance behavior |
|-------|------------------|
| Grouped Dreamz line | `listUnitPrice` = `ProductSkuGroup.sellingPrice` |
| Higher-price band SKU | Different list; separate cart line |
| Group label snapshot | Show on invoice/party description when present |
| Negotiate | Does not change group.sellingPrice |

---

## 11. Testing

### Unit

- `negotiate-line-math`: %→amount, discount &gt; gross reject, zero price reject, below-cost warn flag  
- `invoice-order-pricing`: list snapshot + discount into tax totals  
- Place policy: customer cannot pass negotiate fields  

### Integration / staging

- Admin 4-line cart: edit unit + disc on 2 lines → place → invoices show list≠charged  
- Catalog/group list unchanged after place  
- Party hub shows both invoices  
- New cart for same customer starts at list again  
- Self-serve path unchanged  
- Payment claim + credit note still green  

---

## 12. Acceptance checklist (staging)

- [ ] Grouping Dreamz accepted first  
- [ ] Grouped product: list on draft = group sellingPrice  
- [ ] Admin edits unit price **and** discount on ≥2 lines; preview updates  
- [ ] Place → Order + InvoiceLine snapshots; catalog/group prices unchanged  
- [ ] Party hub: invoice history with list vs charged  
- [ ] Soft history: next bill defaults to list  
- [ ] Self-serve cannot negotiate  
- [ ] Purchase price never on customer bill/PDF  
- [ ] Finance sidebar modules usable (no dead Coming soon for in-scope pages)  
- [ ] Existing payments / CN / receivables paths green  
- [ ] §14 edges spot-checked  

---

## 13. Rollout

1. Migrate snapshots (F1) behind admin-only API fields.  
2. Ship create-order UI (F2) to staging.  
3. Party hub (F3) + invoice columns.  
4. Polish F4.  
5. Prod after §12.  

Optional env: `ADMIN_ORDER_NEGOTIATE=1` (default 1 on staging after F2).

---

## 14. Edge cases

| ID | Edge | Expected |
|----|------|----------|
| N1 | Charged below `purchasePrice` | **Allow + warn** in V1 |
| N2 | Zero / negative unit price | **Reject** |
| N3 | Discount &gt; line gross | **Reject** |
| N4 | Mid-flight catalog/group price change | Existing 409 / server list wins |
| N5 | Group deactivated after draft | Place OK if leaf valid; list from server at place |
| N6 | Self-serve sends negotiate fields | **403/400** |
| N7 | Unpaid invoice free edit | **Forbidden** for ordinary orders — void/reprice policy only. Unpaid bills from **Create bill** are editable (§18) |
| N8 | Tier 0% + negotiate | OK |
| N9 | Loyalty + negotiated discount | Both reduce taxable; document order (loyalty after negotiate or combine — match create-invoice today) |
| N10 | Wholesale multi-line | Out of V1 negotiate unless already covered; don’t break wholesale invoice |
| N11 | Multi-tab admin create | Per-tab cart negotiate state independent |
| N12 | Party hub with no invoices | Empty state, not error |
| N13 | Historical invoices without listUnitPrice | Show “—” for list; charged only |
| N14 | Percent + amount both filled | Prefer amount SoT; or last-edited wins — document in UI |
| N15 | CREDIT limit warn on place | Existing warn/gate; negotiate doesn’t bypass credit policy |

---

## 15. Non-goals (repeat)

Sticky client price (V2), e-Invoice/e-Way, payment gateway, hard credit block, bank CSV/OFX, CN GST reverse without CA, analytics spam, WhatsApp AI — [../finance-deferred.md](../finance-deferred.md).

---

## 16. Definition of done

- [context.md](./context.md) decisions implemented  
- F1–F5 green on staging  
- Grouping dependency satisfied  
- No sticky pricing sneak-in  
- Deferred PDF items still deferred unless explicitly reopened  

---

## 17. Open points (resolved for V1)

| Topic | V1 call |
|-------|---------|
| Soft vs sticky history | **Soft (A)** |
| Unit + discount | **Both** |
| When to edit | **Before place** (primary); Create bill bills also while unpaid |
| Who | **Admin only** |
| Full admin finance | **Yes** — polish existing + spine features |
| Implement before grouping | **No** (docs OK parallel) |

Amend [context.md](./context.md) §3 in the same PR if product lead changes any of the above.

---

## 18. Create bill, GST profiles, and extra items

Full reference: [billing.md](./billing.md). Web and mobile follow-ups: [client-followups.md](./client-followups.md).

| Area | Behavior |
|------|----------|
| Create bill | `/finance/bills/new` saves one order (`isBill`) and one invoice in a single transaction |
| Edit bill | `/finance/bills/[id]/edit` while unpaid. Money changes post only the difference to ledger and journal |
| Pricing | Same pipeline as §4.2 through `computeNegotiatedOrderLine` and `calculateInvoiceTotals` |
| GST profiles | `/finance/taxes`; `GstProfile` + optional `LensProduct.gstProfileId` |
| Extra items | `/inventory/extra-items`; `ExtraItem`, `ExtraItemStockMovement`, `OrderExtraItemLine` |
| Returns | Bill returns name a specific lens power or extra item line and credit that line's amount |

Schema: `prisma/migrations/20261228180000_admin_billing`. Code: `app/lib/billing/`, `app/lib/extra-items/`, `app/lib/finance/gst-profiles.ts`, `components/billing/`.
