import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  addToFreezeCart,
  clearFreezeCartSheets,
  FREEZE_CART_STORAGE_KEY,
  freezeCartSheetKey,
  isInFreezeCart,
  LEGACY_FREEZE_CART_STORAGE_KEY,
  readFreezeCart,
  removeFromFreezeCart,
  type FreezeCartSheet,
} from "../freeze-cart-storage";
import { buildCatalogMatrix, type CatalogMatrixVariantInput } from "./catalog-matrix";
import type { RangeCardVariantInput } from "./catalog-range-card";
import { pickRangeChild } from "./product-sku-group-resolve-child";
import { buildSellPicker } from "./product-sku-group-sell-picker";
import {
  buildStockCheckCountWorkbook,
  computeStockCheckLayoutHash,
  parseStockCheckCountWorkbookMeta,
  stockCheckWorkbookLayoutMatches,
} from "./stock-matrix-workbook";

describe("stock check workbook layout", () => {
  const caps = { code: "SV", supportsAdd: false, supportsAxis: false, supportsEye: false };
  const base: CatalogMatrixVariantInput = {
    id: "a",
    sphMin: -1,
    sphMax: -0.5,
    cylMin: -0.5,
    cylMax: 0,
    axis: null,
    eye: null,
    add: null,
  };
  const matrix = (patch: Partial<CatalogMatrixVariantInput> = {}, familyLabel = "SV") =>
    buildCatalogMatrix([{ ...base, ...patch }], caps, { familyLabel });

  async function exportWorkbook() {
    return buildStockCheckCountWorkbook({
      productName: "P",
      skuCode: "S",
      sheetMeta: { productId: "p", variantId: "a", groupKey: "g", rangeLabel: "r", axis: null },
      matrix: matrix(),
      leaves: {},
    });
  }

  it("accepts a matching hash and rejects a changed layout", async () => {
    const buffer = await exportWorkbook();
    const meta = await parseStockCheckCountWorkbookMeta(buffer);
    assert.equal(meta.layoutHash, computeStockCheckLayoutHash(matrix()));
    assert.equal(await stockCheckWorkbookLayoutMatches(buffer, matrix(), meta), true);
    assert.equal(await stockCheckWorkbookLayoutMatches(buffer, matrix({ id: "b" }), meta), false);
    assert.equal(
      await stockCheckWorkbookLayoutMatches(buffer, matrix({ sphMin: -1.25 }), meta),
      false
    );
  });

  it("checks older workbooks without a hash by their labels", async () => {
    const { default: ExcelJS } = await import("exceljs");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await exportWorkbook()) as never);
    const ws = wb.worksheets[0]!;
    ws.getCell(3, 11).value = null;
    ws.getCell(3, 12).value = null;
    const legacy = Buffer.from(await wb.xlsx.writeBuffer());
    const meta = await parseStockCheckCountWorkbookMeta(legacy);
    assert.equal(meta.layoutHash, null);
    assert.equal(await stockCheckWorkbookLayoutMatches(legacy, matrix(), meta), true);
    assert.equal(await stockCheckWorkbookLayoutMatches(legacy, matrix({}, "Other"), meta), false);
    assert.equal(await stockCheckWorkbookLayoutMatches(legacy, matrix({ sphMin: -0.75 }), meta), false);
    assert.equal(await stockCheckWorkbookLayoutMatches(legacy, matrix({ cylMin: -0.25 }), meta), false);
    assert.equal(await stockCheckWorkbookLayoutMatches(legacy, matrix({ sphMax: -0.25 }), meta), false);
  });
});

describe("sell picker and resolve fixes", () => {
  const variant = (id: string, sellingPrice: number, sphMin: number) =>
    ({
      id,
      productId: "p",
      powerRangeId: id,
      axisId: null,
      skuCode: id,
      name: id,
      sphMin,
      sphMax: sphMin + 0.5,
      cylMin: 0,
      cylMax: 0,
      axis: null,
      eye: null,
      purchasePrice: 10,
      sellingPrice,
      isActive: true,
      product: { family: { code: "SV" }, base: { code: "B" } },
    }) satisfies RangeCardVariantInput & { eye: string | null };

  it("hides unpriced ungrouped ranges", () => {
    const dto = buildSellPicker(
      [variant("a", 100, 1), variant("b", 100, 2), variant("c", 0, 3), variant("d", 120, 4)],
      [{ id: "g", productId: "p", label: "G", sellingPrice: 100, memberVariantIds: ["a", "b"] }]
    );
    assert.deepEqual(
      dto.products.map((p) => p.key),
      ["sku-group:g", "d|none"]
    );
  });

  it("selects the child without ADD when noAddition is set", () => {
    const children = [
      { id: "add", addition: 2, eye: null },
      { id: "none", addition: null, eye: null },
    ];
    const opts = { representativeId: "add", addition: null, eye: null, strict: true };
    assert.throws(() => pickRangeChild(children, opts), { code: "ADDITION_REQUIRED" });
    assert.equal(pickRangeChild(children, { ...opts, noAddition: true }).id, "none");
    assert.throws(() => pickRangeChild(children, { ...opts, noAddition: true, addition: 2 }), {
      code: "VALIDATION",
    });
  });
});

describe("freeze cart storage", () => {
  const store = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  const sheet = (variantId: string, groupKey = "sku-group:g1", productId = "p1"): FreezeCartSheet => ({
    productId,
    variantId,
    groupKey,
    rangeLabel: "r",
    axis: null,
    productName: "P",
  });

  beforeEach(() => {
    store.clear();
    g.window = { dispatchEvent: () => true };
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
  });

  afterEach(() => {
    delete g.window;
    delete g.localStorage;
  });

  it("keys entries by product and sheet", () => {
    addToFreezeCart(sheet("v1"));
    addToFreezeCart(sheet("v2"));
    addToFreezeCart(sheet("v3", "sku-group:g1", "p2"));
    assert.equal(readFreezeCart().length, 2);
    assert.equal(freezeCartSheetKey(sheet("v9")), "p1:sku-group:g1");
    assert.equal(isInFreezeCart("p1", "sku-group:g1"), true);
    removeFromFreezeCart("p1", "sku-group:g1");
    assert.equal(isInFreezeCart("p1", "sku-group:g1"), false);
    clearFreezeCartSheets([{ productId: "p2", groupKey: "sku-group:g1" }]);
    assert.deepEqual(readFreezeCart(), []);
  });

  it("migrates and dedupes v1 entries", () => {
    store.set(LEGACY_FREEZE_CART_STORAGE_KEY, JSON.stringify([sheet("v1"), sheet("v2"), sheet("v3", "r|none")]));
    assert.deepEqual(
      readFreezeCart().map((s) => s.variantId),
      ["v1", "v3"]
    );
    assert.equal(store.has(LEGACY_FREEZE_CART_STORAGE_KEY), false);
    assert.equal(JSON.parse(store.get(FREEZE_CART_STORAGE_KEY)!).length, 2);
  });
});
