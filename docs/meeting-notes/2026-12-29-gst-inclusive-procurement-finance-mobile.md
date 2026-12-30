# Dec 29, 2026 client meeting — agent context

**Audience:** Engineers + AI agents before planning or coding from this call  
**Date / time:** 29 Dec 2026, 16:02 IST  
**People:** Naman Gupta (client / ops), Maulik (dev), Shrey Tanna (joined `01:14:52`)  
**Repos:** `drishx-admin-backend`, `drishx-web-app`, `drishx-mobile-app`, `drishx-landing-page`  
**Source:** Client call transcript (`01:32:44`). Gemini auto-notes and next-step lists were checked only as a secondary outline; where Gemini generalized, misheard terms, or drifted, the raw transcript wins. Small talk (New Year holiday logistics, personal leave/FNF discussion, third-party side project, and general trade remarks) is omitted.  
**Folder index:** [README.md](./README.md)  
**Previous meeting:** [2026-12-23-catalog-grouping-billing.md](./2026-12-23-catalog-grouping-billing.md)

**Read this as new client intent.** Older SoT still applies until a meeting explicitly overrides it **and** product lead confirms:

| Topic | Current SoT |
|-------|-------------|
| Catalog SKU grain & naming | [../product-catalog/README.md](../product-catalog/README.md), schema comment on `LensProductVariant` |
| Grouping V1 | [../product-grouping/context.md](../product-grouping/context.md), [../product-grouping/developer-plan.md](../product-grouping/developer-plan.md) |
| Finance V1 & billing | [../finance/context.md](../finance/context.md), [../finance/billing.md](../finance/billing.md), [../finance-deferred.md](../finance-deferred.md) |
| Orders & fulfillment | [../orders/README.md](../orders/README.md) |
| Procurement & supplier mapping | [../stock-management/SUPPLIER-CATALOG-MAPPING.md](../stock-management/SUPPLIER-CATALOG-MAPPING.md) |

If meeting vs SoT conflict, **stop**. Do not rewrite `CLIENT-PLAN.md` / `DEVELOPER-GUIDE.md` unless the doc owner asks.

---

## 1. Why this meeting exists

Naman reviewed recent admin changes (unique range grouping, archiving instead of deletion, Finance Taxes / Pricing Tiers) and tested procurement, finance, and ordering flows live ahead of the **Bharat Mandapam, Delhi optical trade fair (9–11 Jan 2027)** and Chandni Chowk shop/warehouse opening. He set a **Jan 2 target review** for functional readiness across **admin panel, client/employee web apps, and mobile APK**, plus **DB cleanup** before he enters 50–60 real products (`2–3 pairs` dummy stock per item).

He also raised concrete gaps across: (1) **GST-inclusive vs exclusive pricing**, (2) **procurement PO/Excel/PDF simplification + categorization bugs**, (3) **accounting workflows benchmarked against Busy software** (standalone credit/debit notes, party-wise downloadable ledgers, FIFO bill adjustment UX, filterable receivables/payables, standalone purchase bills, daily recurring expenses), (4) **printed physical order sheet fulfillment**, and (5) **restoring range → power → cart ordering in web & mobile**.

---

## 2. Clarifications to domain & ops workflows

### GST-inclusive vs GST-exclusive price entry (`00:02:12–00:05:21`, `01:09:59`)

- Lens products default to **5% GST**.
- When entering selling price (and purchase price where entered) on products/ranges, Naman wants an explicit **Inclusive of GST** vs **Exclusive of GST** mode (defaulting / acting automatically at billing time).
- Example given: if an item is entered as ₹100 / ₹90 / ₹600 **inclusive** of 5% GST, the system must back-calculate taxable base + GST so invoice totals match without manual calculator work, and record clearly whether stored/entered rates were inclusive or exclusive.

### Procurement & Receive Shipment flow (`00:07:37–00:34:15`)

- **Simpler path alongside automation:** Keep the automated PO → Receive flow working, **and** make the fallback explicit: attach supplier bill PDF directly on purchases, and update/add stock via Excel import under Stock Adjustment when needed.
- **Purchase Order UI & templates:**
  - Add **Select all** when picking items for a purchase order (`00:09:14`).
  - Fix PO Excel export ↔ Receive Shipment Excel import compatibility: Naman exported the PO Excel, filled received quantities (`15`, `5`), and Receive failed with `"Missing required column quantity / missing identity columns"` (`00:26:21`). Downloading a PO's Excel must contain all PO items (`30` items, etc.) and the exact columns expected by Receive upload (`00:27:44`).
  - Remove the **mandatory asterisk (`*`)** from Supplier Bill PDF/photo upload during Receive Shipment (`00:28:50`). Only **Power-wise Excel** stays mandatory (because Excel updates stock reliably); the supplier bill PDF/photo is often received a day later and is an optional record attachment.
- **PO PDF & Power Display:**
  - Remove Rack Positioning (`RP`) codes and internal SKU codes from supplier-facing **Purchase Order PDFs** (`00:31:13–00:34:15`). Keep index number, casual/standard product name, range, exact power, required qty, and PO qty (leave rate/amount unforced).
  - Fix **Single Vision vs Kryptok (KT)** display bug where product name shows KT + addition while lens type displays Single Vision (`00:10:26`).
  - For **KT (and axis/addition lenses)**, display **Axis** and **Addition** explicitly in the power section alongside SPH/CYL rather than leaving ops to decode them from the SKU (`00:21:45`, `00:31:13`).

### Physical Order Sheet warehouse workflow (`00:55:39–00:56:46`)

1. Warehouse receives order → click **Print Order** to generate the physical **Order Sheet** (matching Naman's Dec 19 photo format).
2. Picker takes the printed sheet to the racks (hands-free from phone while picking), fills picked quantities by hand on paper, and places completed boxes in the designated staging spot.
3. Picker returns to **mobile / web employee portal** to key in picked quantities cleanly.
4. At end of day, physical paper order sheets are reconciled against system logs to verify everything picked vs pending.

---

## 3. Locked decisions from this meeting

### Catalog & naming

1. Unique-range grid view and **archive instead of hard delete** on catalog items are approved (`00:00:01–00:02:12`).
2. **Product naming layer (reaffirms Dec 23 M10) is blocking Naman's data entry (`00:21:45–00:22:42`, `00:34:15`, `01:07:33`):** Restore casual/readable product display names as a top layer over internal SKUs **before** Naman enters 50–60 products (`2–3 pairs` dummy stock each), so older entries don't conflict afterward.
3. Fix lens categorization where KT + ADD rows show under Single Vision, and render Axis + ADD clearly in power rows/sheets (`00:10:26`, `00:21:45`, `00:31:13`).

### GST & Pricing

4. Support explicit **GST-Inclusive vs GST-Exclusive** pricing mode when entering prices, and auto-calculate GST cleanly at billing with clear records (`00:02:12–00:05:21`, `01:09:59`).
5. **Tax Invoice template:** Update against the template Naman shared, with HSN codes populated (`00:49:21`).

### Finance, Ledgers & Accounting (benchmarked against Busy)

6. Benchmark remaining finance workflows against **Busy** software (`Magic` / standard GST billing plans — `00:39:52–00:42:43`) — CA-level advanced accounting is not required, only clean standard GST/party accounting.
7. **Expenses reorganization (`00:06:28–00:07:37`, `00:17:37`):**
   - Explicitly label procurement expenses as **Procurement Expenses** (moving to Procurement sidebar or keeping clear separation).
   - Add **recurring / daily operational expenses** (water, electricity, tea/coffee, daily staff supplies).
   - Add **filterable & downloadable expense history** (by date range — 2 days, 3 days, month back — not just "recent").
8. **Standalone Credit Notes & Debit Notes (`00:14:12–00:16:00`, `00:38:25`):** Support creating manual Credit Notes (e.g., client pays ₹10,000 advance under an offer and receives an extra ₹1,000 credit → ₹11,000 total ledger credit) and Debit Notes independently of returns.
9. **Downloadable Party-Wise & Company Ledgers (`00:38:25–00:39:52`, `01:06:28`):** Let admin view, filter, and **download** customer/party ledgers (daily debit/credit entries + running outstanding balance) and overall company ledgers.
10. **Receivables, Payables & FIFO Payment Adjustment (`00:44:05–00:49:21`):**
    - Turn **Receivables** into a functional filterable dashboard (filter/group by **client** and **city**, not a raw flat dump).
    - Bring **Payables** up to feature parity with Receivables.
    - Make **partial / arbitrary-amount payment adjustment against oldest bill first (FIFO)** clear and seamless in UI (e.g. ₹20k + ₹31k bills, client pays ₹25k → closes ₹20k bill 1, leaves ₹26k on bill 2), reducing dependence on Payment Claims alone.
    - Support easy **standalone Purchase Bills without POs** (e.g. upload GST invoice PDF for non-PO company purchases like equipment/misc to track payables & GST input claims; avoid confusing auto-seeded `"Lens procurement 100 / supplier XYZ"` labels).
11. **Reports deferral (`01:04:00`, `01:17:09`):** Analytics / remaining reports can wait until after Jan 2 as long as underlying transaction data is recorded accurately.

### CRM, Procurement & Data Hygiene

12. **Approved Clients list (`00:38:25`):** Add **city sorting/filtering** alongside existing pricing-tier sorting.
13. **Live DB cleanup (`00:58:05`, `01:07:33`):** Transition off staging remnants, purge excessive dummy clients and stale pre-architecture orders/data, and notify Naman once clean so he can start entering 50–60 products cleanly.

### Web, Mobile, Employee Portal & Landing

14. **Web & Mobile Order Flow (`00:35:15`, `00:59:09`, `01:18:07`):** Restore dynamic **Category/Product Card → Range Selection (e.g. `-6×2`) → Power list → Add to Cart → Place Order** on both web and mobile, plus **Employee Portal** links & order-sheet workflow test on web and mobile (`00:51:33`, `00:56:46`).
15. **App Store vs APK priority (`01:05:14`, `01:17:09`):** Public Play Store / App Store submission is **not** blocking Jan 9; working **APKs + live web links** are required for fair demos (`QR` / APK download at stall). *(Naman noted DrishX is already registered on Play Store, App Store pending from his side.)*
16. **Landing Page (`00:36:18–00:37:26`, `01:08:45`, `01:20:06`):** Update stale service copy/errors on landing page (already visible live via LinkedIn links), deploy custom domain & share DNS details with Naman (`00:37:26`).

---

## 4. Work queue for agents (delta / prioritization vs Dec 23 `M1–M12`)

Cross-check repo commits (`eb985f4` → `54ecb61` + Dec 29 billing build) before starting. Target gate for fair demos is **Jan 2, 2027**.

| ID | Work | Repos | Target / Notes |
|----|------|-------|----------------|
| **D1** | **DB Cleanup & Live Readiness:** Purge stale staging orders, unused clients, and pre-architecture test records; notify Naman to begin 50–60 product entry | `admin-backend` | Blocking Naman data entry |
| **D2** | **Naming Layer + SV/KT Bugs + PO Docs (`M10` + procurement fixes):** Top-layer readable product names; fix SV-showing-KT categorization & show Axis+ADD in power lists; add PO **Select All**; fix PO Excel export ↔ Receive upload columns; remove mandatory `*` on supplier bill PDF upload; strip `RP` & internal SKUs from supplier PO PDF | `admin-backend` | Do D1 + D2 structural parts **before** Naman enters 50–60 SKUs |
| **D3** | **GST-Inclusive vs Exclusive Price Entry:** Add Inclusive/Exclusive toggle on selling/purchase price entry; back-calculate base + GST cleanly at billing & persist price-mode record *(after confirming conflict §5)* | `admin-backend` (+ quote APIs) | Before live billing on inclusive catalog rates |
| **D4** | **Web & Mobile Dynamic Order Flow + Links + Physical Order Sheet (`M1`, `M5`, `M6`, `M7`, `M11`):** Restore live client & employee web URLs; build Range → Power → Cart ordering in `drishx-web-app` and `drishx-mobile-app`; test printed Order Sheet → mobile/web employee pick entry → EOD reconciliation | `web`, `mobile`, `admin-backend` | Core trade-fair demo blocker; deliver web + Android APK by **Jan 2** |
| **D5** | **Busy-Aligned Accounting Extensions:** Manual Credit/Debit Notes UI & ledger; downloadable Party-Wise + Company ledger exports; Receivables filterable by client & city; Payables parity; FIFO partial-payment UX on party/receivables screens; clean standalone non-PO Purchase Bill + PDF upload; Procurement vs daily recurring Expenses + date-range download; invoice HSN/template alignment | `admin-backend` | High priority for Finance completeness before fair |
| **D6** | **Approved Clients City Sort:** Add city sorting/filtering beside tier sorting on `/clients` | `admin-backend` | Quick admin win |
| **D7** | **Landing Service Fix & Custom Domain (`M12`):** Fix landing page service section & host on Naman's custom domain + share DNS | `landing-page` | Fair promo / LinkedIn links |

**Explicitly V2 / Post-Fair (Feb–Mar 2027) or Excluded:**
- Desktop app, AI Center major tweaks, Marketplace module (`01:20:06–01:22:21` — waits until Feb/Mar after Chandni Chowk shop/warehouse stabilize).
- Deferred analytics / extra financial reports (`01:04:00`, `01:17:09`).
- Public Apple App Store / Play Store review release (Naman owns store accounts; APK/web suffices for Jan 9 fair).
- Prospective client third-party software reverse-engineering inquiry (`01:22:21–01:24:32`, Shrey side conversation).

---

## 5. Conflicts & code-reality checks (must not ignore)

| Topic | Existing SoT / Current Codebase | Dec 29 Client Ask | Agent Rule |
|-------|---------------------------------|-------------------|------------|
| **Tax-inclusive pricing** | [../finance-deferred.md](../finance-deferred.md) & [../finance/context.md](../finance/context.md) explicitly state *"All prices are GST-exclusive today — tax-inclusive pricing is out of V1"* | Enter selling (and purchase) prices as **Inclusive** or **Exclusive** of GST and back-calculate GST on bills (`00:02:12–00:05:21`, `01:09:59`) | **Confirm tax math rule & amend [../finance/context.md](../finance/context.md)** before altering `LensProductVariant` / `bill-pricing.ts` / `tax-calc.ts` (decide rounding per unit vs per line + whether `sellingPrice` stores entered value + `isGstInclusive` flag or normalized ex-GST) |
| **FIFO oldest-bill payment allocation** | [app/lib/finance/payments.ts](../../app/lib/finance/payments.ts) (`else` branch, `orderBy: { issuedAt: "asc" }`) **already allocates oldest-first** when no explicit `allocations` array is passed; invoice-detail UI passes a single `invoiceId` | Pay an arbitrary lump sum (e.g. ₹25k across ₹20k + ₹31k bills) and auto-settle oldest bill first (`00:46:32–00:48:14`) | Do **not** rewrite `recordCustomerPayment` FIFO engine blindly — surface party-level **"Record Payment (Auto-allocate oldest first)"** directly on Party Hub / Receivables / Clients! |
| **Standalone Credit Notes vs Return Credit Notes** | Existing `CreditNote` model handles return/allowance credits linked primarily to `ReturnRequest` (and [../finance-deferred.md](../finance-deferred.md) notes GST reverse journal awaits written CA policy) | Standalone promotional Credit Notes (₹10k payment + ₹1k incentive = ₹11k ledger credit) and Debit Notes (`00:14:12–00:16:00`) | Design standalone CN/DN schema/ledger path cleanly without breaking return-credit invariant or fabricating unapproved GST input/output reversal journals |
| **Standalone Purchase Bills & Payables** | [app/api/finance/purchases/route.ts](../../app/api/finance/purchases/route.ts) & `/finance/payables` already exist | Naman found current flow confusing (`"Lens procurement 100 / supplier XYZ"`) and wants simple non-PO bill + PDF upload & fuller Payables UI (`00:44:05–00:45:12`) | Audit `/finance/purchases` + `/finance/payables` UI before inventing duplicate tables |
| **Supplier Bill upload mandatory `*`** | Receive Shipment form currently marks supplier bill upload required | Make **only Power-wise Excel** required; remove `*` from supplier bill upload (`00:28:50`) | Verify validation in `app/api/procurement/purchase-orders/[id]/receipts` & receive modal |
| **Product naming overlay (`M10`)** | Catalog naming conflict logged in Dec 23 §5 | Blocks Naman's 50–60 product entry (`01:07:33`) | Confirm minimal display-name field strategy **now** before Naman starts adding 50–60 products |

---

## 6. What the call showed was already live (vs pending)

- Unique range grouping in catalog grid view works cleanly without repeated range cards (`00:00:01`).
- Product archive-on-deactivate behavior works and was approved (`00:02:12`).
- Taxes (`5%` default GST profile), Pricing Tiers, and base Invoice PDF / HSN view exist (`00:05:21`, `00:49:21`).
- Stock Dashboard and Storefront Catalog admin sections work (`00:35:15`); procurement flow works cleanly per Naman (`01:30:21`), aside from PO Select-All, Excel receive template error, SV/KT type bug, and Supplier PDF/RP cleanup.
- Customer onboarding and Party Finance summary cards (Outstanding, Credit Limit, Available Credit, Invoices list) are visible (`00:38:25`).
- Landing page was initially published (`01:20:06`), though service section edits and custom-domain DNS cutover remain (`00:36:18–00:37:26`).

---

## 7. Open questions for Naman / product lead

1. **GST-inclusive storage & rounding:** Should `sellingPrice` store the user-entered **inclusive** amount alongside an `isGstInclusive` flag (back-calculating taxable unit rate at quote/invoice time), or normalize at save time? And how should GST changes (5% → 12%) behave on inclusive prices?
2. **Manual Credit / Debit Notes tax treatment:** For standalone promo Credit Notes (e.g., +₹1,000 advance bonus) and Debit Notes, should they adjust **Party Ledger + AR/AP** without GST adjustment (financial note) or include optional GST?
3. **Display name scope before 50–60 product entry:** Should editable display names live on `LensProduct` + `ProductSkuGroup` (as top display layer while `skuCode` stays immutable), and appear on PO PDFs, Tax Invoices, Web, and Mobile?
4. **Live DB cleanup boundaries:** Which exact tables/records count as "old/excessive clients & data" to purge vs preserve (e.g., keep GST profiles, pricing tiers, attributes, finance settings, smoke/admin users)?
5. **Web & Employee links / domains:** Confirm exact target custom domain & subdomains (landing vs client web app vs employee portal) before DNS handoff.

---

## 8. Explicit non-goals (V1 / Jan 2–9 Fair)

- Rewriting grouping architecture or deleting historical archived products (`00:02:12`).
- Public Google Play / Apple App Store approval before Jan 9 (APKs + web URLs are sufficient for stall demos; `01:05:14`, `01:17:09`).
- V2 Desktop app, AI Center upgrades, and Marketplace features (`Feb–Mar`, `01:20:06–01:22:21`).
- Extra analytics/management reports beyond core ledgers (`01:04:00`, `01:17:09`).
- Supplier PDF OCR parsing as stock SoT (keep Power-wise Excel as stock SoT; PDF is reference attachment, `00:23:00`, `00:28:50`).

---

## 9. Ops, timeline & staffing (non-code context)

| Item | Details |
|------|---------|
| **Target dev review** | **2 Jan 2027** (working window: rest of 29 Dec, 30 Dec, 31 Dec, 1 Jan; Naman offered no disturbance 30 Dec–1 Jan) |
| **Trade fair** | **9–11 Jan 2027** at **Bharat Mandapam, Delhi** (B2B optical fair + stall + QR/APK demos) |
| **Shop & warehouse renovation** | **Chandni Chowk** shop & warehouse renovation targeted before **9 Jan** to catch fair traffic; supplier shipments start once renovation completes |
| **Team bandwidth** | Keshav on leave ~3 days (`01:14:52`), leaving Maulik solo across backend, admin, web links, landing, and mobile; Maulik to coordinate with Shrey Tanna for extra help |
| **Store accounts & third-party** | DrishX Play Store account registered (`00:37:26`); Apple App Store registration pending with Naman. Shrey to follow up separately on third-party client software reverse-engineering inquiry |

---

## 10. Transcript corrections agents must apply

| Spoken / ASR text | Meaning |
|-------------------|---------|
| Dish, DishX, Dishex | **DrishX** |
| Chani Chalk | **Chandni Chowk** |
| Bharat Manipam, bat mandapam, bay mandapam | **Bharat Mandapam** (Delhi trade fair venue) |
| leisure | **ledger** (`party-wise ledger`, `company ledger`) |
| pay bilables | **payables** |
| bi l / bil book | **bill** / **bill book** |
| busy mag bas, magic start, Magic Power | **Busy** accounting software plans (`Basic` / `Standard` / `Enterprise`) |
| Kishov, kishab, 2K, queso | **Keshav** (team member) |
| master / aster / asterk | **asterisk (`*`)** |
| consil / consilation | **reconciliation** |
| stal | **stall** (trade fair booth) |
| SQ, S | **SKU** |
| FNF | Full & Final settlement (small talk — ignore) |

*Note on Gemini auto-notes bug:* Gemini claimed `"The mobile application currently prevents clients from placing orders for specific lens powers"` and summarized `"order management workflows remain critical"` without context. Transcript lines `01:18:07–01:20:06` clarify the exact cause: the new dynamic architecture (so ops doesn't call devs to add/update products) is complete up to the **product card**, and wiring **range selection → power picker → add to cart** on web and mobile was not yet finished.

---

## 11. Session checklist for the next agent

1. Read this file + [2026-12-23-catalog-grouping-billing.md](./2026-12-23-catalog-grouping-billing.md) + matching SoT docs before coding.
2. Confirm §5 conflicts first — especially **GST-inclusive pricing rules**, **manual CN/DN behavior**, and **minimal naming layer** (before Naman adds 50–60 SKUs).
3. Prioritize **Jan 2 fair blockers (`D1`–`D4` + `D7`)**: DB cleanup, naming/PO Excel/KT fixes, GST-inclusive entry, live web/mobile links with range→power→cart ordering, physical order sheet verification, and landing page custom domain.
4. Keep **FIFO payment allocation** reuse intact ([app/lib/finance/payments.ts](../../app/lib/finance/payments.ts)) — expose party-level FIFO payment UI rather than rewriting payment math.
5. Exclude small talk (TCS/FNF, New Year, third-party reverse-engineering project) and Feb–Mar V2 scope (Desktop, AI Center, Marketplace).
