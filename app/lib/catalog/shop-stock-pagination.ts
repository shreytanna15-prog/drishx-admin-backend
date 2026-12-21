/** Pure shop pagination helper (I-19) — no prisma so it is unit-testable. */
export function paginateAvailable<T extends { available: number }>(
  items: T[],
  page: number,
  limit: number
): { items: T[]; total: number; hasMore: boolean } {
  const total = items.length;
  return {
    items: items.slice((page - 1) * limit, page * limit),
    total,
    hasMore: page * limit < total,
  };
}
