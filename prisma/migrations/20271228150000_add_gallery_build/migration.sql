-- Migration additive : table de lecture dédiée de la Galerie Stuff.
-- Le JSON UserProfile.dofusBookLinks reste la source (secours + double écriture),
-- la table fournit pagination/tri/filtres SQL et le suivi de rafraîchissement.

CREATE TABLE "GalleryBuild" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "buildId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "dofusbookId" TEXT,
    "name" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "classId" TEXT,
    "previewData" JSONB,
    "variants" JSONB,
    "votesCount" INTEGER NOT NULL DEFAULT 0,
    "discordMessageId" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "nextRefreshAt" TIMESTAMP(3),
    "syncStatus" TEXT NOT NULL DEFAULT 'OK',
    "syncAttempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GalleryBuild_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GalleryBuild_guildId_buildId_key" ON "GalleryBuild"("guildId", "buildId");
CREATE INDEX "GalleryBuild_guildId_updatedAt_idx" ON "GalleryBuild"("guildId", "updatedAt");
CREATE INDEX "GalleryBuild_guildId_classId_idx" ON "GalleryBuild"("guildId", "classId");
CREATE INDEX "GalleryBuild_guildId_nextRefreshAt_idx" ON "GalleryBuild"("guildId", "nextRefreshAt");
CREATE INDEX "GalleryBuild_profileId_idx" ON "GalleryBuild"("profileId");
-- Filtre multi-tags (tous les tags sélectionnés doivent être présents).
CREATE INDEX "GalleryBuild_tags_gin" ON "GalleryBuild" USING GIN ("tags");

ALTER TABLE "GalleryBuild" ADD CONSTRAINT "GalleryBuild_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "UserProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
