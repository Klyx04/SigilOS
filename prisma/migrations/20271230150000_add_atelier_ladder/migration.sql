-- Lot L'Atelier de Kerubim — classement persistant (additif).
--
-- Pourquoi : `RecipeRoom.endGame()` calculait un classement en mémoire seulement.
-- Ce lot ajoute la persistance des parties classées (AtelierScore, une ligne par
-- joueur et par partie, et AtelierRank, le meilleur score cumulé par membre) afin
-- d'alimenter le Panthéon et l'action `getAtelierLadder`.
--
-- Contenu : deux tables additives sans FK (même modèle que BombScore/BombRank),
-- avec l'unicité `(guildId, gameId, userId)` qui rend l'écriture de fin de partie
-- idempotente, et les index de lecture du classement général et mensuel.
--
-- Écrite à la main (migrations additives `IF NOT EXISTS`, cf.
-- docs/agents/prisma-schema-change.md §0), idempotente et sans réécriture de
-- données : elle peut être rejouée sans erreur.

CREATE TABLE IF NOT EXISTS "AtelierRank" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "userAvatar" TEXT,
    "bestScore" INTEGER NOT NULL DEFAULT 0,
    "totalPoints" INTEGER NOT NULL DEFAULT 0,
    "gamesPlayed" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AtelierRank_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AtelierScore" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "userAvatar" TEXT,
    "score" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AtelierScore_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AtelierRank_guildId_bestScore_idx" ON "AtelierRank"("guildId", "bestScore");
CREATE UNIQUE INDEX IF NOT EXISTS "AtelierRank_guildId_userId_key" ON "AtelierRank"("guildId", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "AtelierScore_guildId_gameId_userId_key" ON "AtelierScore"("guildId", "gameId", "userId");
CREATE INDEX IF NOT EXISTS "AtelierScore_guildId_createdAt_idx" ON "AtelierScore"("guildId", "createdAt");
CREATE INDEX IF NOT EXISTS "AtelierScore_guildId_score_idx" ON "AtelierScore"("guildId", "score");
CREATE INDEX IF NOT EXISTS "AtelierScore_guildId_userId_idx" ON "AtelierScore"("guildId", "userId");
