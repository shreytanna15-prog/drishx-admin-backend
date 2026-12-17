import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { isProductSkuGroupingEnabled } from "./product-sku-group-feature-flags";

describe("PRODUCT_SKU_GROUPING flag", () => {
  const prev = process.env.PRODUCT_SKU_GROUPING;

  afterEach(() => {
    if (prev === undefined) delete process.env.PRODUCT_SKU_GROUPING;
    else process.env.PRODUCT_SKU_GROUPING = prev;
  });

  it("defaults on (active group → picker; no group → legacy list)", () => {
    delete process.env.PRODUCT_SKU_GROUPING;
    assert.equal(isProductSkuGroupingEnabled(), true);
  });

  it("stays on for 1/true/on/yes/empty", () => {
    for (const value of ["1", "true", "on", "YES", ""]) {
      process.env.PRODUCT_SKU_GROUPING = value;
      assert.equal(isProductSkuGroupingEnabled(), true, value);
    }
  });

  it("kill-switch off on 0/false/off/no", () => {
    for (const value of ["0", "false", "off", "no"]) {
      process.env.PRODUCT_SKU_GROUPING = value;
      assert.equal(isProductSkuGroupingEnabled(), false, value);
    }
  });
});
