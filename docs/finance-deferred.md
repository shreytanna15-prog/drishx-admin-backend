# Finance & GST — deferred for client

**Finance V1 program (Vyapar admin, negotiated discounts, party history):** see [`docs/finance/`](./finance/) — **implement after** [`docs/product-grouping/`](./product-grouping/).

These items from the Finance PDF are **intentionally not built** in this delivery. Architecture leaves room to add them later without rewriting invoicing.

| Item | Why deferred | When to revisit |
|------|----------------|-----------------|
| NIC **e-Invoice** / **e-Way Bill** live APIs | Needs GST portal credentials, IRP integration, legal sign-off | After company GSTIN live + CA confirms filing process |
| **Payment gateway** (Razorpay etc.) | Client chose payment **claims** (UTR → admin confirm) | If customers should pay inside the app |
| **Hard credit-limit block** | Warn-only protects wholesale ops; block needs written credit policy | After credit limits are maintained on all customers |
| Bank statement **CSV / OFX import** reconciliation | Manual cash reconcile exists; bank file parse is a separate project | When accountant requests monthly bank match |
| Full **Chart of Accounts UI** / trial balance / journals for CA | Backend CoA + journal postings exist; no accountant UI | If a CA will work inside DrishX daily |
| Auto-approval threshold for tiny expenses | Approval queue exists; threshold is config polish | After expense volume is clear |
| **TCS** / **TDS** on invoices | Needs written CA policy on thresholds and posting | If the accountant requires it on bills |
| **Cess** | Not used on current lens or extra item sales | If a cess-bearing product is sold |
| **Reverse charge** | Not applicable to current sales flow | If CA identifies reverse-charge transactions |
| **Tax-inclusive pricing** | All prices are GST-exclusive today | If the business wants MRP-style inclusive prices |

## What shipped (summary)

- GST sales invoices (auto on order) with HSN/GST, place-of-supply, FY numbering, PDF
- Customer payment claims (web + mobile) + admin confirm
- Receivables / aging / customer ledger
- Credit notes with tax + AR reduction
- Purchase bills, payables, supplier payments
- Company / employee cash + no-bill expense approval (mobile submit)
- GST summary, HSN, power-wise reports
- Finance settings (company GSTIN, defaults)
- Admin Create bill, GST profiles, and extra items ([finance/billing.md](./finance/billing.md))

## Phase 1–4 integrity — deploy order (required)

`CreditNoteAllocation` and related client types must exist **before** the app that writes nested allocations is live. Wrong order causes runtime failures on credit approval.

1. **Migrate** (apply SQL, including `prisma/migrations/20261019120000_credit_note_allocation`):
   ```bash
   npx prisma migrate deploy
   ```
2. **Generate** Prisma Client (so `creditNoteAllocation` / nested `allocations.create` types exist):
   ```bash
   npx prisma generate
   ```
3. **Deploy** the application build that depends on those models.

Do **not** deploy the app before migrate + generate. Historical credit notes without allocation rows remain valid (no backfill).

## Remaining policy blockers (not implemented)

| Item | Status |
|------|--------|
| GST **credit-note reverse journal** (input tax / CN GST posting) | Deferred — needs written CA policy; do not invent |
| NIC e-Invoice / e-Way Bill, payment gateway, hard credit-limit block | See table above |
