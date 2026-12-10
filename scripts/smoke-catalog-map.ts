/**
 * Smoke: phrase → attribute resolve → confirm alias → resolveReceiveRow → cleanup.
 * Run: npx tsx scripts/smoke-catalog-map.ts
 */
import "dotenv/config";
import { SupplierPhraseTargetType } from "@prisma/client";
import { prisma } from "../app/lib/prisma";
import {
  applyMapAcrossSuppliers,
  ensureAndMapAliasByTitle,
  listProductAliases,
  normalizeExternalKey,
  resolveAlias,
  resolveReceiveRow,
  resolveTitleByAttributes,
  upsertPhraseMap,
} from "../app/lib/supplier-catalog-map";

async function main() {
  const supplier = await prisma.supplier.findFirst({
    where: { isActive: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  if (!supplier) throw new Error("No active supplier");

  const variant = await prisma.lensProductVariant.findFirst({
    where: { isActive: true },
    select: {
      id: true,
      skuCode: true,
      name: true,
      productId: true,
      powerRangeId: true,
      product: {
        select: {
          familyId: true,
          indexId: true,
          coatingId: true,
          baseId: true,
        },
      },
      powers: { take: 1, select: { sph: true, cyl: true, id: true } },
    },
    orderBy: { skuCode: "asc" },
  });
  if (!variant) throw new Error("No active variant");

  const smokePrefix = `SMOKEATTR${Date.now().toString(36).toUpperCase()}`;
  const phraseFamily = `${smokePrefix}FAM`;
  const phraseIndex = `${smokePrefix}IDX`;
  const title = `${phraseFamily} ${phraseIndex} PROG`;

  console.log("supplier:", supplier.name, supplier.id);
  console.log("variant:", variant.skuCode, variant.id);
  console.log("title:", title);

  const phraseIds: string[] = [];
  try {
    const fam = await upsertPhraseMap({
      supplierId: supplier.id,
      externalPhrase: phraseFamily,
      targets: [
        {
          targetType: SupplierPhraseTargetType.FAMILY,
          targetId: variant.product.familyId,
        },
      ],
    });
    phraseIds.push(fam.id);

    if (variant.product.indexId) {
      const idx = await upsertPhraseMap({
        supplierId: supplier.id,
        externalPhrase: phraseIndex,
        targets: [
          {
            targetType: SupplierPhraseTargetType.ATTRIBUTE_VALUE,
            targetId: variant.product.indexId,
          },
        ],
      });
      phraseIds.push(idx.id);
    } else if (variant.product.baseId) {
      const base = await upsertPhraseMap({
        supplierId: supplier.id,
        externalPhrase: phraseIndex,
        targets: [
          {
            targetType: SupplierPhraseTargetType.ATTRIBUTE_VALUE,
            targetId: variant.product.baseId,
          },
        ],
      });
      phraseIds.push(base.id);
    } else {
      throw new Error("Variant product needs indexId or baseId for attribute smoke");
    }

    console.log("phrases taught:", phraseIds.length);

    // No alias yet → attribute candidates (must not auto-resolve receive).
    const attr = await resolveTitleByAttributes({
      supplierId: supplier.id,
      title,
      limit: 8,
    });
    console.log(
      "resolveTitleByAttributes candidates:",
      attr.candidates.length,
      "unknown:",
      attr.unknownTokens
    );
    if (!attr.candidates.length) {
      throw new Error("Expected attribute candidates after teaching phrases");
    }
    const hit = attr.candidates.find((c) => c.lensProductVariantId === variant.id);
    if (!hit) {
      console.warn(
        "Expected variant not top candidate; confirming via ensureAndMap anyway. top=",
        attr.candidates[0]?.skuCode
      );
    }

    const beforeConfirm = await resolveReceiveRow({
      supplierId: supplier.id,
      productLabel: title,
      sph: -1,
      cyl: -0.5,
      ensurePower: false,
    });
    if (beforeConfirm.resolved) {
      throw new Error("Receive must not resolve before Confirm (1B)");
    }
    if (!beforeConfirm.candidates?.length) {
      throw new Error("Unresolved receive should include attribute candidates");
    }
    console.log("pre-confirm receive: unresolved + candidates ok");

    await ensureAndMapAliasByTitle({
      supplierId: supplier.id,
      externalName: title,
      lensProductVariantId: variant.id,
      lensProductId: variant.productId,
      notes: "smoke attribute confirm",
    });
    console.log("confirm alias: ok");

    const alias = await resolveAlias(supplier.id, title);
    if (!alias || alias.status !== "MAPPED" || alias.lensProductVariantId !== variant.id) {
      throw new Error("resolveAlias failed after confirm");
    }

    const power = variant.powers[0];
    const sph = power ? Number(power.sph) : -1;
    const cyl = power ? Number(power.cyl) : -0.5;
    const resolved = await resolveReceiveRow({
      supplierId: supplier.id,
      productLabel: title,
      sph,
      cyl,
      ensurePower: true,
    });
    if (!resolved.resolved) {
      throw new Error(`resolveReceiveRow after confirm failed: ${JSON.stringify(resolved)}`);
    }
    if (resolved.lensProductVariantId !== variant.id) {
      throw new Error("resolveReceiveRow variant mismatch");
    }
    console.log("resolveReceiveRow: ok power", resolved.lensProductPowerId);

    const multi = await applyMapAcrossSuppliers({
      supplierIds: [supplier.id],
      externalName: `${title} ALT`,
      lensProductVariantId: variant.id,
      lensProductId: variant.productId,
    });
    console.log("applyMapAcrossSuppliers:", multi.mapped);

    const list = await listProductAliases({
      supplierId: supplier.id,
      q: title,
      pageSize: 5,
    });
    if (list.total < 1) throw new Error("listProductAliases miss");
    console.log("listProductAliases: ok");

    console.log("SMOKE PASS");
  } finally {
    await prisma.supplierProductAlias.deleteMany({
      where: {
        supplierId: supplier.id,
        OR: [
          { externalKey: normalizeExternalKey(title) },
          { externalKey: normalizeExternalKey(`${title} ALT`) },
        ],
      },
    });
    if (phraseIds.length) {
      await prisma.supplierPhraseMap.deleteMany({
        where: { id: { in: phraseIds } },
      });
    }
    console.log("cleanup: ok");
  }
}

main()
  .catch((e) => {
    console.error("SMOKE FAIL", e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
