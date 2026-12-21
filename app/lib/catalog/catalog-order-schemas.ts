/**
 * Shared request schemas for catalog order / quote routes (I-18).
 * Shapes mirror what the routes accepted before (numeric strings tolerated for
 * legacy clients); unknown keys are passed through so negotiation presence
 * checks on the raw body still work.
 */
import { z } from "zod";

/** Accept a number or a numeric string (existing routes used Number(...)). */
const numberish = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
  z.number().finite()
);

export const CatalogPlaceSchema = z
  .object({
    lensProductPowerId: z.string().trim().min(1),
    quantity: z.preprocess(
      (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
      z.number().int().positive()
    ),
    stockMode: z.enum(["LIVE", "NON_LIVE"]),
    userId: z.string().trim().min(1).optional(),
    notes: z.string().max(500).nullable().optional(),
    deliveryServiceId: z.string().nullable().optional(),
    redeemPoints: numberish.nullable().optional(),
    checkoutBatchId: z.string().max(64).nullable().optional(),
    unitPrice: z.number().positive().optional(),
    negotiatedDiscountAmount: z.number().nonnegative().optional(),
    negotiatedDiscountPercent: z.number().min(0).max(100).optional(),
    negotiationReason: z.string().max(300).optional(),
    negotiationBelowCostConfirmed: z.boolean().optional(),
    expectedListPairPrice: z.number().positive().optional(),
  })
  .passthrough();

export type CatalogPlaceInput = z.infer<typeof CatalogPlaceSchema>;

export const CatalogQuoteLineSchema = z
  .object({
    powerId: z.string().trim().min(1),
    quantity: z.preprocess(
      (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
      z.number().int().positive()
    ),
    pairUnitPrice: z.number().finite().positive().optional(),
    negotiatedDiscountAmount: z.number().finite().nonnegative().optional(),
    negotiatedDiscountPercent: z.number().finite().min(0).max(100).optional(),
  })
  .passthrough();

export const CatalogQuoteSchema = z
  .object({
    customerId: z.string().trim().min(1),
    lines: z.array(CatalogQuoteLineSchema).min(1).max(40),
  })
  .passthrough();

/** Standard structured 400 body used by order routes. */
export function validationErrorBody(error: z.ZodError): {
  error: string;
  code: "VALIDATION_ERROR";
  details: Record<string, string[] | undefined>;
} {
  return {
    error: "Invalid request body.",
    code: "VALIDATION_ERROR",
    details: error.flatten().fieldErrors as Record<string, string[] | undefined>,
  };
}
