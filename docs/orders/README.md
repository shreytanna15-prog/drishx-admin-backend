# Orders cutover (catalog SoT)

**Audience:** Engineers  
**Product:** Keep the same UX feel for customers and staff. No redesign.  
**Data:** Keep legacy tables and historical order rows. New stockable writes use catalog. Old rows stay readable forever.

## Finance is deferred

**Out of this program (will change totally later):**

- Pair / piece price math and money display redesign  
- GST / HSN / tax line construction redesign  
- Invoice amount formula redesign  
- Weighted average cost UI  

Still **do** keep today’s place/cancel finance **hooks** working (credit gate, loyalty reverse, void unpaid invoice, invoice create call) so ops do not break. Do not invent a new money model here.

## What must be 100% in this program

Everything else that ships stockable orders on catalog:

- Identity dual columns + dual-read APIs  
- Cart / checkout / storefront buy path for SV/KT/V2  
- LIVE for self-serve + walk-in; NON_LIVE admin-only (server-enforced)  
- Admin create = web shop + customer + browser tabs + UI freeze bubble  
- Wholesale attribute remap + compare script + power ids on lines  
- Mobile storefront UI restore + storefront buy APIs  
- Cancel / pick / pack / delivery-at-pack / procurement / dispatch / labels that are **not** finance redesign  
- Edge cases in [ACCEPTANCE-EDGE-CASES.md](./ACCEPTANCE-EDGE-CASES.md)  
- Must-preserve list in [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md)

## Reading order

1. [00-CONTEXT.md](./00-CONTEXT.md) — dual identity, files, gaps  
2. [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md) — non-negotiable ops  
3. [CODE-PATH-INVENTORY.md](./CODE-PATH-INVENTORY.md) — known API/UI paths (grows with code)  
4. [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md) — plan ↔ code; edges found while coding  
5. Phase docs A → F in order  
6. [ACCEPTANCE-EDGE-CASES.md](./ACCEPTANCE-EDGE-CASES.md) — staging checklist (grows with code)  
7. [GO-CRITERIA.md](./GO-CRITERIA.md) — what “100% sure” means  
8. Stock context: [../stock-management/README.md](../stock-management/README.md)

## Phase map

| Doc | Focus | Depends |
|-----|--------|---------|
| [PHASE-A](./PHASE-A-IDENTITY.md) | Dual order identity, dual-read lists/detail, place payload | Stock catalog live |
| [PHASE-B](./PHASE-B-CART-CHECKOUT.md) | Cart + checkout + LIVE force + on-behalf | A |
| [PHASE-C](./PHASE-C-SHOP-PARITY.md) | Shop PDP + mobile UI restore + buy | B |
| [PHASE-D](./PHASE-D-ADMIN-TABS.md) | Admin create = shop + tabs + freeze | B, C patterns |
| [PHASE-E](./PHASE-E-WHOLESALE.md) | Wholesale remap + compare + power ids | A, B |
| [PHASE-F](./PHASE-F-SATELLITES.md) | Labels, GST **display** hooks, alternate power — **not** money redesign | A–E |

## Sequencing

```text
A (identity + dual-read)
 └─► B (cart/checkout + LIVE policy)
      ├─► C (shop + mobile restore)
      ├─► D (admin shop+tabs) ── can parallel C after B
      └─► E (wholesale)
           └─► F (satellites / polish)
```

Flags: prefer feature flags per surface so rollback does not require deleting data.

## Plan ↔ code (how we get a perfect fit)

Docs **cannot** name every edge case up front — many only show up when you implement.  
That is expected. We still get a full fit by **planning here** and **feeding edges back while coding**:

→ [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md) (mandatory same-PR update to inventory + ACCEPTANCE)

## 100% sure

Defined in [GO-CRITERIA.md](./GO-CRITERIA.md): inventory → phase done → tests → staging ACCEPTANCE → rollback.  
New path/edge found in code → update docs **in the same PR** (see feedback loop).

## Related

- Stock SoT: `docs/stock-management/`  
- Walk-in Path C: `docs/requested-changes.md`  
- Client follow-ons pointer: `docs/stock-management/CLIENT-FOLLOW-ONS.md`  
- Staging Gate 3 run sheet: [STAGING-ACCEPTANCE-RUN-2026-12-16.md](./STAGING-ACCEPTANCE-RUN-2026-12-16.md)  
- Wholesale map: [WHOLESALE-LEGACY-MAP.md](./WHOLESALE-LEGACY-MAP.md)
