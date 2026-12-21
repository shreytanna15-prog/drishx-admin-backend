/**
 * TEST-SMOKE cleanup (ready — run ONLY when the owner approves the smoke report).
 * Deletes every row created by the smoke run, in FK-safe order, from existing
 * tables only. Identifies data by the TEST-SMOKE users (emails below).
 *
 * Usage:
 *   Dry run:  DRY_RUN=1 npx tsx --env-file=.env scripts/cleanup-smoke-data.ts
 *   Real run: npx tsx --env-file=.env scripts/cleanup-smoke-data.ts
 */
import { prisma } from "../app/lib/prisma";

const DRY_RUN = process.env.DRY_RUN === "1";
const SMOKE_EMAILS = ["test-smoke-admin@drishx.local", "test-smoke-customer@drishx.local"];
const SMOKE_POWER_ID = "cmxrdu5zq000jc4utpvh4revv";
const ORIGINAL_POWER_QTY = 10;

async function count(label: string, p: Promise<number>) {
  const n = await p;
  console.log(`${DRY_RUN ? "[dry] " : ""}${label}: ${n}`);
  return n;
}

async function del(label: string, p: Promise<{ count: number }>) {
  if (DRY_RUN) {
    console.log(`[dry] would delete ${label}`);
    return;
  }
  try {
    const r = await p;
    console.log(`${label}: deleted ${r.count}`);
  } catch (e) {
    console.log(`${label}: FAILED (${e instanceof Error ? e.message.split("\n")[0] : e})`);
  }
}

async function main() {
  const users = await prisma.user.findMany({
    where: { email: { in: SMOKE_EMAILS } },
    select: { id: true, email: true, role: true },
  });
  console.log("smoke users:", JSON.stringify(users));
  const userIds = users.map((u) => u.id);
  const customerIds = users.filter((u) => u.role === "CUSTOMER").map((u) => u.id);
  if (userIds.length === 0) {
    console.log("nothing to clean");
    return;
  }

  const orders = await prisma.order.findMany({
    where: { userId: { in: customerIds } },
    select: { id: true },
  });
  const orderIds = orders.map((o) => o.id);
  console.log(`smoke orders: ${orderIds.length} (${orderIds.join(", ")})`);

  if (DRY_RUN) {
    await count("invoices on smoke orders", prisma.invoice.count({ where: { orderId: { in: orderIds } } }));
    await count("cart reservations", prisma.cartReservation.count({ where: { userId: { in: userIds } } }));
    await count("payments", prisma.payment.count({ where: { customerId: { in: customerIds } } }));
    await count("payment claims", prisma.paymentClaim.count({ where: { customerId: { in: customerIds } } }));
    await count("credit notes", prisma.creditNote.count({ where: { userId: { in: customerIds } } }));
    await count("refresh tokens", prisma.refreshToken.count({ where: { userId: { in: userIds } } }));
    return;
  }

  // FK-safe order: children first, users last.
  await del("order power versions", prisma.orderPowerVersion.deleteMany({ where: { orderId: { in: orderIds } } }));
  await del("alternate suggestions", prisma.alternatePowerSuggestion.deleteMany({ where: { orderId: { in: orderIds } } }));
  await del("wholesale line items", prisma.wholesaleOrderLineItem.deleteMany({ where: { orderId: { in: orderIds } } }));
  await del("order activity logs", prisma.orderActivityLog.deleteMany({ where: { orderId: { in: orderIds } } }));
  await del("invoice lines", prisma.invoiceLine.deleteMany({ where: { invoice: { orderId: { in: orderIds } } } }));
  await del("invoices", prisma.invoice.deleteMany({ where: { orderId: { in: orderIds } } }));
  await del("stock movements", prisma.stockMovement.deleteMany({ where: { orderId: { in: orderIds } } }));
  await del("procurement requests", prisma.procurementRequest.deleteMany({ where: { orderId: { in: orderIds } } }));
  await del("loyalty wallet txns", prisma.loyaltyTransaction.deleteMany({ where: { userId: { in: customerIds } } }));
  await del("loyalty wallets", prisma.loyaltyWallet.deleteMany({ where: { userId: { in: customerIds } } }));
  await del("customer ledger entries", prisma.customerLedgerEntry.deleteMany({ where: { customerId: { in: customerIds } } }));
  await del("payment claims", prisma.paymentClaim.deleteMany({ where: { customerId: { in: customerIds } } }));
  await del("payments", prisma.payment.deleteMany({ where: { customerId: { in: customerIds } } }));
  await del("credit notes", prisma.creditNote.deleteMany({ where: { userId: { in: customerIds } } }));
  await del("cart reservations", prisma.cartReservation.deleteMany({ where: { userId: { in: userIds } } }));
  await del("notifications", prisma.notification.deleteMany({ where: { userId: { in: userIds } } }));
  await del("audit events (actor)", prisma.auditEvent.deleteMany({ where: { actorUserId: { in: userIds } } }));
  await del("orders", prisma.order.deleteMany({ where: { id: { in: orderIds } } }));
  await del("transactions (actor)", prisma.transaction.deleteMany({ where: { userId: { in: userIds } } }));
  await del("refresh tokens", prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } }));
  await del("smoke users", prisma.user.deleteMany({ where: { id: { in: userIds } } }));

  // Smoke-created tier (only if the first seed created one; live DB had tier A/B already).
  await del("TEST-SMOKE tier", prisma.pricingTier.deleteMany({ where: { code: "TEST-SMOKE-B" } }));

  // Restore the smoke leaf's original on-hand quantity.
  await prisma.lensProductPower.update({ where: { id: SMOKE_POWER_ID }, data: { quantity: ORIGINAL_POWER_QTY } });
  console.log(`restored power ${SMOKE_POWER_ID} quantity -> ${ORIGINAL_POWER_QTY}`);

  const remaining = await prisma.user.count({ where: { email: { in: SMOKE_EMAILS } } });
  console.log(remaining === 0 ? "CLEANUP COMPLETE: no TEST-SMOKE users remain." : `WARNING: ${remaining} smoke user(s) remain.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
