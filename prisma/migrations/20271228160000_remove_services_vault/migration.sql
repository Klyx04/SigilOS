-- Suppression du Coffre de guilde (module Services) — décision produit du 28/12/2026.
-- ⚠️ Destructive : faire un dump préalable (commande ops `dump` en bêta / sauvegarde en prod).
-- Les prêts (GuildLoan) et leurs preuves restent intacts.

DROP TABLE IF EXISTS "VaultEntry";
DROP TYPE IF EXISTS "VaultAction";

ALTER TABLE "GuildConfig" DROP COLUMN IF EXISTS "vaultNotifyChannelId";
ALTER TABLE "GuildConfig" DROP COLUMN IF EXISTS "serviceVaultEnabled";
ALTER TABLE "GuildConfig" DROP COLUMN IF EXISTS "serviceVaultMessage";
