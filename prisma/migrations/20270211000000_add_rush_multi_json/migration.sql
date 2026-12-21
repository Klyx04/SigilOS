-- Rush Sylvestre — rush multi-compte (2 à 8 personnages déclarés).
--
-- Pourquoi : mémoriser la sélection de personnages d'un rush multi par profil
-- (interne `UserProfile` et visiteur connecté `PublicProfile`) afin que le guide,
-- l'overlay et les autres appareils partagent le même groupe et le même personnage actif.
--
-- Contenu : deux colonnes JSON nullables, aucune donnée réécrite, aucun index
-- (lecture toujours par profil déjà indexé par son identifiant).
--
-- Écrite à la main (règle du dépôt : `migrate dev` est inutilisable sur l'historique
-- local en drift), additive et idempotente.

ALTER TABLE "UserProfile" ADD COLUMN IF NOT EXISTS "rushMulti" JSONB;

ALTER TABLE "PublicProfile" ADD COLUMN IF NOT EXISTS "rushMulti" JSONB;
