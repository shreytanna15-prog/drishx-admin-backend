-- Supplier product title aliases + phrase maps (additive catalog mapping).

CREATE TYPE "SupplierProductAliasStatus" AS ENUM ('UNMAPPED', 'MAPPED', 'IGNORED');
CREATE TYPE "SupplierPhraseTargetType" AS ENUM ('ATTRIBUTE_VALUE', 'FAMILY', 'AXIS', 'POWER_RANGE', 'TAG');

CREATE TABLE "SupplierProductAlias" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "externalName" TEXT NOT NULL,
    "externalKey" TEXT NOT NULL,
    "lensProductId" TEXT,
    "lensProductVariantId" TEXT,
    "status" "SupplierProductAliasStatus" NOT NULL DEFAULT 'UNMAPPED',
    "notes" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierProductAlias_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SupplierProductAlias_supplierId_externalKey_key" ON "SupplierProductAlias"("supplierId", "externalKey");
CREATE INDEX "SupplierProductAlias_supplierId_status_idx" ON "SupplierProductAlias"("supplierId", "status");
CREATE INDEX "SupplierProductAlias_lensProductVariantId_idx" ON "SupplierProductAlias"("lensProductVariantId");
CREATE INDEX "SupplierProductAlias_lensProductId_idx" ON "SupplierProductAlias"("lensProductId");

ALTER TABLE "SupplierProductAlias" ADD CONSTRAINT "SupplierProductAlias_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierProductAlias" ADD CONSTRAINT "SupplierProductAlias_lensProductId_fkey" FOREIGN KEY ("lensProductId") REFERENCES "LensProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SupplierProductAlias" ADD CONSTRAINT "SupplierProductAlias_lensProductVariantId_fkey" FOREIGN KEY ("lensProductVariantId") REFERENCES "LensProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "SupplierPhraseMap" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT,
    "scopeKey" TEXT NOT NULL DEFAULT '',
    "externalPhrase" TEXT NOT NULL,
    "externalKey" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierPhraseMap_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SupplierPhraseMap_scopeKey_externalKey_key" ON "SupplierPhraseMap"("scopeKey", "externalKey");
CREATE INDEX "SupplierPhraseMap_supplierId_active_idx" ON "SupplierPhraseMap"("supplierId", "active");
CREATE INDEX "SupplierPhraseMap_externalKey_idx" ON "SupplierPhraseMap"("externalKey");

ALTER TABLE "SupplierPhraseMap" ADD CONSTRAINT "SupplierPhraseMap_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SupplierPhraseMapTarget" (
    "id" TEXT NOT NULL,
    "phraseMapId" TEXT NOT NULL,
    "targetType" "SupplierPhraseTargetType" NOT NULL,
    "targetId" TEXT,
    "tagCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierPhraseMapTarget_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SupplierPhraseMapTarget_phraseMapId_idx" ON "SupplierPhraseMapTarget"("phraseMapId");
CREATE INDEX "SupplierPhraseMapTarget_targetType_targetId_idx" ON "SupplierPhraseMapTarget"("targetType", "targetId");

ALTER TABLE "SupplierPhraseMapTarget" ADD CONSTRAINT "SupplierPhraseMapTarget_phraseMapId_fkey" FOREIGN KEY ("phraseMapId") REFERENCES "SupplierPhraseMap"("id") ON DELETE CASCADE ON UPDATE CASCADE;
