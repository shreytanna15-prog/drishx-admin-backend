# DrishX — End-to-End Module Work Breakdown (Dec 23 + Dec 29 Meetings)

**Purpose:** Single consolidated, module-by-module backlog combining both client meetings ([2026-12-23](./meeting-notes/2026-12-23-catalog-grouping-billing.md) and [2026-12-29](./meeting-notes/2026-12-29-gst-inclusive-procurement-finance-mobile.md)), checked against current code (`eb985f4` → `54ecb61` + completed Admin Billing) and existing follow-up specs.  
**Target milestones:**
- **Jan 2, 2027:** Functional readiness review across **Admin Panel**, **Client & Employee Web Apps**, and **Mobile APK** + clean live database before Naman adds 50–60 products (`2–3 pairs` dummy stock each).
- **Jan 9–11, 2027:** **Bharat Mandapam, Delhi** trade fair stall (B2B demos via APK + live web URLs) & Chandni Chowk shop/warehouse launch.
- **Feb–Mar 2027 (V2):** Desktop integration, AI Center major tweaks, Marketplace, extra analytics/financial reports.

---

## Dependency Order & Status Summary

```text
Track 0: Git Save + DB Cleanup + Clients City Sort
   └─▶ Track 1: Product Catalog (Naming Layer + SV/KT Bugs + Inclusive GST Toggle)
          ├─▶ Track 2: Stock Management & Procurement
          ├─▶ Track 3: Finance (Busy-Aligned Ledger / CN-DN / Receivables / Payables / Expenses)
          └─▶ Track 4: Orders & Web/Mobile Apps (Range→Power→Cart + Order Sheet + Follow-ups)

Parallel / Independent: Track 5 — Landing Page Service Fix, Custom Domain DNS, Live Links & APK
```

| Track | Module | Repo(s) | Current Status |
|---|---|---|---|
| **Track 0** | Foundation, DB Hygiene & CRM | `drishx-admin-backend` | Ready to start (billing work waiting to commit) |
| **Track 1** | Product Catalog | `drishx-admin-backend` | Core grouping (`M2`, `M3`, `M4`) shipped; naming layer, SV/KT bugs & inclusive GST pending |
| **Track 2** | Stock Management & Procurement | `drishx-admin-backend` | Core PO/receive shipped; template/UI fixes, PDF cleanup & map-by-name pending |
| **Track 3** | Finance & Billing | `drishx-admin-backend` | Billing/Extra Items/GST Profiles (`M8`, `M9`) **done**; Busy-aligned ledger/CN/DN/inclusive GST pending |
| **Track 4** | Orders, Web App & Mobile App | `admin`, `web`, `mobile` | Backend APIs ready (`view=sell`, `billLines`, FIFO); client UI + order-sheet QA pending |
| **Track 5** | Landing Page, Hosting & Fair Ops | `landing-page`, web, mobile | Pending custom domain DNS, live web links & fair APK |

---

## Open Decisions to Lock Before Coding Conflicts

1. **GST-Inclusive Price Storage (`Track 1` + `Track 3`):** When Naman enters `100` (5% GST) as **Inclusive**, confirm whether DB stores the entered `100` + `isGstInclusive: true` (back-calculating ex-GST unit base on bills/quotes) or converts to ex-GST on save while storing input mode; also confirm per-unit vs per-line rounding. *(Requires amending [docs/finance/context.md](./finance/context.md) & [docs/finance-deferred.md](./finance-deferred.md).)*
2. **Product & Group Display Naming (`Track 1` + `Track 2`):** Confirm adding an editable display-name field on `LensProduct` / `ProductSkuGroup` (keeping `skuCode` immutable for cell lookups & stock) **before** Naman enters 50–60 products, and confirm how manual map-by-name sits alongside shipped attribute-first supplier mapping ([SUPPLIER-CATALOG-MAPPING.md](./stock-management/SUPPLIER-CATALOG-MAPPING.md)).
3. **Standalone Credit/Debit Notes Tax Treatment (`Track 3`):** Confirm whether manual promo Credit Notes (e.g., ₹10k advance + ₹1k incentive = ₹11k credit) and Debit Notes are pure financial/ledger notes or also adjust GST.
4. **Live DB Purge Boundary (`Track 0`):** Confirm exact tables/accounts to keep (GST profiles, pricing tiers, attributes, finance settings, smoke/admin users) vs delete (staging orders, dummy/excess clients, pre-architecture test stock).
5. **Custom Domains & Subdomains (`Track 5`):** Confirm exact domain/subdomain split across Landing Page, Client Web App, and Employee Web Portal.

---

## Track 0 — Foundation, Git Hygiene & CRM (`drishx-admin-backend`)

### 0.1 Wrap up completed Admin Billing delivery
- [ ] Review & commit completed Billing, Extra Items, GST Profiles, and Lens Quick-Add changes (decide whether to drop or mark `qa: completed` in root `BILLING_PLAN.md`).
- [ ] Clean up any temporary branches/files once committed.

### 0.2 Staging-to-Live Database Cleanup (`Dec 29: D1`)
- [ ] Purge excessive test clients and pre-new-architecture orders/dummy data causing confusion (`00:58:05`, `01:07:33`).
- [ ] Preserve required baseline config (`CompanyFinanceSettings`, `GstProfile`s, `PricingTier`s A–F, lens attributes, admin accounts).
- [ ] Notify Naman immediately once DB cleanup finishes so he can enter 50–60 products + `2–3 pairs` dummy stock per item.

### 0.3 Clients List (`Dec 29: D6`)
- [ ] Add **city sorting/filtering** alongside existing tier sorting on the Approved Clients list (`00:38:25`).

---

## Track 1 — Product Catalog (`drishx-admin-backend`)

### Already Shipped Baseline (Verified)
- [x] Edit selling price on catalog products/ranges (`M2`, commit `eb985f4`).
- [x] Unique range display in grid view and archive-instead-of-delete on deactivate (`00:00:01–00:02:12`).
- [x] Dedicated SKU Groups page + active group single-identity picker (`M3`, commit `54ecb61`).
- [x] SV plus-power plano `0.00 / 0.00` block across backend/picker (`M4`, commit `54ecb61`).

### Remaining Catalog Work
- [ ] **Top-Layer Product & Group Naming (`Dec 23 M10`, `Dec 29 D2`):** Restore editable system-generated readable display name as the top UI/document layer over immutable internal `skuCode` (`00:21:45–00:22:42`, `00:34:15`, `01:07:33`). *(Keep only one editable name + internal SKU; do not add a third competing name field.)*
- [ ] **SV vs KT Categorization Bug (`Dec 29 D2`):** Fix catalog/PO bug where products containing KT & addition details appear tagged with `Single Vision` lens type (`00:10:26`).
- [ ] **Axis & Addition Display on Powers (`Dec 29 D2`):** Display explicit **Axis** and **ADD** values beside SPH/CYL in KT & Progressive power tables/lists instead of hiding them inside SKUs (`00:21:45`, `00:31:13`).
- [ ] **GST-Inclusive vs Exclusive Price Entry (`Dec 29 D3`):** Add **Inclusive of GST / Exclusive of GST** selector on selling (and purchase) price entry (`00:02:12–00:05:21`), keeping explicit record of inclusive vs exclusive pricing (`01:09:59`).
- [ ] **Default Family / Custom Lens Photos (`Dec 23 #24`):** Store optional `imageUrl` on `LensProduct` (or family default SV/KT/V2 images) if required on shop/catalog cards *(optional/low priority if time-boxed for Jan 2)*.
- [ ] **Grouping Open Decisions Check (`Dec 23 §7`):** Confirm with product lead whether one parent product can have >1 SKU group or auto-attach gap-filling ranges (`+4×2`), and whether stock stays strictly per `LensProductPower` leaf.

---

## Track 2 — Stock Management & Procurement (`drishx-admin-backend`)

### Already Shipped Baseline (Verified)
- [x] Attribute-first supplier mapping (`phraseMaps` / `productAliases`), PO generation, power-wise Excel receive, stock dashboard, and stock adjustments.

### Remaining Procurement & Stock Work
- [ ] **PO Item Selection UX (`Dec 29 D2`):** Add a **Select All** button/checkbox when picking shortage/queue items to build a Purchase Order (`00:09:14`).
- [ ] **PO Excel Export ↔ Receive Import Compatibility (`Dec 29 D2`):** Test & fix downloaded PO Excel template (`app/api/procurement/purchase-orders/[id]/excel` & parser) so exporting a PO includes all ordered items (e.g. 30 items) and re-uploading it in Receive Shipment succeeds cleanly without `"Missing required column quantity / missing identity columns"` (`00:26:21–00:27:44`).
- [ ] **Make Supplier Bill PDF Upload Optional on Receive (`Dec 29 D2`):** Remove the mandatory asterisk (`*`) from Supplier Bill upload in Receive Shipment so warehouse ops can receive stock immediately with **Power-wise Excel only** mandatory and attach supplier bill PDF/photo later (`00:28:50`).
- [ ] **Supplier PO PDF Cleanup (`Dec 29 D2`):** Update [purchase-order-pdf.ts](./app/lib/purchase-order-pdf.ts) to **remove Rack Positioning (`RP`) codes and internal SKU codes**, showing index no., casual/standard product name, range, exact power (with Axis + ADD), required qty, and PO qty (`00:31:13–00:34:15`).
- [ ] **Explicit Manual Stock Adjustment Fallback (`Dec 29 D2`):** Clarify the non-automated fallback in Stock Adjustments (`Add Stock → Import Excel`) and ensure attaching PDF bills works cleanly when automation fails (`00:18:49`).
- [ ] **Sidebar / Label Split (`Dec 29 D5`):** Label procurement-triggered expenses explicitly as **Procurement Expenses** and surface cleanly under Procurement (`00:06:28`).
- [ ] **Map-by-Name & Rename Prompt (`Dec 23 M10`, `Dec 29 D2`):** Allow temporary **our display name ↔ supplier name** procurement mapping with an impact confirmation modal showing what aliases/mappings change when a product/group name is edited (`Dec 23 #29–#31`) — after Track 1 naming lands.

---

## Track 3 — Finance (`drishx-admin-backend`)

### Already Shipped Baseline (`BILLING_PLAN.md` + Speed Pass — Verified)
- [x] **Bill = Order flow:** Create/Edit/Cancel/Handover bill (`isBill` order + GST invoice + ledger + journal + stock reserve/deduct).
- [x] **Extra Items inventory:** Non-lens SKUs with photo upload, purchase/sell prices, opening stock, min stock alert, movement history, billing support.
- [x] **GST Profiles & Finance Taxes page:** Reusable HSN + GST % profiles, default sync with settings, per-product overrides, per-line overrides.
- [x] **Fast Counter Billing UX:** `GET /api/admin/catalog/powers/quick-index`, inline Quick Add bar (`BillQuickLensBar`), single-screen `AdminSelect` picker modal, `2.0s–2.4s` quote/add performance.
- [x] **FIFO Backend Engine:** Oldest-invoice-first automatic settlement logic already built in [payments.ts](./app/lib/finance/payments.ts#L86-L109).

### Remaining Finance Work (Busy-Benchmarked `Dec 29 D3 + D5`)
- [ ] **GST-Inclusive / Exclusive Calculation on Billing & Quotes (`Dec 29 D3`):** Automatically back-calculate taxable unit rate and GST when an item uses GST-inclusive pricing (`00:02:12–00:05:21`, `01:09:59`).
- [ ] **Tax Invoice Template Alignment (`Dec 29 D5`):** Match tax invoice HTML/PDF formatting and HSN column layout to the reference template Naman shared (`00:49:21`).
- [ ] **Standalone Credit Notes & Debit Notes (`Dec 29 D5`):** Add manual **Credit Note** (e.g., ₹10k payment + ₹1k advance incentive = ₹11k ledger credit) and **Debit Note** creation flows beyond sales returns (`00:14:12–00:16:00`, `00:38:25`).
- [ ] **Downloadable Party-Wise & Company Ledgers (`Dec 29 D5`):** Add filterable view + downloadable export (PDF/CSV/Excel) for each customer's running ledger (date-wise debits/credits/balance) and overall company ledger (`00:38:25–00:39:52`, `01:06:28`).
- [ ] **Receivables Dashboard (`Dec 29 D5`):** Turn `/finance/receivables` from a flat list into a filterable dashboard (filter/group by **client** and **city**, `00:46:32`).
- [ ] **Payables Parity (`Dec 29 D5`):** Bring `/finance/payables` up to feature/filter parity with Receivables (`00:44:05`).
- [ ] **FIFO Partial Payment UI (`Dec 29 D5`):** Add a prominent **Record Party Payment (Auto-allocate oldest bill first)** action right on Party Hub / Receivables / Clients calling the existing unallocated FIFO path in [payments.ts](./app/lib/finance/payments.ts#L86-L109), reducing reliance on customer claims (`00:46:32–00:49:21`).
- [ ] **Standalone Purchase Bill + PDF Upload UX (`Dec 29 D5`):** Simplify posting non-PO company purchase invoices (attach supplier GST PDF + amount for GST input tracking) and clean up confusing seeded strings (`"Lens procurement 100 / supplier XYZ"`, `00:44:05–00:45:12`).
- [ ] **Daily Operational Expenses + History Download (`Dec 29 D5`):** Support daily recurring ops expenses (electricity, water, tea/coffee, daily staff supplies) separately from Procurement Expenses, plus date-range filtering (`2–3 days`, `1 month`) and downloadable history (`00:06:28`, `00:17:37`).
- [ ] *(Intentionally Deferred until CA policy / V2 per [finance-deferred.md](./finance-deferred.md)): NIC e-Invoice / e-Way Bill, Razorpay gateway, TCS/TDS/Cess/RCM, sticky customer last-price engine, extra analytics reports.*

---

## Track 4 — Orders, Web App & Mobile App (`drishx-admin-backend`, `drishx-web-app`, `drishx-mobile-app`)

### 4.1 Client Order Flow & Follow-Ups (`Dec 23 M1, M3–M7, M11` + `Dec 29 D4`)
Implement [product-grouping/client-followups.md](./product-grouping/client-followups.md) and [finance/client-followups.md](./finance/client-followups.md) across **both** `drishx-web-app` and `drishx-mobile-app`:
- [ ] **Product Card → Range (`-6×2`) → Power → Cart (`Dec 29 D4`):** Wire `GET /api/storefront/products/:productId/power-picker?view=sell` and `POST /api/catalog/powers/resolve-selection` cleanly on web (`storefront-product-buy-screen.tsx`) and mobile (`app/shop/storefront-product.tsx`) so buyers can open a product card, pick a range/group, select power, and add to cart (`01:18:07–01:20:06`).
- [ ] **Grouped Cards & Range × Axis (`M1`, `M3`):** Show one sell card per active SKU group and separate cards per range×axis for ungrouped KT/V2 products; load series on demand with `&rangeKey=`; show `degraded` messages; use `sellProductCount`.
- [ ] **Progressive ADD + Eye (`M6`):** Keep ADD + LEFT/RIGHT eye selection inside the ADD control derived from `combinations`, handle `No ADD` (`noAddition: true`), `ADDITION_REQUIRED`, `EYE_REQUIRED`, and remove duplicate `LEFT LEFT` labels.
- [ ] **SV Plus-Power Plano Block (`M4`):** Hide/block `0.00 / 0.00` on plus compound SV ranges in pickers, wholesale matrix grids, cart, and handle `409 PLANO_NOT_ALLOWED`.
- [ ] **`NON_LIVE` & Storefront Speed (`M7`):** Ensure `NON_LIVE` items add to cart and checkout smoothly on web and mobile, and measure fast load/filter times.
- [ ] **Restore Wholesale Matrix Order UI (`M5`):** Restore wholesale power matrix entry per sell product (`components/wholesale/catalog-wholesale-order-screen.tsx`, `app/wholesale/catalog-order.tsx`) cleanly (e.g., spherical KT hides CYL/axis).
- [ ] **Mobile Inventory & Purchase Stock (`M3` mobile):** Update `app/inventory.tsx` (`skuGroupLabel`) and `app/(tabs)/purchase-stock.tsx` (`sellingPriceLocked`, `ACTIVE_GROUP_LOCK`, `CONFLICTING_RANGE_PRICE`).
- [ ] **Bill Labels, Extra Items & Customer Invoices (`M8`/`M9` client UI):**
  - Show `"Bill"` badge, `billSummary`, `catalogLabel`, and all `billLines` (`LENS` + `EXTRA`) in web/mobile orders; include extra lines in totals/counts; hide single header power/pair-rate on bills.
  - Add line picker in customer Return creation (`lensProductPowerId` / `extraItemLineId`; credit-only for extra items).
  - Display new invoice snapshots (`companyTradeName`, phones, email, address, `footerNotes`, `bankDetails`, `discountPercent`) and never expose `listUnitPrice` to customers.

### 4.2 Warehouse Physical Order Sheet & Admin Create Order (`Dec 29 D4` + `Dec 23 #26`)
- [ ] **Print Physical Order Sheet (`Dec 29 D4`):** Verify `Print Order` / Order Sheet layout matches Naman's Dec 19 reference (`00:31:13`, `00:55:39`), showing casual product names, range, power with **Axis + ADD**, and clean Qty / Picked columns without internal RP/SKU clutter.
- [ ] **Employee Picking E2E Test (`Dec 29 D4`):** Test full warehouse loop across **Admin + Web Employee Portal + Mobile App** (print order → pick physically → enter picked quantities in mobile/web → check extra-item pick `PUT /api/orders/[id]/extra-item-lines/[lineId]/pick` → EOD log reconciliation, `00:56:46`).
- [ ] **Optional Admin `/orders/new` Quick-Add (`Dec 23 #26`):** Optionally bring the single-fetch quick-index lens picker from Finance Billing over to `/orders/new` (`AdminCreateOrderShopBrowse`).
- [ ] **Post-Client Cleanup (`product-grouping/client-followups.md`):** Only *after* both web & mobile ship, remove legacy `grouped`/`cards` picker modes (`product-sku-group-picker.ts`) and unguarded resolve fallbacks (`product-sku-group-resolve.ts`).

---

## Track 5 — Website, Hosting, Live Links & Trade Fair Ops (`drishx-landing-page`, Deployment)

- [ ] **Landing Page Service Copy Fix (`Dec 29 D7`):** Fix the stale/incorrect service section content visible on live links (linked from Naman's LinkedIn, `00:36:18–00:37:26`).
- [ ] **Custom Domain & DNS (`Dec 29 D7`):** Deploy `drishx-landing-page` onto Naman's custom domain and share DNS records cleanly (`00:37:26`). *(Resend email DNS / routing `naman@drishx.com` already committed in `b3eb06e` / `f27bb2e`.)*
- [ ] **Restore Client & Employee Web App Links (`Dec 29 D4`):** Redeploy/publish latest `drishx-web-app` (client + employee URLs) which went stale while team member Keshav was on leave (`00:51:33`, `01:11:05`).
- [ ] **Mobile Android APK Build for Trade Fair (`Dec 29 §3.15`):** Deliver working installable **APK** (plus QR link for stall visitors) before Jan 2 / Jan 9 Bharat Mandapam stall — defer public Play Store / App Store review rollout until post-fair.

---

## Explicit Out-of-Scope / V2 Backlog (Do Not Pull Into Pre-Fair Sprint)

- **Feb–Mar 2027 V2 Roadmap:** Desktop integration, AI Center updates, B2B Marketplace (`01:20:06–01:22:21`).
- **Analytics & Management Reports:** Deferred while core transactional ledgers record data (`01:04:00`, `01:17:09`).
- **Third-Party Client Reverse Engineering:** Separate external project with Shrey Tanna (`01:22:21`).
- **App Store / Play Store Public Release:** Naman owns store listings (`00:37:26`, `01:05:14`, `01:17:09`).
