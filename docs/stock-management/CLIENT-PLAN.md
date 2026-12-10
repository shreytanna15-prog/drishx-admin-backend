# Stock management & procurement — Client plan

**Document type:** Stock + purchase order plan  
**Surface:** Admin panel (primary)  
**Status:** Synced to **shipped admin code** (client green-flag Mar 2026). Residual polish (e.g. Transactions Audit tab / export) can follow without reopening identity.  
**Depends on:** [Product catalog](../product-catalog/CLIENT-PLAN.md) — **parent + variants + family power matrix**  
**Related (later modules):** [CLIENT-FOLLOW-ONS.md](./CLIENT-FOLLOW-ONS.md)  
**Detailed screen specs:** slice docs in this folder (Storefront, Power-wise, Dashboard, Check/Adjustment, Transactions)

This plan describes the **finished** stock and procurement experience as implemented.  
**Product catalog** defines parents, variants (SKU / name / price), and the power matrix layout.  
**Stock** puts live quantity on each **matrix cell** — the deepest pin-point under a variant.  
**Storefront Catalog** (under Inventory) is merchandising only — customer shop cards — not stock qty.

### What we build on (locked)

| Layer | Meaning |
|-------|---------|
| Product master + matrix layout | Products & catalog (parent + power-range variants + family sheets) |
| Live Current / Threshold / Target | **Stock Matrix** hub + `/inventory/stock-matrix/[id]` — Threshold and Target **editable** (Current stays read-only). Products & catalog parent detail stays setup / read-only for stock. |
| Where quantity lives | One stock cell = **this variant + this SPH + this CYL** |
| Merchandising cards | **Storefront Catalog** — attribute filters + pin/exclude over `LensProduct` parents; shop browse on web/mobile |

Older separate stock grids and old lens product lists are **not** the design for new work. The **cross power** rule (full +SPH / −CYL grid; invalid cells shown as disabled ×) is already on the catalog matrix and carries into stock automatically.

---



## 1. Goal

1. Treat each **catalog parent** as the stock hub (open product → **live** family power matrix).
2. Hold quantity on the **deepest leaf**: one **variant** + one exact **SPH** + one exact **CYL** (axis / ADD / eye already come from that variant).
3. Move stock only through **controlled, audited events** (never free-edit quantity):
  - **Warehouse inbound / correction:** purchase receipt (accepted qty) and stock adjustment / physical stock check  
  - **Order-linked:** reserve and release; **pack deduct** when stock leaves for an order; return / reversal when an order is cancelled or modified after stock was held or deducted (full cancel/modify UX may sit in Orders; stock effects are required here)
4. Run **purchase orders** from reorder needs through receive → confirm → close — always against that same deepest leaf.
5. Track **on hand, reserved, available, blocked** clearly; prevent invalid negative available.
6. Keep a **full audit trail** for every stock change.
7. Give Admin a clear **Stocks / Procurement / Inventory** area (dashboard, power-wise, stock matrix + Run reorder, transactions, receipts, adjustments, stock check, storefront, reports).

Shop / mobile **browse** already uses Storefront cards; buy/detail/cart on new stock leaves can follow ([CLIENT-FOLLOW-ONS.md](./CLIENT-FOLLOW-ONS.md)).

---



## 2. In scope / out of scope



### In scope

- Live **Stock Matrix** (same family-aware sheets as catalog): Current / Threshold / Target per cell (Current not free-edited); hub **Run reorder**  
- **Stock leaf** per variant × SPH × CYL (lazy: cell can show 0 until first receipt or adjustment)  
- **Power-wise Inventory** (3-level read-only On-hand / Reserved / Available / Blocked + Excel/PDF)  
- **Stock Dashboard** (KPI cards + top-shortage drill → Available-only matrix)  
- **Storefront Catalog** (customer-facing cards; hybrid filters + pin/exclude)  
- **Purchase Orders** (create → review → approve → sent → receive → confirm → close)  
- **Purchase Receipts** (import receipt Excel + bill → side-by-side vs PO → summary short/extra → Confirm posts accepted qty to sellable stock)  
- **Stock Adjustments** (matrix browse + single/bulk cell edit + Excel import of Check workbook)  
- **Physical stock check** (sheet freeze cart → export Available/Counted → staff count → import on Adjustment)  
- **Count freeze** on leaves in an open count session  
- **Reserved / available / blocked**; pack deduct; reserve/release; return/reversal stock effects; pick-short discrepancy  
- **Stock Transactions** ledger covering receipt, pack, reserve/release, adjustment, return/reversal  
- **Reorder Rules** + manual **Run reorder** (Stock Matrix hub) → consolidated queue → PO (available stock only)  
- Single warehouse (**Main**) for v1  
- Stock **reports** (movement, shortages, discrepancies)  
- **Audit trail** on every stock-affecting action  
- Respect catalog **attribute lock**: once a variant has stock or orders, parent attrs for that product must not be edited (create a new parent combo instead)



### Out of scope (this phase) — see [CLIENT-FOLLOW-ONS.md](./CLIENT-FOLLOW-ONS.md)

- Multi-location **Stock Transfers**  
- Full WMS (QC quarantine, put-away, pick paths as a warehouse system)  
- Free-edit quantity on any screen  
- Order modify / controlled reversal UX  
- Full returns accept/edit cycle UX (stock *effects* stay in rules below where noted)  
- Weighted average purchase cost (Finance)  
- Detailed live vs non-live shop checkout policy (Orders)  
- Customer website / mobile rewrite to new leaves  
- Auto-creating a PO without Admin approve  
- Redesigning legacy `/inventory/stock-matrix/legacy` — ops use **Stock Matrix** on catalog parents only  
- Full **Operation Audit** tab / ledger Excel export polish (optional next; ledger already ships)

---



## 3. Core concepts


| Concept                  | Meaning                                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Parent**               | Catalog product attrs: Family · Base · Material? · Index? · Coating? · Color? · Diameter? · Progressive type? (only Family + Base required). No SKU on the parent. |
| **Variant**              | Sellable child: parent × power **range** × optional axis × optional ADD × optional eye — has **SKU**, name, price.                                                 |
| **Stock leaf (deepest)** | One matrix cell under a variant: **variant + exact SPH + exact CYL**. Axis / ADD / eye are already on the variant — do not duplicate them on the leaf.             |
| **On hand (current)**    | Physical quantity in system for that leaf                                                                                                                          |
| **Reserved**             | Held for orders (not free to sell again)                                                                                                                           |
| **Available**            | On hand − reserved − blocked (used for reorder and new live sales)                                                                                                 |
| **Blocked**              | Temporarily unavailable (e.g. pick discrepancy until Admin adjusts)                                                                                                |
| **Matrix**               | Same family-aware stacked sheets as catalog (SV / KT / V2); each covered cell shows **Current / Threshold / Target**                                               |
| **Purchase receipt**     | Import what arrived vs PO; only **Confirm Receipt** adds **accepted** qty to on hand                                                                               |
| **Stock adjustment**     | Controlled ± change with reason + audit (Admin, or after stock check)                                                                                              |
| **Stock check**          | Physical count session: Employee enters counted qty; Admin verifies                                                                                                |
| **Reserve / release**    | Order holds available; cancel or unpick releases reserve                                                                                                           |
| **Pack deduct**          | On hand decreases when stock is packed / issued for an order                                                                                                       |
| **Return / reversal**    | Stock returned after cancel-after-pack, return accept, or controlled order reversal                                                                                |


```
Attributes → Parent (attrs)
                 │
                 ▼
           Variants (range + axis? + ADD? + eye? + SKU)
                 │
                 ▼
        Matrix cells = stock leaves
          (this variant · this SPH · this CYL)
          on hand / reserved / available / blocked
                 │
  ┌──────────────┼──────────────┬────────────────┐
  ▼              ▼              ▼                ▼
Purchase     Stock check /   Order reserve    Pack deduct
receipt      adjustment      + release        + return/reversal
(Confirm)    (audited)       (available)      (on hand)
  │              │              │                │
  └──────────────┴──────────────┴────────────────┘
                 ▼
        Stock leaf + audit trail
                 │
                 ▼
  Transactions · Reorder (on available) · Reports
```

**Why not “parent + SPH + CYL + axis + ADD + eye” as the stock key?**  
The variant already carries axis, ADD, eye, and the power range. Pinning **variant + SPH + CYL** is enough for one cell and avoids overkill. Two different variants = two separate stock piles even if numeric powers look similar.

---



## 4. Stock Management & Procurement modules

Admin sidebar groups: **Stocks** · **Procurement** · **Inventory**.

| #   | Module                     | Nav group | What Admin / staff does |
| --- | -------------------------- | --------- | ----------------------- |
| 1   | **Stock Matrix**           | Stocks | Parent **product cards** with live on-hand / available / reserved / active shortages. Opens that parent's live **2D Excel matrix** (Current / Threshold / Target). Hub hosts **Run reorder** and Active-shortages filter. |
| 2   | **Power-wise Inventory**   | Stocks | 3-level browse: stock parent cards → range+axis sheets → read-only **On-hand / Reserved / Available / Blocked** (`OH / R / Av / Bl`) + Excel/PDF. Not for Threshold/Target edit. |
| 3   | **Stock Dashboard**        | Stocks | KPI cards + **Top shortage** table (Top selling tab placeholder). Drill → Available-only matrix. |
| 4   | **Stock Adjustments**      | Stocks | Same find-flow as Check: filter → parent → sheets → matrix. Edit on-hand (single / bulk) with reason; import Stock Check Excel. |
| 5   | **Stock Checks**           | Stocks | Freeze cart (sheet-scoped) → export Available/Counted workbook → staff fills Counted → verify / import on Adjustment. |
| 6   | **Stock Transactions**     | Stocks | Ledger of catalog movements (type / date / SKU filters). |
| 7   | **Storefront Catalog**     | Inventory | Customer-facing cards (filters + pin/exclude). Not stock qty. |
| 8   | **Products & catalog** / **Attributes** | Inventory | Create/edit parents, variants, attribute masters (SoT). |
| 9   | **Procurement Cart / Queue**| Procurement | Consolidates shortages and manual power picks into supplier draft POs. |
| 10  | **Purchase Orders**        | Procurement | Vendor PO lifecycle (Create → Approve → Sent → Receive → Confirm Receipt). |
| 11  | **Suppliers**              | Procurement | Supplier management, payment terms, vendor contacts, and **product title → catalog maps** (see [SUPPLIER-CATALOG-MAPPING.md](./SUPPLIER-CATALOG-MAPPING.md)). |
| 12  | **Stock Reports**          | (as provisioned) | Movement, shortages, and aging reports. |

---

### 4.1 Stock Matrix: Product Cards & 2D Matrix Entry

**Stock Matrix** is the operational stock hub (not Storefront merchandising):
1. **Product Cards** (`/inventory/stock-matrix`):
   - Each card = catalog parent (e.g. *Single Vision 1.56 Blue Cut*).
   - Live metrics: **Total On Hand**, **Total Available**, **Reserved**, **Active Shortages**.
   - Hub actions: **Run reorder** (confirm dialog) and Active-shortages-only filter.
2. **One-Click Matrix Drilldown** (`/inventory/stock-matrix/[id]`):
   - Live **Current / Threshold / Target** per cell; bulk select for Threshold/Target; Add to Cart into Procurement Cart.
   - Never-stocked valid cells show **Current: 0** (never omitted).
   - Cross `allowed: false` cells stay disabled ×.

### 4.2 Procurement Cart: Multi-Product Purchase Creation

Admins do not order one product at a time. A real supplier purchase order involves multiple products, variants, and dozens of power combinations simultaneously.

1. **Procurement Cart / Shortage Queue**:
   - Acts as an **internal purchase cart** for the warehouse manager.
   - Collects needs from:
     - Automated **Reorder Runs** (where available $\le$ threshold).
     - Order-fulfillment shortages (customer ordered powers not in stock).
     - **Manual Matrix Picking**: Admin browsing a product matrix can add specific powers directly into the Procurement Cart.
2. **Consolidation by Supplier**:
   - Items in the cart are grouped by **Supplier**.
   - Admin selects a supplier and generates **one consolidated Purchase Order** containing diverse products (e.g. 15 powers of Single Vision + 8 powers of Blue Cut + 4 powers of Kryptok).
3. **Execution**:
   - Converted into a single PO document with multi-line power items.
   - Sends PO (Excel/PDF) $\rightarrow$ Locks powers as **Incoming** $\rightarrow$ Receives delivery with side-by-side reconciliation $\rightarrow$ Confirms accepted stock directly into each product's matrix cells.

---



## 5. How stock moves (controlled events only)

Quantity is **never** a simple editable field. Every change is an audited event against a **stock leaf** (variant + SPH + CYL).

### 5.0 Event types


| Event                              | Typical effect                                                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Purchase receipt (Confirm)**     | On hand ↑ (accepted qty only); becomes sellable                                                                               |
| **Stock adjustment / stock check** | On hand ↑ or ↓ with reason                                                                                                    |
| **Reserve**                        | Reserved ↑, available ↓ (on hand unchanged)                                                                                   |
| **Release**                        | Reserved ↓, available ↑ (e.g. cancel before pack)                                                                             |
| **Pack deduct**                    | On hand ↓ when stock is issued for the order                                                                                  |
| **Return / reversal**              | On hand ↑ (or reserved adjusted) when goods/commitment come back after cancel-after-pack, return accept, or controlled modify |


Warehouse **inbound / correction** paths are receipt + adjustment/stock check.  
**Order-linked** paths (reserve, pack, return/reversal) are required stock behaviour; full order-modify screens may live under Orders ([CLIENT-FOLLOW-ONS.md](./CLIENT-FOLLOW-ONS.md)).

### 5.1 Purchase receipt (import Excel → compare to PO → update stock)

```
PO open / sent (list of stock leaf + ordered qty)
    → Receive shipment
    → Upload Supplier Bill + Power-wise Excel (receipt data)
    → Validate
    → Reconcile side by side with PO
         (this leaf: ordered vs received → match / short / extra)
    → Summary: shorts, extras, mismatches (reconcile report)
    → Accept / reject lines as needed
    → Confirm Receipt  (= “update stock” for accepted qty)
    → On hand += ACCEPTED only → sellable for customers
```

- Import is **against the PO**, not a free overwrite of all stock.  
- Side-by-side shows ordered vs received per stock leaf (variant SKU + SPH/CYL, plus axis/ADD/eye from the variant when present).  
- Rejected quantity does **not** enter stock.  
- Upload / validate / reconcile do **not** post stock. Only **Confirm Receipt** does.



### 5.2 Stock adjustment (Admin)

Used when stock was entered wrong, wrong power was used, damage/loss, or after a verified stock check.


| Field               | Example                                                                                |
| ------------------- | -------------------------------------------------------------------------------------- |
| Leaf                | Variant SKU `PG-BR-1P56-KT-HC-GREEN-…` · SPH −2.00 / CYL −0.50 (axis/ADD from variant) |
| Current (system)    | 20                                                                                     |
| Counted / new       | 18                                                                                     |
| Reason              | Physical count discrepancy / wrong entry / wrong power correction                      |
| Quantity adjustment | −2                                                                                     |
| Resulting balance   | 18                                                                                     |


**Audit (required):** who submitted, who approved (when applicable), when, before/after balance, reason.  
Wrong-power correction is still an audited adjustment (correct the wrong leaf and/or the right leaf) — not a silent edit.

**Bulk adjustment:** allowed through procurement receive (many leaves) and through manual adjustment **with proper provisioning** — never a free spreadsheet overwrite of live qty without reason.

### 5.3 Physical stock check (freeze cart → Excel → Adjustment)

Shipped admin flow (see [STOCK-CHECK-ADJUSTMENT.md](./STOCK-CHECK-ADJUSTMENT.md)):

```
Admin stages range+axis sheets in Freeze cart
    → Freeze creates OPEN session(s) for those sheet leaves
    → Export shared Available / Counted workbook (Excel; PDF companion)
    → Staff fills Counted offline (Available is the live reference column)
    → Admin verifies / completes freeze
    → Import workbook on Stock Adjustment (sheet-scoped) → diffs become audited adjustments
    → Session RESOLVING → VERIFIED (or CANCELLED)
```

Blind employee API (no system qty in employee responses) remains part of the rules where that role is used. Matrix Check UI shows Available + blank Counted for the export roundtrip.


---



## 6. Quantity rules (available, reserved, blocked)



### 6.1 Definitions


| Quantity      | Rule                                                       |
| ------------- | ---------------------------------------------------------- |
| **On hand**   | Physical in warehouse (system current)                     |
| **Reserved**  | Committed to orders                                        |
| **Blocked**   | Held from sale until Admin clears discrepancy / adjustment |
| **Available** | On hand − reserved − blocked                               |


**Reorder** uses **available only** (does not include reserved or blocked).

### 6.2 Prevent negative available

Example: on hand 10, reserved 8 → available 2.  
Admin must **not** be allowed to adjust −5 (would break reserved stock). Adjustments that would make available < 0 are rejected and reviewed.

### 6.3 Pick finds less than reserved (discrepancy)

Example:


|                         | Qty |
| ----------------------- | --- |
| Ordered                 | 8   |
| Available at order time | 6   |
| Reserved                | 6   |
| Pending shortage        | 2   |
| Employee picks / finds  | 4   |


- Record picked **4**; **2** go to **discrepancy / blocked** (unavailable).  
- Order shortage is recalculated.  
- When Admin investigates and adjusts:  
  - If stock is found → clear block and make available / re-reserve as needed.  
  - If not found → stock adjustment reduces on hand; block cleared with audit.



### 6.4 Count freeze

During an open **stock check** for selected leaves:

- No receipt confirm, other adjustment, or reserve change that would alter those leaves.  
- After count completes and any adjustment is applied → resume normal operations.

---



## 7. Product matrix (live stock)

**Where:** **Stock Matrix → open a parent** (`/inventory/stock-matrix/[id]`). Same family-aware sheets as Products & catalog. Catalog parent detail stays **setup / read-only** for live triad editing.

**Header:** Parent attribute summary (Family · Base · Material? · Index? · Coating? · Color? · Diameter? · Progressive type?) + list/summary of variants (SKU / range / axis / ADD / eye). Parent has **no** single SKU.

**Grid:** Same **family-aware stacked sheets** as the catalog matrix (not one flat table only):


| Family | Sheets (stacked)                     | What each cell means                                      |
| ------ | ------------------------------------ | --------------------------------------------------------- |
| **SV** | SPH × CYL                            | this variant + SPH + CYL                                  |
| **KT** | Sphere → CYL+Axis → Compound → Cross | variant already has axis + ADD; cell adds SPH + CYL       |
| **V2** | Same sheet kinds; RE then LE blocks  | variant already has axis + ADD + eye; cell adds SPH + CYL |


Power steps stay **0.25** from the variants’ ranges. Empty sheets are omitted. Layout matches catalog: left labels; **one sheet per axis** (largest first); SPH/CYL ordered by absolute size (sign is display only); Compound / Cross rows **CYL first**.

**Cross power (same as catalog):** On Cross sheets, Admin still sees the full +SPH / −CYL grid (like the warehouse sketch). Combinations that break the cross rule (cylinder must be at least **0.25** stronger than sphere) are **disabled** — marked ×, no Threshold/Target boxes, and **not** a stock cell. Valid cells use the three values below.


| Cell          | Meaning                                                  |
| ------------- | -------------------------------------------------------- |
| **Current**   | On hand for that cell — **not** typed freely             |
| **Threshold** | Reorder min (editable with permission)                   |
| **Target**    | Desired level after replenish (editable with permission) |


Below threshold → highlight. Sticky headers for large sheets.  
If a valid cell has never received stock yet → Current shows **0** until first receipt, adjustment, or threshold/target save.  
Disabled cross cell → no stock and no reorder settings.

---



## 8. Purchase order & reorder flow

PO lines, receive lines, reorder rules, and Run reorder all target the **same deepest leaf** (variant + SPH + CYL). UI may show parent attrs + variant SKU + power + axis/ADD/eye for clarity.

```
Reorder rules (threshold / target per stock leaf)
        │
        ▼
 Manual Run reorder → consolidated requirements queue
        │  (only leaves still short; skip leaves already on open PO)
        ▼
 Admin selects leaf + supplier → Create PO
        │  (qty/items editable before approve)
        ▼
 Review → Approve → PO OPEN / Sent
        │
        ▼
 Receive → Validate → Reconcile (accept/reject)
        │
        ▼
 Confirm Receipt → on hand += accepted only
        │
        ▼
 Close outstanding (reason) if needed → PO CLOSED
        │
        ▼
 That leaf may enter reorder again
```



### 8.1 Reorder calculation (locked)

Per **stock leaf**:


| Term          | Formula / meaning                                                 |
| ------------- | ----------------------------------------------------------------- |
| **On hand**   | Physical quantity                                                 |
| **Reserved**  | Held for orders                                                   |
| **Blocked**   | Discrepancy / held back                                           |
| **Available** | On hand − reserved − blocked                                      |
| **Threshold** | Reorder trigger (min)                                             |
| **Target**    | Desired level after replenishment                                 |
| **Incoming**  | Outstanding qty on an **open** PO for this same leaf (not closed) |


**Do not count reserved twice:** reserved is already removed when computing **available**. Never add reserved again into “qty to buy.”

**Suggested need (when a new requirement is allowed):**

```
required = max(0, target − available − incoming)
```

**When does Run reorder raise a new requirement?**

1. If this leaf already has an **open PO** → **do not** create another PO / PR for that leaf. Still show the leaf (or a “already on PO” view) with **Incoming**.
2. Else if **available ≤ threshold** → candidate; set **required** as above (incoming is usually 0 if no open PO).
3. **Unreserved customer shortage** = order qty still needed that was **never reserved**.
  - May appear on the consolidated queue as demand context / priority.  
  - When computing buy qty:  
  `required = max(0, target − available − incoming, unreservedShortage − incoming)`  
  - Do **not** add reserved into that max.  
  - If an open PO already exists → still **no second PO**; shortage waits on that PO (or Admin edits the open PO).

**Worked example**


| Field               | Value             |
| ------------------- | ----------------- |
| On hand             | 20                |
| Reserved            | 8                 |
| Blocked             | 2                 |
| Available           | 10 (= 20 − 8 − 2) |
| Threshold           | 12                |
| Target              | 30                |
| Incoming on open PO | 10                |


- Available (10) ≤ threshold (12) → looks short.  
- Open PO already covers **incoming 10** → **no new PO**.  
- UI must show **Incoming: 10**.  
- If there were **no** open PO: `required = max(0, 30 − 10 − 0) = 20`.



### Hard rules

1. **Manual** Run reorder — no silent auto-PO.
2. **One consolidated reorder queue**; Admin picks lines + supplier.
3. Day 1: 10 leaves short → PO. Day 2: 2 *new* leaves short → new PR/PO lines only for those 2 (leaves already on an **open** PO are not duplicated).
4. Draft PR/PO: quantity and items **editable before approve**.
5. Stock truth is the **leaf**; range/variant for display / bill consolidation / SKU label.
6. Matrix **Current** is not free-edited.
7. Open PO for a leaf → **no second PO** for that leaf until closed; **always display incoming**.
8. Stock qty changes only via controlled events in §5. No free-edit quantity.
9. Reorder math uses **available** (+ incoming / unreserved shortage as in §8.1) — never double-count reserved.
10. Partial receive: Keep Open or **Close Outstanding** with reason.
11. Warehouse v1 = **Main**.
12. Parent attribute edit (if ever added) is **locked** once any variant under that parent has stock or orders.



### Create PO / Receive (UI intent)

Select stock leaves (via parent matrix and/or variant SKU + power) → Review → Approve; Receive → Upload → Validate → Reconcile → Confirm.  
Receive must support accept/reject for short, extra, and power mismatch lines.  
Stock Matrix shows **Current / Threshold / Target**; Power-wise shows **on hand / reserved / available / blocked**; PO / cart screens show incoming + catalog labels (parent attrs, variant SKU, SPH/CYL, axis/ADD/eye).

---



## 9. Data shape (plain language)

```
Parent (catalog attrs)
  └── Variant (range × axis? × ADD? × eye? · SKU · price)
        └── Stock leaf (SPH, CYL)
              ├── on hand, reserved, blocked, available
              ├── threshold, target
              └── audit via stock transactions

Count session (optional)
  └── Frozen leaves → employee counts → admin adjust → unfreeze

Purchase order
  └── Lines (stock leaf + qty)
        └── Receipts → accepted qty → on hand ↑

Stock adjustment / stock check
  └── ± qty + reason + actors → transaction
```

---



## 10. Admin navigation (shipped)

```
Stocks
  ├── Stock Dashboard
  ├── Power-wise Inventory
  ├── Stock Matrix          ← live C/T/Target + Run reorder
  ├── Stock Adjustments
  ├── Stock Checks
  └── Stock Transactions

Procurement
  ├── Procurement Cart
  ├── Purchase Orders
  └── Suppliers

Inventory
  ├── Storefront Catalog
  ├── Products & catalog
  └── Attributes
```

Returns & Replacements and order-side screens stay under Orders / CRM as today.  
Detailed IA: [STOREFRONT-CATALOG-AND-NAV-SPLIT.md](./STOREFRONT-CATALOG-AND-NAV-SPLIT.md).

---



## 11. What the system must support


| Area            | What Admin / staff can do |
| --------------- | ------------------------- |
| Product stock   | Stock Matrix: Current / Threshold / Target; edit Threshold / Target; bulk select; Add to Cart |
| Power inventory | Power-wise 3-level: on hand, reserved, available, blocked; Excel/PDF per sheet |
| Dashboard       | KPI cards; Top shortage → Available-only matrix |
| Storefront      | Cards with attribute filters + pin/exclude; shop browse on web/mobile |
| Stock check     | Freeze cart; export Available/Counted; verify; import diffs on Adjustment |
| Adjustments     | Matrix single/bulk edit with reason; negative-available guard |
| Transactions    | Ledger by type / date / SKU search |
| Reorder         | Rules on leaf; Run reorder on Stock Matrix hub per §8.1; consolidated queue; no second open PO |
| Purchase orders | Draft (editable) → approve → sent; close outstanding |
| Receipts        | Upload Excel; side-by-side vs PO; short/extra summary; accept/reject; confirm (accepted only → sellable stock) |


---



## 12. Phased delivery


| Phase   | Outcome | Status |
| ------- | ------- | ------ |
| **S1**  | Live Stock Matrix (Current / Threshold / Target) per variant + SPH + CYL | **Shipped** |
| **S2**  | Stock Adjustment + audit movements + negative-available guard | **Shipped** |
| **S2b** | Stock Check freeze + Excel roundtrip + Admin verify | **Shipped** |
| **S3**  | POs / Confirm Receipt → catalog stock leaf (accepted only) | **Shipped** |
| **S4**  | Dashboard, Power-wise, reserved/blocked, Run reorder on Stock Matrix | **Shipped** |
| **S5**  | Reports + polish; pick-discrepancy blocked flow | **Mostly shipped** (reports/polish can continue) |
| — | Storefront Catalog + nav split + shop browse | **Shipped** (buy/detail on new leaves = follow-on) |


Transfers / multi-location after Main warehouse is solid.  
Order/returns/costing follow-ons: [CLIENT-FOLLOW-ONS.md](./CLIENT-FOLLOW-ONS.md).

---



## 13. Acceptance

Client green-flagged current admin code (Mar 2026). Checklist remains the contract for regressions:

- [x] Stock Matrix shows Current / Threshold / Target on covered cells; Current not free-edited  
- [x] Stock leaf identity is **variant + SPH + CYL** (axis/ADD/eye via variant)  
- [x] Confirm Receipt posts only **accepted** qty after side-by-side PO vs Excel reconcile + summary  
- [x] Rejected receipt qty does not enter stock  
- [x] Stock also moves via reserve/release, pack deduct, and return/reversal events (audited); no free-edit qty  
- [x] Stock check freeze + Counted export/import path; adjustments audited  
- [x] Leaves in an open count session are frozen until complete  
- [x] Adjustment cannot drive available below zero when reserved exists  
- [x] Pick short → blocked/discrepancy until Admin adjusts  
- [x] Reorder uses §8.1 formula; reserved not double-counted  
- [x] Open PO → no second PO for that leaf; **Incoming** visible where wired  
- [x] Consolidated queue; draft PO editable before approve  
- [x] Movement ledger for stock changes  
- [x] Single Main warehouse in v1  
- [x] Storefront cards + nav split (shop browse); parent attr lock when edit exists per catalog plan

---



## 14. Open points (non-blocking)

1. During a stock check: freeze **all** powers under that parent, or only the powers listed on the count sheet?
2. Final receive Excel columns (must clearly show variant SKU + SPH / CYL). Supplier marketing titles resolve via **Product maps** (`product` + sph + cyl when alias is MAPPED) — see [SUPPLIER-CATALOG-MAPPING.md](./SUPPLIER-CATALOG-MAPPING.md).
3. Send PO by email for real vs temporary stub.
4. When shop / mobile should start using the new stock cells.
5. On Run reorder: show cells that already have an open PO (read-only + incoming), or only show them on PO / power-wise screens?
6. If two variants’ ranges look similar on the parent matrix, each cell must still belong to the correct **variant** (separate stock piles — never one shared pile).

