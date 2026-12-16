-- Alternate suggestions: support catalog power identity (pure catalog orders).
ALTER TABLE "AlternatePowerSuggestion" ALTER COLUMN "lensId" DROP NOT NULL;

ALTER TABLE "AlternatePowerSuggestion" ADD COLUMN IF NOT EXISTS "lensProductPowerId" TEXT;

CREATE INDEX IF NOT EXISTS "AlternatePowerSuggestion_lensProductPowerId_idx"
  ON "AlternatePowerSuggestion"("lensProductPowerId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AlternatePowerSuggestion_lensProductPowerId_fkey'
  ) THEN
    ALTER TABLE "AlternatePowerSuggestion"
      ADD CONSTRAINT "AlternatePowerSuggestion_lensProductPowerId_fkey"
      FOREIGN KEY ("lensProductPowerId") REFERENCES "LensProductPower"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
