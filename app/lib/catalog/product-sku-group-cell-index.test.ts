import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSkuGroupCellIndex,
  cellKey,
  allowedCylBySphFromIndex,
} from "./product-sku-group-cell-index";

/** Dreamz-style abutting bands (no overlap). */
const DREAMZ = [
  {
    variantId: "v2x2",
    skuCode: "DZ-2X2",
    sphMin: 0,
    sphMax: 2,
    cylMin: 0,
    cylMax: 2,
  },
  {
    variantId: "v3x1",
    skuCode: "DZ-3X1",
    sphMin: 2.25,
    sphMax: 3,
    cylMin: 0,
    cylMax: 1,
  },
  {
    variantId: "v4",
    skuCode: "DZ-4",
    sphMin: 3.25,
    sphMax: 4,
    cylMin: 0,
    cylMax: 0,
  },
];

describe("buildSkuGroupCellIndex", () => {
  it("indexes Dreamz abutting bands without collisions", () => {
    const index = buildSkuGroupCellIndex(DREAMZ);
    assert.equal(index.collisions.length, 0);
    assert.equal(index.map.get(cellKey("NA", 1.5, 1.25)), "v2x2");
    assert.equal(index.map.get(cellKey("NA", 2.5, 0.75)), "v3x1");
    assert.equal(index.map.get(cellKey("NA", 4, 0)), "v4");
    assert.equal(index.map.has(cellKey("NA", 2.5, 1.5)), false);
  });

  it("detects inclusive-bound collisions", () => {
    const index = buildSkuGroupCellIndex([
      {
        variantId: "a",
        skuCode: "A",
        sphMin: 0,
        sphMax: 2,
        cylMin: 0,
        cylMax: 2,
      },
      {
        variantId: "b",
        skuCode: "B",
        sphMin: 0,
        sphMax: 3,
        cylMin: 0,
        cylMax: 1,
      },
    ]);
    assert.ok(index.collisions.length > 0);
    const hit = index.collisions.find(
      (c) => c.sph === 2 && c.cyl === 1
    );
    assert.ok(hit);
    assert.deepEqual(hit!.skuCodes.sort(), ["A", "B"]);
  });

  it("separates axis keys", () => {
    const index = buildSkuGroupCellIndex([
      {
        variantId: "ax90",
        skuCode: "A90",
        sphMin: 0,
        sphMax: 1,
        cylMin: 0,
        cylMax: 1,
        axis: 90,
      },
      {
        variantId: "ax180",
        skuCode: "A180",
        sphMin: 0,
        sphMax: 1,
        cylMin: 0,
        cylMax: 1,
        axis: 180,
      },
    ]);
    assert.equal(index.collisions.length, 0);
    assert.equal(index.map.get(cellKey("90", 0.5, 0.5)), "ax90");
    assert.equal(index.map.get(cellKey("180", 0.5, 0.5)), "ax180");
  });

  it("builds allowedCylBySph", () => {
    const index = buildSkuGroupCellIndex([DREAMZ[0]!]);
    const allowed = allowedCylBySphFromIndex(index);
    assert.deepEqual(allowed["1.00"], [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
  });

  it("tiles minus-sign SPH/CYL ranges without collisions (A18)", () => {
    const index = buildSkuGroupCellIndex([
      { variantId: "neg1", skuCode: "MN-1", sphMin: -4, sphMax: -1, cylMin: -3, cylMax: -0.5 },
      { variantId: "neg2", skuCode: "MN-2", sphMin: -0.75, sphMax: 0, cylMin: -3, cylMax: -0.5 },
    ]);
    assert.equal(index.collisions.length, 0);
    assert.equal(index.map.get(cellKey("NA", -2, -1)), "neg1");
    assert.equal(index.map.get(cellKey("NA", 0, -0.5)), "neg2");
    assert.equal(index.map.has(cellKey("NA", -2, 0)), false);
  });

  it("name is irrelevant to tiling (Darkolite-named fixture)", () => {
    const a = buildSkuGroupCellIndex([DREAMZ[0]!]);
    const b = buildSkuGroupCellIndex([{ ...DREAMZ[0]!, skuCode: "DARKOLITE-XYZ" }]);
    assert.equal(b.map.get(cellKey("NA", 1, 1)), a.map.get(cellKey("NA", 1, 1)));
    assert.equal(b.collisions.length, 0);
  });
});
