-- Lot Skull King — notification Discord a la creation d'un salon (additif).
--
-- Pourquoi : le staff choisit dans Parametres > Mini-jeux le salon ou le bot
-- publie un message avec un bouton « Rejoindre le salon » (lien direct vers
-- `/dashboard/<guildId>/mini-jeux/skull-king?room=<roomId>`).
--
-- Contenu : une seule colonne nullable, sans valeur par defaut ni reecriture de
-- donnees (les guildes existantes restent desactivees jusqu'a configuration).
-- Ecrite a la main (ADD COLUMN IF NOT EXISTS), idempotente et non destructive.

ALTER TABLE "GuildConfig" ADD COLUMN IF NOT EXISTS "skullKingNotifyChannelId" TEXT;
