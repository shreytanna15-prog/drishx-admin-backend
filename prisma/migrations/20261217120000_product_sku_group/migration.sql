-- Product SKU grouping (manual same-sell-price multi-range sell card)

CREATE TABLE "ProductSkuGroup" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "name" TEXT,
    "sellingPrice" DECIMAL(12,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "primaryVariantId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductSkuGroup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductSkuGroupMember" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductSkuGroupMember_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductSkuGroup_productId_key" ON "ProductSkuGroup"("productId");
CREATE INDEX "ProductSkuGroup_isActive_idx" ON "ProductSkuGroup"("isActive");

CREATE UNIQUE INDEX "ProductSkuGroupMember_variantId_key" ON "ProductSkuGroupMember"("variantId");
CREATE INDEX "ProductSkuGroupMember_groupId_idx" ON "ProductSkuGroupMember"("groupId");
CREATE UNIQUE INDEX "ProductSkuGroupMember_groupId_sortOrder_key" ON "ProductSkuGroupMember"("groupId", "sortOrder");

ALTER TABLE "ProductSkuGroup" ADD CONSTRAINT "ProductSkuGroup_productId_fkey" FOREIGN KEY ("productId") REFERENCES "LensProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductSkuGroup" ADD CONSTRAINT "ProductSkuGroup_primaryVariantId_fkey" FOREIGN KEY ("primaryVariantId") REFERENCES "LensProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProductSkuGroupMember" ADD CONSTRAINT "ProductSkuGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ProductSkuGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductSkuGroupMember" ADD CONSTRAINT "ProductSkuGroupMember_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "LensProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
