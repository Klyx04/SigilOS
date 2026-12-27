-- Recherches actives « Je cherche ce succès / cet avis » — migration additive.
-- Aucune donnée existante n'est modifiée : deux tables nouvelles avec TTL (expiresAt).

CREATE TABLE IF NOT EXISTS "DungeonAchievementSeek" (
  "id" TEXT NOT NULL,
  "profileId" TEXT NOT NULL,
  "dungeonAchievementId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DungeonAchievementSeek_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "BountySeek" (
  "id" TEXT NOT NULL,
  "profileId" TEXT NOT NULL,
  "bountyId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BountySeek_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DungeonAchievementSeek_profileId_dungeonAchievementId_key"
  ON "DungeonAchievementSeek"("profileId", "dungeonAchievementId");
CREATE INDEX IF NOT EXISTS "DungeonAchievementSeek_dungeonAchievementId_expiresAt_idx"
  ON "DungeonAchievementSeek"("dungeonAchievementId", "expiresAt");
CREATE INDEX IF NOT EXISTS "DungeonAchievementSeek_profileId_idx"
  ON "DungeonAchievementSeek"("profileId");

CREATE UNIQUE INDEX IF NOT EXISTS "BountySeek_profileId_bountyId_key"
  ON "BountySeek"("profileId", "bountyId");
CREATE INDEX IF NOT EXISTS "BountySeek_bountyId_expiresAt_idx"
  ON "BountySeek"("bountyId", "expiresAt");
CREATE INDEX IF NOT EXISTS "BountySeek_profileId_idx"
  ON "BountySeek"("profileId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DungeonAchievementSeek_profileId_fkey') THEN
    ALTER TABLE "DungeonAchievementSeek"
      ADD CONSTRAINT "DungeonAchievementSeek_profileId_fkey"
      FOREIGN KEY ("profileId") REFERENCES "UserProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DungeonAchievementSeek_dungeonAchievementId_fkey') THEN
    ALTER TABLE "DungeonAchievementSeek"
      ADD CONSTRAINT "DungeonAchievementSeek_dungeonAchievementId_fkey"
      FOREIGN KEY ("dungeonAchievementId") REFERENCES "DungeonAchievement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BountySeek_profileId_fkey') THEN
    ALTER TABLE "BountySeek"
      ADD CONSTRAINT "BountySeek_profileId_fkey"
      FOREIGN KEY ("profileId") REFERENCES "UserProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BountySeek_bountyId_fkey') THEN
    ALTER TABLE "BountySeek"
      ADD CONSTRAINT "BountySeek_bountyId_fkey"
      FOREIGN KEY ("bountyId") REFERENCES "Bounty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
