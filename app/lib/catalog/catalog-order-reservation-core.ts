/**
 * Pure LIVE / NON_LIVE reservation math (no Prisma).
 * Used by catalog-order-stock and unit tests.
 */

export type CatalogReservationInput = {
  onHand: number;
  blockedQty: number;
  openReserved: number;
  quantity: number;
  live: boolean;
};

export type CatalogReservationResult = {
  available: number;
  reservedQuantity: number;
  shortage: number;
};

export function computeCatalogReservation(
  input: CatalogReservationInput
): CatalogReservationResult {
  const available = Math.max(
    0,
    input.onHand - input.blockedQty - input.openReserved
  );
  if (input.live && available < input.quantity) {
    throw Object.assign(
      new Error(`Only ${available} units are available.`),
      { code: "INSUFFICIENT_CATALOG_STOCK" as const, available }
    );
  }
  const reservedQuantity = Math.min(input.quantity, available);
  return {
    available,
    reservedQuantity,
    shortage: Math.max(0, input.quantity - reservedQuantity),
  };
}
