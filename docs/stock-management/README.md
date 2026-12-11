# Stock management & procurement

Admin **stock** + **purchase order** plan — **Products & catalog parent** at the center, live family matrix, quantity on the **deepest cell** (variant + exact SPH + CYL).

**Status (Mar 2026):** Client green-flagged the **current admin code**. Main contracts below are synced to that code. Slice handoffs remain the detailed UX specs; residual polish can land later without reopening identity or nav.

Product master (attributes + parents + variants + matrix): see [`../product-catalog/`](../product-catalog/).  
Raw client feedback notes: [`../stock-management-notes.md`](../stock-management-notes.md).  
Earlier PO task tracker: [`../remaining-work.md`](../remaining-work.md) → RW-08 (keep PO *rules*; identity follows this plan).

| Document | Audience | Purpose |
|----------|----------|---------|
| [CLIENT-PLAN.md](./CLIENT-PLAN.md) | Client + product | Stock + PO experience: modules, UI, flows, rules, acceptance |
| [CLIENT-FOLLOW-ONS.md](./CLIENT-FOLLOW-ONS.md) | Client + product | Agreed points for **Orders / Returns / Finance** — after stock |
| [`../orders/`](../orders/) | Engineers | **Orders cutover** onto catalog power leaf (phased; keep legacy data; finance deferred) |
| [DEVELOPER-GUIDE.md](./DEVELOPER-GUIDE.md) | Engineers | What exists in code today, schema, APIs, phases (S1–S5 shipped) |
| [STOREFRONT-CATALOG-AND-NAV-SPLIT.md](./STOREFRONT-CATALOG-AND-NAV-SPLIT.md) | Engineers | **Shipped:** sidebar split; Storefront Catalog; Stock Matrix rename; shop browse cutover |
| [POWER-WISE-INVENTORY.md](./POWER-WISE-INVENTORY.md) | Engineers | **Shipped:** parent cards → range+axis sheets → read-only `OH / R / Av / Bl` + Excel/PDF |
| [STOCK-DASHBOARD.md](./STOCK-DASHBOARD.md) | Engineers | **Shipped:** KPI cards + Top shortage → Available-only matrix drill |
| [STOCK-CHECK-ADJUSTMENT.md](./STOCK-CHECK-ADJUSTMENT.md) | Engineers | **Shipped:** Check freeze cart + Adjustment matrix + shared Excel roundtrip |
| [STOCK-TRANSACTIONS.md](./STOCK-TRANSACTIONS.md) | Engineers | **Shipped (ledger):** movement ledger as in code; Operation Audit / export polish optional next |
| [SUPPLIER-CATALOG-MAPPING.md](./SUPPLIER-CATALOG-MAPPING.md) | Client + engineers | Additive supplier title → catalog variant map (Phase 1 aliases; Phase 2 phrases suggest-only) |

**Doc process:** CLIENT-PLAN / DEVELOPER-GUIDE / FOLLOW-ONS are the living contracts and are **kept in sync with shipped code**. Slice docs stay the detailed handoffs for each screen. New UX changes: update the slice first, then sync these originals.

**Nav (shipped):**
- **Stocks** · **Procurement** · **Inventory** (three sidebar groups).
- **Inventory:** Storefront Catalog · Products & catalog · Attributes.
- **Stocks:** Stock Dashboard · Power-wise Inventory · Stock Matrix · Stock Adjustments · Stock Checks · Stock Transactions.
- **Procurement:** Procurement Cart · Purchase Orders · Suppliers.

**Shipped behaviour (locked stock qty):**
1. **Stock Matrix**: Catalog parent cards with live stock indicators → **2D Excel power matrix** with **Current / Threshold / Target**; **Run reorder** on the hub; missing stock displays `0`.
2. **Power-wise**: Walk-in / phone read-only four-state matrix (not the editable hub).
3. **Admin Procurement Cart**: Shortages across products → supplier-grouped multi-product POs.
4. **How stock moves:** receipt, adjustment / stock check, reserve / release, pack deduct, return / reversal — always audited. No free-edit quantity.
