-- Lot carte du monde : rattachement des quêtes aux tuiles HD (backfill idempotent).
-- Migration strictement additive : nouvelle colonne avec défaut vide + index.
ALTER TABLE "DofusQuestEntry"
    ADD COLUMN IF NOT EXISTS "tileKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX IF NOT EXISTS "DofusQuestEntry_mapId_idx"
    ON "DofusQuestEntry"("mapId");

CREATE INDEX IF NOT EXISTS "DofusQuestEntry_tileKeys_idx"
    ON "DofusQuestEntry" USING GIN ("tileKeys");
