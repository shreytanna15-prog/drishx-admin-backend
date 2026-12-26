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
/** Other variants we temporarily deactivate so picker/activate stay on the throwaway SKUs. */
const pausedVariantIds: string[] = [];
let variantCId: string | null = null;
let variantDId: string | null = null;
let rangeASph = 20;
let rangeACyl = 0;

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

    const usedRangeIds = new Set(
      (
        await prisma.lensProductVariant.findMany({
          where: { productId: product.id },
          select: { powerRangeId: true },
        })
      ).map((row) => row.powerRangeId)
    );

    async function unusedNonOverlappingRanges() {
      const picked: Array<{
        id: string;
        sphMin: Prisma.Decimal;
        sphMax: Prisma.Decimal;
        cylMin: Prisma.Decimal;
        cylMax: Prisma.Decimal;
      }> = [];
      for (let sph = 20; sph <= 28 && picked.length < 4; sph += 0.5) {
        const range = await ensureRange(sph, sph, 0, 0);
        if (usedRangeIds.has(range.id)) continue;
        picked.push(range);
        usedRangeIds.add(range.id);
      }
      assert.equal(
        picked.length,
        4,
        "need four unused SV power ranges for throwaway group variants"
      );
      return picked as [
        (typeof picked)[0],
        (typeof picked)[0],
        (typeof picked)[0],
        (typeof picked)[0],
      ];
    }

    const [rangeA, rangeB, rangeC, rangeD] = await unusedNonOverlappingRanges();
    rangeASph = Number(rangeA.sphMin);
    rangeACyl = Number(rangeA.cylMin);

    const price = new Prisma.Decimal(170);
    const vA = await prisma.lensProductVariant.create({
      data: {
        productId: product.id,
        powerRangeId: rangeA.id,
        skuCode: `${TAG}-A`,
        name: `${TAG} A`,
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
        name: `${TAG} B`,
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
    const vC = await prisma.lensProductVariant.create({
      data: {
        productId: product.id,
        powerRangeId: rangeC.id,
        skuCode: `${TAG}-C`,
        name: `${TAG} C`,
        rangeType: "NORMAL",
        sphMin: rangeC.sphMin,
        sphMax: rangeC.sphMax,
        cylMin: rangeC.cylMin,
        cylMax: rangeC.cylMax,
        purchasePrice: new Prisma.Decimal(100),
        sellingPrice: new Prisma.Decimal(190),
        isActive: true,
      },
    });
    const vD = await prisma.lensProductVariant.create({
      data: {
        productId: product.id,
        powerRangeId: rangeD.id,
        skuCode: `${TAG}-D`,
        name: `${TAG} D`,
        rangeType: "NORMAL",
        sphMin: rangeD.sphMin,
        sphMax: rangeD.sphMax,
        cylMin: rangeD.cylMin,
        cylMax: rangeD.cylMax,
        purchasePrice: new Prisma.Decimal(100),
        sellingPrice: new Prisma.Decimal(190),
        isActive: true,
      },
    });
    variantAId = vA.id;
    variantBId = vB.id;
    variantCId = vC.id;
    variantDId = vD.id;
    createdVariantIds.push(vA.id, vB.id, vC.id, vD.id);

    await prisma.lensProductPower.createMany({
      data: [
        {
          lensProductVariantId: vA.id,
          sph: rangeA.sphMin,
          cyl: rangeA.cylMin,
          quantity: 1,
        },
        {
          lensProductVariantId: vB.id,
          sph: rangeB.sphMin,
          cyl: rangeB.cylMin,
          quantity: 1,
        },
        {
          lensProductVariantId: vC.id,
          sph: rangeC.sphMin,
          cyl: rangeC.cylMin,
          quantity: 1,
        },
        {
          lensProductVariantId: vD.id,
          sph: rangeD.sphMin,
          cyl: rangeD.cylMin,
          quantity: 1,
        },
      ],
    });

    // Pause other active variants (restore in after) so picker/activate stay on throwaway SKUs.
    const others = await prisma.lensProductVariant.findMany({
      where: {
        productId: product.id,
        isActive: true,
        id: { notIn: [vA.id, vB.id, vC.id, vD.id] },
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

  async function clearProductGroups() {
    const { prisma } = await import("@/app/lib/prisma");
    if (productId) {
      await prisma.productSkuGroup.deleteMany({ where: { productId } });
    }
  }

  it("upsert → preview → activate → picker grouped → resolve → deactivate → legacy", async () => {
    assert.ok(productId);
    assert.ok(variantAId);
    assert.ok(variantBId);
    await clearProductGroups();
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
      assert.ok(picker.sphValues.includes(rangeASph));
      assert.ok(
        (picker.allowedCylBySph[rangeASph.toFixed(2)] ?? []).includes(rangeACyl)
      );
    }

    const resolved = await resolveGroupedPowerSelection({
      productId: pid,
      sph: rangeASph,
      cyl: rangeACyl,
    });
    assert.equal(resolved.variantId, vA);
    assert.ok(resolved.lensProductPowerId);
    assert.equal(resolved.sellingPrice, 170);

    // Illegal cell in the gap / wrong band
    await assert.rejects(
      () =>
        resolveGroupedPowerSelection({
          productId: pid,
          sph: rangeASph,
          cyl: rangeACyl + 1,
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
    await clearProductGroups();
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

  it("allows leftover ranges and two active groups with cards picker", async () => {
    assert.ok(productId && variantAId && variantBId && variantCId && variantDId);
    await clearProductGroups();
    const {
      createProductSkuGroup,
      activateProductSkuGroupById,
      deactivateProductSkuGroupById,
      deleteProductSkuGroupById,
    } = await import("./product-sku-group-crud");
    const { getProductPowerPicker } = await import("./product-sku-group-picker");
    const { resolveGroupedPowerSelection } = await import(
      "./product-sku-group-resolve"
    );
    const { ProductSkuGroupError } = await import("./product-sku-group-errors");

    const groupA = await createProductSkuGroup({
      productId: productId!,
      name: `${TAG} group-a`,
      sellingPrice: 170,
      primaryVariantId: variantAId,
      memberVariantIds: [variantAId!, variantBId!],
    });
    const groupB = await createProductSkuGroup({
      productId: productId!,
      name: `${TAG} group-b`,
      sellingPrice: 190,
      primaryVariantId: variantCId,
      memberVariantIds: [variantCId!, variantDId!],
    });

    await activateProductSkuGroupById(groupA.id);
    const oneActive = await getProductPowerPicker(productId!);
    assert.equal(oneActive.mode, "grouped");

    await activateProductSkuGroupById(groupB.id);
    const cards = await getProductPowerPicker(productId!);
    assert.equal(cards.mode, "cards");
    if (cards.mode === "cards") {
      assert.equal(cards.cards.filter((c) => c.kind === "group").length, 2);
    }

    await assert.rejects(
      () =>
        resolveGroupedPowerSelection({
          productId: productId!,
          sph: rangeASph,
          cyl: rangeACyl,
        }),
      (err: unknown) =>
        err instanceof ProductSkuGroupError && err.code === "GROUP_REQUIRED"
    );

    const resolved = await resolveGroupedPowerSelection({
      productId: productId!,
      sph: rangeASph,
      cyl: rangeACyl,
      groupId: groupA.id,
    });
    assert.equal(resolved.groupId, groupA.id);
    assert.equal(resolved.variantId, variantAId);

    await deactivateProductSkuGroupById(groupA.id);
    await deactivateProductSkuGroupById(groupB.id);
    await deleteProductSkuGroupById(groupA.id);
    await deleteProductSkuGroupById(groupB.id);
  });
});
