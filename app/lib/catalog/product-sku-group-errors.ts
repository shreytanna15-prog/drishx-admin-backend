export class ProductSkuGroupError extends Error {
  status: number;
  code: string;
  messages: string[];
  collisions?: unknown[];

  constructor(
    message: string,
    status = 400,
    code = "PRODUCT_SKU_GROUP_ERROR",
    extras?: { messages?: string[]; collisions?: unknown[] }
  ) {
    super(message);
    this.name = "ProductSkuGroupError";
    this.status = status;
    this.code = code;
    this.messages = extras?.messages ?? [message];
    this.collisions = extras?.collisions;
  }
}
