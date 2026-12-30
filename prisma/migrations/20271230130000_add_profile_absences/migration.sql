-- Lot P-2 Planning : absences multiples par profil (`ProfileAbsence`, additive).
--
-- Pourquoi : le planning ne connaissait qu'une seule période de congés portée par
-- `UserProfile.vacationStart/vacationEnd/vacationReason`. Ce lot ajoute une table
-- dédiée pour gérer plusieurs absences (bornées par Zod côté action, plafonnées).
--
-- Contenu :
--   1. création idempotente de la table `ProfileAbsence` et de ses index ;
--   2. clés étrangères sous garde `pg_constraint` (ré-exécutable) ;
--   3. backfill idempotent des congés historiques (`id = 'legacy_' || profileId`)
--      uniquement pour les profils qui n'ont encore aucune ligne d'absence.
--
-- Écrite à la main (méthode du dépôt, cf. docs/agents/prisma-schema-change.md) :
-- `prisma migrate dev` est inutilisable sur l'historique local en drift.
-- Compatibilité : `UserProfile.vacation*` n'est pas modifiée et reste synchronisée
-- par les actions ; les lectures existantes continuent de fonctionner.

CREATE TABLE IF NOT EXISTS "ProfileAbsence" (
    "id"         TEXT NOT NULL,
    "profileId"  TEXT NOT NULL,
    "guildId"    TEXT NOT NULL,
    "startDate"  TIMESTAMP(3) NOT NULL,
    "endDate"    TIMESTAMP(3),
    "reason"     TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'GUILD',
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"  TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProfileAbsence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ProfileAbsence_profileId_startDate_idx"
    ON "ProfileAbsence"("profileId", "startDate");

CREATE INDEX IF NOT EXISTS "ProfileAbsence_guildId_startDate_endDate_idx"
    ON "ProfileAbsence"("guildId", "startDate", "endDate");

CREATE INDEX IF NOT EXISTS "ProfileAbsence_profileId_endDate_idx"
    ON "ProfileAbsence"("profileId", "endDate");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ProfileAbsence_profileId_fkey'
    ) THEN
        ALTER TABLE "ProfileAbsence"
            ADD CONSTRAINT "ProfileAbsence_profileId_fkey"
            FOREIGN KEY ("profileId") REFERENCES "UserProfile"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ProfileAbsence_guildId_fkey'
    ) THEN
        ALTER TABLE "ProfileAbsence"
            ADD CONSTRAINT "ProfileAbsence_guildId_fkey"
            FOREIGN KEY ("guildId") REFERENCES "GuildConfig"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- Backfill idempotent : une absence historique par profil ayant des congés,
-- seulement si aucune autre absence n'existe déjà pour ce profil.
INSERT INTO "ProfileAbsence" (
    "id", "profileId", "guildId", "startDate", "endDate", "reason", "visibility", "createdAt", "updatedAt"
)
SELECT
    'legacy_' || p."id",
    p."id",
    p."guildId",
    p."vacationStart",
    p."vacationEnd",
    p."vacationReason",
    'GUILD',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "UserProfile" p
WHERE p."vacationStart" IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM "ProfileAbsence" a WHERE a."profileId" = p."id"
  )
ON CONFLICT ("id") DO NOTHING;
