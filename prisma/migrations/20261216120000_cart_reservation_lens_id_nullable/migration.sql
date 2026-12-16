-- Catalog-native cart lines identify stock via lensProductPowerId; lensId may be null.
ALTER TABLE "CartReservation" ALTER COLUMN "lensId" DROP NOT NULL;
