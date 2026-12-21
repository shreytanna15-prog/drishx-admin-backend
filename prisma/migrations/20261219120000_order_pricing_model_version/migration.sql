-- Pricing model discriminator (D1 Option A): tier on list gross, charged pair
-- already includes the tier benefit. Old orders keep version 1 and old invoice math.
ALTER TABLE "Order" ADD COLUMN "pricingModelVersion" INTEGER NOT NULL DEFAULT 1;
