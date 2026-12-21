/**
 * Customer-facing invoice redaction (D6, 2026-12-19): customers see the charged
 * price and discount, never the internal list-price snapshot. Admin/staff keep it.
 */
export function redactInvoiceLinesForCustomer<
  T extends { listUnitPrice?: unknown }
>(lines: T[]): Array<Omit<T, "listUnitPrice">> {
  return lines.map(({ listUnitPrice: _drop, ...line }) => line);
}

export function invoiceListColumnVisible(role: string): boolean {
  return role !== "CUSTOMER";
}
