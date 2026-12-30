-- Lot Docs — défaut `DocPage.accessLevel` fail-closed (MEMBER).
-- Pourquoi : le schéma Prisma portait encore `DEFAULT 'PUBLIC'` alors que `/docs`
-- exige une session + une guilde et que `saveDoc` force déjà MEMBER à l'écriture.
-- Une fiche créée hors action (import, seed, God, SQL) atterrissait sinon sur le
-- niveau le plus large. Migration uniquement de métadonnées (aucune donnée réécrite,
-- les fiches existantes conservent leur niveau) ; écrite à la main selon
-- `docs/agents/prisma-schema-change.md` §0.
ALTER TABLE "DocPage" ALTER COLUMN "accessLevel" SET DEFAULT 'MEMBER';
