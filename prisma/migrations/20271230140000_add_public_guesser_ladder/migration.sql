-- Sigil-Guesser public — classement public séparé (additif, sans guilde ni PII).
-- Tables dédiées aux invités pseudonymes ; aucune clé étrangère vers GuildConfig/User.
-- Rétention applicative : scores et rangs publics purgés après 90 jours sans activité.

CREATE TABLE "PublicGuesserRank" (
    "id" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "pseudo" TEXT NOT NULL,
    "bestScore" INTEGER NOT NULL DEFAULT 0,
    "totalPoints" INTEGER NOT NULL DEFAULT 0,
    "gamesPlayed" INTEGER NOT NULL DEFAULT 0,
    "avgDistance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicGuesserRank_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PublicGuesserScore" (
    "id" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "pseudo" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "distance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "gameMode" TEXT NOT NULL DEFAULT 'NORMAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicGuesserScore_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PublicGuesserRank_guestId_key" ON "PublicGuesserRank"("guestId");
CREATE INDEX "PublicGuesserRank_bestScore_updatedAt_guestId_idx" ON "PublicGuesserRank"("bestScore", "updatedAt", "guestId");
CREATE INDEX "PublicGuesserRank_updatedAt_idx" ON "PublicGuesserRank"("updatedAt");
CREATE INDEX "PublicGuesserScore_createdAt_idx" ON "PublicGuesserScore"("createdAt");
CREATE INDEX "PublicGuesserScore_guestId_createdAt_idx" ON "PublicGuesserScore"("guestId", "createdAt");
CREATE INDEX "PublicGuesserScore_score_idx" ON "PublicGuesserScore"("score");
