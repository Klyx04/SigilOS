-- Lot L6 du Roi des Crânes (Skull King) — persistance Prisma additive.
--
-- Pourquoi : les parties vivaient uniquement en mémoire (aucun historique, aucun
-- classement de guilde, rien après redémarrage). Ce lot ajoute les tables de
-- persistance des parties terminées, des participants, des scores humains et du
-- classement de guilde (`guildId` = discordGuildId, même convention que
-- BombRank/AtelierRank, sans clé étrangère vers GuildConfig).
--
-- Contenu : quatre tables additives, leurs index et les clés étrangères vers la
-- partie (`SkullKingMatch`) en `ON DELETE CASCADE`. L'unicité
-- `SkullKingMatch.matchKey` rend l'écriture de fin de partie idempotente ;
-- `(matchId, seat)` et `(matchId, userId)` empêchent les doublons ; la purge de
-- guilde passe par `guild-scoped-tables.ts`.
--
-- Écrite à la main (migrations additives `IF NOT EXISTS`, cf.
-- docs/agents/prisma-schema-change.md §0), idempotente et sans réécriture de
-- données : elle peut être rejouée sans erreur.

CREATE TABLE IF NOT EXISTS "SkullKingMatch" (
    "id"           TEXT NOT NULL,
    "matchKey"     TEXT NOT NULL,
    "guildId"      TEXT NOT NULL,
    "roomId"       TEXT NOT NULL,
    "status"       TEXT NOT NULL DEFAULT 'FINISHED',
    "ruleVersion"  TEXT NOT NULL DEFAULT '2024.1',
    "config"       JSONB NOT NULL,
    "totalRounds"  INTEGER NOT NULL DEFAULT 10,
    "roundsPlayed" INTEGER NOT NULL DEFAULT 0,
    "playerCount"  INTEGER NOT NULL DEFAULT 0,
    "winnerIds"    JSONB,
    "startedAt"    TIMESTAMP(3) NOT NULL,
    "endedAt"      TIMESTAMP(3) NOT NULL,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SkullKingMatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SkullKingMatchPlayer" (
    "id"         TEXT NOT NULL,
    "guildId"    TEXT NOT NULL,
    "matchId"    TEXT NOT NULL,
    "seat"       INTEGER NOT NULL,
    "userId"     TEXT,
    "name"       TEXT NOT NULL,
    "isBot"      BOOLEAN NOT NULL DEFAULT false,
    "left"       BOOLEAN NOT NULL DEFAULT false,
    "absent"     BOOLEAN NOT NULL DEFAULT false,
    "finalScore" INTEGER NOT NULL DEFAULT 0,
    "placement"  INTEGER NOT NULL DEFAULT 0,
    "isWinner"   BOOLEAN NOT NULL DEFAULT false,
    "roundsJson" JSONB,

    CONSTRAINT "SkullKingMatchPlayer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SkullKingMatchPlayer_matchId_fkey" FOREIGN KEY ("matchId")
        REFERENCES "SkullKingMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "SkullKingScore" (
    "id"         TEXT NOT NULL,
    "guildId"    TEXT NOT NULL,
    "matchId"    TEXT NOT NULL,
    "userId"     TEXT NOT NULL,
    "userName"   TEXT NOT NULL,
    "userAvatar" TEXT,
    "score"      INTEGER NOT NULL,
    "placement"  INTEGER NOT NULL,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SkullKingScore_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SkullKingScore_matchId_fkey" FOREIGN KEY ("matchId")
        REFERENCES "SkullKingMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "SkullKingRank" (
    "id"         TEXT NOT NULL,
    "guildId"    TEXT NOT NULL,
    "userId"     TEXT NOT NULL,
    "userName"   TEXT NOT NULL,
    "userAvatar" TEXT,
    "matches"    INTEGER NOT NULL DEFAULT 0,
    "wins"       INTEGER NOT NULL DEFAULT 0,
    "totalScore" INTEGER NOT NULL DEFAULT 0,
    "bestScore"  INTEGER NOT NULL,
    "updatedAt"  TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SkullKingRank_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SkullKingMatch_matchKey_key" ON "SkullKingMatch"("matchKey");
CREATE INDEX IF NOT EXISTS "SkullKingMatch_guildId_endedAt_idx" ON "SkullKingMatch"("guildId", "endedAt");
CREATE INDEX IF NOT EXISTS "SkullKingMatch_guildId_createdAt_idx" ON "SkullKingMatch"("guildId", "createdAt");
CREATE INDEX IF NOT EXISTS "SkullKingMatch_guildId_status_idx" ON "SkullKingMatch"("guildId", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "SkullKingMatchPlayer_matchId_seat_key" ON "SkullKingMatchPlayer"("matchId", "seat");
CREATE INDEX IF NOT EXISTS "SkullKingMatchPlayer_guildId_userId_idx" ON "SkullKingMatchPlayer"("guildId", "userId");
CREATE INDEX IF NOT EXISTS "SkullKingMatchPlayer_matchId_placement_idx" ON "SkullKingMatchPlayer"("matchId", "placement");

CREATE UNIQUE INDEX IF NOT EXISTS "SkullKingScore_matchId_userId_key" ON "SkullKingScore"("matchId", "userId");
CREATE INDEX IF NOT EXISTS "SkullKingScore_guildId_createdAt_idx" ON "SkullKingScore"("guildId", "createdAt");
CREATE INDEX IF NOT EXISTS "SkullKingScore_guildId_score_idx" ON "SkullKingScore"("guildId", "score");
CREATE INDEX IF NOT EXISTS "SkullKingScore_guildId_userId_idx" ON "SkullKingScore"("guildId", "userId");

CREATE UNIQUE INDEX IF NOT EXISTS "SkullKingRank_guildId_userId_key" ON "SkullKingRank"("guildId", "userId");
CREATE INDEX IF NOT EXISTS "SkullKingRank_guildId_wins_idx" ON "SkullKingRank"("guildId", "wins");
CREATE INDEX IF NOT EXISTS "SkullKingRank_guildId_bestScore_idx" ON "SkullKingRank"("guildId", "bestScore");
