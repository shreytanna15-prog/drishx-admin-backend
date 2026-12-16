# PHASE-D — Admin create order (shop parity + tabs + freeze bubble)

**Status:** Done (code) — default shop browse→detail→cart; quick power = escape hatch; staging §E pending Gate 3  

**Depends on:** PHASE-C (shop buy path exists to reuse); can start UI shell after B  
**Repos:** `drishx-admin-backend` (admin UI + APIs)  
**Read:** [00-CONTEXT.md](./00-CONTEXT.md) §6, [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md), [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md)

**Finance:** Show tier/credit as today; do not redesign money.

---

## Goal

Replace the current **CATALOG search wizard** as the primary stockable create experience with:

1. **Same shop flow as web** (storefront browse → detail → cart) inside admin  
2. **Customer** search + walk-in (Path C / eligibility unchanged)  
3. **Browser-like tabs** — multiple customers / drafts at once  
4. **UI-only freeze bubble** for powers in the active tab (no TTL server soft-reserve)  
5. **LIVE** default for walk-in / on-behalf; **NON_LIVE** available **admin-only**

RX may remain a separate entry — do not block D on RX redesign.

---

## In scope

### UI architecture

- Tab = `{ customerId | walk-in draft, cart draft, uiFreezeSet, stockMode }`  
- Open / close / switch without losing other tabs (client state; optional `sessionStorage`)  
- Closing tab clears that tab’s freeze bubble  
- Reuse shop patterns from web — **same feel**, admin chrome ok  
- Max tabs soft limit (e.g. 8)

### Customer step

- Keep Search \| Walk-in from `admin-create-order-panel.tsx` / eligibility  
- Show customer summary (tier, credit, business name)  
- Attribution via `resolveOrderAttribution`

### Stock: freeze bubble (UI only)

- On add to tab cart: bubble “In this tab: N units @ &lt;name / power&gt;”  
- **Not** a DB reservation  
- Place still atomic in `placeCatalogOrder`  
- Place fail → update bubble, error, refresh availability  
- Races (two tabs / two admins / refresh loses bubble) are acceptable and documented

### Place

- Catalog checkout from B  
- Admin may select NON_LIVE → shortage → procurement (PRESERVE)  
- Multi-line: same batch semantics as shop  
- Delivery / dispatch / assignee side-effects unchanged  

### Deprecate

- “Search SKU → pick leaf” must not be the **only** UX  
- Optional secondary “Quick power” escape hatch — label it; default = shop flow  

---

## Out of scope

- Wholesale inside admin tabs (can follow E; not required to finish D)  
- Server-side tab draft sync across devices  
- TTL soft holds  
- Finance redesign  

---

## Key files

| Path | Role |
|------|------|
| `components/admin-create-order-panel.tsx` | Replace / compose |
| `app/(admin)/orders/new/page.tsx` | Host tabs |
| Walk-in / eligibility libs | Reuse |
| Catalog / storefront APIs | Reuse from C |

---

## Edge cases

- Switch customer on tab with cart → confirm discard  
- Pending walk-in orderability (existing rules)  
- Credit fail on place  
- NON_LIVE creates procurement demand visible in procurement UI  
- Freeze + LIVE race → clean 409  
- Tab spam limit  

---

## Done when

- [ ] Admin can open 2+ tabs for different customers and place LIVE via shop-like flow  
- [ ] Freeze bubble per tab; no DB hold until place  
- [ ] NON_LIVE only in admin UI + ADMIN API  
- [ ] Walk-in + search still work  
- [ ] Labels correct on order detail  
- [ ] ACCEPTANCE §E checked
