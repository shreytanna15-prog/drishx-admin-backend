export type WholesalePickLine = {
  id: string;
  reservedQuantity: number;
  pickedQuantity: number;
};

type Failure = { ok: false; message: string; status: number; code: string };

/** Validate a single grouped line target and recompute the parent pick total. */
export function planWholesaleLinePick<T extends WholesalePickLine>(
  lines: readonly T[],
  lineId: string,
  target: number
): { ok: true; line: T; pickedQuantity: number } | Failure {
  if (!Number.isInteger(target) || target < 0) {
    return { ok: false, message: "Picked quantity must be a non-negative whole number.", status: 400, code: "INVALID_QUANTITY" };
  }
  const line = lines.find((item) => item.id === lineId);
  if (!line) {
    return { ok: false, message: "Wholesale line not found.", status: 404, code: "LINE_NOT_FOUND" };
  }
  if (target > line.reservedQuantity) {
    return { ok: false, message: "Cannot pick more than this power's reserved quantity.", status: 409, code: "INSUFFICIENT_CATALOG_STOCK" };
  }
  return {
    ok: true,
    line,
    pickedQuantity: lines.reduce(
      (sum, item) => sum + (item.id === lineId ? target : item.pickedQuantity),
      0
    ),
  };
}
