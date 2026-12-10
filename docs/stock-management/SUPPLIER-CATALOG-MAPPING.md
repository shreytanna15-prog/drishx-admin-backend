# Supplier Catalog Mapping (attribute-first)

**Audience:** Client + engineers  
**Status:** Implemented — phrase → attribute teach, confirm alias, receive candidates  
**Related:** [CLIENT-PLAN.md](./CLIENT-PLAN.md) · [DEVELOPER-GUIDE.md](./DEVELOPER-GUIDE.md) · product-catalog naming stays SoT

## Problem

Suppliers name products in their own language (Excel titles, brand series, power-band slang). DrishX catalog parents/variants use **admin-owned** attributes and auto SKU/name. Receive keys on catalog identity (`lensProductPowerId` or variant + SPH/CYL), not free-text titles. Without teaching tokens and confirming a map, supplier sheets cannot resolve into stock leaves.

## Locked decisions

1. **Catalog remains source of truth.** Never create/rename `LensProduct` / variant / SKU from Excel.
2. **No coded optical grammar.** `DECENTRX`, `1.56`, `FF`, `±` mean whatever admin teaches in phrase maps.
3. **Primary teach layer = phrase → attribute** (family / base / index / coating / … / power range / axis / TAG). Not “pick a SKU” first.
4. **Receive finalize = confirm once (1B).** Tokens never auto-post stock. Show candidate(s); admin confirms; then alias is trusted.
5. **Their name ↔ our name lives off-product.** After confirm, `SupplierProductAlias` stores supplier title → `LensProductVariant` (UI shows our product label + SKU). Many titles (and many suppliers) may point at the same variant. **Not** a field on `LensProduct`.
6. **Stock leaf unchanged:** confirmed variant + Excel SPH/CYL → `LensProductPower`.

```text
Excel title → tokenize (longest phrase) → phrase maps → attribute AND match
  → candidates → admin Confirm → SupplierProductAlias (MAPPED)
  → next receive: alias fast path → SPH/CYL → power leaf → stock
```

## Phrase maps

`SupplierPhraseMap` (global or per-supplier) + targets:

| targetType | Meaning |
|------------|---------|
| `FAMILY` | Lens family id |
| `ATTRIBUTE_VALUE` | Base / index / coating / color / material / diameter / progressive type id |
| `AXIS` | Axis master id |
| `POWER_RANGE` | Power-range master id |
| `TAG` | Soft text hint (sku/name contains) — never sole identity |

Admin UX: **Procurement → Catalog maps → A · Phrase maps** — pick masters by type (searchable), not raw ids.

## Title resolve + confirm

**B · Title resolve:** paste titles onto selected suppliers → import UNMAPPED aliases → `resolveTitleByAttributes` returns candidates (our name + SKU). Actions: **Confirm** (writes alias), **Ignore**, teach unknown tokens, rare **Manual SKU** override.

**C · Confirmed maps:** table of supplier | their title | our product/variant | skuCode | status.

## Alias (their / our name)

`SupplierProductAlias`: `supplierId` + `externalName` / `externalKey` → `lensProductVariantId` when `MAPPED`. Unique `(supplierId, externalKey)`. Many rows may share one variant.

## Receive

1. Prefer Excel identity (power id / SKU + SPH/CYL).
2. Else: if alias `MAPPED` → variant + SPH/CYL → power.
3. Else: attribute resolve → **unresolved + candidates** (no stock). Confirm alias in UI or Catalog maps, then re-upload.
4. Confirm blockers still require mapped titles (or ignored/excluded rows).

## Non-goals

- Auto stock from tokens without confirm.
- Storing supplier titles on `LensProduct` / variant.
- Inventing catalog rows from Excel.
- Mapping title alone to power leaf without SPH/CYL.
- Hardcoded meanings for supplier slang.

## Code map

| Area | Path |
|------|------|
| Schema | `SupplierProductAlias`, `SupplierPhraseMap` (+ targets) |
| Domain | `app/lib/supplier-catalog-map.ts` (`resolveTitleByAttributes`, `resolveReceiveRow`, phrase CRUD) |
| APIs | `/api/procurement/catalog-maps/*`, supplier-scoped aliases/phrases |
| Admin client | `app/lib/admin-supplier-catalog-map.ts` |
| UI | `/procurement/catalog-maps`; receive unmatched candidates |
| Smoke | `scripts/smoke-catalog-map.ts` |
