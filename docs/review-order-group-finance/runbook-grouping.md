# Runbook — Grouping ops

**Applies to:** Product SKU grouping (P0–P6) and the completed review items I-24…I-32.

## Flag
| Env | Default | Meaning |
|---|---|---|
| `PRODUCT_SKU_GROUPING` | **ON (1)** | Grouping presentation is live (D2). The flag is an **emergency kill-switch only**; set `0` + restart to fall back to legacy power lists. Admin CRUD keeps working either way. |

## Setup checklist (admin)
1. Inventory → product → SKU group section.
2. Select members (all customer-facing variants of the product must be included; prices must be equal).
3. Set the group selling price and (optionally) the primary member.
4. Use the up/down arrows to set the member order (`sortOrder`).
5. Save, preview (per-axis matrix), then Activate.

## Activation failures
- `GROUP_NOT_ACTIVATABLE` with messages → fix the listed cause (missing variants, price mismatch, overlapping ranges).
- Overlapping cells are shown in red in the preview per axis.

## Health
- `GET /api/admin/catalog/sku-groups/health` lists active groups that would degrade to the legacy list (fewer than 2 active members or colliding ranges).
- The storefront picker never sells a wrong SKU: a corrupt group serves the legacy list and reports `degraded` in the picker DTO.

## Price drift
- If a member variant's price differs from the group price, orders still place at the group list price and a warning is logged (`[catalog-price-drift]`) plus the admin drift badge.
- Fix by aligning the variant price with the group price (or deactivating and re-creating the group).

## API paths (as shipped)
`/api/admin/catalog/lens-products/:id/sku-group` (+ `/activate`, `/deactivate`, `/preview`) and `/api/admin/catalog/sku-groups/health`. The plan's earlier path references are superseded (I-32).

## Rollback
Set `PRODUCT_SKU_GROUPING=0`, restart. Storefront shows legacy lists; group rows are untouched; deactivate/activate still works in admin. Revert to `1` when fixed.
