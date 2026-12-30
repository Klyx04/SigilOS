-- Lot Services — finitions : vrais enums PACK et COMBAT_QUETE (additif).
-- Les anciennes valeurs METIER et QUETE restent pour compatibilité ; le backfill
-- des annonces existantes vit dans la migration suivante (une valeur d'enum
-- ajoutée ne peut pas être utilisée dans la même transaction).
ALTER TYPE "ServiceCategory" ADD VALUE IF NOT EXISTS 'PACK';
ALTER TYPE "ServiceCategory" ADD VALUE IF NOT EXISTS 'COMBAT_QUETE';
