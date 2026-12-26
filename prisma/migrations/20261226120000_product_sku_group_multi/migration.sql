-- Allow multiple ProductSkuGroup rows per LensProduct.

DROP INDEX IF EXISTS "ProductSkuGroup_productId_key";
CREATE INDEX "ProductSkuGroup_productId_idx" ON "ProductSkuGroup"("productId");
