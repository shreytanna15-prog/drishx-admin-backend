import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isLegalPair,
  normalizePowerStep,
  snapCylForSph,
} from "./product-sku-group-snap";

describe("product-sku-group-snap", () => {
  it("normalizes to 0.25 grid", () => {
    assert.equal(normalizePowerStep(1.26), 1.25);
    assert.equal(normalizePowerStep(1.12), 1);
    assert.equal(normalizePowerStep(1.13), 1.25);
  });

  it("keeps current CYL when still legal", () => {
    assert.equal(snapCylForSph(1.25, [0, 0.5, 1.25, 2]), 1.25);
  });

  it("snaps to max |cyl| when current illegal", () => {
    assert.equal(snapCylForSph(1.75, [0, 0.5, 1]), 1);
    assert.equal(snapCylForSph(-0.5, [-2, -1, 0]), -2);
  });

  it("returns 0 when no legal cyls", () => {
    assert.equal(snapCylForSph(1, []), 0);
  });

  it("checks legal pairs via allowed map", () => {
    const allowed = { "1.00": [0, 0.25, 0.5] };
    assert.equal(isLegalPair(1, 0.25, allowed), true);
    assert.equal(isLegalPair(1, 1, allowed), false);
    assert.equal(isLegalPair(2, 0, allowed), false);
  });
});
