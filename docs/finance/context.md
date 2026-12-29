# Finance V1 — context (read before planning or coding)

**Audience:** Engineers + AI agents starting a session on this program  
**Repos:** primarily `drishx-admin-backend` (admin panel); web/mobile only where payment claims / My Orders already exist  
**Companion plan:** [developer-plan.md](./developer-plan.md) — **full build guide** (DB snapshots, place pipeline, APIs, create-order + party hub wireframes, codebase DNA, tests, edges)  
**Inspiration:** Vyapar-style ops billing (parties, bills, cash, ledgers, reports) — behavior + full admin finance, not a pixel clone  
**Not this folder:** Client brochure  

---

## 1. Sequencing (hard)

```text
Product SKU grouping  →  Finance V1
docs/product-grouping/     this folder
```

**Implement finance after grouping** has staging acceptance for at least one same-price multi-range product.

Why:

- Customer list price on a grouped sell card is `ProductSkuGroup.sellingPrice` (members match).  
- Bills / order lines still resolve to `lensProductPowerId`; group supplies **label + starting list price**.  
- Negotiated per-line discounts sit **on top of** that list — not instead of catalog/group price SoT.  
- Admin matrix color regions (Excel) are grouping; they are **not** a finance price ladder.

Related: [../product-grouping/context.md](../product-grouping/context.md) (§1 client Excel, group `sellingPrice`, §4b sequencing).

Existing stack to extend (do not rewrite blindly): `app/lib/finance/*`, admin `/finance/*`, [../finance-deferred.md](../finance-deferred.md).

---

## 2. Why this exists

Client wants **full admin finance** (Vyapar-inspired), including:

1. Clear **selling** (customer) vs **purchase** (admin/cost) prices — already on variants; group adds sell-card list price.  
2. **Personalized billing before place:** if a customer asks for a discount, admin can lower **unit price and/or discount** on each line of that bill (e.g. 4 products → tweak any).  
3. **Customer billing history** for admin: party-style view of that customer’s invoices / payments / credits, including past negotiated amounts (“last time we gave them off”) — soft history, not sticky auto-price.

---

## 3. Locked decisions (do not reopen without product lead)

### Scope & surfaces

1. **V1 = full admin finance** — real modules, not “Coming soon” stubs.  
2. **Inspiration = Vyapar** for admin ops flows; shared brand tokens only where already used.  
3. Negotiated pricing is **admin only** (create-order / on-behalf). Self-serve web/mobile never set negotiated prices.  
4. Customer apps keep existing claims / My Orders; no new customer discount UI.

### Price SoT

5. Catalog: `LensProductVariant.sellingPrice` (customer list) + `purchasePrice` (admin cost).  
6. Grouped PDP: customer sees **`ProductSkuGroup.sellingPrice`** (see grouping docs).  
7. Negotiated bill does **not** rewrite catalog or group sell prices.  
8. Soft history (**A**): next admin bill starts again from list (`sellingPrice` / group sell price ± tier if any). Admin **sees** past invoices to decide manually.  
9. Sticky “last charged price for this SKU for this customer” = **V2**, out of V1.

### When / how to negotiate

10. **Primary:** admin create-order / on-behalf **before place** — edit lines, preview tax/total, then place → order + invoice inherit.  
11. Per line: support **both** final **unit price** and **discount** (amount and/or % as UX allows; persist enough for audit).  
12. Snapshot at place/issue: list/selling at that moment, final `unitPrice`, `discountAmount`, so party history can show list vs charged.  
13. **Secondary only:** narrow unpaid invoice recovery where existing void/reprice policy already allows — not a second full editor.  
13a. **Exception — Create bill:** bills made with **Finance → Create bill** (`Order.isBill`) are one multi-item order with one invoice. While the bill is unpaid, admin can edit it in the same bill editor. After any payment, credit note, or return, later changes go through returns and credit notes. See [billing.md](./billing.md).

### Modules (V1 direction)

14. Sales invoices + line negotiation + party history hub.  
15. Keep / complete existing: payment claims, receivables, credit notes, purchases/payables, expenses, reports, settings.  
16. Purchase price remains admin/cost; never on customer bill UI.  
17. **GST profiles** (Finance → Taxes): reusable HSN + GST rate. One default profile stays in sync with Finance Settings; a lens product may override it. Bills can switch profile or override HSN/rate per line, and the chosen values are snapshotted on the invoice line.  
18. **Extra items** (Inventory → Extra items): admin-only inventory for non-lens goods sold on bills. They have their own stock ledger and never appear in storefront, cart, or catalog APIs.

### Explicit non-goals (V1)

- Sticky client price engine (V2)  
- NIC e-Invoice / e-Way, payment gateway, hard credit block, bank CSV/OFX — see [../finance-deferred.md](../finance-deferred.md)  
- TCS, TDS, cess, reverse charge, tax-inclusive pricing — see [../finance-deferred.md](../finance-deferred.md)  
- CN GST reverse journal without written CA policy  
- Analytics dashboards / WhatsApp AI  
- Implementing before grouping acceptance (docs OK in parallel; code order = grouping first)

---

## 4. How grouping touches finance

| Grouping | Finance |
|----------|---------|
| Same-price multi-range → one sell card | Starting list for those lines = group sell price |
| Higher-power band, higher list price → other SKU | Different list; may be other lines on same bill |
| Matrix colors = coverage | Not a GST or discount feature |
| Leaf = stock/order identity | Invoice line still ties to leaf / order item |

---

## 5. Glossary

| Term | Meaning |
|------|---------|
| **List price** | Catalog or group selling price before negotiation |
| **Negotiated / personalized** | Admin override on this bill’s lines only |
| **Soft history** | Past bills visible; next bill not auto-filled from last deal |
| **Party view** | Admin customer hub: invoices, payments, credits, discount trail |
| **Purchase price** | Admin/cost on variant; not customer-facing |
| **Bill** | One multi-item order (`isBill`) with one GST invoice, created from Create bill |
| **GST profile** | Named HSN code + GST rate assigned to products or lines |
| **Extra item** | Admin-only non-lens stock item sold on bills |

---

## 6. Session checklist

1. Confirm **grouping staging acceptance** before writing finance code.  
2. Re-read §3 locked decisions + [developer-plan.md](./developer-plan.md) §§1–6 (DNA, schema, pipeline, APIs, wireframes).  
3. Prefer extending `Order` / `Invoice` / `InvoiceLine` + `create-invoice-from-order` over a parallel money model.  
4. Do not ship sticky client pricing under a “history” label.  
5. Negotiation UI lives on **admin create-order cart** (per line → per place); party hub on **client detail**.  
6. Multi-item bills, GST profiles, and extra items are described in [billing.md](./billing.md). Pending web/mobile work is in [client-followups.md](./client-followups.md).  

Then implement **F1→F5** from [developer-plan.md](./developer-plan.md).
