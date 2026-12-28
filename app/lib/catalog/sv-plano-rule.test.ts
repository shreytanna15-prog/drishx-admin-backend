import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCatalogMatrix, type CatalogMatrixVariantInput } from "./catalog-matrix";
import type { RangeCardVariantInput } from "./catalog-range-card";
import { assertGroupActivatable } from "./product-sku-group-activate";
import {
  axisKeyFor,
  buildSkuGroupCellIndex,
  cellKey,
  type SkuGroupMemberBounds,
} from "./product-sku-group-cell-index";
import { buildAxisAwarePreviewCells } from "./product-sku-group-preview-math";
import { buildSellPicker } from "./product-sku-group-sell-picker";
import { selectableRangeFromVariant } from "./selectable-range";
import { isBlockedSvPlanoCell, isPlusCompoundSvRange } from "./sv-plano-rule";

type Band = [number, number, number, number];

function bounds([sphMin, sphMax, cylMin, cylMax]: Band) {
  return { sphMin, sphMax, cylMin, cylMax };
}

const PLUS: Band = [0, 2, 0, 1];
const MINUS: Band = [-2, 0, -1, 0];
const SPHERE: Band = [0, 2, 0, 0];

describe("sv plano rule", () => {
  it("blocks SPH 0 and CYL 0 on plus compound SV ranges", () => {
    const b = bounds(PLUS);
    assert.equal(isPlusCompoundSvRange("SV", b), true);
    assert.equal(isBlockedSvPlanoCell("SV", b, 0, 0.5), true);
    assert.equal(isBlockedSvPlanoCell("SV", b, 1, 0), true);
    assert.equal(isBlockedSvPlanoCell("SV", b, 0, 0), true);
    assert.equal(isBlockedSvPlanoCell("SV", b, 1, 0.5), false);
  });

  it("covers cross ranges", () => {
    const b = bounds([0, 2, -2, 0]);
    assert.equal(isPlusCompoundSvRange("SV", b), true);
    assert.equal(isBlockedSvPlanoCell("SV", b, 1, 0), true);
    assert.equal(isBlockedSvPlanoCell("SV", b, 1, -1.5), false);
  });

  it("leaves minus, spherical-only, and cylindrical-only ranges alone", () => {
    for (const band of [MINUS, SPHERE, [0, 0, 0, 2] as Band, [-1, 1, 0, 1] as Band]) {
      const b = bounds(band);
      assert.equal(isPlusCompoundSvRange("SV", b), false);
      assert.equal(isBlockedSvPlanoCell("SV", b, 0, 0), false);
    }
  });

  it("normalizes reversed bounds", () => {
    const b = bounds([2, 0, 1, 0]);
    assert.equal(isPlusCompoundSvRange("SV", b), true);
    assert.equal(isBlockedSvPlanoCell("SV", b, 0, 1), true);
  });

  it("ignores KT and V2", () => {
    for (const family of ["KT", "V2", null]) {
      assert.equal(isPlusCompoundSvRange(family, bounds(PLUS)), false);
      assert.equal(isBlockedSvPlanoCell(family, bounds(PLUS), 0, 0), false);
    }
  });

  it("removes 0 from replacement power options", () => {
    const out = selectableRangeFromVariant({ familyCode: "SV", ...bounds(PLUS), hasAddition: false });
    assert.equal(out.sph[0], 0.25);
    assert.equal(out.cyl?.[0], 0.25);
    const minus = selectableRangeFromVariant({ familyCode: "SV", ...bounds(MINUS), hasAddition: false });
    assert.ok(minus.sph.includes(0));
    assert.ok(minus.cyl?.includes(0));
  });
});

function member(variantId: string, band: Band, familyCode: string | null = "SV"): SkuGroupMemberBounds {
  return { variantId, skuCode: variantId, ...bounds(band), axis: null, familyCode };
}

const NA = axisKeyFor(null);

describe("sv plano in grouping", () => {
  it("skips blocked cells in the cell index", () => {
    const index = buildSkuGroupCellIndex([member("p", PLUS)]);
    assert.equal(index.map.get(cellKey(NA, 0, 0.5)), undefined);
    assert.equal(index.map.get(cellKey(NA, 1, 0)), undefined);
    assert.equal(index.map.get(cellKey(NA, 1, 0.5)), "p");
    assert.equal(index.cells.length, 8 * 4);
  });

  it("gives plano cells to the minus or spherical member of a mixed group", () => {
    const index = buildSkuGroupCellIndex([
      member("p", PLUS),
      member("m", MINUS),
      member("s", [0.25, 2, 0, 0]),
    ]);
    assert.equal(index.collisions.length, 0);
    assert.equal(index.map.get(cellKey(NA, 0, 0)), "m");
    assert.equal(index.map.get(cellKey(NA, 1, 0)), "s");
    assert.equal(index.map.get(cellKey(NA, 1, 0.5)), "p");
  });

  it("activates a mixed group that only touches on plano", () => {
    const members = [member("p", PLUS), member("m", MINUS)].map((m) => ({
      ...m,
      productId: "prod",
      powerRangeId: m.variantId,
      axisId: null,
      sellingPrice: 100,
      isActive: true,
    }));
    const input = {
      productId: "prod",
      sellingPrice: 100,
      primaryVariantId: "p",
      members,
      productVariants: members.map((m) => ({
        id: m.variantId,
        powerRangeId: m.powerRangeId,
        axisId: null,
        isActive: true,
      })),
    };
    assert.equal(assertGroupActivatable(input).ok, true);
    const unruled = assertGroupActivatable({
      ...input,
      members: members.map((m) => ({ ...m, familyCode: null })),
    });
    assert.equal(unruled.ok, false);
    const cross = assertGroupActivatable({
      ...input,
      otherActiveGroups: [{ id: "g2", label: "Other", members: [member("s", [0.25, 2, 0, 0])] }],
    });
    assert.equal(cross.ok, true);
  });

  it("shows blocked preview cells as empty", () => {
    const index = buildSkuGroupCellIndex([member("p", PLUS), member("m", MINUS)]);
    const cells = buildAxisAwarePreviewCells(index, [0, 1], [0, 0.5], [NA]);
    const at = (sph: number, cyl: number) => cells.find((c) => c.sph === sph && c.cyl === cyl)!;
    assert.equal(at(0, 0).variantId, "m");
    assert.equal(at(0, 0.5).status, "empty");
    assert.equal(at(1, 0).status, "empty");
    assert.equal(at(1, 0.5).variantId, "p");
  });

  it("leaves blocked values out of the sell picker", () => {
    const variant = (id: string, band: Band): RangeCardVariantInput & { eye: string | null } => ({
      id,
      productId: "prod",
      powerRangeId: id,
      axisId: null,
      skuCode: id,
      name: id,
      ...bounds(band),
      axis: null,
      eye: null,
      purchasePrice: 50,
      sellingPrice: 100,
      isActive: true,
      product: { family: { code: "SV" }, base: { code: "B" } },
    });
    const plusOnly = buildSellPicker([variant("p", PLUS)], [], "p|none").products[0]!;
    assert.equal(plusOnly.sphValues?.includes(0), false);
    assert.equal(plusOnly.allowedCylBySphByAxis?.NA?.["1.00"]?.includes(0), false);
    assert.equal(plusOnly.ranges[0]!.blocksPlano, true);

    const mixed = buildSellPicker(
      [variant("p", PLUS), variant("m", MINUS)],
      [{ id: "g", productId: "prod", label: "Mixed", sellingPrice: 100, memberVariantIds: ["p", "m"] }]
    );
    assert.equal(mixed.degraded.length, 0);
    const series = mixed.products[0]!.allowedCylBySphByAxis!.NA!;
    assert.deepEqual(series["0.00"], [-1, -0.75, -0.5, -0.25, 0]);
    assert.deepEqual(series["1.00"], [0.25, 0.5, 0.75, 1]);
  });
});

describe("sv plano in the matrix", () => {
  const caps = { code: "SV", supportsAdd: false, supportsAxis: false, supportsEye: false };
  const mv = (id: string, band: Band, extra: Partial<CatalogMatrixVariantInput> = {}): CatalogMatrixVariantInput => ({
    id,
    ...bounds(band),
    axis: null,
    eye: null,
    add: null,
    ...extra,
  });

  it("marks blocked cells as not allowed", () => {
    const sheet = buildCatalogMatrix([mv("p", PLUS)], caps).sheets[0]!;
    assert.equal(sheet.cells["sph:0.00"]!["cyl:0.50"]!.allowed, false);
    assert.equal(sheet.cells["sph:1.00"]!["cyl:0.00"]!.allowed, false);
    assert.equal(sheet.cells["sph:1.00"]!["cyl:0.50"]!.variantId, "p");
  });

  it("keeps minus and spherical-only plano cells", () => {
    const minus = buildCatalogMatrix([mv("m", MINUS)], caps).sheets[0]!;
    assert.equal(minus.cells["sph:0.00"]!["cyl:0.00"]!.allowed, true);
    const sphere = buildCatalogMatrix([mv("s", SPHERE)], caps).sheets[0]!;
    assert.equal(sphere.cells["sph:0.00"]!["cyl:0.00"]!.allowed, true);
  });

  it("uses the minus member for plano on a merged group sheet", () => {
    const tag = { skuGroupId: "g", skuGroupLabel: "Mixed" };
    const sheet = buildCatalogMatrix([mv("p", PLUS, tag), mv("m", MINUS, tag)], caps).sheets[0]!;
    assert.equal(sheet.cells["sph:0.00"]!["cyl:0.00"]!.variantId, "m");
    assert.equal(sheet.cells["sph:1.00"]!["cyl:0.00"]!.allowed, false);
    assert.equal(sheet.cells["sph:1.00"]!["cyl:0.50"]!.variantId, "p");
  });
});
