import { prisma } from "../app/lib/prisma";

async function main() {
  const powers = await prisma.lensProductPower.findMany({
    where: { quantity: { gt: 2 }, lensProductVariant: { isActive: true, sellingPrice: { gt: 0 }, product: { isActive: true } } },
    select: {
      id: true, quantity: true, blockedQty: true, sph: true, cyl: true,
      lensProductVariant: { select: { id: true, skuCode: true, sellingPrice: true, purchasePrice: true, product: { select: { id: true, baseCode: true, family: { select: { code: true } } } } } },
    },
    take: 5,
  });
  console.log(JSON.stringify(powers.map(p => ({
    powerId: p.id, qty: p.quantity, blocked: p.blockedQty, sph: String(p.sph), cyl: String(p.cyl),
    sku: p.lensProductVariant.skuCode, price: String(p.lensProductVariant.sellingPrice), buy: String(p.lensProductVariant.purchasePrice),
    productId: p.lensProductVariant.product.id, baseCode: p.lensProductVariant.product.baseCode, family: p.lensProductVariant.product.family.code,
  })), null, 2));
  const groups = await prisma.productSkuGroup.findMany({ where: { isActive: true }, select: { id: true, productId: true, name: true, sellingPrice: true } });
  console.log("activeGroups:", JSON.stringify(groups.map(g => ({ ...g, sellingPrice: String(g.sellingPrice) }))));
}

main().catch(e => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
