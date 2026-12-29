-- Speed up catalog power search, SPH/CYL lookups, and open reservation sums.
CREATE INDEX IF NOT EXISTS "LensProductPower_sph_cyl_idx"
  ON "LensProductPower" ("sph", "cyl");

CREATE INDEX IF NOT EXISTS "LensProductPower_live_stock_idx"
  ON "LensProductPower" ("quantity" DESC, "lensProductVariantId", "sph", "cyl")
  WHERE "quantity" > 0;

CREATE INDEX IF NOT EXISTS "Order_active_reserved_power_idx"
  ON "Order" ("lensProductPowerId")
  WHERE "lensProductPowerId" IS NOT NULL
    AND "status" IN (
      'PENDING',
      'PICKING',
      'PACKED',
      'DISPATCHED',
      'PARTIALLY_FULFILLED',
      'AWAITING_PROCUREMENT'
    );

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
  CREATE INDEX IF NOT EXISTS "LensProductVariant_skuCode_trgm_idx"
    ON "LensProductVariant" USING gin ("skuCode" gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS "LensProductVariant_name_trgm_idx"
    ON "LensProductVariant" USING gin ("name" gin_trgm_ops);
EXCEPTION
  WHEN insufficient_privilege OR undefined_object THEN
    NULL;
END
$$;
