import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertGroupActivatable } from "./product-sku-group-activate";

const baseMembers = [
  {
    variantId: "v2x2",
    productId: "p1",
    skuCode: "DZ-2X2",
    sphMin: 0,
    sphMax: 2,
    cylMin: 0,
    cylMax: 2,
    isActive: true,
    sellingPrice: 170,
  },
  {
    variantId: "v3x1",
    productId: "p1",
    skuCode: "DZ-3X1",
    sphMin: 2.25,
    sphMax: 3,
    cylMin: 0,
    cylMax: 1,
    isActive: true,
    sellingPrice: 170,
  },
  {
    variantId: "v4",
    productId: "p1",
    skuCode: "DZ-4",
    sphMin: 3.25,
    sphMax: 4,
    cylMin: 0,
    cylMax: 0,
    isActive: true,
    sellingPrice: 170,
  },
];

describe("assertGroupActivatable", () => {
  it("accepts valid Dreamz group", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "v2x2",
      activeProductVariantIds: ["v2x2", "v3x1", "v4"],
      members: baseMembers,
    });
    assert.equal(result.ok, true);
  });

  it("rejects fewer than 2 members", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "v2x2",
      activeProductVariantIds: ["v2x2"],
      members: [baseMembers[0]!],
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.failures.some((f) => f.code === "MIN_MEMBERS"));
    }
  });

  it("rejects price mismatch", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "v2x2",
      activeProductVariantIds: ["v2x2", "v3x1", "v4"],
      members: [
        baseMembers[0]!,
        { ...baseMembers[1]!, sellingPrice: 180 },
        baseMembers[2]!,
      ],
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.failures.some((f) => f.code === "PRICE_MISMATCH"));
    }
  });

  it("rejects half-grouped active outsiders", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "v2x2",
      activeProductVariantIds: ["v2x2", "v3x1", "v4", "vExtra"],
      members: baseMembers,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.failures.some((f) => f.code === "HALF_GROUPED"));
    }
  });

  it("rejects overlapping ranges", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "a",
      activeProductVariantIds: ["a", "b"],
      members: [
        {
          variantId: "a",
          productId: "p1",
          skuCode: "A",
          sphMin: 0,
          sphMax: 2,
          cylMin: 0,
          cylMax: 2,
          isActive: true,
          sellingPrice: 170,
        },
        {
          variantId: "b",
          productId: "p1",
          skuCode: "B",
          sphMin: 0,
          sphMax: 3,
          cylMin: 0,
          cylMax: 1,
          isActive: true,
          sellingPrice: 170,
        },
      ],
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.failures.some((f) => f.code === "COLLISION"));
      assert.ok(result.collisions.length > 0);
    }
  });

  it("rejects missing primary", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "nope",
      activeProductVariantIds: ["v2x2", "v3x1", "v4"],
      members: baseMembers,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.failures.some((f) => f.code === "PRIMARY"));
    }
  });
});
