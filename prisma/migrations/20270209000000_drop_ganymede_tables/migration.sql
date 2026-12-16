-- 20270209000000_drop_ganymede_tables
--
-- Pourquoi : fin du retrait de Ganymède (L7 de la refonte Objectif Dofus). Les guides
-- legacy `progression-complete` et `rush-sylvestre-archive-*` ne sont plus servis
-- depuis #1597 ; on supprime leurs données et les deux tables Ganymède-only
-- (`SubGuideData`, `OptimizedGuideStep`). Le guide actif `rush-sylvestre` et les
-- modèles partagés (`OptimizedGuide`, `GuideMilestone`, `GuideSequence`,
-- `PlayerGuideProgress`, `PlayerGuideResourceCheck`, `PlayerGuideDungeonState`)
-- restent intacts.
--
-- Contenu :
--   1. suppression des guides legacy (cascade sur blocs, séquences, progression,
--      ressources et donjons du guide) ;
--   2. DROP des deux tables Ganymède-only.
--
-- Accord explicite mainteneur du 16/12/2026 (« on dégage tout le contenu Ganymède »).
-- Écrite à la main (pas de `prisma migrate dev`, historique local en drift — §0 de
-- docs/agents/prisma-schema-change.md).
--
-- SQL inverse (remet le service debout, ne restaure PAS les valeurs) :
--   CREATE TABLE IF NOT EXISTS "OptimizedGuideStep" (
--     "id" TEXT NOT NULL, "guideId" TEXT NOT NULL, "order" INTEGER NOT NULL,
--     "title" TEXT NOT NULL, "description" TEXT, "questIds" TEXT[],
--     "customTasks" JSONB DEFAULT '[]', "objectives" JSONB DEFAULT '[]',
--     CONSTRAINT "OptimizedGuideStep_pkey" PRIMARY KEY ("id")
--   );
--   CREATE INDEX IF NOT EXISTS "OptimizedGuideStep_guideId_idx" ON "OptimizedGuideStep"("guideId");
--   CREATE INDEX IF NOT EXISTS "OptimizedGuideStep_guideId_order_idx" ON "OptimizedGuideStep"("guideId", "order");
--   ALTER TABLE "OptimizedGuideStep" ADD CONSTRAINT "OptimizedGuideStep_guideId_fkey"
--     FOREIGN KEY ("guideId") REFERENCES "OptimizedGuide"("id") ON DELETE CASCADE ON UPDATE CASCADE;
--   CREATE TABLE IF NOT EXISTS "SubGuideData" (
--     "id" TEXT NOT NULL, "guideRef" TEXT NOT NULL, "ganymadeId" INTEGER NOT NULL,
--     "guideName" TEXT NOT NULL, "totalSteps" INTEGER NOT NULL DEFAULT 0,
--     "steps" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
--     "updatedAt" TIMESTAMP(3) NOT NULL,
--     CONSTRAINT "SubGuideData_pkey" PRIMARY KEY ("id")
--   );
--   CREATE UNIQUE INDEX IF NOT EXISTS "SubGuideData_guideRef_key" ON "SubGuideData"("guideRef");
--   CREATE UNIQUE INDEX IF NOT EXISTS "SubGuideData_ganymadeId_key" ON "SubGuideData"("ganymadeId");
--   CREATE INDEX IF NOT EXISTS "SubGuideData_guideRef_idx" ON "SubGuideData"("guideRef");

DELETE FROM "OptimizedGuide"
WHERE "slug" = 'progression-complete'
   OR "slug" LIKE 'rush-sylvestre-archive-%';

DROP TABLE IF EXISTS "OptimizedGuideStep";
DROP TABLE IF EXISTS "SubGuideData";
