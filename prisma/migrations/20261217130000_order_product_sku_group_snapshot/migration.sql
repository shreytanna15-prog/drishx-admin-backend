-- Order display snapshot for ProductSkuGroup (P5). No FK — label must survive group edits/deletes.

ALTER TABLE "Order" ADD COLUMN "productSkuGroupId" TEXT;
ALTER TABLE "Order" ADD COLUMN "productSkuGroupLabel" TEXT;
