/**
 * ProductSkuGroup — DB integration (CRUD → activate → picker → resolve).
 *
 * Opt-in:
 *   DATABASE_URL=postgresql://...
 *   DRISHX_SKU_GROUP_INTEGRATION=1
 *
 * Run:
 *   npm run test:sku-group-integration
 */

import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Prisma } from "@prisma/client";

const RUN =
  Boolean(process.env.DATABASE_URL) &&
  process.env.DRISHX_SKU_GROUP_INTEGRATION === "1";

const TAG = `sku-g-${Date.now().toString(36)}`;

let productId: string | null = null;
let variantAId: string | null = null;
let variantBId: string | null = null;
const createdRangeIds: string[] = [];
const createdVariantIds: string[] = [];
/** Other variants we temporarily deactivate so half-group checks stay clean. */
const pausedVariantIds: string[] = [];

describe("product sku group integration", { skip: !RUN }, () => {
  before(async () => {
    process.env.PRODUCT_SKU_GROUPING = "1";
    const { prisma } = await import("@/app/lib/prisma");

    const product = await prisma.lensProduct.findFirst({
      where: {
        isActive: true,
        family: { code: "SV" },
      },
      select: { id: true },
    });
    assert.ok(product, "need at least one active SV LensProduct");
    productId = product.id;

    // Reuse existing power-range masters when present (unique on bounds).
    async function ensureRange(
      sphMin: number,
      sphMax: number,
      cylMin: number,
      cylMax: number
    ) {
      const existing = await prisma.lensPowerRange.findFirst({
        where: { sphMin, sphMax, cylMin, cylMax },
      });
      if (existing) return existing;
      const created = await prisma.lensPowerRange.create({
        data: {
          sphMin,
          sphMax,
          cylMin,
          cylMax,
          isActive: true,
          sortOrder: 9900,
        },
      });
      createdRangeIds.push(created.id);
      return created;
    }

    const rangeA = await ensureRange(0, 2, 0, 2);
    const rangeB = await ensureRange(2.25, 4, 0, 1);

    const price = new Prisma.Decimal(170);
    const vA = await prisma.lensProductVariant.create({
      data: {
        productId: product.id,
        powerRangeId: rangeA.id,
        skuCode: `${TAG}-A`,
        name: `${TAG} +2/+2`,
        rangeType: "NORMAL",
        sphMin: rangeA.sphMin,
        sphMax: rangeA.sphMax,
        cylMin: rangeA.cylMin,
        cylMax: rangeA.cylMax,
        purchasePrice: new Prisma.Decimal(100),
        sellingPrice: price,
        isActive: true,
      },
    });
    const vB = await prisma.lensProductVariant.create({
      data: {
        productId: product.id,
        powerRangeId: rangeB.id,
        skuCode: `${TAG}-B`,
        name: `${TAG} +4/+1`,
        rangeType: "NORMAL",
        sphMin: rangeB.sphMin,
        sphMax: rangeB.sphMax,
        cylMin: rangeB.cylMin,
        cylMax: rangeB.cylMax,
        purchasePrice: new Prisma.Decimal(100),
        sellingPrice: price,
        isActive: true,
      },
    });
    variantAId = vA.id;
    variantBId = vB.id;
    createdVariantIds.push(vA.id, vB.id);

    // Pause other active variants (restore in after) so half-group does not fire.
    const others = await prisma.lensProductVariant.findMany({
      where: {
        productId: product.id,
        isActive: true,
        id: { notIn: [vA.id, vB.id] },
      },
      select: { id: true },
    });
    pausedVariantIds.push(...others.map((o) => o.id));
    if (pausedVariantIds.length) {
      await prisma.lensProductVariant.updateMany({
        where: { id: { in: pausedVariantIds } },
        data: { isActive: false },
      });
    }
  });

  after(async () => {
    const { prisma } = await import("@/app/lib/prisma");
    if (productId) {
      await prisma.productSkuGroup.deleteMany({ where: { productId } }).catch(() => {});
    }
    if (createdVariantIds.length) {
      await prisma.lensProductPower
        .deleteMany({
          where: { lensProductVariantId: { in: createdVariantIds } },
        })
        .catch(() => {});
      await prisma.lensProductVariant
        .deleteMany({ where: { id: { in: createdVariantIds } } })
        .catch(() => {});
    }
    if (pausedVariantIds.length) {
      await prisma.lensProductVariant
        .updateMany({
          where: { id: { in: pausedVariantIds } },
          data: { isActive: true },
        })
        .catch(() => {});
    }
    if (createdRangeIds.length) {
      await prisma.lensPowerRange
        .deleteMany({ where: { id: { in: createdRangeIds } } })
        .catch(() => {});
    }
  });

  it("upsert → preview → activate → picker grouped → resolve → deactivate → legacy", async () => {
    assert.ok(productId);
    assert.ok(variantAId);
    assert.ok(variantBId);
    const pid = productId;
    const vA = variantAId;
    const vB = variantBId;

    const {
      upsertProductSkuGroup,
      activateProductSkuGroup,
      deactivateProductSkuGroup,
      deleteProductSkuGroup,
      getProductSkuGroup,
    } = await import("./product-sku-group-crud");
    const { previewProductSkuGroup } = await import("./product-sku-group-preview");
    const { getProductPowerPicker } = await import("./product-sku-group-picker");
    const { resolveGroupedPowerSelection } = await import(
      "./product-sku-group-resolve"
    );

    // No group yet → legacy picker
    const before = await getProductPowerPicker(pid);
    assert.equal(before.mode, "legacy_list");

    const saved = await upsertProductSkuGroup({
      productId: pid,
      name: `${TAG} group`,
      sellingPrice: 170,
      primaryVariantId: vA,
      memberVariantIds: [vA, vB],
    });
    assert.equal(saved.isActive, false);
    assert.equal(saved.members.length, 2);

    const preview = await previewProductSkuGroup(pid);
    assert.ok(preview.sphValues.length > 0);
    assert.equal(preview.collisions.length, 0);
    assert.ok(preview.cells.some((c) => c.status === "ok"));

    const active = await activateProductSkuGroup(pid);
    assert.equal(active.isActive, true);

    const picker = await getProductPowerPicker(pid);
    assert.equal(picker.mode, "grouped");
    if (picker.mode === "grouped") {
      assert.equal(picker.group.sellingPrice, 170);
      assert.ok(picker.sphValues.includes(1));
      assert.ok((picker.allowedCylBySph["1.00"] ?? []).includes(1));
    }

    const resolved = await resolveGroupedPowerSelection({
      productId: pid,
      sph: 1,
      cyl: 1,
    });
    assert.equal(resolved.variantId, vA);
    assert.ok(resolved.lensProductPowerId);
    assert.equal(resolved.sellingPrice, 170);

    // Illegal cell in the gap / wrong band
    await assert.rejects(
      () =>
        resolveGroupedPowerSelection({
          productId: pid,
          sph: 1,
          cyl: 3,
        }),
      (err: Error & { code?: string }) => err.code === "ILLEGAL_SELECTION"
    );

    await deactivateProductSkuGroup(pid);
    const afterDeactivate = await getProductPowerPicker(pid);
    assert.equal(afterDeactivate.mode, "legacy_list");

    const stillThere = await getProductSkuGroup(pid);
    assert.ok(stillThere);
    assert.equal(stillThere!.isActive, false);

    await deleteProductSkuGroup(pid);
    assert.equal(await getProductSkuGroup(pid), null);

    // Throwaway variants still exist
    const { prisma } = await import("@/app/lib/prisma");
    const left = await prisma.lensProductVariant.count({
      where: { id: { in: [vA, vB] } },
    });
    assert.equal(left, 2);
  });

  it("blocks activate on price mismatch", async () => {
    assert.ok(productId && variantAId && variantBId);
    const { prisma } = await import("@/app/lib/prisma");
    const { upsertProductSkuGroup, activateProductSkuGroup, deleteProductSkuGroup } =
      await import("./product-sku-group-crud");
    const { ProductSkuGroupError } = await import("./product-sku-group-errors");

    await upsertProductSkuGroup({
      productId,
      name: `${TAG} bad-price`,
      sellingPrice: 170,
      primaryVariantId: variantAId,
      memberVariantIds: [variantAId, variantBId],
    });

    await prisma.lensProductVariant.update({
      where: { id: variantBId },
      data: { sellingPrice: new Prisma.Decimal(180) },
    });

    await assert.rejects(
      () => activateProductSkuGroup(productId!),
      (err: unknown) =>
        err instanceof ProductSkuGroupError &&
        err.code === "GROUP_NOT_ACTIVATABLE"
    );

    await prisma.lensProductVariant.update({
      where: { id: variantBId },
      data: { sellingPrice: new Prisma.Decimal(170) },
    });
    await deleteProductSkuGroup(productId!).catch(() => {});
  });
});
