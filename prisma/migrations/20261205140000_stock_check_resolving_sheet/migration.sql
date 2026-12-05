-- Sheet-scoped freeze + RESOLVING middle state

ALTER TYPE "CatalogStockCheckStatus" ADD VALUE IF NOT EXISTS 'RESOLVING';

ALTER TABLE "CatalogStockCheckSession"
  ADD COLUMN IF NOT EXISTS "groupKey" TEXT,
  ADD COLUMN IF NOT EXISTS "seedVariantId" TEXT;

CREATE INDEX IF NOT EXISTS "CatalogStockCheckSession_productId_groupKey_status_idx"
  ON "CatalogStockCheckSession"("productId", "groupKey", "status");

CREATE INDEX IF NOT EXISTS "CatalogStockCheckSession_seedVariantId_status_idx"
  ON "CatalogStockCheckSession"("seedVariantId", "status");
