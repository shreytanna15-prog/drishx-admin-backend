# Runbook — Environment flags

**One live environment** (decision V1, 2026-12-19). No staging. Any flag change needs a restart/redeploy.

| Env var | Code default | Reader | `0/false/off` effect | `1/true/on` effect | When to use `0` |
|---|---|---|---|---|---|
| `CATALOG_SELF_SERVE_ORDERS` | **1** | `app/lib/catalog/catalog-order-feature-flags.ts` | CUSTOMER/EMPLOYEE catalog writes → `503 CATALOG_SELF_SERVE_DISABLED`; ADMIN still allowed | catalog ordering allowed | emergency stop of catalog placement |
| `LEGACY_SELF_SERVE_ORDERS` | **0** | same file | legacy writes blocked for **every role incl. ADMIN** (D4); reads untouched | legacy writes re-enabled | normal state is `0`; set `1` only as a temporary rollback |
| `PRODUCT_SKU_GROUPING` | **1** | `app/lib/catalog/product-sku-group-feature-flags.ts` | storefront pickers fall back to legacy lists | grouped pickers active | emergency grouping kill-switch |
| `ADMIN_ORDER_NEGOTIATE` | **1** | `app/lib/finance/admin-order-negotiate-feature-flags.ts` | negotiation editors hidden; quote/place with negotiation fields → `503 NEGOTIATION_DISABLED` | negotiation enabled (ADMIN only) | emergency negotiation rollback |

## Rollback playbook
| Symptom | Action | What stays safe |
|---|---|---|
| Bad negotiation behaviour / money dispute | `ADMIN_ORDER_NEGOTIATE=0` + restart | Existing negotiated orders keep snapshots; generic re-price stays blocked |
| Grouping picker misbehaves | `PRODUCT_SKU_GROUPING=0` + restart | Legacy lists shown; group rows intact; admin CRUD available |
| Catalog ordering incident | `CATALOG_SELF_SERVE_ORDERS=0` + restart | Existing orders unaffected; ADMIN can still serve customers |
| Need old ordering temporarily | `CATALOG_SELF_SERVE_ORDERS=0` + `LEGACY_SELF_SERVE_ORDERS=1` (+ negotiation `0`) | Legacy paths work; record the incident; revert after the fix |

## Migrations
`prisma migrate deploy` runs against the live database. Always `npx prisma generate` after a schema change, and back up before deploying a migration.
