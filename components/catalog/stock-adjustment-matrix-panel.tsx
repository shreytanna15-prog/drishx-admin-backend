"use client";

import { useMemo } from "react";
import {
  buildCatalogMatrix,
  toCatalogMatrixVariants,
  type CatalogMatrixFamilyCaps,
  type CatalogMatrixSheet,
  type CatalogMatrixStubColumn,
} from "@/app/lib/catalog/catalog-matrix";
import { encodeStockLeafKey } from "@/app/lib/catalog/lens-product-stock-core";
import { cn } from "@/lib/utils";

const STUB_WIDTH: Record<CatalogMatrixStubColumn["key"], number> = {
  sph: 68,
  cyl: 68,
  axis: 56,
};

type VariantLike = {
  id: string;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  axis: number | null;
  eye: string | null;
  addition?: { value: number | null } | null;
  addMin?: number | null;
};

export type StockAdjustmentLeafView = {
  available: number;
};

function stubLeft(sheet: CatalogMatrixSheet, index: number) {
  let left = 0;
  for (let i = 0; i < index; i++) {
    left += STUB_WIDTH[sheet.stubColumns[i]!.key];
  }
  return { left, width: STUB_WIDTH[sheet.stubColumns[index]!.key] };
}

export function StockAdjustmentMatrixPanel({
  variants,
  family,
  familyLabel,
  className,
  stockLeaves,
  selectMode,
  selectedCells,
  cellQtys,
  onToggleCell,
  onToggleBatch,
  onCellQtyChange,
}: {
  variants: VariantLike[];
  family: CatalogMatrixFamilyCaps;
  familyLabel?: string | null;
  className?: string;
  stockLeaves?: Record<string, StockAdjustmentLeafView>;
  selectMode: boolean;
  selectedCells: Set<string>;
  cellQtys: Record<string, string>;
  onToggleCell: (cellKey: string) => void;
  onToggleBatch: (cellKeys: string[]) => void;
  onCellQtyChange: (cellKey: string, value: string) => void;
}) {
  const model = useMemo(
    () =>
      buildCatalogMatrix(toCatalogMatrixVariants(variants), family, {
        familyLabel,
      }),
    [variants, family, familyLabel]
  );

  if (model.sheets.length === 0) {
    return (
      <div className="rounded-xl border border-(--brand-card-border) bg-(--brand-card) px-6 py-10 text-center text-sm text-(--brand-text-muted)">
        No power matrix coverage for this variant.
      </div>
    );
  }

  return (
    <div className={cn("space-y-6", className)}>
      <p className="text-xs text-(--brand-text-muted)">
        Each cell shows Available beside the on-hand input. Use{" "}
        <span className="font-medium text-(--brand-text)">Bulk select</span> to
        multi-select cells, or click a row/column header while selecting.
      </p>
      {model.sheets.map((sheet) => (
        <StockAdjustmentSheet
          key={sheet.key}
          sheet={sheet}
          stockLeaves={stockLeaves}
          selectMode={selectMode}
          selectedCells={selectedCells}
          cellQtys={cellQtys}
          onToggleCell={onToggleCell}
          onToggleBatch={onToggleBatch}
          onCellQtyChange={onCellQtyChange}
        />
      ))}
    </div>
  );
}

function StockAdjustmentSheet({
  sheet,
  stockLeaves,
  selectMode,
  selectedCells,
  cellQtys,
  onToggleCell,
  onToggleBatch,
  onCellQtyChange,
}: {
  sheet: CatalogMatrixSheet;
  stockLeaves?: Record<string, StockAdjustmentLeafView>;
  selectMode: boolean;
  selectedCells: Set<string>;
  cellQtys: Record<string, string>;
  onToggleCell: (cellKey: string) => void;
  onToggleBatch: (cellKeys: string[]) => void;
  onCellQtyChange: (cellKey: string, value: string) => void;
}) {
  const dataWidth = 96;

  return (
    <div className="overflow-hidden rounded-xl border border-(--brand-card-border) bg-(--brand-card)">
      <div className="border-b border-(--brand-card-border) px-4 py-2.5">
        <h3 className="text-sm font-semibold text-(--brand-text)">
          {sheet.title}
        </h3>
        {sheet.subtitle ? (
          <p className="text-xs text-(--brand-text-muted)">{sheet.subtitle}</p>
        ) : null}
      </div>
      <div className="overflow-auto">
        <table className="min-w-full border-collapse text-xs">
          <thead>
            <tr className="bg-(--brand-input-bg)/40">
              {sheet.stubColumns.map((stub, index) => {
                const { left, width } = stubLeft(sheet, index);
                return (
                  <th
                    key={stub.key}
                    className="sticky top-0 z-20 border border-(--brand-card-border) bg-(--brand-card) px-2 py-1.5 text-left font-semibold text-(--brand-text)"
                    style={{ left, width, minWidth: width }}
                  >
                    {stub.label}
                  </th>
                );
              })}
              {sheet.dataColumns.map((column) => (
                <th
                  key={column.key}
                  className={cn(
                    "sticky top-0 z-10 border border-(--brand-card-border) bg-(--brand-card) px-1 py-1.5 text-center font-semibold text-(--brand-text)",
                    selectMode && "cursor-pointer hover:bg-(--brand-primary)/15"
                  )}
                  style={{ minWidth: dataWidth }}
                  onClick={
                    selectMode
                      ? () => {
                          const colKeys: string[] = [];
                          for (const r of sheet.rows) {
                            const c = r.cells[column.key];
                            if (c?.allowed && c.present && c.variantId) {
                              colKeys.push(
                                encodeStockLeafKey(
                                  c.variantId,
                                  c.cellKey.sph,
                                  c.cellKey.cyl
                                )
                              );
                            }
                          }
                          onToggleBatch(colKeys);
                        }
                      : undefined
                  }
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row) => (
              <tr
                key={row.key}
                className="odd:bg-(--brand-input-bg)/20 hover:bg-(--brand-primary)/5"
              >
                {sheet.stubColumns.map((stub, index) => {
                  const { left, width } = stubLeft(sheet, index);
                  return (
                    <td
                      key={stub.key}
                      className={cn(
                        "sticky z-10 border border-(--brand-card-border) bg-(--brand-card) px-2 py-1 font-semibold whitespace-nowrap text-(--brand-text)",
                        selectMode &&
                          "cursor-pointer hover:bg-(--brand-primary)/15"
                      )}
                      style={{ left, width, minWidth: width }}
                      onClick={
                        selectMode
                          ? () => {
                              const rowKeys: string[] = [];
                              for (const col of sheet.dataColumns) {
                                const c = row.cells[col.key];
                                if (c?.allowed && c.present && c.variantId) {
                                  rowKeys.push(
                                    encodeStockLeafKey(
                                      c.variantId,
                                      c.cellKey.sph,
                                      c.cellKey.cyl
                                    )
                                  );
                                }
                              }
                              onToggleBatch(rowKeys);
                            }
                          : undefined
                      }
                    >
                      {row.stub[stub.key] ?? "—"}
                    </td>
                  );
                })}
                {sheet.dataColumns.map((column) => {
                  const cell = row.cells[column.key];
                  const cellKey =
                    cell?.variantId && cell.cellKey
                      ? encodeStockLeafKey(
                          cell.variantId,
                          cell.cellKey.sph,
                          cell.cellKey.cyl
                        )
                      : null;
                  const isSelected = cellKey
                    ? selectedCells.has(cellKey)
                    : false;
                  const leaf =
                    cellKey && stockLeaves
                      ? (stockLeaves[cellKey] ?? { available: 0 })
                      : { available: 0 };

                  if (!cell || !cell.allowed) {
                    return (
                      <td
                        key={column.key}
                        className="border border-(--brand-card-border) p-1 align-middle"
                        style={{ minWidth: dataWidth }}
                      >
                        <div className="flex h-10 items-center justify-center rounded-md bg-(--brand-input-bg)/50 text-(--brand-text-muted)/40">
                          <span className="text-sm font-bold" aria-hidden>
                            ×
                          </span>
                        </div>
                      </td>
                    );
                  }

                  if (!cell.present || !cell.variantId || !cellKey) {
                    return (
                      <td
                        key={column.key}
                        className="border border-(--brand-card-border) p-1 align-middle"
                        style={{ minWidth: dataWidth }}
                      >
                        <div className="h-10 rounded-md" />
                      </td>
                    );
                  }

                  return (
                    <td
                      key={column.key}
                      className="border border-(--brand-card-border) p-1 align-middle"
                      style={{ minWidth: dataWidth }}
                    >
                      <div
                        className={cn(
                          "flex h-10 items-center justify-center gap-1 rounded-md border px-1 tabular-nums transition-colors",
                          isSelected
                            ? "border-sky-500 bg-sky-500/15 ring-2 ring-sky-500"
                            : "border-(--brand-card-border) bg-(--brand-bg)/40",
                          selectMode && "cursor-pointer select-none"
                        )}
                        onClick={
                          selectMode
                            ? () => onToggleCell(cellKey)
                            : undefined
                        }
                      >
                        <div className="flex shrink-0 items-baseline gap-0.5 leading-none">
                          <span className="text-[10px] font-medium text-(--brand-text-muted)">
                            Av
                          </span>
                          <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                            {leaf.available}
                          </span>
                        </div>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          value={cellQtys[cellKey] ?? ""}
                          onChange={(e) => {
                            onCellQtyChange(cellKey, e.target.value);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          disabled={selectMode}
                          readOnly={selectMode}
                          className={cn(
                            "h-7 w-11 shrink-0 rounded border border-(--brand-input-border) bg-(--brand-input-bg) px-0.5 text-center text-xs font-semibold text-(--brand-text) focus:outline-none focus:ring-1 focus:ring-(--brand-primary)",
                            selectMode && "pointer-events-none opacity-70"
                          )}
                          placeholder="—"
                          aria-label={`New on-hand (Available ${leaf.available})`}
                        />
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
