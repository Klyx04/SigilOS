-- Traçabilité d'envoi manuel de l'embed de bienvenue par le staff
-- (profils dashboard ET membres Discord hors dashboard). Migration additive.

ALTER TABLE "UserProfile"
ADD COLUMN "welcomeSentAt" TIMESTAMP(3),
ADD COLUMN "welcomeSentByName" TEXT;

ALTER TABLE "MemberRegistryEntry"
ADD COLUMN "welcomeSentAt" TIMESTAMP(3),
ADD COLUMN "welcomeSentByName" TEXT;
