# Stock management & procurement

Admin **stock** + **purchase order** plan — **Products & catalog parent** at the center, live family matrix, quantity on the **deepest cell** (variant + exact SPH + CYL).

Product master (attributes + parents + variants + matrix): see [`../product-catalog/`](../product-catalog/).  
Raw client feedback notes: [`../stock-management-notes.md`](../stock-management-notes.md).  
Earlier PO task tracker: [`../remaining-work.md`](../remaining-work.md) → RW-08 (keep PO *rules*; identity follows this plan).

| Document | Audience | Purpose |
|----------|----------|---------|
| [CLIENT-PLAN.md](./CLIENT-PLAN.md) | Client + product | Stock + PO experience: modules, UI, flows, rules, acceptance (**handoff for approval**) |
| [CLIENT-FOLLOW-ONS.md](./CLIENT-FOLLOW-ONS.md) | Client + product | Agreed points for **Orders / Returns / Finance** — after stock |
| [DEVELOPER-GUIDE.md](./DEVELOPER-GUIDE.md) | Engineers | What exists today, what to build/change, schema, APIs, phases |
| [STOREFRONT-CATALOG-AND-NAV-SPLIT.md](./STOREFRONT-CATALOG-AND-NAV-SPLIT.md) | Engineers (handoff) | **Slice:** sidebar split; **Storefront Catalog** (attribute filters + pin/exclude); Stock Matrix rename; shop browse cutover (admin + web + mobile) |
| [POWER-WISE-INVENTORY.md](./POWER-WISE-INVENTORY.md) | Engineers (handoff) | **Slice (admin only):** parent cards → range+axis sheets → read-only catalog matrix (`OH / R / Av / Bl` one line) + Excel/PDF |
| [STOCK-DASHBOARD.md](./STOCK-DASHBOARD.md) | Engineers (handoff) | **Slice (admin only):** stat cards + tabbed parent tables (Top shortage active, Top selling disabled) → variant sheets → Available-only matrix (`x` per cell) |
| [STOCK-TRANSACTIONS.md](./STOCK-TRANSACTIONS.md) | Engineers (handoff) | **Slice (admin only):** tabbed page — Transaction Ledger (per-leaf movements + product name + Excel/PDF export) + Operation Audit (session-level events: freeze, bulk adjust, check session, import) |

**Doc process:** CLIENT-PLAN / DEVELOPER-GUIDE / FOLLOW-ONS stay the long-lived contracts but will be **revised slice-by-slice** as Storefront, Power-wise, and later Stocks work land. **Implementers and AI: do not rewrite those originals in feature PRs** — follow the slice handoff doc; syncing the originals is the doc owner’s job.

**Nav / Storefront (locked Nov 2026 — see Storefront doc):**
- Admin nav splits into **Stocks** · **Procurement** · **Inventory**.
- **Storefront Catalog** (under Inventory): customer-facing cards = **hybrid attribute filters + pin/exclude**; no product create on Storefront; no legacy coating-tab CRUD. Products & catalog + Attributes remain SoT.
- Today’s matrix hub is labeled **Stock Matrix** (ops stock — not merchandising).

**Power-wise (locked Nov 2026 — see Power-wise doc):**
- Admin-only 3-level browse: stock parent cards → **range+axis sheets** (same grouping as Products / Stock Matrix) → read-only four-state matrix with cells as **one line** `OH / R / Av / Bl`; Excel/PDF; no Run reorder / no threshold edit on this screen.

**Stock Dashboard (locked Nov 2026 — see Stock Dashboard doc):**
- Admin-only 3-level browse: stat cards + tabbed parent tables (Top shortage active, Top selling disabled v1) → **range+axis sheets** → Available-only matrix (`x` per cell, missing → `0`, cross ×, read-only, no export/links); reuses Power-wise backend; no Run reorder move.

**Stock Check & Adjustment (locked Nov 2026 — see Stock Check-Adjustment doc):**
- Admin-only shared filter-card/parent-list → **range+axis sheets** → matrix. Stock Check: Available/blank (`x / _`) + freeze batch + Excel/PDF (no import). Stock Adjustment: Available + editable on-hand + single/bulk row-column select + one reason per save + Excel import/export; audited per leaf; finance deferred.

**Stock Transactions & Audit (locked Nov 2026 — see Stock Transactions doc):**
- Admin-only tabbed page: (1) Transaction Ledger — per-leaf movements + product name column + Excel/PDF export; (2) Operation Audit — session-level events (freeze, bulk adjust, check session, import) with action/actor/date filters + export. Reuses existing ledger API; audit via new table (Option A) or aggregate (Option B).

**What we build on (locked — stock qty):**
1. **Stock Matrix**: Catalog parent cards with live stock indicators → full **2D Excel power matrix** with **Current / Threshold / Target** (missing stock displays `0`).
2. **Admin Procurement Cart**: Collects power shortages across multiple products into an internal purchase cart, grouped by supplier into multi-product POs.
3. **How stock moves:** receipt, adjustment / stock check, reserve / release, pack deduct, return / reversal — always audited. No free-edit quantity.
