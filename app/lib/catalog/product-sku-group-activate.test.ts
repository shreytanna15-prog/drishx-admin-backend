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
    powerRangeId: "r2x2",
    axisId: null,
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
    powerRangeId: "r3x1",
    axisId: null,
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
    powerRangeId: "r4",
    axisId: null,
  },
];

function productVariantsFrom(
  members: Array<{
    variantId: string;
    powerRangeId: string;
    axisId: string | null;
    isActive: boolean;
  }>
) {
  return members.map((m) => ({
    id: m.variantId,
    powerRangeId: m.powerRangeId,
    axisId: m.axisId,
    isActive: m.isActive,
  }));
}

describe("assertGroupActivatable", () => {
  it("accepts valid Dreamz group", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "v2x2",
      productVariants: productVariantsFrom(baseMembers),
      members: baseMembers,
    });
    assert.equal(result.ok, true);
  });

  it("rejects fewer than 2 range cards", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "v2x2",
      productVariants: productVariantsFrom([baseMembers[0]!]),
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
      productVariants: productVariantsFrom(baseMembers),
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

  it("allows leftover ungrouped ranges", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "v2x2",
      productVariants: [
        ...productVariantsFrom(baseMembers),
        {
          id: "vExtra",
          powerRangeId: "rExtra",
          axisId: null,
          isActive: true,
        },
      ],
      members: baseMembers,
    });
    assert.equal(result.ok, true);
  });

  it("requires every active ADD/eye sibling of a selected card", () => {
    const addA = {
      ...baseMembers[0]!,
      variantId: "kt-a",
      skuCode: "KT-A",
      powerRangeId: "kt",
      axisId: "ax90",
      additionId: "add100",
    };
    const addB = {
      ...addA,
      variantId: "kt-b",
      skuCode: "KT-B",
      additionId: "add150",
    };
    const other = {
      ...baseMembers[1]!,
      powerRangeId: "kt2",
      axisId: "ax90",
    };
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "kt-a",
      productVariants: [
        {
          id: "kt-a",
          powerRangeId: "kt",
          axisId: "ax90",
          isActive: true,
        },
        {
          id: "kt-b",
          powerRangeId: "kt",
          axisId: "ax90",
          isActive: true,
        },
        {
          id: other.variantId,
          powerRangeId: other.powerRangeId,
          axisId: other.axisId,
          isActive: true,
        },
      ],
      members: [addA, other],
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.failures.some((f) => f.code === "INCOMPLETE_RANGE_CARD"));
    }
    void addB;
  });

  it("does not treat ADD siblings of the same card as collisions", () => {
    const addA = {
      ...baseMembers[0]!,
      variantId: "kt-a",
      skuCode: "KT-A",
      powerRangeId: "kt",
      axisId: "ax90",
      axis: 90,
      additionId: "add100",
    };
    const addB = {
      ...addA,
      variantId: "kt-b",
      skuCode: "KT-B",
      additionId: "add150",
    };
    const other = {
      ...baseMembers[1]!,
      powerRangeId: "kt2",
      axisId: "ax90",
      axis: 90,
    };
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "kt-a",
      productVariants: productVariantsFrom([addA, addB, other]),
      members: [addA, addB, other],
    });
    assert.equal(result.ok, true);
  });

  it("rejects overlapping ranges from two cards", () => {
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "a",
      productVariants: [
        { id: "a", powerRangeId: "ra", axisId: null, isActive: true },
        { id: "b", powerRangeId: "rb", axisId: null, isActive: true },
      ],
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
          powerRangeId: "ra",
          axisId: null,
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
          powerRangeId: "rb",
          axisId: null,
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
      productVariants: productVariantsFrom(baseMembers),
      members: baseMembers,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.failures.some((f) => f.code === "PRIMARY"));
    }
  });

  it("counts two ADD siblings of one card as one range card", () => {
    const addA = {
      ...baseMembers[0]!,
      variantId: "kt-a",
      powerRangeId: "kt",
      axisId: "ax90",
    };
    const addB = {
      ...addA,
      variantId: "kt-b",
      skuCode: "KT-B",
    };
    const result = assertGroupActivatable({
      productId: "p1",
      sellingPrice: 170,
      primaryVariantId: "kt-a",
      productVariants: productVariantsFrom([addA, addB]),
      members: [addA, addB],
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.failures.some((f) => f.code === "MIN_MEMBERS"));
    }
  });
});
