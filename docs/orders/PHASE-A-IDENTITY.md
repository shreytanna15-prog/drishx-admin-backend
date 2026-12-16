# PHASE-A — Order identity = catalog power leaf

**Status:** Done (code) — staging ACCEPTANCE §A pending Gate 3  
**Depends on:** Stock S4+ shipped; catalog leaves priced  
**Repos:** `drishx-admin-backend` (schema + place APIs + serializers foundation)  
**Read:** [00-CONTEXT.md](./00-CONTEXT.md), [00-PRESERVE-BEHAVIOURS.md](./00-PRESERVE-BEHAVIOURS.md), [DEV-FEEDBACK-LOOP.md](./DEV-FEEDBACK-LOOP.md), [README.md](./README.md)

**Finance:** Do not redesign pair pricing / money. Keep writing today’s price fields from `sellingPrice` + existing helpers.

---

## Goal

Make **`lensProductPowerId`** the only identity for **new** stockable retail order writes. Legacy polymorphic lens FKs remain on the row for historical reads — **do not set them** for new catalog placements. Do **not** delete or null historical legacy FKs on old rows.

---

## In scope

1. Write contract for `placeCatalogOrder` / catalog branch of `POST /api/orders`:
   - Required: `lensProductPowerId`, positive integer qty, customer id, actor  
   - `stockMode`: `LIVE` | `NON_LIVE` (who may send NON_LIVE enforced in B/D; A keeps server support)  
   - Price from `LensProductVariant.sellingPrice`; reject unpriced / mid-flight price change (409)  
   - Family allowlist SV/KT/V2 only (`FAMILY_UNSUPPORTED` otherwise) — PRESERVE §2  
2. `Order` create for catalog path:
   - Sets `lensProductPowerId`  
   - Sets `lensType` only as **derived display enum** from family code — not as legacy FK driver  
   - Leaves `singleVisionLensId` / `kryptokLensId` / … **null** on **new** rows  
   - Snapshots sph/cyl/axis/add/eye from the power + variant  
   - Keeps delivery service id, dispatch slot, assignee, attribution, tier snapshot, invoice create call  
3. `OrderPowerVersion` v1 for catalog orders uses `lensProductPowerId`  
4. Admin/API serializers: when `lensProductPowerId` present, resolve label via variant/product **name** + powers (**not** legacy lens include). Minimum so admin catalog orders are readable (F deepens).  
5. Dual-read: historical legacy-only rows still serialize correctly  
6. Tests: LIVE success; LIVE shortage reject; NON_LIVE partial reserve + PR; freeze block; inactive variant; price 409; credit gate; attribution  

---

## Migration / data

| Do | Do not |
|----|--------|
| Add/use dual identity columns | Drop legacy FK columns |
| Dual-read serializers | Backfill all history (optional later) |
| Keep old rows as-is | Rewrite historical `lensId`s |

---

## Out of scope

- Cart schema rewrite (PHASE-B)  
- Shop PDP (PHASE-C)  
- Admin tabs UX (PHASE-D)  
- Wholesale (PHASE-E)  
- Finance / GST formula redesign (later)  
- RX  

---

## Schema notes

Prefer **no breaking drop** of legacy FK columns. Optional later: nullable `lensType` only if all clients tolerate — default keep derived non-null `lensType` without legacy FKs.

`CartReservation` may still require `lensId` until B — document bridge debt; do not ship A as “cart done.”

---

## Key files

| File | Role |
|------|------|
| `app/lib/catalog/place-catalog-order.ts` | Place + side-effects |
| `app/lib/catalog/catalog-order-stock.ts` | LIVE/NON_LIVE reserve |
| `app/api/orders/catalog/route.ts` | API |
| `app/api/orders/route.ts` | Short-circuit when power id present |
| `app/lib/admin-orders.ts` (+ serializers) | Labels |
| `prisma/schema.prisma` | `Order`, related |

---

## Ops checklist

- [ ] Place under stock-check freeze fails cleanly  
- [ ] Concurrent LIVE places do not oversell  
- [ ] Cancel path still finds catalog orders (identity only — cancel polish in F)  
- [ ] Open reserved includes catalog order qty  

---

## Done when

- [ ] New catalog places never set legacy lens FKs  
- [ ] Admin list/detail shows catalog product **name** + powers for pure catalog orders  
- [ ] Historical legacy orders still readable  
- [ ] Tests cover LIVE / NON_LIVE / freeze / price / credit  
- [ ] ACCEPTANCE §A items for identity checked
