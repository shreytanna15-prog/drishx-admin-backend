import {
  LensType,
  OrderStatus,
  TransactionStatus,
  TransactionType,
  LedgerEntryType,
  Prisma,
  type CartReservation,
} from "@prisma/client";
import { CartLineType } from "./cart-line-type";
import { orderTotalFromPairPrice } from "./lens-pricing";
import { getCommittedQuantity } from "./order-inventory";
import { generateUniqueOrderNumbers } from "./order-numbers";
import { dispatchSlotForNow } from "./dispatch-cutoff";
import { prisma } from "./prisma";
import { resolveLensForOrder } from "./resolve-lens-stock";
import { notifyStaffOfNewOrder } from "./staff-notifications";
import {
  assignmentCreateFields,
  resolveOrderAssigneeId,
} from "./assign-order-to-employee";
import type { WholesaleExpandedLine } from "./wholesale-cart";
import { assertHardCreditAtCheckout } from "./finance/credit-limit";
import { createInvoiceFromOrder } from "./finance/create-invoice-from-order";
import {
  buildOrderTierSnapshot,
  resolveCustomerPricingTier,
} from "./finance/pricing-tier";
import { wholesaleHeaderPairUnitPrice } from "./finance/invoice-order-pricing";
import {
  applyOrderRedemption,
  resolveCheckoutRedemption,
} from "./loyalty/redeem";
import { resolveOrderAttribution } from "./order-attribution";
import { catalogAvailable } from "./catalog/catalog-stock-position-core";
import { getCatalogReservedForPowers } from "./catalog/catalog-stock-position";
import {
  batchLoadWholesaleCatalogLeaves,
  batchResolveWholesaleCatalogPowerIds,
} from "./wholesale-catalog-power";
import type { WholesaleSpec } from "./wholesale-cart";
import {
  resolveOrderSkuGroupSnapshots,
  type OrderSkuGroupSnapshot,
} from "./catalog/product-sku-group-order-snapshot";

export type WholesaleCheckoutBatchInput = {
  cartRows: CartReservation[];
  expanded?: WholesaleExpandedLine[] | null;
};

export type WholesaleCheckoutContext = {
  actingUserId: string;
  /** Session role for RW-10 attribution. */
  actingRole: string;
  resolvedUserId: string;
  checkoutBatchId: string;
  orderNotes: string | null;
  customerLabel: string;
  /** X Points to redeem against the first order in this checkout batch. */
  redeemPoints?: number | null;
  deliveryServiceId?: string | null;
};

export type WholesaleCheckoutBatchResult = {
  successCount: number;
  procurementCount: number;
  lineItemCount: number;
  failures: string[];
  firstOrderId: string | null;
  consumedCartLineKeys: string[];
};

type PreparedLine = {
  powerKey: string;
  lensType: LensType;
  resolvedLensId: string;
  lensProductPowerId: string | null;
  unitPrice: number;
  quantity: number;
  reservedQuantity: number;
  needsProcurement: boolean;
  totalAmount: number;
  sph: number;
  cyl: number | null;
  axis: number | null;
  add: number | null;
  label: string;
  skuGroup?: OrderSkuGroupSnapshot | null;
};

type PreparedBatch = {
  cartRows: CartReservation[];
  lines: PreparedLine[];
  totalQuantity: number;
  totalReservedQuantity: number;
  totalAmount: number;
  hasProcurement: boolean;
};

function lensFk(
  lensType: LensType,
  resolvedLensId: string
): {
  singleVisionLensId: string | null;
  kryptokLensId: string | null;
  progressiveLensId: string | null;
} {
  return {
    singleVisionLensId: lensType === LensType.SINGLE_VISION ? resolvedLensId : null,
    kryptokLensId: lensType === LensType.KRYPTOK ? resolvedLensId : null,
    progressiveLensId: lensType === LensType.PROGRESSIVE ? resolvedLensId : null,
  };
}

async function applyWholesaleCatalogPowerIds(
  lensType: LensType,
  lensId: string,
  lines: PreparedLine[],
  powerIdOverrides?: Record<string, string> | null
): Promise<void> {
  const mergedOverrides: Record<string, string> = { ...(powerIdOverrides ?? {}) };
  for (const line of lines) {
    const existing = line.lensProductPowerId?.trim();
    if (existing) {
      mergedOverrides[line.powerKey] = existing;
    }
  }

  const resolved = await batchResolveWholesaleCatalogPowerIds({
    lensType,
    lensId,
    cells: lines.map((line) => ({
      powerKey: line.powerKey,
      sph: line.sph,
      cyl: line.cyl,
    })),
    powerIdOverrides: mergedOverrides,
  });

  for (const line of lines) {
    line.lensProductPowerId = resolved.get(line.powerKey) ?? null;
  }
}

async function applyCatalogStockToLines(lines: PreparedLine[]): Promise<void> {
  const powerIds = [
    ...new Set(
      lines
        .map((line) => line.lensProductPowerId)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  if (powerIds.length === 0) return;

  const [openReserved, leaves, skuGroups] = await Promise.all([
    getCatalogReservedForPowers(powerIds),
    batchLoadWholesaleCatalogLeaves(powerIds),
    resolveOrderSkuGroupSnapshots(powerIds),
  ]);
  const runningReserved = new Map<string, number>();

  for (const line of lines) {
    const powerId = line.lensProductPowerId;
    if (!powerId) continue;
    const leaf = leaves.get(powerId);
    if (!leaf) {
      line.lensProductPowerId = null;
      continue;
    }

    const baseOpen = openReserved.get(powerId) ?? 0;
    const extra = runningReserved.get(powerId) ?? 0;
    const available = catalogAvailable({
      onHand: leaf.quantity,
      blockedQty: leaf.blockedQty,
      reservedQty: baseOpen + extra,
    });
    const qty = Math.max(0, Math.round(line.quantity));
    const reservedQuantity = Math.min(qty, available);
    runningReserved.set(powerId, extra + reservedQuantity);

    line.skuGroup = skuGroups.get(powerId) ?? null;
    line.unitPrice = line.skuGroup
      ? line.skuGroup.listPairPrice
      : Number.isFinite(leaf.pairUnitPrice) && leaf.pairUnitPrice >= 0
        ? leaf.pairUnitPrice
        : line.unitPrice;
    line.reservedQuantity = reservedQuantity;
    line.needsProcurement = reservedQuantity < qty;
    line.totalAmount = orderTotalFromPairPrice(line.unitPrice, line.quantity);
  }
}

async function applyLegacyLensStockToLines(
  lensType: LensType,
  resolvedLensId: string,
  unitPrice: number,
  onHand: number,
  lines: PreparedLine[]
): Promise<void> {
  const legacyLines = lines.filter((line) => !line.lensProductPowerId);
  if (legacyLines.length === 0) return;

  const committed = await getCommittedQuantity(lensType, resolvedLensId);
  let runningReserved = 0;

  for (const line of legacyLines) {
    const quantity = line.quantity;
    const available = Math.max(0, onHand - committed - runningReserved);
    const reservedQuantity = Math.min(quantity, available);
    runningReserved += reservedQuantity;
    line.unitPrice = unitPrice;
    line.reservedQuantity = reservedQuantity;
    line.needsProcurement = reservedQuantity < quantity;
    line.totalAmount = orderTotalFromPairPrice(unitPrice, quantity);
  }
}

async function prepareLegacyBatchLines(
  cartRow: CartReservation,
  expanded: WholesaleExpandedLine[],
  wholesaleSpec?: WholesaleSpec | null
): Promise<{ lines: PreparedLine[]; failures: string[] }> {
  const failures: string[] = [];
  const lens = await resolveLensForOrder(cartRow.lensType, 1, cartRow.lensId);
  if (!lens) {
    return {
      lines: [],
      failures: [`${cartRow.brand ?? "Product"}: lens not found.`],
    };
  }

  const resolvedLensId = lens.id;
  const unitPrice = Number(lens.price);

  const lines: PreparedLine[] = expanded.map((line) => {
    const quantity = line.pieces;
    return {
      powerKey: line.key,
      lensType: cartRow.lensType,
      resolvedLensId,
      lensProductPowerId: line.lensProductPowerId?.trim() || null,
      unitPrice,
      quantity,
      reservedQuantity: 0,
      needsProcurement: quantity > 0,
      totalAmount: orderTotalFromPairPrice(unitPrice, quantity),
      sph: line.sph,
      cyl: line.cyl,
      axis: line.axis,
      add: line.add,
      label: `${cartRow.brand ?? "Product"} SPH ${line.sph} CYL ${line.cyl ?? "—"}`,
    };
  });

  await applyWholesaleCatalogPowerIds(
    cartRow.lensType,
    resolvedLensId,
    lines,
    wholesaleSpec?.powerIdOverrides
  );
  await applyLegacyLensStockToLines(
    cartRow.lensType,
    resolvedLensId,
    unitPrice,
    Math.max(0, lens.quantity),
    lines
  );
  await applyCatalogStockToLines(lines);

  return { lines, failures };
}

async function prepareGroupedCartRows(
  cartRows: CartReservation[]
): Promise<{ lines: PreparedLine[]; failures: string[] }> {
  const firstRow = cartRows[0];
  if (!firstRow) {
    return { lines: [], failures: ["Wholesale cart rows are missing."] };
  }

  const lens = await resolveLensForOrder(firstRow.lensType, 1, firstRow.lensId);
  if (!lens) {
    return {
      lines: [],
      failures: [`${firstRow.brand ?? "Product"}: lens not found.`],
    };
  }

  const resolvedLensId = lens.id;
  const unitPrice = Number(lens.price);

  const lines: PreparedLine[] = cartRows.map((row) => {
    const quantity = row.quantity;
    return {
      powerKey: row.cartLineKey,
      lensType: row.lensType,
      resolvedLensId,
      lensProductPowerId: row.lensProductPowerId?.trim() || null,
      unitPrice,
      quantity,
      reservedQuantity: 0,
      needsProcurement: quantity > 0,
      totalAmount: orderTotalFromPairPrice(unitPrice, quantity),
      sph: row.sph !== null ? Number(row.sph) : 0,
      cyl: row.cyl !== null ? Number(row.cyl) : null,
      axis: row.axis !== null ? Number(row.axis) : null,
      add: row.add !== null ? Number(row.add) : null,
      label: `${row.brand ?? "Product"} SPH ${row.sph ?? "0"} CYL ${row.cyl ?? "—"}`,
    };
  });

  await applyWholesaleCatalogPowerIds(firstRow.lensType, resolvedLensId, lines);
  await applyLegacyLensStockToLines(
    firstRow.lensType,
    resolvedLensId,
    unitPrice,
    Math.max(0, lens.quantity),
    lines
  );
  await applyCatalogStockToLines(lines);

  return { lines, failures: [] };
}

export async function placeWholesaleCheckoutBatches(
  batches: WholesaleCheckoutBatchInput[],
  context: WholesaleCheckoutContext
): Promise<WholesaleCheckoutBatchResult> {
  const preparedBatches: PreparedBatch[] = [];
  const failures: string[] = [];
  const consumedCartLineKeys: string[] = [];

  const prepResults = await Promise.all(
    batches.map((batch) => {
      if (batch.expanded?.length) {
        const primary = batch.cartRows[0]!;
        const spec =
          primary.wholesaleSpec && typeof primary.wholesaleSpec === "object"
            ? (primary.wholesaleSpec as WholesaleSpec)
            : null;
        return prepareLegacyBatchLines(primary, batch.expanded, spec);
      }
      return prepareGroupedCartRows(batch.cartRows);
    })
  );

  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index]!;
    const { lines, failures: prepFailures } = prepResults[index]!;
    if (prepFailures.length > 0 || lines.length === 0) {
      failures.push(...prepFailures);
      continue;
    }

    preparedBatches.push({
      cartRows: batch.cartRows,
      lines,
      totalQuantity: lines.reduce((sum, line) => sum + line.quantity, 0),
      totalReservedQuantity: lines.reduce(
        (sum, line) => sum + line.reservedQuantity,
        0
      ),
      totalAmount: lines.reduce((sum, line) => sum + line.totalAmount, 0),
      hasProcurement: lines.some((line) => line.needsProcurement),
    });
    consumedCartLineKeys.push(...batch.cartRows.map((row) => row.cartLineKey));
  }

  if (preparedBatches.length === 0) {
    return {
      successCount: 0,
      procurementCount: 0,
      lineItemCount: 0,
      failures,
      firstOrderId: null,
      consumedCartLineKeys: [],
    };
  }

  const tier = await resolveCustomerPricingTier(context.resolvedUserId);
  const tieredBatches = preparedBatches.map((batch) => {
    const snap = buildOrderTierSnapshot(tier, batch.totalAmount);
    return { batch, snap };
  });
  const creditTotal = tieredBatches.reduce(
    (sum, row) => sum + row.snap.totalAfterTier,
    0
  );
  const creditCustomer = await prisma.user.findUnique({
    where: { id: context.resolvedUserId },
    select: {
      id: true,
      accountAction: true,
      creditAllowed: true,
      creditLimit: true,
    },
  });
  if (!creditCustomer) {
    throw new Error("Customer not found.");
  }
  const creditGate = await assertHardCreditAtCheckout(
    creditCustomer,
    creditTotal
  );
  if (!creditGate.ok) {
    throw new Error(creditGate.message);
  }

  const orderNumbers = await generateUniqueOrderNumbers(preparedBatches.length);
  const batchReference = `ORD-BATCH-${Date.now()}`;
  let firstOrderId: string | null = null;
  let successCount = 0;
  let procurementCount = 0;
  let lineItemCount = 0;
  const assignedToId = await resolveOrderAssigneeId({
    checkoutBatchId: context.checkoutBatchId,
  });
  const cutoffSlot = await dispatchSlotForNow();

  await prisma.$transaction(
    async (tx) => {
      for (let index = 0; index < tieredBatches.length; index += 1) {
        const { batch, snap } = tieredBatches[index]!;
        const orderNumber = orderNumbers[index]!;
        const orderReference = `${batchReference}-${index + 1}`;
        const primaryRow = batch.cartRows[0]!;
        const wholesaleSpecValue = primaryRow.wholesaleSpec;

        const newTransaction = await tx.transaction.create({
          data: {
            reference: orderReference,
            amount: snap.totalAfterTier,
            currency: "INR",
            type: TransactionType.CREDIT,
            status: TransactionStatus.COMPLETED,
            description: `Sale for order: ${orderReference}`,
            userId: context.actingUserId,
          },
        });

        await tx.ledgerEntry.create({
          data: {
            transactionId: newTransaction.id,
            entryType: LedgerEntryType.CREDIT,
            amount: snap.totalAfterTier,
            description: `Sale for order: ${orderReference}`,
          },
        });

        const attribution = resolveOrderAttribution({
          session: {
            role: context.actingRole,
            userId: context.actingUserId,
          },
          customerUserId: context.resolvedUserId,
        });

        const orderData: Prisma.OrderUncheckedCreateInput = {
          orderNumber,
          checkoutBatchId: context.checkoutBatchId,
          userId: context.resolvedUserId,
          ...assignmentCreateFields(assignedToId),
          ...attribution,
          lineType: CartLineType.WHOLESALE,
          wholesaleSpec:
            wholesaleSpecValue === null || wholesaleSpecValue === undefined
              ? Prisma.JsonNull
              : (wholesaleSpecValue as Prisma.InputJsonValue),
          lensType: primaryRow.lensType,
          ...lensFk(primaryRow.lensType, batch.lines[0]!.resolvedLensId),
          quantity: batch.totalQuantity,
          reservedQuantity: batch.totalReservedQuantity,
          pickedQuantity: 0,
          // Authoritative catalog pair price from prepared lines — never cart.unitPrice.
          unitPrice: wholesaleHeaderPairUnitPrice(batch.lines),
          totalAmount: snap.totalAfterTier,
          tierCode: snap.tierCode,
          tierDiscountPercent: snap.tierDiscountPercent,
          tierDiscountAmount: snap.tierDiscountAmount,
          sph: null,
          cyl: null,
          axis: null,
          add: null,
          eye: null,
          status: batch.hasProcurement
            ? OrderStatus.AWAITING_PROCUREMENT
            : OrderStatus.PENDING,
          notes: context.orderNotes,
          transactionId: newTransaction.id,
          deliveryServiceId: context.deliveryServiceId ?? null,
          ...cutoffSlot,
        };

        const newOrder = await tx.order.create({
          data: orderData,
        });

        await tx.wholesaleOrderLineItem.createMany({
          data: batch.lines.map((line) => ({
            orderId: newOrder.id,
            powerKey: line.powerKey,
            lensProductPowerId: line.lensProductPowerId,
            productSkuGroupId: line.skuGroup?.productSkuGroupId ?? null,
            productSkuGroupLabel: line.skuGroup?.productSkuGroupLabel ?? null,
            quantity: line.quantity,
            reservedQuantity: line.reservedQuantity,
            unitPrice: line.unitPrice,
            totalAmount: line.totalAmount,
            sph: line.sph,
            cyl: line.cyl,
            axis: line.axis,
            add: line.add,
            needsProcurement: line.needsProcurement,
          })),
        });

        const applyRedemption = index === 0;
        const redemption = applyRedemption
          ? await resolveCheckoutRedemption({
              customerId: context.resolvedUserId,
              redeemPoints: context.redeemPoints,
              orderGross: snap.totalAfterTier,
              db: tx,
            })
          : { loyaltyDiscount: 0 };
        if (redemption.error) {
          throw new Error(redemption.error);
        }

        // COMPLETED does not imply cash settlement — never invent PAID without a payment.
        const { invoiceId } = await createInvoiceFromOrder({
          orderId: newOrder.id,
          loyaltyDiscount: redemption.loyaltyDiscount,
          tx,
        });

        await applyOrderRedemption({
          customerId: context.resolvedUserId,
          orderId: newOrder.id,
          invoiceId,
          loyaltyDiscount: redemption.loyaltyDiscount,
          db: tx,
        });

        if (!firstOrderId) {
          firstOrderId = newOrder.id;
        }
        successCount += 1;
        procurementCount += batch.lines.filter((line) => line.needsProcurement).length;
        lineItemCount += batch.lines.length;
      }
    },
    {
      maxWait: 30_000,
      timeout: 120_000,
    }
  );

  if (firstOrderId) {
    await notifyStaffOfNewOrder(
      firstOrderId,
      `${context.customerLabel} (wholesale batch)`,
      assignedToId
    );
  }

  return {
    successCount,
    procurementCount,
    lineItemCount,
    failures,
    firstOrderId,
    consumedCartLineKeys,
  };
}
