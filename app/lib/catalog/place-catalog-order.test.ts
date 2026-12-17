/**
 * Phase A identity contract: place create must set power id and omit legacy FKs.
 * Source-level + pure helper coverage (full DB place covered by integration later).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const placeSrc = readFileSync(
  join(process.cwd(), "app/lib/catalog/place-catalog-order.ts"),
  "utf8"
);

describe("placeCatalogOrder identity contract (source)", () => {
  it("sets lensProductPowerId on order create", () => {
    assert.match(placeSrc, /lensProductPowerId:\s*leaf\.id/);
  });

  it("does not write legacy lens FK fields on create", () => {
    const createStart = placeSrc.indexOf("tx.order.create");
    assert.ok(createStart > 0);
    const createBlock = placeSrc.slice(createStart, createStart + 900);
    assert.ok(createBlock.length > 50);
    for (const fk of [
      "singleVisionLensId",
      "kryptokLensId",
      "progressiveLensId",
      "bifocalLensId",
      "oriVisionLensId",
      "magnusLensId",
    ]) {
      assert.equal(
        createBlock.includes(fk),
        false,
        `create must not set ${fk}`
      );
    }
  });

  it("derives lensType from family allowlist SV/KT/V2", () => {
    assert.match(placeSrc, /FAMILY_LENS_TYPE/);
    assert.match(placeSrc, /FAMILY_UNSUPPORTED/);
  });

  it("keeps credit / invoice / loyalty hooks", () => {
    assert.match(placeSrc, /assertHardCreditAtCheckout/);
    assert.match(placeSrc, /createInvoiceFromOrder/);
    assert.match(placeSrc, /applyOrderRedemption|resolveCheckoutRedemption/);
  });

  it("snapshots product SKU group on retail place (not wholesale)", () => {
    assert.match(placeSrc, /resolveOrderSkuGroupSnapshot/);
    assert.match(placeSrc, /productSkuGroupLabel/);
    assert.match(placeSrc, /lineType === "WHOLESALE"/);
  });
});
