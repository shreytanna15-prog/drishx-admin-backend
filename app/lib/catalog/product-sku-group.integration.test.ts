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
let adminId = "";
let customerId = "";
const createdOrderIds: string[] = [];
const createdSessionIds: string[] = [];
const extraGroupIds: string[] = [];

function hasCode(code: string) {
  return (err: unknown) => (err as { code?: string }).code === code;
}

async function deleteOrder(orderId: string) {
  const { prisma } = await import("@/app/lib/prisma");
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { transactionId: true, invoice: { select: { id: true } } },
  });
  if (!order) return;
  if (order.invoice) {
    const invoiceId = order.invoice.id;
    await prisma.journalEntry.deleteMany({ where: { sourceType: "INVOICE", sourceId: invoiceId } });
    await prisma.customerLedgerEntry.deleteMany({ where: { invoiceId } });
    await prisma.invoice.delete({ where: { id: invoiceId } });
  }
  await prisma.notification.deleteMany({ where: { orderId } });
  await prisma.stockMovement.deleteMany({ where: { orderId } });
  await prisma.procurementRequest.deleteMany({ where: { orderId } });
  await prisma.loyaltyTransaction.deleteMany({ where: { orderId } });
  await prisma.auditEvent.deleteMany({ where: { entityId: orderId } });
  await prisma.order.delete({ where: { id: orderId } });
  if (order.transactionId) {
    await prisma.ledgerEntry.deleteMany({ where: { transactionId: order.transactionId } });
    await prisma.transaction.delete({ where: { id: order.transactionId } });
  }
}

describe("product sku group integration", { skip: !RUN }, () => {
  before(async () => {
    process.env.PRODUCT_SKU_GROUPING = "1";
    const { prisma } = await import("@/app/lib/prisma");

    const admin =
      (await prisma.user.findFirst({ where: { email: "test-smoke-admin@drishx.local" } })) ??
      (await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } }));
    const customer =
      (await prisma.user.findFirst({ where: { email: "test-smoke-customer@drishx.local" } })) ??
      (await prisma.user.findFirstOrThrow({ where: { role: "CUSTOMER" } }));
    adminId = admin.id;
    customerId = customer.id;

    const product = await prisma.lensProduct.findFirst({
      where: {
        isActive: true,
        family: { code: "SV" },
        skuGroups: { none: {} },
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
    for (const id of createdOrderIds) await deleteOrder(id).catch(console.error);
    await prisma.catalogStockCheckSession.deleteMany({ where: { id: { in: createdSessionIds } } });
    await prisma.cartReservation.deleteMany({ where: { cartLineKey: { startsWith: TAG } } });
    await prisma.productSkuGroup.deleteMany({ where: { id: { in: extraGroupIds } } });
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
    const sell = await getProductPowerPicker(productId!, { view: "sell" });
    assert.equal(sell.mode, "sell");
    if (sell.mode === "sell") {
      assert.equal(sell.products.filter((p) => p.kind === "group").length, 2);
    }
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

  async function activeGroup(name: string | null = `${TAG} sell`) {
    await clearProductGroups();
    const { createProductSkuGroup, activateProductSkuGroupById } = await import(
      "./product-sku-group-crud"
    );
    const draft = await createProductSkuGroup({
      productId: productId!,
      name,
      sellingPrice: 170,
      memberVariantIds: [variantAId!, variantBId!],
    });
    return activateProductSkuGroupById(draft.id, { actorUserId: adminId });
  }

  async function powerOf(variantId: string) {
    const { prisma } = await import("@/app/lib/prisma");
    return prisma.lensProductPower.findFirstOrThrow({
      where: { lensProductVariantId: variantId },
    });
  }

  it("sell picker lists the group and leftovers, and resolve accepts rangeKey", async () => {
    const group = await activeGroup(null);
    assert.equal(group.name, null);
    assert.equal(group.label, group.generatedName);
    const { getProductPowerPicker } = await import("./product-sku-group-picker");
    const { resolveGroupedPowerSelection } = await import("./product-sku-group-resolve");
    const { prisma } = await import("@/app/lib/prisma");
    const c = await prisma.lensProductVariant.findUniqueOrThrow({ where: { id: variantCId! } });
    const rangeKey = `${c.powerRangeId}|none`;

    const picker = await getProductPowerPicker(productId!, { view: "sell", rangeKey });
    assert.equal(picker.mode, "sell");
    if (picker.mode !== "sell") return;
    assert.equal(picker.products.filter((p) => p.kind === "group").length, 1);
    const range = picker.products.find((p) => p.rangeKey === rangeKey);
    assert.ok(range?.sphValues?.length);

    const grouped = await resolveGroupedPowerSelection({
      productId: productId!,
      groupId: group.id,
      sph: rangeASph,
      cyl: rangeACyl,
    });
    assert.equal(grouped.name, group.label);
    assert.equal(grouped.skuCode, `${TAG}-A`);

    const leftover = await resolveGroupedPowerSelection({
      productId: productId!,
      rangeKey,
      sph: Number(c.sphMin),
      cyl: Number(c.cylMin),
    });
    assert.equal(leftover.groupId, null);
    assert.equal(leftover.variantId, variantCId);
    await clearProductGroups();
  });

  it("rejects cross-group overlap", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { createProductSkuGroup, activateProductSkuGroupById } = await import(
      "./product-sku-group-crud"
    );
    await activeGroup();
    const bounds = { sphMin: rangeASph, sphMax: rangeASph + 0.25, cylMin: 0, cylMax: 0 };
    let range = await prisma.lensPowerRange.findFirst({ where: bounds });
    if (!range) {
      range = await prisma.lensPowerRange.create({
        data: { ...bounds, isActive: true, sortOrder: 9900 },
      });
      createdRangeIds.push(range.id);
    }
    const overlap = await prisma.lensProductVariant.create({
      data: {
        productId: productId!,
        powerRangeId: range.id,
        skuCode: `${TAG}-X`,
        name: `${TAG} X`,
        ...bounds,
        purchasePrice: 100,
        sellingPrice: 190,
      },
    });
    createdVariantIds.push(overlap.id);
    try {
      const other = await createProductSkuGroup({
        productId: productId!,
        name: `${TAG} overlap`,
        sellingPrice: 190,
        memberVariantIds: [overlap.id, variantCId!],
      });
      await assert.rejects(
        () => activateProductSkuGroupById(other.id),
        hasCode("CROSS_GROUP_COLLISION")
      );
    } finally {
      await clearProductGroups();
      await prisma.lensProductVariant.delete({ where: { id: overlap.id } });
    }
  });

  it("add range inherits the card prices and joins its group", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { addLensProductVariants } = await import("./lens-product-service");
    const { createProductSkuGroup, activateProductSkuGroupById, getProductSkuGroupById } =
      await import("./product-sku-group-crud");
    const parent = await prisma.lensProduct.findFirst({
      where: {
        isActive: true,
        family: { supportsAdd: true, supportsEye: false },
        skuGroups: { none: {} },
      },
      select: { id: true, variants: { select: { powerRangeId: true } } },
    });
    assert.ok(parent, "need an ADD-capable product without groups");
    const additions = await prisma.lensAddition.findMany({
      where: { isActive: true },
      orderBy: { value: "asc" },
      take: 2,
    });
    assert.equal(additions.length, 2);
    const used = new Set(parent.variants.map((v) => v.powerRangeId));
    const ranges = (
      await prisma.lensPowerRange.findMany({
        where: { isActive: true, cylMin: 0, cylMax: 0, sphMin: { gte: 20 } },
        orderBy: { sphMin: "asc" },
      })
    ).filter((r) => !used.has(r.id) && Number(r.sphMin) === Number(r.sphMax));
    assert.ok(ranges.length >= 3);
    const [r1, r2, r3] = ranges;
    const rangeIds = [r1!.id, r2!.id, r3!.id];
    try {
      await addLensProductVariants({
        productId: parent.id,
        powerRangeIds: [r1!.id, r2!.id],
        additionIds: [additions[0]!.id],
        purchasePrice: 100,
        sellingPrice: 150,
        actorUserId: adminId,
      });
      const first = await prisma.lensProductVariant.findMany({
        where: { productId: parent.id, powerRangeId: { in: rangeIds } },
      });
      const draft = await createProductSkuGroup({
        productId: parent.id,
        name: `${TAG} add`,
        sellingPrice: 150,
        memberVariantIds: first.map((v) => v.id),
      });
      extraGroupIds.push(draft.id);
      await activateProductSkuGroupById(draft.id);

      await addLensProductVariants({
        productId: parent.id,
        powerRangeIds: [r1!.id, r3!.id],
        additionIds: [additions[1]!.id],
        purchasePrice: 120,
        sellingPrice: 200,
        actorUserId: adminId,
      });
      const rows = await prisma.lensProductVariant.findMany({
        where: { productId: parent.id, additionId: additions[1]!.id, powerRangeId: { in: rangeIds } },
      });
      const inherited = rows.find((v) => v.powerRangeId === r1!.id)!;
      const fresh = rows.find((v) => v.powerRangeId === r3!.id)!;
      assert.equal(Number(inherited.purchasePrice), 100);
      assert.equal(Number(inherited.sellingPrice), 150);
      assert.equal(Number(fresh.sellingPrice), 200);
      const group = await getProductSkuGroupById(draft.id);
      assert.ok(group!.members.some((m) => m.variantId === inherited.id));
      assert.ok(!group!.members.some((m) => m.variantId === fresh.id));
    } finally {
      await prisma.productSkuGroup.deleteMany({ where: { id: { in: extraGroupIds } } });
      await prisma.lensProductVariant.deleteMany({
        where: { productId: parent.id, powerRangeId: { in: rangeIds } },
      });
    }
  });

  it("intake locks the group selling price, averages costs and rejects conflicting selling prices", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { applyIntakeRangeCardPrices } = await import("./range-card-write");
    await activeGroup();
    const apply = (lines: Parameters<typeof applyIntakeRangeCardPrices>[1]) =>
      prisma.$transaction((tx) => applyIntakeRangeCardPrices(tx, lines, adminId), {
        maxWait: 10_000,
        timeout: 30_000,
      });
    try {
      await assert.rejects(
        () =>
          apply([{ variantId: variantAId!, purchasePrice: 110, sellingPrice: 175, quantity: 1 }]),
        hasCode("ACTIVE_GROUP_LOCK")
      );
      await assert.rejects(
        () =>
          apply([
            { variantId: variantCId!, purchasePrice: 100, sellingPrice: 190, quantity: 1 },
            { variantId: variantCId!, purchasePrice: 100, sellingPrice: 195, quantity: 1 },
          ]),
        hasCode("CONFLICTING_RANGE_PRICE")
      );
      await apply([
        { variantId: variantAId!, purchasePrice: 110, sellingPrice: 170, quantity: 1 },
        { variantId: variantAId!, purchasePrice: 120, sellingPrice: 170, quantity: 2 },
      ]);
      const a = await prisma.lensProductVariant.findUniqueOrThrow({ where: { id: variantAId! } });
      assert.equal(Number(a.purchasePrice), 116.67);
    } finally {
      await prisma.lensProductVariant.update({
        where: { id: variantAId! },
        data: { purchasePrice: 100 },
      });
      await clearProductGroups();
    }
  });

  it("group price update reprices every member and audits", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { updateProductSkuGroupPrice } = await import("./product-sku-group-crud");
    const group = await activeGroup();
    try {
      const updated = await updateProductSkuGroupPrice(group.id, 180, { actorUserId: adminId });
      assert.equal(updated.sellingPrice, 180);
      const members = await prisma.lensProductVariant.findMany({
        where: { id: { in: [variantAId!, variantBId!] } },
      });
      assert.ok(members.every((m) => Number(m.sellingPrice) === 180));
      const audits = await prisma.auditEvent.count({ where: { entityId: group.id } });
      assert.ok(audits >= 2);
    } finally {
      await clearProductGroups();
      await prisma.lensProductVariant.updateMany({
        where: { id: { in: [variantAId!, variantBId!] } },
        data: { sellingPrice: 170 },
      });
    }
  });

  it("cart and wholesale carry the group label and price", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { bulkUpsertCartReservations, mapReservationToCartItem } = await import(
      "@/app/lib/cart-reservations"
    );
    const { loadSkuGroupIdentityByPower } = await import("./product-sku-group-identity");
    const { placeCatalogWholesaleBatch } = await import("./place-catalog-wholesale-batch");
    const { placeCatalogOrder } = await import("./place-catalog-order");
    const group = await activeGroup();
    const [a, c] = await Promise.all([powerOf(variantAId!), powerOf(variantCId!)]);
    await prisma.lensProductPower.updateMany({
      where: { id: { in: [a.id, c.id] } },
      data: { quantity: 10 },
    });
    try {
      const rows = await bulkUpsertCartReservations(
        [a, c].map((p) => ({
          userId: customerId,
          lensType: "SINGLE_VISION" as const,
          cartLineKey: `${TAG}-${p.id}`,
          quantity: 2,
          unitPrice: 1,
          lineType: "WHOLESALE" as const,
          lensProductPowerId: p.id,
          item: "stale",
        }))
      );
      const identities = await loadSkuGroupIdentityByPower([a.id, c.id]);
      const groupedRow = rows.find((r) => r.lensProductPowerId === a.id)!;
      const cart = mapReservationToCartItem(groupedRow, 10, identities.get(a.id));
      assert.equal(cart.skuGroupId, group.id);
      assert.equal(cart.skuGroupLabel, group.label);
      assert.equal(cart.item, group.label);
      assert.equal(cart.price, 170);
      assert.equal(identities.get(c.id), undefined);

      const batch = await placeCatalogWholesaleBatch({
        rows,
        productId: productId!,
        customerId,
        actorId: adminId,
        actorRole: "ADMIN",
        live: true,
        notes: TAG,
      });
      createdOrderIds.push(batch.order.id);
      const lines = await prisma.wholesaleOrderLineItem.findMany({
        where: { orderId: batch.order.id },
      });
      const groupedLine = lines.find((l) => l.lensProductPowerId === a.id)!;
      const plainLine = lines.find((l) => l.lensProductPowerId === c.id)!;
      assert.equal(groupedLine.productSkuGroupId, group.id);
      assert.ok(groupedLine.productSkuGroupLabel?.startsWith(group.label));
      assert.equal(Number(groupedLine.unitPrice), 170);
      assert.equal(plainLine.productSkuGroupId, null);
      const invoiceLines = await prisma.invoiceLine.findMany({
        where: { invoice: { orderId: batch.order.id } },
      });
      assert.ok(invoiceLines.some((l) => l.description === groupedLine.productSkuGroupLabel));

      const single = await placeCatalogOrder({
        powerId: a.id,
        quantity: 2,
        live: true,
        customerId,
        actorId: adminId,
        actorRole: "ADMIN",
        lineType: "WHOLESALE",
        notes: TAG,
      });
      createdOrderIds.push(single.order.id);
      const line = await prisma.wholesaleOrderLineItem.findFirstOrThrow({
        where: { orderId: single.order.id },
      });
      assert.equal(line.productSkuGroupId, group.id);
      assert.equal(Number(line.unitPrice), 170);
    } finally {
      while (createdOrderIds.length) await deleteOrder(createdOrderIds.pop()!);
      await prisma.cartReservation.deleteMany({ where: { cartLineKey: { startsWith: TAG } } });
      await clearProductGroups();
    }
  });

  it("stock check freezes the whole group and blocks group changes", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { startCatalogStockCheck, cancelCatalogStockCheck } = await import(
      "./catalog-stock-check"
    );
    const { listPowerWiseVariants, getPowerWiseVariantMatrix } = await import(
      "./power-wise-stock"
    );
    const { powerWiseMatrixGroupKey } = await import("./power-wise-stock-core");
    const { deactivateProductSkuGroupById } = await import("./product-sku-group-crud");
    const group = await activeGroup();
    const actor = { actorType: "HUMAN" as const, actorUserId: adminId };
    try {
      const list = await listPowerWiseVariants(productId!);
      const rows = list.variants.filter((v) => v.skuGroupId === group.id);
      assert.equal(rows.length, 1);
      assert.equal(rows[0]!.variantCount, 2);

      const matrix = await getPowerWiseVariantMatrix(productId!, variantBId!);
      assert.equal(matrix.groupKey, `sku-group:${group.id}`);
      assert.equal(matrix.matrix.sheets.length, 1);
      assert.equal(matrix.matrix.sheets[0]!.title, group.label);

      const session = await startCatalogStockCheck({
        productId: productId!,
        seedVariantId: variantAId!,
        notes: TAG,
        actor,
      });
      createdSessionIds.push(session.id);
      assert.equal(session.groupKey, `sku-group:${group.id}`);
      assert.equal(session.lines.length, 2);
      await assert.rejects(
        () => deactivateProductSkuGroupById(group.id),
        hasCode("STOCK_CHECK_OPEN")
      );
      await cancelCatalogStockCheck({ sessionId: session.id, actor });

      // An older range-level session still opens on its original range.
      const b = await prisma.lensProductVariant.findUniqueOrThrow({ where: { id: variantBId! } });
      const legacyKey = powerWiseMatrixGroupKey({
        sphMin: Number(b.sphMin),
        sphMax: Number(b.sphMax),
        cylMin: Number(b.cylMin),
        cylMax: Number(b.cylMax),
        axis: b.axis,
      });
      const legacy = await prisma.catalogStockCheckSession.create({
        data: {
          publicId: `${TAG}-legacy`,
          productId: productId!,
          groupKey: legacyKey,
          seedVariantId: variantBId!,
          startedById: adminId,
        },
      });
      createdSessionIds.push(legacy.id);
      const reopened = await getPowerWiseVariantMatrix(productId!, variantAId!, prisma, {
        followOpenSession: true,
      });
      assert.equal(reopened.groupKey, legacyKey);
      assert.deepEqual(reopened.variants.map((v) => v.id), [variantBId]);
    } finally {
      await prisma.catalogStockCheckSession.deleteMany({
        where: { id: { in: createdSessionIds } },
      });
      await clearProductGroups();
    }
  });

  it("blocks adding a child to a range card under an open stock check", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { addLensProductVariants } = await import("./lens-product-service");
    const { createProductSkuGroup, activateProductSkuGroupById } = await import(
      "./product-sku-group-crud"
    );
    const parent = await prisma.lensProduct.findFirst({
      where: {
        isActive: true,
        family: { supportsAdd: true, supportsEye: false },
        skuGroups: { none: {} },
      },
      select: { id: true, variants: { select: { powerRangeId: true } } },
    });
    assert.ok(parent, "need an ADD-capable product without groups");
    const additions = await prisma.lensAddition.findMany({
      where: { isActive: true },
      orderBy: { value: "asc" },
      take: 2,
    });
    const used = new Set(parent.variants.map((v) => v.powerRangeId));
    const ranges = (
      await prisma.lensPowerRange.findMany({
        where: { isActive: true, cylMin: 0, cylMax: 0, sphMin: { gte: 20 } },
        orderBy: { sphMin: "asc" },
      })
    ).filter((r) => !used.has(r.id) && Number(r.sphMin) === Number(r.sphMax));
    assert.ok(ranges.length >= 2);
    const rangeIds = [ranges[0]!.id, ranges[1]!.id];
    let sessionId: string | null = null;
    try {
      await addLensProductVariants({
        productId: parent.id,
        powerRangeIds: rangeIds,
        additionIds: [additions[0]!.id],
        purchasePrice: 100,
        sellingPrice: 150,
        actorUserId: adminId,
      });
      const first = await prisma.lensProductVariant.findMany({
        where: { productId: parent.id, powerRangeId: { in: rangeIds } },
      });
      const draft = await createProductSkuGroup({
        productId: parent.id,
        name: `${TAG} frozen add`,
        sellingPrice: 150,
        memberVariantIds: first.map((v) => v.id),
      });
      extraGroupIds.push(draft.id);
      await activateProductSkuGroupById(draft.id);
      const session = await prisma.catalogStockCheckSession.create({
        data: {
          publicId: `${TAG}-add`,
          productId: parent.id,
          groupKey: `sku-group:${draft.id}`,
          seedVariantId: first[0]!.id,
          startedById: adminId,
        },
      });
      sessionId = session.id;
      createdSessionIds.push(session.id);
      await assert.rejects(
        () =>
          addLensProductVariants({
            productId: parent.id,
            powerRangeIds: [rangeIds[0]!],
            additionIds: [additions[1]!.id],
            purchasePrice: 100,
            sellingPrice: 150,
            actorUserId: adminId,
          }),
        hasCode("STOCK_CHECK_OPEN")
      );
      assert.equal(
        await prisma.lensProductVariant.count({
          where: { productId: parent.id, powerRangeId: { in: rangeIds } },
        }),
        first.length
      );
    } finally {
      if (sessionId) await prisma.catalogStockCheckSession.deleteMany({ where: { id: sessionId } });
      await prisma.productSkuGroup.deleteMany({ where: { id: { in: extraGroupIds } } });
      await prisma.lensProductVariant.deleteMany({
        where: { productId: parent.id, powerRangeId: { in: rangeIds } },
      });
    }
  });

  it("saving an active group with a new price reprices every member", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { upsertProductSkuGroup } = await import("./product-sku-group-crud");
    const group = await activeGroup();
    try {
      const before = await prisma.auditEvent.count({ where: { entityId: group.id } });
      const saved = await upsertProductSkuGroup({
        productId: productId!,
        groupId: group.id,
        name: group.name,
        sellingPrice: 185,
        primaryVariantId: variantAId!,
        memberVariantIds: [variantAId!, variantBId!],
        actor: { actorUserId: adminId },
      });
      assert.equal(saved.isActive, true);
      assert.equal(saved.sellingPrice, 185);
      const members = await prisma.lensProductVariant.findMany({
        where: { id: { in: [variantAId!, variantBId!] } },
      });
      assert.ok(members.every((m) => Number(m.sellingPrice) === 185));
      const after = await prisma.auditEvent.count({ where: { entityId: group.id } });
      assert.ok(after > before);
    } finally {
      await clearProductGroups();
      await prisma.lensProductVariant.updateMany({
        where: { id: { in: [variantAId!, variantBId!] } },
        data: { sellingPrice: 170 },
      });
    }
  });

  it("gives a missing member of a grouped card the group identity", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { loadSkuGroupIdentityByVariant, loadSkuGroupIdentityByPower, skuGroupCardWhere } =
      await import("./product-sku-group-identity");
    const { resolveOrderSkuGroupSnapshot } = await import("./product-sku-group-order-snapshot");
    const { listShopCatalogPowers } = await import("./shop-stock");
    const group = await activeGroup();
    const a = await prisma.lensProductVariant.findUniqueOrThrow({ where: { id: variantAId! } });
    const sibling = await prisma.lensProductVariant.create({
      data: {
        productId: productId!,
        powerRangeId: a.powerRangeId,
        skuCode: `${TAG}-A2`,
        name: `${TAG} A2`,
        eye: "LEFT",
        sphMin: a.sphMin,
        sphMax: a.sphMax,
        cylMin: a.cylMin,
        cylMax: a.cylMax,
        purchasePrice: 100,
        sellingPrice: 170,
      },
    });
    createdVariantIds.push(sibling.id);
    try {
      const leaf = await prisma.lensProductPower.create({
        data: { lensProductVariantId: sibling.id, sph: a.sphMin, cyl: a.cylMin, quantity: 2 },
      });
      assert.equal((await loadSkuGroupIdentityByVariant([sibling.id])).get(sibling.id)?.id, group.id);
      assert.equal((await loadSkuGroupIdentityByPower([leaf.id])).get(leaf.id)?.id, group.id);
      assert.equal((await resolveOrderSkuGroupSnapshot(leaf.id))?.productSkuGroupId, group.id);
      const covered = await prisma.lensProductVariant.findMany({
        where: await skuGroupCardWhere([group.id]),
        select: { id: true },
      });
      assert.ok(covered.some((v) => v.id === sibling.id));
      const shop = await listShopCatalogPowers({ skuGroupId: group.id });
      assert.ok(shop.items.some((i) => i.id === leaf.id && i.skuGroupId === group.id));
    } finally {
      await prisma.lensProductPower.deleteMany({ where: { lensProductVariantId: sibling.id } });
      await prisma.lensProductVariant.delete({ where: { id: sibling.id } });
      await clearProductGroups();
    }
  });

  it("rejects a stale freeze sheet and lists groups", async () => {
    const { startCatalogStockCheck, batchStartCatalogStockCheckSheets } = await import(
      "./catalog-stock-check"
    );
    const { createProductSkuGroup, listAllProductSkuGroups } = await import(
      "./product-sku-group-crud"
    );
    const group = await activeGroup(`${TAG} listed`);
    const actor = { actorType: "HUMAN" as const, actorUserId: adminId };
    try {
      await assert.rejects(
        () =>
          startCatalogStockCheck({
            productId: productId!,
            seedVariantId: variantAId!,
            expectedGroupKey: "stale",
            actor,
          }),
        hasCode("SHEET_CHANGED")
      );
      const batch = await batchStartCatalogStockCheckSheets({
        sheets: [{ productId: productId!, variantId: variantAId!, expectedGroupKey: "stale" }],
        actor,
      });
      assert.equal(batch.failed, 1);
      assert.equal((batch.results[0] as { code?: string }).code, "SHEET_CHANGED");

      const draft = await createProductSkuGroup({
        productId: productId!,
        name: `${TAG} listed draft`,
        sellingPrice: 190,
        memberVariantIds: [variantCId!, variantDId!],
      });
      const all = await listAllProductSkuGroups({ q: `${TAG} listed`, page: 1, limit: 1 });
      assert.equal(all.total, 2);
      assert.equal(all.items.length, 1);
      assert.equal(all.hasMore, true);
      const active = await listAllProductSkuGroups({ q: `${TAG} listed`, status: "active" });
      assert.deepEqual(active.items.map((g) => g.id), [group.id]);
      assert.equal(active.items[0]!.rangeCount, 2);
      assert.equal(active.items[0]!.productId, productId);
      const drafts = await listAllProductSkuGroups({ q: `${TAG} listed`, status: "draft" });
      assert.deepEqual(drafts.items.map((g) => g.id), [draft.id]);
    } finally {
      await clearProductGroups();
    }
  });

  it("rejects SV plus plano across resolve, cart, quote and orders", async () => {
    const { prisma } = await import("@/app/lib/prisma");
    const { resolveGroupedPowerSelection } = await import("./product-sku-group-resolve");
    const { bulkUpsertCartReservations } = await import("@/app/lib/cart-reservations");
    const { quoteAdminCatalogCart } = await import("@/app/lib/finance/quote-admin-catalog-cart");
    const { placeCatalogOrder } = await import("./place-catalog-order");
    const { placeCatalogWholesaleBatch } = await import("./place-catalog-wholesale-batch");
    const { ensureCatalogPowerLeaf } = await import("./catalog-po-resolve");
    const { listShopCatalogPowers } = await import("./shop-stock");
    await clearProductGroups();

    const made: string[] = [];
    async function makeVariant(
      suffix: string,
      bounds: { sphMin: number; sphMax: number; cylMin: number; cylMax: number }
    ) {
      let range = await prisma.lensPowerRange.findFirst({ where: bounds });
      if (!range) {
        range = await prisma.lensPowerRange.create({
          data: { ...bounds, isActive: true, sortOrder: 9900 },
        });
        createdRangeIds.push(range.id);
      }
      const v = await prisma.lensProductVariant.create({
        data: {
          productId: productId!,
          powerRangeId: range.id,
          skuCode: `${TAG}-${suffix}`,
          name: `${TAG} ${suffix}`,
          ...bounds,
          purchasePrice: 100,
          sellingPrice: 170,
        },
      });
      made.push(v.id);
      createdVariantIds.push(v.id);
      return v;
    }
    const leafOn = (variantId: string, sph: number, cyl: number) =>
      prisma.lensProductPower.create({
        data: { lensProductVariantId: variantId, sph, cyl, quantity: 10 },
      });
    const cartLine = (powerId: string) => ({
      userId: customerId,
      lensType: "SINGLE_VISION" as const,
      cartLineKey: `${TAG}-${powerId}`,
      quantity: 2,
      unitPrice: 170,
      lineType: "WHOLESALE" as const,
      lensProductPowerId: powerId,
    });
    const retail = (powerId: string) =>
      placeCatalogOrder({
        powerId,
        quantity: 2,
        live: true,
        customerId,
        actorId: adminId,
        actorRole: "ADMIN",
        notes: TAG,
      });
    const wholesale = (rows: Parameters<typeof placeCatalogWholesaleBatch>[0]["rows"]) =>
      placeCatalogWholesaleBatch({
        rows,
        productId: productId!,
        customerId,
        actorId: adminId,
        actorRole: "ADMIN",
        live: true,
        notes: TAG,
      });

    try {
      const plus = await makeVariant("PLUS", { sphMin: 30, sphMax: 30.5, cylMin: 0, cylMax: 0.5 });
      const minus = await makeVariant("MINUS", { sphMin: -30.5, sphMax: -30, cylMin: -0.5, cylMax: 0 });
      const sphere = await makeVariant("SPH", { sphMin: 31, sphMax: 31.5, cylMin: 0, cylMax: 0 });
      const blocked = await leafOn(plus.id, 30, 0);
      const allowedPlus = await leafOn(plus.id, 30, 0.25);
      const minusLeaf = await leafOn(minus.id, -30, 0);
      const sphereLeaf = await leafOn(sphere.id, 31, 0);
      const plano = hasCode("PLANO_NOT_ALLOWED");

      await assert.rejects(
        () =>
          resolveGroupedPowerSelection({
            productId: productId!,
            rangeKey: `${plus.powerRangeId}|none`,
            sph: 30,
            cyl: 0,
          }),
        plano
      );
      await assert.rejects(() => ensureCatalogPowerLeaf(prisma, plus.id, 30.25, 0), plano);
      await assert.rejects(() => bulkUpsertCartReservations([cartLine(blocked.id)]), plano);
      await assert.rejects(
        () => quoteAdminCatalogCart({ customerId, lines: [{ powerId: blocked.id, quantity: 2 }] }),
        plano
      );
      await assert.rejects(() => retail(blocked.id), plano);

      const shop = await listShopCatalogPowers({ productId: productId!, rangeKey: `${plus.powerRangeId}|none` });
      assert.deepEqual(shop.items.map((i) => i.id), [allowedPlus.id]);

      for (const [v, leaf] of [
        [plus, allowedPlus],
        [minus, minusLeaf],
        [sphere, sphereLeaf],
      ] as const) {
        const resolved = await resolveGroupedPowerSelection({
          productId: productId!,
          rangeKey: `${v.powerRangeId}|none`,
          sph: Number(leaf.sph),
          cyl: Number(leaf.cyl),
        });
        assert.equal(resolved.lensProductPowerId, leaf.id);
      }

      const rows = await bulkUpsertCartReservations([cartLine(minusLeaf.id), cartLine(sphereLeaf.id)]);
      assert.equal(rows.length, 2);
      await assert.rejects(
        () => wholesale([{ ...rows[0]!, lensProductPowerId: blocked.id }]),
        plano
      );
      const quote = await quoteAdminCatalogCart({
        customerId,
        lines: [minusLeaf, sphereLeaf].map((l) => ({ powerId: l.id, quantity: 2 })),
      });
      assert.equal(quote.items.length, 2);
      createdOrderIds.push((await retail(minusLeaf.id)).order.id);
      createdOrderIds.push((await retail(sphereLeaf.id)).order.id);
      createdOrderIds.push((await wholesale(rows)).order.id);
    } finally {
      while (createdOrderIds.length) await deleteOrder(createdOrderIds.pop()!);
      await prisma.cartReservation.deleteMany({ where: { cartLineKey: { startsWith: TAG } } });
      await prisma.lensProductPower.deleteMany({ where: { lensProductVariantId: { in: made } } });
      await prisma.lensProductVariant.deleteMany({ where: { id: { in: made } } });
    }
  });
});
