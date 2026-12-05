/**
 * Client-safe stock-check helpers (no Prisma).
 */

export const ACTIVE_STOCK_CHECK_STATUSES = [
  "OPEN",
  "SUBMITTED",
  "RESOLVING",
] as const;

/** Sessions that block stock mutations (same as freeze helpers). */
export const FROZEN_STOCK_CHECK_STATUSES = ACTIVE_STOCK_CHECK_STATUSES;

export function canBeginResolveStockCheck(status: string): boolean {
  return status === "OPEN";
}

export function canCompleteResolveStockCheck(status: string): boolean {
  return status === "RESOLVING";
}

export function canCancelStockCheck(status: string): boolean {
  return (
    status === "OPEN" || status === "SUBMITTED" || status === "RESOLVING"
  );
}

/** Verify-same (no qty change) from OPEN only in the cart redesign. */
export function canVerifySameStockCheck(status: string): boolean {
  return status === "OPEN";
}

export function stripSystemQtyFromCheckLine<T extends Record<string, unknown>>(
  line: T
): Omit<T, "systemQtyAtStart" | "onHand" | "available" | "blockedQty" | "reservedQty" | "delta"> {
  const {
    systemQtyAtStart: _s,
    onHand: _o,
    available: _a,
    blockedQty: _b,
    reservedQty: _r,
    delta: _d,
    ...rest
  } = line;
  return rest;
}

export function effectiveCountedQty(line: {
  countedQty: number | null;
  verifiedCountedQty?: number | null;
}): number | null {
  if (line.verifiedCountedQty != null) return line.verifiedCountedQty;
  return line.countedQty;
}

/** True when employee may still edit counts. */
export function canEmployeeEditStockCheck(status: string): boolean {
  return status === "OPEN";
}

/** True when admin may verify (apply adjustments). */
export function canAdminVerifyStockCheck(status: string): boolean {
  return status === "SUBMITTED" || status === "OPEN";
}
