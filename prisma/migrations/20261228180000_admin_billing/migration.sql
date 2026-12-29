-- CreateEnum
CREATE TYPE "ExtraItemMovementType" AS ENUM ('OPENING', 'ADJUSTMENT', 'RESERVED', 'RELEASED', 'PICKED', 'RESTORED', 'RETURNED');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "isBill" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "billSummary" TEXT,
ADD COLUMN "billRequestId" TEXT;

CREATE UNIQUE INDEX "Order_billRequestId_key" ON "Order"("billRequestId");

ALTER TABLE "Invoice" ADD COLUMN "companyTradeName" TEXT,
ADD COLUMN "companyAddress" TEXT,
ADD COLUMN "companyPhone" TEXT,
ADD COLUMN "companyEmail" TEXT,
ADD COLUMN "customerAddress" TEXT,
ADD COLUMN "customerPhone" TEXT,
ADD COLUMN "customerEmail" TEXT,
ADD COLUMN "footerNotes" TEXT,
ADD COLUMN "bankDetails" TEXT;

ALTER TABLE "InvoiceLine" ADD COLUMN "itemName" TEXT,
ADD COLUMN "unitLabel" TEXT,
ADD COLUMN "gstProfileId" TEXT,
ADD COLUMN "gstProfileName" TEXT,
ADD COLUMN "discountPercent" DECIMAL(5,2),
ADD COLUMN "wholesaleLineItemId" TEXT,
ADD COLUMN "extraItemLineId" TEXT;

ALTER TABLE "ReturnRequestItem" ADD COLUMN "extraItemLineId" TEXT;

ALTER TABLE "LensProduct" ADD COLUMN "gstProfileId" TEXT;

-- CreateTable
CREATE TABLE "GstProfile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hsnCode" TEXT NOT NULL,
    "gstRatePercent" DECIMAL(5,2) NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GstProfile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GstProfile_rate_check" CHECK ("gstRatePercent" >= 0 AND "gstRatePercent" <= 100)
);

CREATE UNIQUE INDEX "GstProfile_name_key" ON "GstProfile"("name");
CREATE UNIQUE INDEX "GstProfile_single_default_key" ON "GstProfile"("isDefault") WHERE "isDefault" = true;

INSERT INTO "GstProfile" ("id", "name", "hsnCode", "gstRatePercent", "isDefault", "updatedAt")
SELECT
    'gst_default',
    'Default lens GST',
    COALESCE(NULLIF(TRIM(s."defaultHsnCode"), ''), '9001'),
    COALESCE(s."defaultGstRatePercent", 5),
    true,
    CURRENT_TIMESTAMP
FROM (SELECT 1) AS seed
LEFT JOIN "CompanyFinanceSettings" s ON s."id" = 'default';

CREATE TABLE "ExtraItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "description" TEXT,
    "imageUrl" TEXT,
    "purchasePrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "sellingPrice" DECIMAL(12,2) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "minStock" INTEGER NOT NULL DEFAULT 0,
    "unit" TEXT NOT NULL DEFAULT 'pcs',
    "gstProfileId" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExtraItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExtraItem_quantity_check" CHECK ("quantity" >= 0)
);

CREATE INDEX "ExtraItem_archivedAt_name_idx" ON "ExtraItem"("archivedAt", "name");
CREATE INDEX "ExtraItem_gstProfileId_idx" ON "ExtraItem"("gstProfileId");

CREATE TABLE "ExtraItemStockMovement" (
    "id" TEXT NOT NULL,
    "extraItemId" TEXT NOT NULL,
    "movementType" "ExtraItemMovementType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "quantityBefore" INTEGER NOT NULL,
    "quantityAfter" INTEGER NOT NULL,
    "orderId" TEXT,
    "actorUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExtraItemStockMovement_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ExtraItemStockMovement_extraItemId_createdAt_idx" ON "ExtraItemStockMovement"("extraItemId", "createdAt");
CREATE INDEX "ExtraItemStockMovement_orderId_idx" ON "ExtraItemStockMovement"("orderId");

CREATE TABLE "OrderExtraItemLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "extraItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reservedQuantity" INTEGER NOT NULL DEFAULT 0,
    "pickedQuantity" INTEGER NOT NULL DEFAULT 0,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OrderExtraItemLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrderExtraItemLine_orderId_extraItemId_key" ON "OrderExtraItemLine"("orderId", "extraItemId");
CREATE INDEX "OrderExtraItemLine_extraItemId_idx" ON "OrderExtraItemLine"("extraItemId");

CREATE INDEX "InvoiceLine_wholesaleLineItemId_idx" ON "InvoiceLine"("wholesaleLineItemId");
CREATE INDEX "InvoiceLine_extraItemLineId_idx" ON "InvoiceLine"("extraItemLineId");
CREATE INDEX "ReturnRequestItem_extraItemLineId_idx" ON "ReturnRequestItem"("extraItemLineId");
CREATE INDEX "LensProduct_gstProfileId_idx" ON "LensProduct"("gstProfileId");

ALTER TABLE "ExtraItem" ADD CONSTRAINT "ExtraItem_gstProfileId_fkey" FOREIGN KEY ("gstProfileId") REFERENCES "GstProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ExtraItemStockMovement" ADD CONSTRAINT "ExtraItemStockMovement_extraItemId_fkey" FOREIGN KEY ("extraItemId") REFERENCES "ExtraItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraItemStockMovement" ADD CONSTRAINT "ExtraItemStockMovement_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OrderExtraItemLine" ADD CONSTRAINT "OrderExtraItemLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderExtraItemLine" ADD CONSTRAINT "OrderExtraItemLine_extraItemId_fkey" FOREIGN KEY ("extraItemId") REFERENCES "ExtraItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_wholesaleLineItemId_fkey" FOREIGN KEY ("wholesaleLineItemId") REFERENCES "WholesaleOrderLineItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_extraItemLineId_fkey" FOREIGN KEY ("extraItemLineId") REFERENCES "OrderExtraItemLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReturnRequestItem" ADD CONSTRAINT "ReturnRequestItem_extraItemLineId_fkey" FOREIGN KEY ("extraItemLineId") REFERENCES "OrderExtraItemLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LensProduct" ADD CONSTRAINT "LensProduct_gstProfileId_fkey" FOREIGN KEY ("gstProfileId") REFERENCES "GstProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
