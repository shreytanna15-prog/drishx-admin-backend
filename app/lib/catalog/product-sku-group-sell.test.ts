import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCatalogMatrix, toCatalogMatrixVariants } from "./catalog-matrix";
import { rangeCardKey, type RangeCardVariantInput } from "./catalog-range-card";
import { collapseToSellProducts } from "./catalog-sell-product";
import {
  countPowerWiseMatrixSheets,
  filterPowerWiseVariants,
  groupPowerWiseVariantsByMatrixSheet,
  powerWiseMatrixGroupKey,
  resolveStockSheet,
  type PowerWiseUngroupedVariant,
} from "./power-wise-stock-core";
import { assertGroupActivatable } from "./product-sku-group-activate";
import {
  buildSkuGroupName,
  formatSkuGroupRanges,
  resolveSkuGroupLabel,
  skuGroupProductPrefix,
  storedSkuGroupName,
} from "./product-sku-group-name";
import { pickRangeChild } from "./product-sku-group-resolve-child";
import { buildSellPicker } from "./product-sku-group-sell-picker";

const product = {
  family: { code: "SV" },
  base: { code: "DREAMZ" },
  index: { code: "1.60" },
  coating: { code: "BR", name: "BR" },
};

function variant(
  id: string,
  powerRangeId: string,
  bounds: [number, number, number, number],
  extra: Partial<RangeCardVariantInput> = {}
): RangeCardVariantInput & { eye: string | null } {
  const [sphMin, sphMax, cylMin, cylMax] = bounds;
  return {
    id,
    productId: "p1",
    powerRangeId,
    axisId: null,
    skuCode: `SKU-${id}`,
    name: `Variant ${id}`,
    sphMin,
    sphMax,
    cylMin,
    cylMax,
    axis: null,
    purchasePrice: 100,
    sellingPrice: 170,
    isActive: true,
    product,
    ...extra,
    eye: extra.eye ?? null,
  };
}

const v2 = variant("v2", "r2", [0, 2, 0, 2]);
const v3 = variant("v3", "r3", [2.25, 3, 0, 1]);
const v4 = variant("v4", "r4", [3.25, 4, 0, 0]);
const leftover = variant("v5", "r5", [-4, -2, -2, 0], { sellingPrice: 220 });
const group = {
  id: "g1",
  productId: "p1",
  label: "Dreamz group",
  sellingPrice: 170,
  memberVariantIds: ["v2", "v3", "v4"],
};

describe("sku group naming", () => {
  it("lists ranges largest SPH first in meeting style", () => {
    assert.equal(formatSkuGroupRanges([v2, v3, v4, v4]), "+4, +3/+1, +2/+2");
  });

  it("prefixes the product attributes", () => {
    const prefix = skuGroupProductPrefix(product);
    assert.ok(prefix.length > 0);
    assert.equal(buildSkuGroupName(product, [v2, v4]), `${prefix} +4, +2/+2`);
  });

  it("adds each axis when axes are mixed", () => {
    assert.equal(
      formatSkuGroupRanges([
        { ...v2, axis: 90 },
        { ...v3, axis: 180 },
      ]),
      "+3/+1 180°, +2/+2 90°"
    );
  });

  it("stores null for the generated name and keeps custom names", () => {
    assert.equal(storedSkuGroupName("Gen", "Gen"), null);
    assert.equal(storedSkuGroupName("  ", "Gen"), null);
    assert.equal(storedSkuGroupName("Custom", "Gen"), "Custom");
    assert.equal(resolveSkuGroupLabel("Custom", product, [v2]), "Custom");
  });
});

describe("collapseToSellProducts", () => {
  it("returns the group once and the ungrouped range", () => {
    const sibling = variant("v2b", "r2", [0, 2, 0, 2], {
      addition: { code: "1", value: 1 },
    });
    const out = collapseToSellProducts([v2, sibling, v3, v4, leftover], [group]);
    assert.deepEqual(out.map((o) => o.kind), ["group", "range"]);
    assert.equal(out[0]!.key, "sku-group:g1");
    assert.ok(out[0]!.childVariantIds.includes("v2b"));
    assert.equal(out[1]!.key, rangeCardKey("r5", null));
    assert.equal(out[1]!.sellingPrice, 220);
  });

  it("skips groups with no present members", () => {
    const out = collapseToSellProducts([leftover], [group]);
    assert.deepEqual(out.map((o) => o.kind), ["range"]);
  });
});

describe("activation rules", () => {
  const members = [v2, v3].map((v) => ({ ...v, variantId: v.id }));
  const base = {
    productId: "p1",
    sellingPrice: 170,
    primaryVariantId: "v2",
    members,
    productVariants: [v2, v3].map((v) => ({
      id: v.id,
      powerRangeId: v.powerRangeId,
      axisId: null,
      isActive: true,
    })),
  };

  it("rejects overlap with another active group", () => {
    const result = assertGroupActivatable({
      ...base,
      otherActiveGroups: [
        { id: "g2", label: "Other", members: [{ ...v2, variantId: "x" }] },
      ],
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.failures.some((f) => f.code === "CROSS_GROUP_COLLISION"));
    }
  });

  it("allows a disjoint active group", () => {
    const result = assertGroupActivatable({
      ...base,
      otherActiveGroups: [
        { id: "g2", label: "Other", members: [{ ...leftover, variantId: "x" }] },
      ],
    });
    assert.equal(result.ok, true);
  });
});

describe("sell picker", () => {
  it("lists groups with series and ranges without", () => {
    const dto = buildSellPicker([v2, v3, v4, leftover], [group]);
    assert.equal(dto.mode, "sell");
    assert.equal(dto.products.length, 2);
    const [g, r] = dto.products;
    assert.equal(g!.groupId, "g1");
    assert.ok(g!.sphValues?.includes(4));
    assert.deepEqual(g!.allowedCylBySphByAxis?.NA?.["4.00"], [0]);
    assert.equal(r!.rangeKey, "r5|none");
    assert.equal(r!.sphValues, undefined);
  });

  it("orders descending range bounds", () => {
    const down = variant("down", "r9", [-0.25, -2, -0.25, -1]);
    const [entry] = buildSellPicker([down], [], "r9|none").products;
    assert.equal(entry!.sphMin, -2);
    assert.equal(entry!.sphMax, -0.25);
    assert.equal(entry!.ranges[0]!.cylMin, -1);
    assert.equal(entry!.ranges[0]!.cylMax, -0.25);
    assert.ok(entry!.sphValues?.includes(-2));
  });

  it("loads a range series on demand", () => {
    const dto = buildSellPicker([v2, v3, v4, leftover], [group], "r5|none");
    assert.ok(dto.products[1]!.sphValues?.includes(-4));
  });

  it("omits unhealthy groups and their members", () => {
    const overlap = variant("v6", "r6", [0, 1, 0, 1]);
    const dto = buildSellPicker(
      [v2, overlap, leftover],
      [{ ...group, memberVariantIds: ["v2", "v6"] }]
    );
    assert.deepEqual(dto.products.map((p) => p.key), ["r5|none"]);
    assert.equal(dto.degraded[0]?.reason, "COLLISION");
  });

  it("reports ADD and eye combinations per range", () => {
    const a = variant("a", "r2", [0, 2, 0, 2], {
      addition: { code: "1", value: 1 },
      eye: "RIGHT",
    });
    const b = variant("b", "r2", [0, 2, 0, 2], {
      addition: { code: "2", value: 2 },
      eye: "LEFT",
    });
    const dto = buildSellPicker([a, b, v3], [
      { ...group, memberVariantIds: ["a", "b", "v3"] },
    ]);
    const range = dto.products[0]!.ranges.find((r) => r.rangeKey === "r2|none")!;
    assert.equal(range.combinations.length, 2);
    assert.deepEqual(range.additions, [1, 2]);
  });
});

describe("resolve rules", () => {
  const children = [
    { id: "a", addition: 1, eye: "RIGHT" },
    { id: "b", addition: 1, eye: "LEFT" },
    { id: "c", addition: 2, eye: "RIGHT" },
  ];
  const opts = { representativeId: "a", addition: null, eye: null, strict: true };

  it("requires ADD and eye when ambiguous", () => {
    assert.throws(() => pickRangeChild(children, opts), { code: "ADDITION_REQUIRED" });
    assert.throws(() => pickRangeChild(children, { ...opts, addition: 1 }), {
      code: "EYE_REQUIRED",
    });
  });

  it("picks the only matching child", () => {
    assert.equal(pickRangeChild(children, { ...opts, addition: 2 }).id, "c");
    assert.equal(pickRangeChild(children, { ...opts, addition: 1, eye: "left" }).id, "b");
  });

  it("keeps the legacy fallback for unscoped callers", () => {
    assert.equal(pickRangeChild(children, { ...opts, strict: false }).id, "a");
  });
});

describe("grouped matrix", () => {
  const tag = { skuGroupId: "g1", skuGroupLabel: "Dreamz group" };

  it("merges SV sheets and disables uncovered cells", () => {
    const variants = toCatalogMatrixVariants([
      { ...v2, ...tag, addition: null },
      { ...v3, ...tag, addition: null },
      { ...leftover, addition: null },
    ]);
    assert.equal(variants[0]!.skuGroupId, "g1");
    const { sheets } = buildCatalogMatrix(variants, {
      supportsAdd: false,
      supportsAxis: false,
      supportsEye: false,
    });
    assert.equal(sheets.length, 2);
    const merged = sheets[0]!;
    assert.equal(merged.title, "Dreamz group");
    assert.equal(merged.cells["sph:1.00"]!["cyl:1.00"]!.variantId, "v2");
    assert.equal(merged.cells["sph:2.50"]!["cyl:1.00"]!.variantId, "v3");
    const gap = merged.cells["sph:2.50"]!["cyl:2.00"]!;
    assert.equal(gap.allowed, false);
    assert.equal(gap.variantId, null);
    assert.equal(sheets[1]!.skuGroupId, undefined);
  });

  it("keeps different axes and kinds as separate blocks", () => {
    const add = { addition: { value: 1 } };
    const variants = toCatalogMatrixVariants([
      { ...v2, ...tag, ...add, axis: 90 },
      { ...v3, ...tag, ...add, axis: 90 },
      { ...v2, id: "v2x", ...tag, ...add, axis: 180 },
      { ...v4, ...tag, ...add },
    ]);
    const { sheets } = buildCatalogMatrix(variants, {
      supportsAdd: true,
      supportsAxis: true,
      supportsEye: false,
    });
    assert.deepEqual(
      sheets.map((s) => s.key),
      [
        "sku-group:g1|sphere|axis:none",
        "sku-group:g1|compound|axis:90",
        "sku-group:g1|compound|axis:180",
      ]
    );
    assert.ok(sheets.every((s) => s.title.startsWith("Dreamz group")));
  });
});

describe("stock sheet resolution", () => {
  const row = (
    v: RangeCardVariantInput,
    grouped: boolean
  ): PowerWiseUngroupedVariant => ({
    id: v.id,
    skuCode: v.skuCode,
    name: v.name,
    isActive: true,
    sphMin: v.sphMin,
    sphMax: v.sphMax,
    cylMin: v.cylMin,
    cylMax: v.cylMax,
    axis: v.axis,
    eye: null,
    addition: null,
    rangeLabel: v.powerRangeId,
    totalOnHand: 2,
    totalReserved: 0,
    totalAvailable: 2,
    totalBlocked: 0,
    ...(grouped ? { skuGroupId: "g1", skuGroupLabel: "Dreamz group" } : {}),
  });
  const rows = [row(v2, true), row(v3, true), row(leftover, false)];

  it("resolves a grouped variant to the whole group", () => {
    const sheet = resolveStockSheet(rows, rows[1]!);
    assert.equal(sheet.groupKey, "sku-group:g1");
    assert.deepEqual(sheet.variants.map((v) => v.id), ["v2", "v3"]);
  });

  it("reopens a stored range-level sheet", () => {
    const key = powerWiseMatrixGroupKey(rows[1]!);
    const sheet = resolveStockSheet(rows, rows[1]!, key);
    assert.equal(sheet.groupKey, key);
    assert.equal(sheet.skuGroupId, null);
    assert.deepEqual(sheet.variants.map((v) => v.id), ["v3"]);
  });

  it("lists one row per group with summed stock", () => {
    assert.equal(countPowerWiseMatrixSheets(rows), 2);
    const list = groupPowerWiseVariantsByMatrixSheet(rows);
    const grouped = list.find((r) => r.skuGroupId === "g1")!;
    assert.equal(list.length, 2);
    assert.equal(grouped.totalOnHand, 4);
    assert.equal(grouped.rangeLabel, "Dreamz group");
    assert.equal(filterPowerWiseVariants(list, { q: "SKU-v3" })[0]?.skuGroupId, "g1");
  });
});
