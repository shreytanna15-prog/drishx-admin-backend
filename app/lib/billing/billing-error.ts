export class BillingError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code = "BILLING_INVALID"
  ) {
    super(message);
    this.name = "BillingError";
  }
}
