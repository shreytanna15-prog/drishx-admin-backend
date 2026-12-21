/**
 * Pure policy for the alternate-power accept path (I-15):
 * only retry a NON_LIVE (soft) reservation for INSUFFICIENT stock,
 * and only for actors whose policy allows NON_LIVE (ADMIN).
 * Every other error must abort the accept.
 */
import { resolveCatalogLiveMode } from "./catalog/catalog-order-live-policy";

export function canAcceptSoftReserve(actorRole: string): boolean {
  try {
    resolveCatalogLiveMode("NON_LIVE", actorRole, { rejectNonLive: true });
    return true;
  } catch {
    return false;
  }
}

export function shouldRetryAlternateAcceptAsSoft(
  error: unknown,
  actorRole: string
): boolean {
  const code =
    error && typeof error === "object"
      ? (error as { code?: unknown }).code
      : undefined;
  return code === "INSUFFICIENT_CATALOG_STOCK" && canAcceptSoftReserve(actorRole);
}
