ALTER TABLE "Order"
  ADD COLUMN "listUnitPrice" DECIMAL(12, 2),
  ADD COLUMN "negotiatedDiscountAmount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "negotiatedDiscountPercent" DECIMAL(5, 2);

ALTER TABLE "InvoiceLine"
  ADD COLUMN "listUnitPrice" DECIMAL(12, 4);
