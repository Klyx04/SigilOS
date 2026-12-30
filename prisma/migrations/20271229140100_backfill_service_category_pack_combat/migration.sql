-- Lot Services — finitions : reclassement des annonces et avis existants.
-- QUETE était déjà « Combat de quête / Dofus » → COMBAT_QUETE.
UPDATE "ServiceListing" SET "category" = 'COMBAT_QUETE' WHERE "category" = 'QUETE';
UPDATE "ServiceFeedback" SET "category" = 'COMBAT_QUETE' WHERE "category" = 'QUETE';

-- METIER mélangeait artisanat et packs : les prestations Éleveur (professions
-- contient « Éleveur ») et les packs de montée 1→200 (titre généré
-- « … Pack 1→200 ») passent en PACK ; le reste demeure METIER (artisanat).
UPDATE "ServiceListing"
   SET "category" = 'PACK'
 WHERE "category" = 'METIER'
   AND (
       "professions"::text LIKE '%Éleveur%'
       OR "title" LIKE '%Pack 1→200%'
   );
