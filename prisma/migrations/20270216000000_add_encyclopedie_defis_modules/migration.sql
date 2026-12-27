-- Refonte Succès : modules Encyclopédie et Défis de Guilde + origine des défis.
-- Migration additive et ré-exécutable sans effet de bord.

ALTER TABLE "GuildModules" ADD COLUMN IF NOT EXISTS "encyclopedie" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "GuildModules" ADD COLUMN IF NOT EXISTS "defis" BOOLEAN NOT NULL DEFAULT false;

-- Continuité : les guildes qui avaient déjà le module Succès actif gardent
-- l'accès aux fiches (Encyclopédie) et aux défis (Défis de Guilde).
UPDATE "GuildModules"
SET "encyclopedie" = true
WHERE "succes" = true AND "encyclopedie" = false;

UPDATE "GuildModules"
SET "defis" = true
WHERE "succes" = true AND "defis" = false;

ALTER TABLE "Defi" ADD COLUMN IF NOT EXISTS "isOfficial" BOOLEAN NOT NULL DEFAULT false;

-- Les copies par guilde des anciens défis globaux God (`legacy_<guildId>_<defiId>`)
-- sont les défis officiels / perpétuels.
UPDATE "Defi"
SET "isOfficial" = true
WHERE "id" LIKE 'legacy\_%' ESCAPE '\' AND "isOfficial" = false;
