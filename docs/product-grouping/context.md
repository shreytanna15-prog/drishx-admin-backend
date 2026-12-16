# Product SKU grouping — context (read before planning or coding)

**Audience:** Engineers + AI agents starting a session on this program  
**Repos:** `drishx-admin-backend`, `drishx-web-app`, `drishx-mobile-app`  
**Companion plan:** [developer-plan.md](./developer-plan.md)  
**Source intent:** Client meeting Dec 10, 2026 (manual SKU grouping / multi-range one sell card)  
**Not this folder:** Client brochure / marketing “client plan”

---

## 1. Why this exists

Optical wholesale catalogs often price **several power ranges as one sellable item** (same purchase/sell price, one customer-facing card), while the system correctly stores them as **separate SKUs** (`LensProductVariant` = power range × optional axis × optional addition).

Classic single-vision example (same price):

| Supplier / ops shorthand | Meaning in matrix terms |
|--------------------------|-------------------------|
| `+3×1` | SPH up to +3, CYL up to 1.00 (full rectangle for that band) |
| `+2×2` | SPH up to +2, CYL up to 2.00 |
| `+4` (spherical only) | SPH up to +4, CYL effectively 0 beyond the prior bands |

Customers must **not** search three different cards. They open **one product**, scroll SPH/CYL, and illegal combinations are **disabled / snapped** — never silently remapped to another product.

**Stock and orders stay leaf-true:** every cart/order line still resolves to one `LensProductPower` (`lensProductPowerId`). Grouping is a **sell UX + bill label** layer, not a new stock identity.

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
26. Groups are **same-price** merges (Excel “merge row” analogy). Unequal selling prices among members → block activate (or warn + block) in V1.

### Listing / search / filters

27. **Do not** change storefront Level 1–3 design or restored mobile chrome for this program.  
28. Search stays product/storefront as today; opening the **product** shows the grouped picker when active.  
29. Storefront filters unchanged; grouping does not drive Level 2 card filters.

---

## 4. Explicit non-goals (V1)

- Auto-grouping / supplier-token “smart merge”  
- Finance redesign, client price history, invoice discount engine (separate program; V1 billing discounts elsewhere)  
- WhatsApp / LLM ordering  
- Landing page work  
- Changing `StorefrontCard` IA or redoing shop browse UI  
- Wholesale grouped matrices  
- Deleting or merging historical stock rows when a group is deleted  
- Backfilling all catalog into groups  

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

### Same price ≠ same stock

Same selling price across members does **not** merge on-hand qty. Each leaf keeps its own quantity; reservation uses the chosen leaf.

---

## 6. Glossary

| Term | Meaning here |
|------|----------------|
| **SKU** | `LensProductVariant` |
| **Leaf / power** | `LensProductPower` (exact SPH/CYL under a variant) |
| **Group** | `ProductSkuGroup` — ordered set of SKUs under one `LensProduct` |
| **Grouped picker** | Single SPH/CYL(/axis) UI over union of member cells |
| **Storefront card** | Merchandising filter card — **orthogonal** to grouping |

---

## 7. Success picture (what “done” feels like)

Naman activates a group on an SV product with `+3×1`, `+2×2`, and `+4` SKUs. On web, mobile, and admin create-order:

- User opens **one** product.  
- Scrolls SPH past +2 → CYL options shrink (e.g. max 1.00); past +3 → CYL locks to 0.  
- Invalid cells cannot proceed.  
- Cart line shows human product name; stock moves on the **correct** leaf.  
- Invoice/order display can show group-aware label; inventory screens still show raw SKUs.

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

Then follow [developer-plan.md](./developer-plan.md).
