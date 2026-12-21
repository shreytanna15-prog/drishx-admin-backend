import { prisma } from "../app/lib/prisma";

async function main() {
  const customer = await prisma.user.findUnique({
    where: { email: "test-smoke-customer@drishx.local" },
    select: { id: true, pricingTierId: true, pricingTier: { select: { code: true, discountPercent: true, isActive: true } } },
  });
  console.log("customer:", JSON.stringify(customer));
  const tiers = await prisma.pricingTier.findMany({ select: { code: true, discountPercent: true, isActive: true, isBase: true } });
  console.log("tiers:", JSON.stringify(tiers));
}

main().catch(e => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
