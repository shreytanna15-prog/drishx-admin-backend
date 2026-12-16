# PHASE-F — Satellites (labels, alternate power, cancel polish, dual-read GST **display**)

**Status:** Done (code) — catalog alternate NA/accept; dual-read labels; cancel restore wiring; staging satellites pending Gate 3  
**Depends on:** PHASE-A minimum; complete after B–E as items unblock  
**Repos:** mainly `drishx-admin-backend` (+ client display helpers)  
**Read:** [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md), [ACCEPTANCE-EDGE-CASES.md](./ACCEPTANCE-EDGE-CASES.md), [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md)

---

## Goal

Everything that still assumes **legacy lens identity** after the main cutover — dual-read labels, alternate power, cancel/fulfillment polish, reports — without redesigning UX or **finance**.

**Finance deferred (do not redesign here):** pair/piece money, tax **formula**/HSN master redesign, invoice amount model, WAC.  
**Still in F:** invoice/order **line labels** must not go blank for catalog-only orders; keep calling today’s tax helper with a **minimal dual-read / interim name map** so place does not break. Full GST SoT = later finance project.

---

## Workstreams

### 1. Order list / detail / PDF / notifications

- Serializers include `lensProductPower.variant` (+ product) when power id set  
- Admin + customer UIs: human names + powers  
- Invoice **description** from catalog name when legacy FKs null  
- Activity messages use catalog labels  

**Files:** `admin-orders.ts`, order serializers, `create-invoice-from-order.ts`, web/mobile display helpers  

### 2. GST / HSN — interim only

- Today: `resolveProductTax` matches `CatalogProductLine` by name  
- **This program:** ensure catalog orders still resolve *something* (interim map: catalog product/variant display name → existing line, or pass-through that does not NPE)  
- **Later finance program:** real HSN/tax SoT on catalog — not blocking cutover UX  
- Document interim map in PR notes if used  

### 3. Alternate power

- Suggest/accept keyed on `lensProductPowerId`  
- Distance / nearest rules on catalog leaves  
- Legacy-only path deprecated for **new** orders  

**Files:** `alternate-power-workflow.ts`, related APIs  

### 4. Returns / modification

- Return items + modification requests for new orders carry power id  
- Stock return movements hit catalog leaf  
- Prefer new order over silent edit (CLIENT-FOLLOW-ONS §3) — no UX redesign  

### 5. Cancel / reserve / procurement (must be complete)

Align with PRESERVE §6 and CLIENT-FOLLOW-ONS §2:

- `FOR UPDATE` cancel  
- Invoice cancel gate  
- Restore catalog stock  
- Cancel unallocated ORDER_SHORTAGE PRs only; leave PO-committed  
- Void txn / reverse loyalty / void unpaid invoice  
- Audit  

Verify end-to-end for catalog-power orders (catalog cancel restore + alternate catalog path shipped; staging Gate 3 still required).

### 6. Fulfillment polish

- Pick/pack catalog path only (no legacy double-decrement)  
- Delivery charge at pack  
- Warehouse hold / RX list classification unchanged for stockable catalog retail  

### 7. Reports

- Pending / order reports use catalog dimensions when power id present (`app/lib/reports/*`)  
- No NPE / mis-group  

### 8. Deprecation flags

- Flag or remove customer write paths to legacy lens place once C+E green  
- Keep **read** for historical rows forever in this program  
- Do **not** drop legacy tables  

---

## Out of scope

- Pair pricing / money / GST formula redesign  
- WAC UI (FOLLOW-ONS §5)  
- RX/colour feature cutover  
- Deleting legacy tables  
- Backfill all historical orders to power id  

---

## Done when

- [ ] Pure catalog order never shows blank product label in admin/customer/invoice  
- [ ] Interim GST path does not break catalog place (full tax SoT deferred)  
- [ ] Alternate power works on catalog orders  
- [ ] Cancel / release / procurement / pack checks pass ACCEPTANCE §G §H §J  
- [ ] Reports safe for catalog lines  
- [ ] Feature flag can roll back **new writes** without deleting data
