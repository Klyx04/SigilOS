-- Lot 4b — Dracorunes 3.8 au Marché (additif, colonnes nullables, aucun backfill requis).
ALTER TABLE "MarketListing"
    ADD COLUMN "dracoruneType" TEXT,
    ADD COLUMN "dracoruneLabel" TEXT,
    ADD COLUMN "dracoruneFrom" TEXT,
    ADD COLUMN "dracoruneTo" TEXT;

ALTER TABLE "MarketListingComponent"
    ADD COLUMN "dracoruneType" TEXT,
    ADD COLUMN "dracoruneLabel" TEXT,
    ADD COLUMN "dracoruneFrom" TEXT,
    ADD COLUMN "dracoruneTo" TEXT;

-- Revalidation des paliers de potions 3.8 (10 / 100 %) pour les annonces existantes :
-- 50 -> 10, 80 -> 100, l'ancien palier 65 (supprimé en 3.7) est neutralisé.
UPDATE "MarketListing" SET "elementPotionTier" = 10 WHERE "elementPotionTier" = 50;
UPDATE "MarketListing" SET "elementPotionTier" = 100 WHERE "elementPotionTier" = 80;
UPDATE "MarketListing"
   SET "elementPotionTier" = NULL, "elementPotionId" = NULL, "strikeElement" = NULL
 WHERE "elementPotionTier" = 65;
