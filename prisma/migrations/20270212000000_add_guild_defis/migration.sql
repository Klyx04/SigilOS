-- Défis PvM de guilde — migration additive écrite à la main (cf. docs/agents/prisma-schema-change.md §0).
--
-- Pourquoi : les défis quittent la base globale God pour devenir des défis par guilde,
-- créés par le staff dans l'onglet Défi (critères PvM structurés JSON + icône).
-- Contenu :
--   1) colonnes `guildId`, `iconUrl`, `criteria` sur `Defi` + FK/index ;
--   2) copie de chaque défi global existant (`guildId IS NULL`) dans CHAQUE guilde
--      (id déterministe `legacy_<guildId>_<defiId>`, slug suffixé par guilde) ;
--   3) remap de `UserDefiProgress` et des posts `DjSearchPost` de la guilde vers sa copie ;
--   4) les originaux globaux restent en base (filet de sécurité) mais ne sont plus listés.
-- Aucune suppression : ré-exécutable sans effet de bord (ON CONFLICT DO NOTHING / IF NOT EXISTS).

ALTER TABLE "Defi" ADD COLUMN IF NOT EXISTS "guildId" TEXT;
ALTER TABLE "Defi" ADD COLUMN IF NOT EXISTS "iconUrl" TEXT;
ALTER TABLE "Defi" ADD COLUMN IF NOT EXISTS "criteria" JSONB;

CREATE INDEX IF NOT EXISTS "Defi_guildId_idx" ON "Defi"("guildId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Defi_guildId_fkey'
  ) THEN
    ALTER TABLE "Defi"
      ADD CONSTRAINT "Defi_guildId_fkey"
      FOREIGN KEY ("guildId") REFERENCES "GuildConfig"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 2) Copie par guilde des défis globaux existants.
INSERT INTO "Defi" (
  "id", "guildId", "name", "slug", "description", "iconUrl", "criteria",
  "zone", "level", "imageUrl", "dofensiveUrl", "dpnlUrl", "dofuspourlesnoobsUrl",
  "bossNames", "isPermanent", "startDate", "endDate", "createdAt", "updatedAt"
)
SELECT
  'legacy_' || g."id" || '_' || d."id",
  g."id",
  d."name",
  left(d."slug", 120) || '-' || left(md5(g."id"), 8),
  d."description",
  d."iconUrl",
  d."criteria",
  d."zone",
  d."level",
  d."imageUrl",
  d."dofensiveUrl",
  d."dpnlUrl",
  d."dofuspourlesnoobsUrl",
  d."bossNames",
  d."isPermanent",
  d."startDate",
  d."endDate",
  d."createdAt",
  now()
FROM "Defi" d
CROSS JOIN "GuildConfig" g
WHERE d."guildId" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "Defi" existing
    WHERE existing."id" = 'legacy_' || g."id" || '_' || d."id"
  )
ON CONFLICT DO NOTHING;

-- 3a) Remap de la progression des membres de chaque guilde vers la copie de guilde.
INSERT INTO "UserDefiProgress" ("id", "profileId", "defiId", "source", "completedAt")
SELECT
  'legacy_' || md5(up."id" || g."id"),
  up."profileId",
  'legacy_' || g."id" || '_' || up."defiId",
  up."source",
  up."completedAt"
FROM "UserDefiProgress" up
JOIN "UserProfile" p ON p."id" = up."profileId"
JOIN "GuildConfig" g ON g."id" = p."guildId"
JOIN "Defi" d ON d."id" = up."defiId" AND d."guildId" IS NULL
JOIN "Defi" copy ON copy."id" = 'legacy_' || g."id" || '_' || up."defiId"
ON CONFLICT DO NOTHING;

-- 3b) Remap des posts DJ existants vers la copie de leur guilde (le post porte guildId interne).
UPDATE "DjSearchPost" p
SET "defiId" = 'legacy_' || p."guildId" || '_' || p."defiId"
WHERE p."defiId" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "Defi" copy
    WHERE copy."id" = 'legacy_' || p."guildId" || '_' || p."defiId"
  );
