# Plan: Stock Check & Adjustment — P4–P8 (Adjustment Matrix + Polish)

## Goal

Implement the Stock Adjustment Level 3 matrix (editable on-hand + single/bulk save), Excel export/import, history table, and final polish for both Stock Check and Stock Adjustment modules. This completes the Stock Check & Adjustment slice (P0–P8).

## Context

- Handoff doc: `docs/stock-management/STOCK-CHECK-ADJUSTMENT.md` §4.4, §6, §8
- P0–P3 already built: shared skeleton (Level 1/2 for both modules), Stock Check Level 3 matrix + freeze batch
- Existing adjustment APIs: `createCatalogStockAdjustmentRequest`, `createBulkCatalogStockAdjustmentsRequest`, `fetchCatalogStockAdjustments`, `fetchCatalogStockPowers` in `app/lib/admin-stock.ts`
- Existing adjustment page (old leaf-level) at `app/(admin)/inventory/stock-adjustments/page.tsx` — will be fully replaced
- Existing check-session APIs already wired in P3

## P4: Stock Adjustment Level 3 Matrix (single-cell edit + save)

### Route

`/inventory/stock-adjustments/[productId]/[variantId]`

### What it does

1. Fetch matrix data via `fetchPowerWiseVariantMatrix(productId, variantId)` (same as Power-wise)
2. Render catalog matrix (SPH×CYL stubs + ADD columns) where each valid cell shows:
   - `Av: x` (muted, read-only reference)
   - Editable input for new on-hand quantity
3. Missing leaf → `Av: 0` + input (input disabled until leaf exists? No — allow creating new leaf via adjustment with variantId+sph+cyl)
4. Cross/`allowed: false` cells → `×` (not editable)
5. Selection modes: Single (click cell), Row (click row header), Column (click column header), Multi (Shift+click toggle)
6. One reason input + one "New qty" input in toolbar
7. Save button → creates audited adjustment record(s) per selected cell
8. After save: cell shows new Available value, selection clears, toast with count

### Files to create

| File | Purpose |
|------|---------|
| `app/(admin)/inventory/stock-adjustments/[productId]/[variantId]/page.tsx` | Level 3 matrix page |
| `components/catalog/stock-adjustment-matrix-panel.tsx` | Editable matrix panel with selection |

### Matrix panel design

Reuse `buildCatalogMatrix` layout. Cell rendering:
- Valid cell: `Av: x` (muted) + input field (editable, appears when selected)
- Selected cell: highlighted border (brand-primary), input active
- Cross/`allowed: false`: `×`
- `present: false`: empty (no input)

### Selection state

```ts
type SelectionMode = "single" | "row" | "column";
const [mode, setMode] = useState<SelectionMode>("single");
const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set()); // cell keys
```

Cell key = `${variantId}:${sph}:${cyl}` (encodeStockLeafKey).

**Click handlers:**
- Single mode: click cell → toggle that cell in selectedCells
- Row mode: click row stub → select all cells in that row (all ADD columns)
- Column mode: click column header → select all cells in that column (all CYL rows)
- Shift+click in any mode → add to selection (non-contiguous)

### Save flow

1. User selects cells + enters new qty + reason
2. Click "Save"
3. For each selected cell:
   - If leaf exists: `{ powerId: leafId, countedQty: newQty, reasonCode, reasonText }`
   - If no leaf (virtual): `{ variantId, sph, cyl, countedQty: newQty, reasonCode, reasonText }`
4. Call `createCatalogStockAdjustmentRequest` (single) or `createBulkCatalogStockAdjustmentsRequest` (multiple)
5. On success: clear selection, refresh matrix data, show toast with count

### Reason options

Reuse existing `CATALOG_STOCK_ADJUSTMENT_REASONS` and `CATALOG_STOCK_ADJUSTMENT_REASON_LABELS` from `admin-stock.ts`.

### History table (below matrix)

Reuse existing adjustment history table from old page (ID, When, Leaf, Before, Δ, After, Reason). Fetch via `fetchCatalogStockAdjustments({ q, limit })`.

### Reuse for P4

| File | Reuse |
|------|-------|
| `app/lib/admin-power-wise-stock.ts` | `fetchPowerWiseVariantMatrix` (data) |
| `app/lib/admin-stock.ts` | `createCatalogStockAdjustmentRequest`, `fetchCatalogStockPowers`, `fetchCatalogStockAdjustments`, reason labels |
| `app/lib/catalog/catalog-matrix.ts` | `buildCatalogMatrix`, `toCatalogMatrixVariants` |
| `app/lib/catalog/lens-product-stock-core.ts` | `encodeStockLeafKey` |
| `components/admin-shell.tsx` | `AdminPage` |
| `components/admin-skeletons.tsx` | `DetailSkeleton` |

---

## P5: Stock Adjustment Bulk Select + Bulk Save

### What it does

Extends P4's matrix with full bulk editing:
- **Row select:** Click row header (SPH stub) → selects entire row across all ADD columns
- **Column select:** Click column header (ADD) → selects entire column down all CYL rows
- **Multi non-contiguous:** Shift+click to add/remove cells from selection
- **Bulk save:** All selected cells saved with one reason + one qty (or per-cell qty if entered)

### UI changes

Add mode toggle toolbar above matrix:
```
Mode: [Single] [Row] [Column]    Selected: 12 cells
New qty: [___]  Reason: [____________]  [ Save ]  [ Reset ]
```

- In Single mode: each selected cell has its own input (per-cell qty)
- In Row/Column mode: one "New qty" input applies to all selected cells
- "Save" creates N adjustment records (one per selected cell)
- "Reset" clears selection + inputs

### Implementation

Selection logic:
- `selectedCells: Set<string>` (cell keys)
- `cellQtys: Record<string, string>` (per-cell qty input)
- `bulkQty: string` (shared qty for row/column mode)
- `reasonCode: string`, `reasonText: string`

Save logic:
- Map selected cells → `{ powerId or variantId+sph+cyl, countedQty, reasonCode, reasonText }`
- If 1 cell: `createCatalogStockAdjustmentRequest`
- If >1 cells: `createBulkCatalogStockAdjustmentsRequest`

### Edge cases
- Selected cell with no leaf (virtual) → include variantId+sph+cyl in payload
- Mixed selection (some with leaf, some without) → handle both in bulk payload
- Reason required when reasonCode === "other"

---

## P6: Stock Adjustment Excel Export

### What it does

Download Excel (and optionally PDF) of the current matrix showing Available per cell (reference).

### Implementation

Reuse Power-wise export pattern:
- Fetch matrix data (same as page)
- Build rows: stub columns + data columns, each cell = `Av: x` (or `×` for cross)
- Export via `exportSheetsToXlsxBuffer` (xlsx)
- Add download button to matrix page toolbar

### Files to create

| File | Purpose |
|------|---------|
| `app/api/admin/stock/adjustments/[productId]/variants/[variantId]/export/route.ts` | Export endpoint |

Or reuse Power-wise export with a flag. Simpler: create a dedicated export function in `app/lib/catalog/stock-adjustment-stock.ts` (or add to power-wise-stock.ts).

Recommend: add `exportStockAdjustmentVariantMatrix` to `app/lib/catalog/power-wise-stock.ts` (reuse data fetch, different cell format).

### Reuse for P6

| File | Reuse |
|------|-------|
| `app/lib/reports/export-workbook.ts` | `exportSheetsToXlsxBuffer` |
| `app/lib/pdf/simple-pdf.ts` | `PdfDocument` (if PDF needed) |

---

## P7: Stock Adjustment Excel Import

### What it does

Upload an Excel template to bulk-update on-hand quantities. Template columns: SKU (or SPH+CYL+range+axis) + new qty + reason. System parses, matches to `LensProductPower` leaves, creates adjustment records per leaf.

### Template format

| Column | Required | Notes |
|--------|----------|-------|
| SKU | Yes (or range+axis+SPH+CYL) | Match to `LensProductPower` |
| New Qty | Yes | Whole number ≥ 0 |
| Reason Code | Yes | From `CATALOG_STOCK_ADJUSTMENT_REASONS` |
| Reason Text | Optional | Required if reason = "other" |

### Implementation

1. Upload UI: file input + "Import" button on Level 1 (or separate import page)
2. Parse Excel using `xlsx` or `exceljs` (both in node_modules)
3. Validate each row: SKU exists, qty valid, reason valid
4. Show preview table with validation errors (highlight bad rows)
5. "Apply" button → bulk create adjustments via `createBulkCatalogStockAdjustmentsRequest`
6. Show result: N applied, M errors

### Files to create

| File | Purpose |
|------|---------|
| `app/api/admin/stock/adjustments/import/route.ts` | Parse + validate + apply import |
| Import UI component or section on Level 1 page | Upload + preview + apply |

### Validation rules
- Unknown SKU → error row (skip, don't apply)
- Negative qty → error row
- reason = "other" without text → error row
- Duplicate SKU in file → error row (or last wins — recommend error)

### Reuse for P7

| File | Reuse |
|------|-------|
| `app/lib/admin-stock.ts` | `createBulkCatalogStockAdjustmentsRequest`, `fetchCatalogStockPowers` (SKU lookup) |

---

## P8: Polish

### What it does

Final cleanup for both Stock Check and Stock Adjustment:

1. **Empty states** — "No products match", "No sheets", "No matrix coverage"
2. **Loading skeletons** — `CardGridSkeleton` (Level 1), `TableSkeleton` (Level 2), `DetailSkeleton` (Level 3)
3. **Error handling** — inline error messages, retry buttons
4. **History table** (Stock Adjustment Level 3) — reuse existing adjustment history table (ID, When, Leaf, Before, Δ, After, Reason)
5. **Freeze status badge on Check matrix page** — show "Frozen" badge + timestamp if the sheet's leaves are in an active session
6. **"Download all" sheets in batch** — wire the disabled button on Level 1 to download all sheets for frozen sessions
7. **Stock Check export "matches on-screen"** — currently reuses Power-wise export (shows 4 states). If needed, create dedicated export showing Available/blank. (May defer — 4-state download is more informative.)

### Files to modify

| File | Change |
|------|--------|
| `app/(admin)/inventory/stock-checks/page.tsx` | Wire "Download all" button |
| `app/(admin)/inventory/stock-checks/[productId]/[variantId]/page.tsx` | Add freeze status badge |
| `app/(admin)/inventory/stock-adjustments/[productId]/[variantId]/page.tsx` | Add history table below matrix |

---

## Combined validation (P4–P8)

- [ ] P4: Level 3 matrix renders with Available (muted) + editable on-hand input per cell
- [ ] P4: Single-cell select + edit + save → audited record created
- [ ] P4: After save, cell shows new Available, selection clears, toast with count
- [ ] P5: Bulk row select (click row header) → bulk save (N records)
- [ ] P5: Bulk column select (click column header) → bulk save (N records)
- [ ] P5: Shift+click multi non-contiguous selection + toggle
- [ ] P5: One reason input per save action (not per cell)
- [ ] P6: Excel export (Available per cell) matches on-screen
- [ ] P7: Excel import (template + validation + bulk records)
- [ ] P7: Import validates SKUs, qty, reason; shows errors for bad rows
- [ ] P8: Empty states, loading skeletons, error handling
- [ ] P8: History table below Adjustment matrix
- [ ] P8: Freeze status badge on Check matrix page
- [ ] P8: "Download all" sheets in batch wired
- [ ] Build passes, lint clean for new files
- [ ] Admin only; no web/mobile changes
- [ ] No CLIENT-PLAN / DEVELOPER-GUIDE rewrite

## Out of scope (P4–P8)

- Finance integration for bulk purchases (deferred)
- Stock Transactions redesign (separate slice)
- Threshold/Target bulk row-column (stays on Stock Matrix)
- Run reorder (stays on Stock Dashboard)
- Stock Check export dedicated (Available/blank only) — deferred, 4-state download is more informative

## Risks

- **Excel import parsing:** Need to handle both `xlsx` and `csv`. Recommend `xlsx` library (already in node_modules via exceljs dependency? Check). Actually `exceljs` is in node_modules. Use `exceljs` for parsing.
- **Large imports:** 1000+ rows. Process in batches of 50 to avoid timeout.
- **Virtual leaves:** Adjustment can create new leaves (variantId + sph + cyl + qty). Need to ensure the API supports this (it does — `createCatalogStockAdjustmentRequest` accepts `variantId/sph/cyl`).
- **Selection state complexity:** Row/column select + multi non-contiguous + per-cell qty. Need careful state management. Consider using a `Set<string>` for selected cell keys + `Record<string, string>` for per-cell qty.

## Open questions

1. **Excel import location:** Level 1 page (upload section) or separate `/inventory/stock-adjustments/import` route? Recommend Level 1 (simpler).
2. **PDF for Adjustment export:** Needed or Excel-only? Recommend Excel-only for v1 (PDF deferred).
3. **Stock Check export dedicated (Available/blank):** Needed or 4-state download acceptable? Recommend 4-state (more informative, reuses existing export).