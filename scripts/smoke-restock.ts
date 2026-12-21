import { prisma } from "../app/lib/prisma";

/** Restock the TEST-SMOKE leaf so repeated suite runs don't hit LIVE shortage. */
async function main() {
  const powerId = "cmxrdu5zq000jc4utpvh4revv";
  const before = await prisma.lensProductPower.findUnique({ where: { id: powerId }, select: { quantity: true } });
  const updated = await prisma.lensProductPower.update({
    where: { id: powerId },
    data: { quantity: 50 },
    select: { quantity: true },
  });
  console.log(JSON.stringify({ before: before?.quantity, after: updated.quantity }));
}

main().catch(e => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
