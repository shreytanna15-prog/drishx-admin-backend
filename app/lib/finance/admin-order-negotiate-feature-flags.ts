export class AdminNegotiationError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
    this.name = "AdminNegotiationError";
  }
}

/**
 * Negotiation is ON by default (product decision D3, 2026-12-19): there is no
 * on/off button in the UI. `ADMIN_ORDER_NEGOTIATE=0` exists only as a hidden
 * emergency rollback via server env (requires restart), never as a user toggle.
 */
export function isAdminOrderNegotiationEnabled(): boolean {
  const raw = (process.env.ADMIN_ORDER_NEGOTIATE ?? "1").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "on" || raw === "yes";
}

export function assertAdminNegotiationAllowed(actorRole: string, requested: boolean): void {
  if (!requested) return;
  if (actorRole !== "ADMIN") {
    throw new AdminNegotiationError("Only admins can negotiate order prices.", "NEGOTIATION_FORBIDDEN", 403);
  }
  if (!isAdminOrderNegotiationEnabled()) {
    throw new AdminNegotiationError("Admin negotiated pricing is not enabled yet.", "NEGOTIATION_DISABLED", 503);
  }
}

/** Never trust a client-supplied list price; it is resolved from catalog/group at place. */
export function readAdminNegotiationFields(
  body: Record<string, unknown>,
  actorRole: string
): {
  pairUnitPrice?: number;
  negotiatedDiscountAmount?: number;
  negotiatedDiscountPercent?: number;
} {
  const fields = ["unitPrice", "negotiatedDiscountAmount", "negotiatedDiscountPercent", "listUnitPrice"] as const;
  const requested = fields.some((key) => Object.prototype.hasOwnProperty.call(body, key));
  assertAdminNegotiationAllowed(actorRole, requested);
  if (!requested) return {};
  const numberField = (key: typeof fields[number]): number | undefined => {
    const value = body[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new AdminNegotiationError(`${key} must be a finite number.`, "NEGOTIATED_PRICE_INVALID", 400);
    }
    return value;
  };
  // listUnitPrice is deliberately not accepted as an authority or passed to place.
  numberField("listUnitPrice");
  return {
    pairUnitPrice: numberField("unitPrice"),
    negotiatedDiscountAmount: numberField("negotiatedDiscountAmount"),
    negotiatedDiscountPercent: numberField("negotiatedDiscountPercent"),
  };
}
