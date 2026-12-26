# Dec 23, 2026 client meeting — agent context

**Audience:** Engineers + AI agents before planning or coding from this call  
**Date / time:** 23 Dec 2026, 12:00 IST  
**People:** Maulik (dev), Naman Gupta (client / ops)  
**Repos:** `drishx-admin-backend`, `drishx-web-app`, `drishx-mobile-app`, `drishx-landing-page`  
**Source:** Client call transcript (~1h 40m). Gemini auto-notes were used only as a checklist. Where they disagreed with the transcript, the transcript wins.  
**Folder index:** [README.md](./README.md)

**Read this as new client intent.** Older SoT still applies until this meeting explicitly overrides it **and** product lead confirms:

| Topic | Current SoT |
|-------|-------------|
| Catalog SKU grain | [../product-catalog/README.md](../product-catalog/README.md), schema comment on `LensProductVariant` |
| Grouping V1 | [../product-grouping/context.md](../product-grouping/context.md), [../product-grouping/developer-plan.md](../product-grouping/developer-plan.md) |
| Finance V1 | [../finance/context.md](../finance/context.md) |
| Orders cutover | [../orders/README.md](../orders/README.md) |
| Supplier mapping (attribute-first, already shipped) | [../stock-management/SUPPLIER-CATALOG-MAPPING.md](../stock-management/SUPPLIER-CATALOG-MAPPING.md) |
| As-built review (Dec 19) | [../review-order-group-finance/context.md](../review-order-group-finance/context.md) |

If meeting vs SoT conflict, **stop**. Do not rewrite `CLIENT-PLAN.md` / `DEVELOPER-GUIDE.md` unless the doc owner asks.

---

## 1. Why this meeting exists

Naman reviewed live admin catalog, SKU grouping, order UI, and finance. He treated grouping as usable enough to demo, then listed product-model and UX failures. He also restated finance as **admin billing software**, including creating a bill the way a typical billing app does.

Same-day ops (landing publish, Resend, D-U-N-S, Apple/Google profiles) is recorded in §9. Catalog agents should treat §9 as history, not as schema work.

---

## 2. Domain model Naman wants agents to internalize

```text
Family: SV | KT (Kryptok) | V2 (Progressive)
  Parent product: attributes (base, coating, …) — product identity stays
  Sellable range / card: POWER RANGE × AXIS
  Order extras (must not explode SKU lists): ADD, and for progressive LEFT/RIGHT eye
  Power leaf: exact SPH/CYL under that range
    stock qty today lives on LensProductPower unless product lead changes stock identity
```

### Range meaning

For **Kryptok and Progressive**, a product range is an **AND** of:

- spherical / cylindrical power band (`-2×1`, `+3×1`, `+2×2`, spherical-only)
- **axis** when the band has cylinder

Naman’s example: cylindrical `-2` with axes `90`, `180`, `45`, `135` is **four ranges**, not one range. Storefront must show four cards, for example `Hardcode KT -2×90`, `-2×180`, `-2×45`, `-2×135`.

Opening the `-2×90` card **locks axis to 90**. ADD can still be chosen (`1–3` as configured). CYL stays inside the configured band.

**Spherical-only** products (spherical KT, etc.): no cylinder, therefore **no axis**. Naman said current software display for those is acceptable.

**Single vision:** simpler. No axis. Customer uses the selected range as-is.

### Addition / eye

- ADD `1–3` covers about **99%** of products. **Do not** cartesian-explode SKUs by every ADD.
- Progressive **order** still needs **ADD + LEFT/RIGHT**. Put eye **inside** the ADD control. Remove duplicate `LEFT LEFT` labels. Do not copy bad labels from old screenshots.
- Grouping selection should be by **range + axis**, not by every ADD child. Naman saw **22** displayed ranges where he had added about **54–55**, because ADD/axis were exploding or collapsing wrongly.
- After the range fix, catalog should show the **real count of ranges Naman added**.

### Pricing

- Individual **ungrouped** ranges keep their own price. Same cylinder with different axes can have **different prices**.
- **Grouped** ranges that share one sell price use **one table and one price**.
- Mobile/web product card must only allow powers legal for **that** card’s range. An axis-locked card cannot pick another axis.

---

## 3. Locked decisions from this meeting

### Catalog / storefront cards

1. KT / Progressive **sell cards = power range × axis**. Four axes means four cards.
2. SV order flow stays range-only, with no axis.
3. ADD and progressive eye are **order attributes**. They must not multiply SKU lists.
4. After grouping + range fixes, catalog counts must match the ranges Naman added.

### Grouping (override risk vs Dec 10 / V1 grouping docs)

5. Manual grouping still exists. Naman used admin SKU group create with sell price `120` and reviewed the matrix.
6. Once ranges are grouped, the **group is the single identity**. Hide the separate member identities in admin catalog, storefront, and matrix. Three merged ranges must not keep showing three matrices.
7. Merged matrix is **one** table for the group. Empty / illegal cells stay empty. Naman is fine not stocking empty cells. His extra idea (adding a covering range later should fill empty cells) was discussed and left untested in the call. Treat as open (§7).
8. The group itself must be **nameable**, same as products. Group SKU / name is the identity ops will map.
9. Grouping UI on the product page is not friendly enough. Naman also wants a **dedicated groups list page**.
10. Naman and Maulik agreed **not to throw away the whole architecture**. Change identity / visibility / UI so grouped work is one entity. Agents must still reconcile this with leaf stock (`lensProductPowerId`) before rewriting schema. Current V1 docs say grouping is sell UX only and stock stays ungrouped.

### Pricing UX

11. Admin must be able to **edit selling price** on individual catalog products / ranges so prices can be matched **before** grouping. Naman could not find this during the call. He found SKU-group review matrix, and no catalog sell-price edit.
12. Group create already blocks sell-price mismatch. Members must have prices set first. Naman hit this while trying to group two ranges where one had buy/sell price and the other was unset.

### SV plus-power plano rule

13. **Plus** powers in single vision: **do not allow ordering plano `0.00 SPH / 0.00 CYL`**. Plano stays enabled for **minus** powers.
14. Spherical-only and cylindrical-only **plus** ranges still **start at 0**. Naman tested admin catalog with `0 to +4` spherical, `+3×1`, and `+2×2`.

### Ordering apps

15. Wholesale order option is **missing** from the current ordering view. Restore the **previous flow / UI** from WhatsApp screenshots. Example: spherical KT, change power and “to”; no CYL / axis shown.
16. Progressive order must collect ADD and eye. Keep axis / range cards from §2.
17. Catalog shop + cart must be **fast**. Naman has multiple staff taking orders. Current UI keeps loading and power search is slow. He said web is also slow, not only mobile.
18. Bug: **NON_LIVE** stock items could not be added to cart.
19. Mobile app was not working well and needs a pass.
20. Maulik was asked to send Naman the **employee web portal URL**.

### Finance / billing

21. **Creating a bill is placing an order** for admin. Direct bill must pick product + power the easy way, then **reduce stock** by billed qty.
22. Invoice must look like standard billing software: company name, phones, bill-to party, GST invoice number, dates, item, **HSN**, qty, unit price, discount. Admin must be able to **edit those fields** while creating the bill. Naman shared a bill photo in an earlier conversation; use that as visual reference if still available.
23. **Non-lens items** (example: cleaning kit) are required. Create with name, optional photo, purchase price, selling price, stock. Opening qty / min stock apply to these items. Lenses keep the existing power-matrix stock flow.
24. Lens images: default family image (SV / KT / Progressive) unless a custom photo is added. System is not storing unique photos per lens today.
25. Finance module should be studied against normal billing software: products, groups, pricing, purchases, receivables, expenses.
26. Admin create-order page: customer search is OK. Catalog + cart still need work. Naman also said he could not see an obvious “create bill” option on finance.

### Naming and supplier mapping

27. Bring back an editable **product name**. System generates a default from the existing naming equation. Naman may keep or edit it.
28. Keep **two identities**: SKU (pinpoint a cell; not the mapping key to casually rename) + display **name**.
29. Temporary procurement mapping: map **our name ↔ supplier name**, because the name already implies attributes. If supplier sends an unmapped product, error + help resolve / create on the same page.
30. If a mapped name is edited, **auto-update mappings** and show a prompt listing **what else will change**, then ask to proceed.
31. After grouping, map / name the **group**, not the hidden members.
32. Mapping happens **after** range and grouping model is stable. Maulik said mapping is mainly for **procurement / supplier receive**.
33. Keep names simple: one default generated name, user may edit. Do not add a third competing name field beside SKU and generated name.

---

## 4. Work queue for agents (project work only)

Do these in this order unless product lead reorders. Cross-check current code first. Commits after 23 Dec may already have moved some pieces. The meeting text is client intent, not a live as-built audit.

| ID | Work | Repos | Depends on |
|----|------|-------|------------|
| M1 | Redefine KT / Progressive sell cards as **range × axis**; ADD / eye must not explode lists; show correct card count | admin, web, mobile | Decision on whether DB variants are rebuilt or only displayed / grouped that way |
| M2 | Admin: edit **selling price** on catalog ranges / products | admin | — |
| M3 | Grouping: group becomes **one** catalog / storefront / matrix identity; hide members; one matrix; friendlier group UI + groups index; name the group | admin, web, mobile | M1, M2 |
| M4 | SV plus-power: block plano `0.00/0.00` order; keep 0 start for sph-only and cyl-only plus ranges | admin, web, mobile, place APIs | — |
| M5 | Restore wholesale ordering UI / flow like previous screenshots | web, mobile, maybe admin on-behalf | — |
| M6 | Progressive order UI: eye inside ADD; remove duplicate LEFT labels | web, mobile | M1 |
| M7 | Catalog / cart performance; fix NON_LIVE add-to-cart | web, mobile, backend | — |
| M8 | Direct admin **bill = order**; editable invoice fields; HSN; stock deduct | admin, finance libs | grouping identity if bills pick grouped products |
| M9 | Non-lens items: name, photo, purchase, sell, stock, HSN | admin | M8 |
| M10 | Default product / group names + edit + mapping-impact prompt; supplier map-by-name for procurement | admin | M1, M3 |
| M11 | Mobile functional fixes Naman hit in review | mobile | M1, M5, M7 |
| M12 | Landing contact email + preview / publish; SaaS-on-top / B2B-below | landing | ops keys |

**Not coding for Maulik from this meeting:** Naman’s Apple / Google enrolment, D-U-N-S wait, deleting the Resend key message, third-party PDF, Hostinger DNS.

---

## 5. Conflicts with existing docs (must not ignore)

| Topic | Older SoT | Dec 23 client ask | Agent rule |
|-------|-----------|-------------------|------------|
| Group identity | [../product-grouping/context.md](../product-grouping/context.md): grouping is sell UX; stock / orders stay **leaf-true** on `lensProductPowerId`; members remain variants; stock / PO / matrix ops **ungrouped** | Group **replaces** member identities; one matrix; stock managed on the group | **Stop and confirm** before merging stock qty or deleting variant rows |
| SKU grain | `LensProductVariant` = range × axis × **ADD** × eye | SKU / range = **range × axis** only | Confirm whether ADD / eye stay on variant rows but hidden, or schema changes |
| Grouping surfaces | Dec 10 / V1: PDP picker; storefront browse unchanged; wholesale ungrouped | Storefront must show **separate cards per axis range**, and **one card if grouped**. Wholesale UI must return | Likely overrides “browse unchanged” for KT / Progressive Level 3 cards. Wholesale restore is a separate order-UI item |
| One group per product | V1 grouping: at most one group per parent | Naman asked if he can create **another group on the same product** | Unresolved. Current V1 lock is one group. Ask before allowing many groups per parent |
| Finance | [../finance/context.md](../finance/context.md): negotiate on admin create-order; invoice auto from order | Direct **Create bill** page like typical billing software; bill **is** the order; non-lens items; HSN; editable invoice fields | Finance V1 docs are incomplete vs this meeting |
| Naming | Catalog currently auto-builds SKU + name; admin does not type either | Editable default name is the mapping key | New program. Do not invent mapping until range / group identity is settled |
| Supplier mapping | Shipped [attribute-first mapping](../stock-management/SUPPLIER-CATALOG-MAPPING.md): phrase → attribute, alias to variant, catalog names stay SoT | Temporary **map by display name**; rename updates aliases and shows impact prompt | Do not rip out shipped mapping. Ask product lead how name-map sits beside attribute-map |
| Catalog name authorship | [../product-catalog/README.md](../product-catalog/README.md): “Admin does not type either” SKU or name | Admin may keep or edit the generated default name | Needs catalog SoT update after confirmation |

---

## 6. What the call showed was already partially live

Use this only as meeting evidence, not as proof of current Dec 26 code.

- Admin SKU grouping UI existed enough for Naman to create a group, hit sell-price mismatch, and open a review matrix.
- Naman could list KT products and see axis / ADD exploded rows.
- Customer search on admin create-order was acceptable.
- Finance had some bill-from-order path that Naman did not understand as a standalone create-bill screen.
- Landing page existed but was not live; contact email was the remaining blocker that day.
- Resend domain on a contact subdomain was added and verified during the call. DNS records were configured on Hostinger. **Do not record keys or values here.**

---

## 7. Open questions (ask Naman / product lead)

1. After grouping, is stock still per `LensProductPower` leaf, or one quantity per merged cell on the group matrix?
2. Do we **stop generating** ADD / eye variant rows, or keep them in DB and only collapse the UI / cards?
3. Can one parent have **multiple** SKU groups? Naman asked. Current docs say no.
4. When a later range would fill empty grouped cells (`+4×2` covering gaps), auto-attach or manual? Naman thought auto-map would be correct and then skipped trying it.
5. Wholesale: exact screenshot flow for web vs mobile vs employee portal?
6. Direct bill: reuse admin create-order, or a new Finance → Sales bill screen?
7. Non-lens: separate inventory module, or finance items list?
8. Mapping-by-name: unique names required? What if two products share a display name?
9. Plus-power plano block: only customer shop, or also admin / on-behalf / wholesale?
10. Keep shipped attribute-first supplier mapping, add name-map as a temporary receive path, or replace?

---

## 8. Explicit non-goals from this call

- Rewriting grouping architecture from zero. Both said that would waste the current build.
- Treating Naman’s personal Google Sheet as the system of record. He uses it as a text list of power ranges for initial setup and sharing.
- Buying Hostinger Domain Shield now. Maulik said it matters more at high traffic.
- GST / mobile OTP vendor setup as a blocker for landing email. Naman accepted small per-use cost later.
- Putting API keys or D-U-N-S digits into repo docs.

---

## 9. Ops and launch (same day; not catalog schema)

Recorded so agents do not mix these into M1–M11.

| Item | Owner | Meeting outcome |
|------|-------|-----------------|
| Landing SaaS-on-top, B2B commerce below | Maulik | Not live yet at call time; preview first, then publish. Keshav was on leave |
| Contact-us email via Resend | Maulik after Naman created account | Subdomain used so the root domain is protected. 3000 free emails / month on the plan discussed |
| Employee web portal URL | Maulik | Naman had lost the link |
| Third-party doc | Naman | Finish before leaving office 4–5 PM that day |
| D-U-N-S | Naman | 9-digit number received via Apple application path. Wait 2 business days, then Apple / Google developer profiles around 25–26 Dec |
| Business profiles on 3 services from Maulik’s PDF | Naman | After the call |
| Delete shared Resend key message | Naman | After Maulik confirms it is applied |
| EOD progress report | Maulik | What completed 23 Dec vs what needs more time |
| Follow-up meeting | both | Next day to review completed work and the published web app |

Email / GST / OTP cost notes from the call:

- Email: 3000 / month free on the discussed plan; cost starts after the monthly limit.
- GST verification and mobile OTP: small rupee cost; Naman said this is acceptable.

---

## 10. Transcript corrections agents must apply

| Spoken / Gemini text | Meaning |
|----------------------|---------|
| crypto, cryptog, cryptograph, hardcore KT, Hardcode KT | Kryptok |
| access, accesses | axis |
| mattress | matrix |
| wil, wheel | bill |
| se ling, seling | selling |
| DNS, DNB, DS | D-U-N-S |
| recent.com, resx.com, redex | Resend / DrishX domain |
| Kchef, Kesha, Queso | Keshav |
| SAS | SaaS |
| `- 290`, `-2 180` | `-2` cylinder at axis 90 / 180 |
| addition 1 to 3 | ADD +1.00 to +3.00 |
| `000 spherical by 000 cylinder` | plano `0.00 / 0.00` |

Gemini next-step lists repeat and sometimes invent “exclude addition from SKU creation” as if architecture were already thrown away. The call kept addition / eye as **order** fields and asked not to explode SKU lists.

---

## 11. Session checklist for the next agent

1. Read this file, then the matching SoT: catalog, grouping, finance, orders, supplier mapping.
2. List conflicts in §5 before any schema change.
3. Do not implement mapping-by-name until M1 / M3 identity is decided.
4. Do not treat Gemini summary bullets as more accurate than this cleaned transcript.
5. Landing / email / D-U-N-S are ops, not catalog architecture.
6. After code, update runbooks. Do not rewrite `CLIENT-PLAN.md` unless the doc owner asks.
7. Work one change at a time. Confirm the first item with the product owner before implementing.
