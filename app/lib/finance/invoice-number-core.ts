import { BillingError } from "@/app/lib/billing/billing-error";

export function formatDocumentNumber(prefix: string, financialYear: string, seq: number) {
  return `${prefix}/${financialYear}/${String(seq).padStart(6, "0")}`;
}

/** First sequence value at or after `start` whose number is not taken. */
export async function findFreeSequence(
  start: number,
  format: (seq: number) => string,
  isTaken: (number: string) => Promise<boolean>
) {
  let seq = start;
  while (await isTaken(format(seq))) seq += 1;
  return seq;
}

/** Custom number when given, otherwise the next free automatic number. */
export async function chooseInvoiceNumber(input: {
  custom: string | null;
  current?: string;
  lock: () => Promise<void>;
  isTaken: (number: string) => Promise<boolean>;
  allocate: () => Promise<string>;
}) {
  const { custom, current } = input;
  if (!custom) return current ?? input.allocate();
  if (custom === current) return custom;
  await input.lock();
  if (await input.isTaken(custom)) {
    throw new BillingError(`Invoice number ${custom} is already used.`, 409, "INVOICE_NUMBER_TAKEN");
  }
  return custom;
}
