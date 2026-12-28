# Product SKU grouping — context (read before planning or coding)

**Audience:** Engineers + AI agents starting a session on this program  
**Repos:** `drishx-admin-backend`, `drishx-web-app`, `drishx-mobile-app`  
**Companion plan:** [developer-plan.md](./developer-plan.md) — **full build guide** (DB, APIs, business logic, admin/web/mobile UI wireframes, codebase DNA, tests, §15 edges)  
**Source intent:** Client meeting Dec 10, 2026 (manual SKU grouping / multi-range one sell card)  
**Not this folder:** Client brochure / marketing “client plan”

> **Update (Dec 28, 2026): group as one product.** These V1 decisions below are replaced:
> - A parent may hold several groups. Membership is by range × axis card, and leftover ranges stay sellable.
> - An active group is presented as one product across the admin catalog, cart, orders, wholesale, bills, stock views, and matrix. Wholesale and stock are no longer raw-SKU only.
> - The default group name is generated from the product attributes and member ranges.
> - New clients use the `view=sell` picker and send `groupId` or `rangeKey` to resolve. The V1 picker remains as a legacy fallback.
> - Several groups on one product can be active together as long as their powers do not overlap.
>
> See [runbook.md](./runbook.md) and [client-followups.md](./client-followups.md).

---

## 1. Why this exists

Optical wholesale catalogs often price **several power ranges as one sellable item** (same purchase/sell price, one customer-facing card), while the system correctly stores them as **separate SKUs** (`LensProductVariant` = power range × optional axis × optional addition).

### Client Excel reality (authoring)

Ops sheets look like one parent product with **multiple power-band SKUs**. Labels often embed the band:

| Example label (ops cell) | Role |
|--------------------------|------|
| `Darkolite PG BR HMC Blue +3 Sph, +2 Cyl` | One SKU covering a plus SPH/CYL band |
| `Darkolite PG BR HMC Blue -6/-2` | Another SKU under the **same** parent, different (often minus) band |

**Price often rises with stronger / wider power.** Those bands stay **separate SKUs** with their own `sellingPrice` / `purchasePrice`. They are **not** one group unless ops intentionally sells them as one card.

**When two (or more) bands share the same customer selling price**, ops merges them into **one sell card** — that is `ProductSkuGroup`. Different sell prices → different groups or ungrouped SKUs (never force-merge unequal sell prices).

Matrix sheets (e.g. Dreamz-style SPH×CYL grids) paint **colored regions** for “where each SKU exists.” Admin **preview matrix** must mirror that: one color per member SKU over its legal cells; empty/uncolored = illegal (disabled on PDP). Collisions = two members claiming the same cell → block activate.

### Golden meeting example (V1 must behave like this)

**ONE PRODUCT CARD — select across multiple ranges**

| Ops / meeting label | Members (3 SKUs, same sell price) |
|---------------------|-----------------------------------|
| `Dreamz 1.60 BR +4, +3/+1, +2/+2` | `+4` · `+3/+1` · `+2/+2` |

Meaning:

- Customer / admin create sees **one** Dreamz 1.60 BR card (not three).  
- Under the hood: **three** `LensProductVariant` ranges, manually attached to one `ProductSkuGroup`.  
- User picks SPH/CYL over the **union**; illegal cells disabled (Excel color = where that range exists).  
- Typical tiling (smallest / deltas — authoring mental model):

| Member shorthand | Matrix meaning (illustrative) |
|------------------|-------------------------------|
| `+2/+2` | SPH up to +2, CYL up to 2.00 (base rectangle) |
| `+3/+1` | Extends SPH toward +3; CYL up to 1.00 in that band (not a second full overlap) |
| `+4` | Spherical-only tail (CYL forced 0) out toward +4 |

Same pattern as classic `+2×2` / `+3×1` / `+4` notes — **Dreamz naming is the client SoT string** for acceptance and fixtures.

Customers must **not** search three different cards. They open **one product**, scroll SPH/CYL, and illegal combinations are **disabled / snapped** — never silently remapped to another product.

**Stock and orders stay leaf-true:** every cart/order line still resolves to one `LensProductPower` (`lensProductPowerId`). Grouping is a **sell UX + bill label** layer, not a new stock identity.

### Group sell price (separate field)

Each member variant keeps its own `sellingPrice` and `purchasePrice` (catalog SoT for cost and for ungrouped sell).

Additionally, **`ProductSkuGroup.sellingPrice`** is a **dedicated customer-facing list price** for the grouped sell card:

- Set / shown on the group (PDP + admin create picker show this one number).  
- Activate requires every member’s `sellingPrice` **equals** the group field (and equals each other).  
- Changing a member’s sell price while the group is active is blocked (deactivate first).  
- `purchasePrice` stays **per variant only** — no group purchase field; cost can differ across members (A5).

Negotiated per-bill discounts (admin lowers a line on one invoice) are **finance**, not this field. See [../finance/context.md](../finance/context.md) — **implement finance after grouping**.

---

## 2. How this sits on existing SoT (do not confuse)

| Layer | Role | Grouping changes it? |
|-------|------|----------------------|
| `LensProduct` | Parent product (attributes, family) | Group **belongs to one** parent |
| `LensProductVariant` | **SKU** (range + axis + ADD + eye, prices) | **Members of a group** |
| `LensProductPower` | Exact SPH/CYL leaf + qty | Unchanged; cart/place target |
| `StorefrontCard` | Level 2 browse filters / merchandising | **Unchanged** — do not redesign |
| Orders cutover | Place/cart via `lensProductPowerId` | Group resolves **to** that leaf |
| Wholesale matrix | Per-SKU grid | **Ungrouped** in V1 |
| Stock / PO / power-wise / check / adjust | Ops on variants/leaves | **Ungrouped** |

**Storefront browse (family → cards → products) stays as shipped.** Grouping does **not** invent a new Level 2 card type or undo the mobile shop UI restore. It appears on **product detail / power picker** (web, mobile, admin create-order shop flow).

Related reading (do not rewrite as part of this program unless a cross-link is needed):

- [../stock-management/STOREFRONT-CATALOG-AND-NAV-SPLIT.md](../stock-management/STOREFRONT-CATALOG-AND-NAV-SPLIT.md)  
- [../orders/](../orders/) — catalog place identity  
- [../product-catalog/](../product-catalog/) — products & variants  

---

## 3. Locked decisions (do not reopen without product lead)

### Scope & surfaces

1. **V1 surfaces:** customer **web** shop PDP, customer **mobile** shop PDP, **admin create order** (same browse→detail→power path).  
2. **Wholesale:** ungrouped.  
3. **Stock / procurement / power-wise / matrix ops:** ungrouped.  
4. **Manual grouping only** — admin attaches SKUs. No auto-group from supplier tokens/names in V1.  
5. **Feature flag** gates shop + admin sell picker behavior.

### Grain & membership

6. **Member = `LensProductVariant` (SKU).** Powers are what the user picks; SKUs are what get grouped.  
7. **One parent product only** — no cross-`LensProduct` groups.  
8. **A SKU belongs to at most one group.**  
9. **KT:** do **not** force-merge all axis SKUs into one card. V1 proves primarily on **SV multi-range same price**; KT may be grouped **manually** only when ops wants same-price multi-range on one PDP.  
10. **Progressive:** not a V1 grouping focus (usually already separate / simpler).

### Entity & admin

11. Working name: **`ProductSkuGroup`** (rename OK if schema prefers shorter).  
12. **No extra merchandising chrome** for the group (no separate group image/chip system). Group is configured on the **product** admin page and consumed on PDP.  
13. **Admin-only** create/edit/activate/delete.  
14. **Delete group does not delete** products, variants, ranges, or leaves.  
15. Admin can attach/detach members, reorder, set primary, activate/deactivate, see **matrix preview** (colored legal cells).  
16. **Activate blocked** if any SPH/CYL(/axis) cell maps to **more than one** member leaf (overlap). Fix membership/ranges first.

### PDP / picker behavior

17. Flag **on** + **active** group → PDP uses **grouped picker only** (no per-member range tabs for those SKUs).  
18. Flag **off**, or no/inactive group → today’s per-variant / range UI.  
19. Show SPH and CYL controls over the **union** of member cells; **disable** illegal CYL for current SPH (and axis rules below).  
20. **Never** auto-switch to another product/SKU when the user hits an invalid cell.  
21. When SPH change makes current CYL illegal: keep if still legal; else clamp to **max allowed |CYL|** in that SPH band; else **CYL = 0**.  
22. If members differ by **axis**, user picks **axis first**, then SPH/CYL for that axis’s SKUs. If all members share one axis (or none), no axis step.  
23. **V1 activate rule:** either every customer-facing variant of that product is in the group, **or** non-members are explicitly not for sale on shop — **no half-grouped PDP**.

### Cart / price / bills

24. Add-to-cart / place still writes **`lensProductPowerId`** of the resolved leaf.  
25. Persist **group id** (and optional primary label) for **bill/order display** only — not stock SoT.  
26. Groups are **same selling-price** merges (Excel “merge row” / same-color price band analogy).  
27. **`ProductSkuGroup.sellingPrice`** is required for an active group; all members’ `sellingPrice` must match it. Unequal member sell prices → **block activate**.  
28. Power bands with **higher** list prices stay **out** of that group (separate SKU / later separate group) — “price increases with power” is modeled as **different SKUs**, not one group with a price ladder.  
29. Admin matrix preview colors = **member coverage** (Excel color cells); not a second price axis.

### Listing / search / filters

30. **Do not** change storefront Level 1–3 design or restored mobile chrome for this program.  
31. Search stays product/storefront as today; opening the **product** shows the grouped picker when active.  
32. Storefront filters unchanged; grouping does not drive Level 2 card filters.

---

## 4. Explicit non-goals (V1)

- Auto-grouping / supplier-token “smart merge”  
- Finance redesign, client price history, invoice discount engine — **[../finance/](../finance/)**; **ship after this grouping program**  
- One group that contains multiple different sell prices / “price ladder inside one picker”  
- WhatsApp / LLM ordering  
- Landing page work  
- Changing `StorefrontCard` IA or redoing shop browse UI  
- Wholesale grouped matrices  
- Deleting or merging historical stock rows when a group is deleted  
- Backfilling all catalog into groups  

## 4b. Sequencing vs finance

```text
1. Product SKU grouping (this folder) — same-price multi-range sell card + matrix colors
2. Finance V1 (docs/finance) — Vyapar-inspired admin billing, negotiated line discounts,
   customer billing history — uses group label + group/list sellingPrice as the starting list
```

Do **not** build negotiated billing or party ledgers UX assuming ungrouped multi-card PDPs if Naman’s golden catalog is group-first. Finance may start as docs-only in parallel; **implementation order is grouping → finance**.

---

## 5. Domain rules agents must internalize

### “Smallest range first + deltas” (authoring mental model)

Ops/Naman author ranges so:

- The **smallest / first** range contains the **full base rectangle**.  
- Later ranges add **only what was not already covered** (tiling), not a second full overlapping rectangle blindly.

At **runtime**, the picker does **not** need to invent supplier nomenclature. It only needs:

1. Member SKUs (variants) with their sph/cyl(/axis) bounds and existing power leaves (or generatable cells).  
2. Union of legal cells.  
3. Deterministic **cell → single variant → leaf** map (activate forbids collisions).

### Customer vs trader complexity

Client is a **trader**: supplier bills may collapse several of *our* SKUs into one supplier line. That mapping is **supplier alias / finance**, not this group’s job. This group is **client-facing sell selection**.

### Same sell price ≠ same stock

Same `sellingPrice` (and matching `ProductSkuGroup.sellingPrice`) across members does **not** merge on-hand qty. Each leaf keeps its own quantity; reservation uses the chosen leaf.

### Price increases with power

If band A is ₹X and band B is ₹Y (Y > X), they are **two SKUs**. Group only the bands that share ₹X (or only those that share ₹Y). Never put A and B in one active group.

---

## 6. Glossary

| Term | Meaning here |
|------|----------------|
| **SKU** | `LensProductVariant` |
| **Leaf / power** | `LensProductPower` (exact SPH/CYL under a variant) |
| **Group** | `ProductSkuGroup` — ordered set of SKUs under one `LensProduct` that share one sell price |
| **Group selling price** | `ProductSkuGroup.sellingPrice` — customer list price for the sell card |
| **Grouped picker** | Single SPH/CYL(/axis) UI over union of member cells |
| **Matrix color region** | Excel / preview paint for which member owns which SPH×CYL cells |
| **Storefront card** | Merchandising filter card — **orthogonal** to grouping |

---

## 7. Success picture (what “done” feels like)

Naman activates **`Dreamz 1.60 BR +4, +3/+1, +2/+2`** as one group (three members, one `sellingPrice`). On web, mobile, and admin create-order:

- User opens **one** Dreamz 1.60 BR product card.  
- Scrolls SPH past +2 → CYL options shrink (e.g. max 1.00 for `+3/+1` band); into `+4` band → CYL locks to 0.  
- Invalid cells cannot proceed (no silent remap to another range).  
- Cart line shows human product / group label; stock moves on the **correct** leaf.  
- Invoice/order display can show group-aware label; inventory screens still show raw SKUs (`+4`, `+3/+1`, `+2/+2`).

---

## 8. Edge cases

Full checklist (authoring, picker, cart/stock, admin lifecycle, KT/axis):  
→ [developer-plan.md §15 Edge cases](./developer-plan.md#15-edge-cases-must-handle).

Agents must not implement grouping without reading that section. Meeting Dec 10 edges (SPH bands that shrink CYL, spherical-only tails, no silent SKU remap, tiled ranges) are spelled out there — not only in locked decisions above.

---

## 9. Session checklist for AI / engineers

Before proposing schema or UI:

1. Re-read **§3 Locked decisions**, **§4 Non-goals**, and **§8 / plan §15 edge cases**.  
2. Confirm change does **not** alter storefront card browse.  
3. Confirm cart/place still ends at `lensProductPowerId`.  
4. Prefer admin matrix preview + activate validation over clever runtime overlap heuristics.  
5. Implement web + mobile + admin create picker together for the same API contract.  
6. Follow plan **§1 Codebase DNA** and UI wireframes **§6–§9** (AdminPage tokens, `PrescriptionWheelPicker` DNA, no new design system).  

Then implement in order **P0→P6** from [developer-plan.md](./developer-plan.md).  
Ops flag + staging ticks: [runbook.md](./runbook.md).
