/**
 * TEST-SMOKE seed (Playwright smoke run, 2026-12-21).
 * Inserts ONLY into existing tables: one ADMIN + one CUSTOMER (tier B 2%, credit
 * limit set) so the smoke suite can log in and place/negotiate orders.
 * Idempotent: upserts by email. Cleanup: scripts/cleanup-smoke-data.ts.
 */
import { prisma } from "../app/lib/prisma";
import bcrypt from "bcryptjs";

export const SMOKE_ADMIN_EMAIL = "test-smoke-admin@drishx.local";
export const SMOKE_CUSTOMER_EMAIL = "test-smoke-customer@drishx.local";
export const SMOKE_PASSWORD = "SmokeTest@123";

async function main() {
  const passwordHash = await bcrypt.hash(SMOKE_PASSWORD, 10);

  const admin = await prisma.user.upsert({
    where: { email: SMOKE_ADMIN_EMAIL },
    update: { role: "ADMIN", isActive: true, isApproved: true, approvalStatus: "APPROVED" },
    create: {
      email: SMOKE_ADMIN_EMAIL,
      password: passwordHash,
      name: "TEST-SMOKE Admin",
      role: "ADMIN",
      isActive: true,
      isApproved: true,
      approvalStatus: "APPROVED",
    },
  });

  // Tier: use the lowest non-zero active tier (live DB: B is 0%, A is 10%).
  let tier = await prisma.pricingTier.findFirst({
    where: { isActive: true, discountPercent: { gt: 0 } },
    orderBy: { discountPercent: "asc" },
  });
  if (!tier) {
    tier = await prisma.pricingTier.upsert({
      where: { code: "TEST-SMOKE-B" },
      update: { discountPercent: 2, isActive: true },
      create: { code: "TEST-SMOKE-B", name: "TEST-SMOKE tier B (2%)", discountPercent: 2, isActive: true },
    });
  }

  const customer = await prisma.user.upsert({
    where: { email: SMOKE_CUSTOMER_EMAIL },
    update: {
      role: "CUSTOMER",
      isActive: true,
      isApproved: true,
      approvalStatus: "APPROVED",
      pricingTierId: tier.id,
      creditLimit: 100000,
      creditAllowed: true,
      accountAction: "NONE",
    },
    create: {
      email: SMOKE_CUSTOMER_EMAIL,
      password: passwordHash,
      name: "TEST-SMOKE Customer",
      businessName: "TEST-SMOKE Opticals",
      role: "CUSTOMER",
      isActive: true,
      isApproved: true,
      approvalStatus: "APPROVED",
      mobileNumber: "9999999901",
      state: "Maharashtra",
      billingState: "Maharashtra",
      billingCity: "Mumbai",
      city: "Mumbai",
      customerType: "UNREGISTERED",
      creditLimit: 100000,
      creditAllowed: true,
      accountAction: "NONE",
      pricingTierId: tier.id,
    },
  });

  console.log(JSON.stringify({ adminId: admin.id, customerId: customer.id, tierCode: tier.code }, null, 2));

  // Discovery for the suite: usable grouped/equal-price products.
  const activeGroups = await prisma.productSkuGroup.count({ where: { isActive: true } });
  const sampleProducts = await prisma.lensProduct.findMany({
    where: { isActive: true, family: { code: { in: ["SV", "KT", "V2"] } } },
    select: {
      id: true,
      baseCode: true,
      family: { select: { code: true } },
      variants: {
        where: { isActive: true },
        select: { id: true, sellingPrice: true, purchasePrice: true, sphMin: true, sphMax: true, cylMin: true, cylMax: true, axis: true },
        take: 10,
      },
    },
    take: 5,
  });
  console.log("activeGroups:", activeGroups);
  console.log("sampleProducts:", JSON.stringify(sampleProducts.map(p => ({ id: p.id, baseCode: p.baseCode, family: p.family.code, variantCount: p.variants.length })), null, 2));
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
