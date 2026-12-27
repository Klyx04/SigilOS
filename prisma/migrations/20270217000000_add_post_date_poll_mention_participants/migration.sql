-- Sondages de dates : option « mentionner tous les inscrits » à la publication Discord.
-- Migration additive, ré-exécutable sans effet de bord.

ALTER TABLE "PostDatePoll" ADD COLUMN IF NOT EXISTS "mentionParticipants" BOOLEAN NOT NULL DEFAULT false;
