import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatOrderCatalogLabel,
  formatOrderPowerParts,
} from "./order-catalog-display";

describe("formatOrderCatalogLabel", () => {
  it("prefers catalog product + variant names over legacy lens", () => {
    const label = formatOrderCatalogLabel({
      lensType: "SINGLE_VISION",
      lensProductPowerId: "pwr_1",
      sph: -1.25,
      cyl: -0.5,
      lensProductPower: {
        id: "pwr_1",
        sph: -1.25,
        cyl: -0.5,
        lensProductVariant: {
          name: "1.56 HC",
          skuCode: "SKU-HIDDEN",
          product: { base: { name: "DrishX SV Blue" } },
        },
      },
      singleVisionLens: { brand: "LegacyBrand", item: "LegacyItem" },
    });
    assert.match(label, /DrishX SV Blue/);
    assert.match(label, /1\.56 HC/);
    assert.match(label, /SPH/);
    assert.equal(label.includes("SKU-HIDDEN"), false);
    assert.equal(label.includes("LegacyBrand"), false);
  });

  it("falls back to legacy lens summary when no power id", () => {
    const label = formatOrderCatalogLabel({
      lensType: "KRYPTOK",
      kryptokLens: { brand: "KT Brand", coating: "HC", item: "Item A" },
    });
    assert.equal(label, "KT Brand · HC · Item A");
  });

  it("falls back to lens type when neither catalog nor legacy", () => {
    assert.equal(
      formatOrderCatalogLabel({ lensType: "PROGRESSIVE" }),
      "Progressive"
    );
  });

  it("optionally includes SKU for staff", () => {
    const label = formatOrderCatalogLabel(
      {
        lensProductPowerId: "pwr",
        lensProductPower: {
          lensProductVariant: {
            name: "Var",
            skuCode: "ABC-1",
            product: { base: { name: "Prod" } },
          },
        },
      },
      { includeSku: true }
    );
    assert.match(label, /\[ABC-1\]/);
  });

  it("prefers productSkuGroupLabel snapshot when present", () => {
    const label = formatOrderCatalogLabel({
      lensType: "SINGLE_VISION",
      lensProductPowerId: "pwr_1",
      productSkuGroupId: "grp_1",
      productSkuGroupLabel: "Dreamz 1.60 BR · SPH +2.25 / CYL +1.00",
      lensProductPower: {
        id: "pwr_1",
        lensProductVariant: {
          name: "+3/+1",
          skuCode: "DZ-3X1",
          product: { base: { name: "Dreamz" } },
        },
      },
    });
    assert.equal(label, "Dreamz 1.60 BR · SPH +2.25 / CYL +1.00");
  });
});

describe("formatOrderPowerParts", () => {
  it("formats power snapshots", () => {
    const parts = formatOrderPowerParts({
      sph: 1,
      cyl: -0.75,
      axis: 90,
      eye: "OD",
    });
    assert.equal(parts, "SPH +1.00 / CYL -0.75 / AXIS 90 / Eye OD");
  });
});
