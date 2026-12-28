import { prisma } from "./prisma";
import { getLensQuantity, logStockDelta } from "./audit";
import { recordProcurementReceipt } from "./procurement-requests";
import { receiveCatalogStockLine } from "./catalog/catalog-stock-receive";
import {
  applyIntakeRangeCardPrices,
  type IntakeRangeCardPriceLine,
} from "./catalog/range-card-write";
import {
  ExpenseCategory,
  LedgerEntryType,
  LensType,
  Prisma,
  TransactionStatus,
  TransactionType,
} from "@prisma/client";

type DbClient = Prisma.TransactionClient | typeof prisma;

const LENS_TYPES: LensType[] = [
  LensType.SINGLE_VISION,
  LensType.KRYPTOK,
  LensType.PROGRESSIVE,
];

export type StockIntakeItemInput = {
  lensType: LensType;
  lensId: string;
  /**
   * Catalog stock leaf for the new architecture. When set, intake posts to
   * LensProductPower via receiveCatalogStockLine and lensType/lensId are only
   * kept for response/display compatibility.
   */
  lensProductPowerId?: string | null;
  quantityAdded: number;
  /** Total purchase amount for this line (procurement expense). */
  amount: number;
  /** Unit cost stored on the lens record. */
  costPrice: number;
  /** Customer selling price stored on the lens record. */
  sellingPrice: number;
  description?: string;
  /** Customer order this receipt fulfils, when it is order-linked. */
  orderId?: string | null;
};

/**
 * Apply a receipt to one SKU inside a transaction:
 *  1. increment stock,
 *  2. write the StockMovement row (procurement PDF §36 — stock must never be
 *     edited without a movement record; `StockMovementType.RECEIVED` was
 *     previously never written),
 *  3. advance any unresolved ProcurementRequest for this SKU — unless the
 *     caller settles requests itself (`settleProcurementRequests: false`, used
 *     by PO Confirm Receipt, which settles exactly the PO's allocated requests).
 */
export async function receiveStockLine(input: {
  lensType: LensType;
  lensId: string;
  quantityAdded: number;
  /** null keeps the lens's current cost price unchanged. */
  costPrice: number | null;
  sellingPrice: number;
  orderId?: string | null;
  actorUserId: string;
  referenceId?: string | null;
  settleProcurementRequests?: boolean;
  client: DbClient;
}) {
  const quantityBefore =
    (await getLensQuantity(input.client, input.lensType, input.lensId)) ?? 0;

  const lens = await applyStockIntake(
    input.lensType,
    input.lensId,
    input.quantityAdded,
    input.costPrice,
    input.sellingPrice,
    input.client
  );

  await logStockDelta({
    lensType: input.lensType,
    lensId: input.lensId,
    quantityDelta: input.quantityAdded,
    quantityBefore,
    quantityAfter: lens.quantity,
    movementType: "STOCK_RECEIVED",
    actorUserId: input.actorUserId,
    orderId: input.orderId ?? null,
    referenceId: input.referenceId ?? null,
    sourceType: "PROCUREMENT",
    client: input.client,
  });

  if (input.settleProcurementRequests === false) {
    return { lens, settledRequests: [] };
  }

  const settledRequests = await recordProcurementReceipt({
    lensType: input.lensType,
    lensId: input.lensId,
    quantity: input.quantityAdded,
    orderId: input.orderId ?? null,
    actorUserId: input.actorUserId,
    client: input.client,
  });

  return { lens, settledRequests };
}

export async function applyStockIntake(
  lensType: LensType,
  lensId: string,
  quantityAdded: number,
  costPrice: number | null,
  sellingPrice: number,
  client: DbClient = prisma
) {
  if (quantityAdded <= 0) {
    throw new Error("quantityAdded must be greater than 0.");
  }
  if (costPrice !== null && (!Number.isFinite(costPrice) || costPrice < 0)) {
    throw new Error("costPrice must be a valid non-negative number.");
  }
  if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
    throw new Error("sellingPrice must be greater than 0.");
  }

  const priceData = {
    quantity: { increment: quantityAdded },
    ...(costPrice === null ? {} : { costPrice }),
    price: sellingPrice,
  };

  if (lensType === LensType.SINGLE_VISION) {
    const lens = await client.singleVisionLens.findUnique({ where: { id: lensId } });
    if (!lens) throw new Error("Lens not found.");
    return client.singleVisionLens.update({
      where: { id: lensId },
      data: priceData,
    });
  }

  if (lensType === LensType.KRYPTOK) {
    const lens = await client.kryptokLens.findUnique({ where: { id: lensId } });
    if (!lens) throw new Error("Lens not found.");
    return client.kryptokLens.update({
      where: { id: lensId },
      data: priceData,
    });
  }

  if (lensType === LensType.PROGRESSIVE) {
    const lens = await client.progressiveLens.findUnique({ where: { id: lensId } });
    if (!lens) throw new Error("Lens not found.");
    return client.progressiveLens.update({
      where: { id: lensId },
      data: priceData,
    });
  }

  throw new Error("Invalid lens type.");
}

/** @deprecated Use applyStockIntake — kept for single-item path compatibility */
export async function incrementLensStock(
  lensType: LensType,
  lensId: string,
  quantityAdded: number,
  client: DbClient = prisma
) {
  const lens =
    lensType === LensType.SINGLE_VISION
      ? await client.singleVisionLens.findUnique({ where: { id: lensId } })
      : lensType === LensType.KRYPTOK
        ? await client.kryptokLens.findUnique({ where: { id: lensId } })
        : await client.progressiveLens.findUnique({ where: { id: lensId } });

  if (!lens) throw new Error("Lens not found.");

  const cost = lens.costPrice !== null ? Number(lens.costPrice) : Number(lens.price);
  const sell = Number(lens.price);

  return applyStockIntake(lensType, lensId, quantityAdded, cost, sell, client);
}

export function validateStockIntakeItem(item: StockIntakeItemInput): string | null {
  const isCatalog = Boolean(item.lensProductPowerId?.trim());
  if (!isCatalog && !LENS_TYPES.includes(item.lensType)) {
    return "Invalid lensType.";
  }
  if (!isCatalog && !item.lensId) {
    return "lensId is required.";
  }
  if (!Number.isInteger(item.quantityAdded) || item.quantityAdded <= 0) {
    return "quantityAdded must be a positive whole number.";
  }
  if (!Number.isFinite(item.amount) || item.amount <= 0) {
    return "amount must be greater than 0.";
  }
  if (!Number.isFinite(item.costPrice) || item.costPrice < 0) {
    return "costPrice must be a valid non-negative number.";
  }
  if (!isCatalog && (!Number.isFinite(item.sellingPrice) || item.sellingPrice <= 0)) {
    return "sellingPrice must be greater than 0.";
  }
  return null;
}

export async function processStockIntakeBatch(
  items: StockIntakeItemInput[],
  userId: string,
  batchNotes?: string,
  batchReference?: string
) {
  for (const item of items) {
    const error = validateStockIntakeItem(item);
    if (error) {
      throw new Error(error);
    }
  }

  const batchRef =
    batchReference ?? `PROC-BATCH-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  return prisma.$transaction(async (tx) => {
    const results: {
      transaction: Awaited<ReturnType<typeof tx.transaction.create>>;
      lens: { id: string; quantity: number };
    }[] = [];
    const cardPrices: IntakeRangeCardPriceLine[] = [];

    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const reference = items.length > 1 ? `${batchRef}-${index + 1}` : batchRef;

      let updatedLens: { id: string; quantity: number };
      let lensLabel: string;

      if (item.lensProductPowerId?.trim()) {
        const received = await receiveCatalogStockLine({
          lensProductPowerId: item.lensProductPowerId,
          quantityAdded: item.quantityAdded,
          costPrice: item.costPrice,
          actorUserId: userId,
          referenceId: reference,
          client: tx,
        });
        if (Number.isFinite(item.sellingPrice) && item.sellingPrice > 0) {
          cardPrices.push({
            variantId: received.variantId,
            purchasePrice: item.costPrice,
            sellingPrice: item.sellingPrice,
            quantity: item.quantityAdded,
          });
        }
        updatedLens = { id: received.powerId, quantity: received.quantityAfter };
        lensLabel = `Catalog power ${received.powerId}`;
      } else {
        const { lens: legacyLens } = await receiveStockLine({
          lensType: item.lensType,
          lensId: item.lensId,
          quantityAdded: item.quantityAdded,
          costPrice: item.costPrice,
          sellingPrice: item.sellingPrice,
          orderId: item.orderId ?? null,
          actorUserId: userId,
          referenceId: reference,
          client: tx,
        });
        updatedLens = { id: legacyLens.id, quantity: legacyLens.quantity };
        lensLabel = formatLensStockLabel(item.lensType, legacyLens);
      }

      const lineDescription =
        item.description?.trim() ||
        `Stock intake: ${lensLabel} (+${item.quantityAdded} units, cost ₹${item.costPrice}/unit, sell ₹${item.sellingPrice}, new qty ${updatedLens.quantity})`;
      const expenseDescription = batchNotes?.trim()
        ? `${lineDescription} | ${batchNotes.trim()}`
        : lineDescription;

      const newTransaction = await tx.transaction.create({
        data: {
          reference,
          amount: item.amount,
          currency: "INR",
          type: TransactionType.DEBIT,
          status: TransactionStatus.COMPLETED,
          description: expenseDescription,
          category: ExpenseCategory.PROCUREMENT,
          userId,
        },
      });

      await tx.ledgerEntry.create({
        data: {
          transactionId: newTransaction.id,
          entryType: LedgerEntryType.DEBIT,
          amount: item.amount,
          description: expenseDescription,
        },
      });

      results.push({ transaction: newTransaction, lens: updatedLens });
    }

    await applyIntakeRangeCardPrices(tx, cardPrices, userId);

    return {
      batchReference: batchRef,
      totalAmount: items.reduce((sum, item) => sum + item.amount, 0),
      itemCount: items.length,
      results,
    };
  });
}

export function formatLensStockLabel(
  lensType: LensType,
  lens: {
    brand?: string | null;
    coating?: string | null;
    item?: string | null;
    sph?: unknown | null;
    cyl?: unknown | null;
    crossPower?: unknown | null;
    eye?: string | null;
  }
): string {
  const crossPower =
    lens.crossPower !== null && lens.crossPower !== undefined ? Number(lens.crossPower) : null;
  const parts = [
    lensType.replace(/_/g, " "),
    lens.brand,
    lens.coating,
    crossPower !== null && Number.isFinite(crossPower)
      ? `cross ${crossPower}`
      : lens.sph !== null && lens.sph !== undefined
        ? `SPH ${lens.sph}`
        : null,
    lens.cyl !== null && lens.cyl !== undefined ? `CYL ${lens.cyl}` : null,
    lens.eye ? `Eye ${lens.eye}` : null,
  ].filter(Boolean);

  return parts.join(" · ");
}
