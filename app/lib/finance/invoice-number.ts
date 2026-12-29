import type { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { getFinancialYear } from "./financial-year";
import { chooseInvoiceNumber, findFreeSequence, formatDocumentNumber } from "./invoice-number-core";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Allocate next document number: INV/26-27/000001
 * When `db` is a transaction client, allocation joins that transaction (rollback-safe).
 * Locks the sequence row so concurrent allocators cannot collide.
 */
export async function nextDocumentNumber(
  prefix: string,
  date: Date = new Date(),
  db: Db = prisma
): Promise<{ number: string; financialYear: string }> {
  const financialYear = getFinancialYear(date);
  const seqId = `${prefix}:${financialYear}`;

  const allocate = async (tx: Prisma.TransactionClient) => {
    // Advisory lock covers first-insert races when the sequence row does not exist yet.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${seqId}))`;

    const existing = await tx.invoiceSequence.findUnique({
      where: { id: seqId },
    });
    if (!existing) {
      await tx.invoiceSequence.create({
        data: {
          id: seqId,
          financialYear,
          prefix,
          nextValue: 2,
        },
      });
      return 1;
    }
    const current = existing.nextValue;
    await tx.invoiceSequence.update({
      where: { id: seqId },
      data: { nextValue: current + 1 },
    });
    return current;
  };

  // Nested interactive transaction when caller already holds a tx is unsupported —
  // run allocation on the provided client directly.
  const isRootPrisma = db === prisma;
  const seq = isRootPrisma
    ? await prisma.$transaction((tx) => allocate(tx))
    : await allocate(db as Prisma.TransactionClient);

  const padded = String(seq).padStart(6, "0");
  return {
    number: `${prefix}/${financialYear}/${padded}`,
    financialYear,
  };
}

export { findFreeSequence, formatDocumentNumber };

async function invoicePrefix(db: Db) {
  const settings = await db.companyFinanceSettings.findUnique({
    where: { id: "default" },
    select: { invoiceSeriesPrefix: true },
  });
  return settings?.invoiceSeriesPrefix || "INV";
}

function invoiceNumberTaken(db: Db) {
  return async (invoiceNumber: string) =>
    Boolean(await db.invoice.findUnique({ where: { invoiceNumber }, select: { id: true } }));
}

/** Serializes automatic and custom invoice numbers for a financial year. */
export async function lockInvoiceSequence(tx: Prisma.TransactionClient, date: Date) {
  const prefix = await invoicePrefix(tx);
  const seqId = `${prefix}:${getFinancialYear(date)}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${seqId}))`;
}

export async function nextInvoiceNumber(date: Date = new Date(), db: Db = prisma) {
  const allocate = async (tx: Prisma.TransactionClient) => {
    const prefix = await invoicePrefix(tx);
    const financialYear = getFinancialYear(date);
    const seqId = `${prefix}:${financialYear}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${seqId}))`;
    const existing = await tx.invoiceSequence.findUnique({ where: { id: seqId } });
    const format = (seq: number) => formatDocumentNumber(prefix, financialYear, seq);
    const seq = await findFreeSequence(existing?.nextValue ?? 1, format, invoiceNumberTaken(tx));
    await tx.invoiceSequence.upsert({
      where: { id: seqId },
      create: { id: seqId, financialYear, prefix, nextValue: seq + 1 },
      update: { nextValue: seq + 1 },
    });
    return { number: format(seq), financialYear };
  };
  return db === prisma
    ? prisma.$transaction(allocate)
    : allocate(db as Prisma.TransactionClient);
}

/** Shows the next free invoice number without consuming it. */
export async function previewInvoiceNumber(date: Date = new Date(), db: Db = prisma) {
  const prefix = await invoicePrefix(db);
  const financialYear = getFinancialYear(date);
  const existing = await db.invoiceSequence.findUnique({ where: { id: `${prefix}:${financialYear}` } });
  const format = (seq: number) => formatDocumentNumber(prefix, financialYear, seq);
  return format(await findFreeSequence(existing?.nextValue ?? 1, format, invoiceNumberTaken(db)));
}

/**
 * Custom number when given, otherwise the next free automatic number.
 * `current` is the number an edited invoice already holds.
 */
export async function resolveInvoiceNumber(
  tx: Prisma.TransactionClient,
  date: Date,
  custom: string | null,
  current?: string
) {
  const number = await chooseInvoiceNumber({
    custom,
    current,
    lock: () => lockInvoiceSequence(tx, date),
    isTaken: invoiceNumberTaken(tx),
    allocate: async () => (await nextInvoiceNumber(date, tx)).number,
  });
  return { number, financialYear: getFinancialYear(date) };
}

export async function nextPaymentNumber(date?: Date, db: Db = prisma) {
  return nextDocumentNumber("RCPT", date, db);
}

export async function nextPurchaseBillNumber(date?: Date, db: Db = prisma) {
  const settings = await (db === prisma ? prisma : db).companyFinanceSettings.findUnique({
    where: { id: "default" },
  });
  const prefix = settings?.purchaseBillPrefix || "PB";
  return nextDocumentNumber(prefix, date, db);
}

export async function nextSupplierPaymentNumber(date?: Date, db: Db = prisma) {
  return nextDocumentNumber("SPAY", date, db);
}

export async function nextJournalNumber(date?: Date, db: Db = prisma) {
  return nextDocumentNumber("JE", date, db);
}

/** Credit notes use company creditNotePrefix (default CN) on the shared InvoiceSequence. */
export async function nextCreditNoteNumber(date?: Date, db: Db = prisma) {
  const settings = await (db === prisma ? prisma : db).companyFinanceSettings.findUnique({
    where: { id: "default" },
  });
  const prefix = settings?.creditNotePrefix || "CN";
  return nextDocumentNumber(prefix, date, db);
}
