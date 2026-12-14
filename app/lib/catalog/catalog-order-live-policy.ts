/**
 * LIVE / NON_LIVE placement policy for catalog stockable orders.
 * CUSTOMER + EMPLOYEE: always LIVE (reject or coerce NON_LIVE).
 * ADMIN: may place NON_LIVE.
 */

export type CatalogStockMode = "LIVE" | "NON_LIVE";

export class CatalogLivePolicyError extends Error {
  readonly status = 403;
  readonly code = "NON_LIVE_FORBIDDEN";
  constructor(message = "NON_LIVE stock mode is only available to admins.") {
    super(message);
    this.name = "CatalogLivePolicyError";
  }
}

/**
 * Resolve effective live flag for placeCatalogOrder.
 * @param modeRequested - client stockMode (defaults LIVE when missing/invalid)
 * @param actorRole - session role
 * @param options.rejectNonLive - when true, throw instead of coercing (API preference)
 */
export function resolveCatalogLiveMode(
  modeRequested: string | null | undefined,
  actorRole: string,
  options?: { rejectNonLive?: boolean }
): { live: boolean; stockMode: CatalogStockMode } {
  const wantsNonLive = modeRequested === "NON_LIVE";
  const isAdmin = actorRole === "ADMIN";
  if (wantsNonLive && !isAdmin) {
    if (options?.rejectNonLive) {
      throw new CatalogLivePolicyError();
    }
    return { live: true, stockMode: "LIVE" };
  }
  if (wantsNonLive && isAdmin) {
    return { live: false, stockMode: "NON_LIVE" };
  }
  return { live: true, stockMode: "LIVE" };
}
