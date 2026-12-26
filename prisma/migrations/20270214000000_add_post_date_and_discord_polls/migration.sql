-- Migration additive : sondages de dates rattachés aux posts + sondages libres Discord.
-- Aucune donnée existante n'est modifiée.

CREATE TYPE "ActivityPollStatus" AS ENUM ('ACTIVE', 'CLOSED', 'CANCELLED');

CREATE TABLE "PostDatePoll" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "creatorProfileId" TEXT NOT NULL,
    "eventId" TEXT,
    "djPostId" TEXT,
    "dreamRunId" TEXT,
    "dungeonIndex" INTEGER,
    "label" TEXT,
    "allowMultipleVotes" BOOLEAN NOT NULL DEFAULT false,
    "status" "ActivityPollStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "appliedOptionId" TEXT,
    "discordChannelId" TEXT,
    "discordMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PostDatePoll_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PostDatePollOption" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "label" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PostDatePollOption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PostDatePollVote" (
    "id" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "voterProfileId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostDatePollVote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DiscordPoll" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "creatorProfileId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "allowMultipleVotes" BOOLEAN NOT NULL DEFAULT false,
    "status" "ActivityPollStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "discordChannelId" TEXT,
    "discordMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscordPoll_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DiscordPollOption" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DiscordPollOption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DiscordPollVote" (
    "id" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "voterProfileId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscordPollVote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PostDatePoll_guildId_status_idx" ON "PostDatePoll"("guildId", "status");
CREATE INDEX "PostDatePoll_expiresAt_idx" ON "PostDatePoll"("expiresAt");
CREATE INDEX "PostDatePoll_eventId_idx" ON "PostDatePoll"("eventId");
CREATE INDEX "PostDatePoll_djPostId_idx" ON "PostDatePoll"("djPostId");
CREATE INDEX "PostDatePoll_dreamRunId_idx" ON "PostDatePoll"("dreamRunId");
CREATE INDEX "PostDatePollOption_pollId_idx" ON "PostDatePollOption"("pollId");
CREATE UNIQUE INDEX "PostDatePollVote_optionId_voterProfileId_key" ON "PostDatePollVote"("optionId", "voterProfileId");
CREATE INDEX "PostDatePollVote_optionId_idx" ON "PostDatePollVote"("optionId");
CREATE INDEX "PostDatePollVote_voterProfileId_idx" ON "PostDatePollVote"("voterProfileId");

CREATE INDEX "DiscordPoll_guildId_status_idx" ON "DiscordPoll"("guildId", "status");
CREATE INDEX "DiscordPoll_expiresAt_idx" ON "DiscordPoll"("expiresAt");
CREATE INDEX "DiscordPollOption_pollId_idx" ON "DiscordPollOption"("pollId");
CREATE UNIQUE INDEX "DiscordPollVote_optionId_voterProfileId_key" ON "DiscordPollVote"("optionId", "voterProfileId");
CREATE INDEX "DiscordPollVote_optionId_idx" ON "DiscordPollVote"("optionId");
CREATE INDEX "DiscordPollVote_voterProfileId_idx" ON "DiscordPollVote"("voterProfileId");

ALTER TABLE "PostDatePoll" ADD CONSTRAINT "PostDatePoll_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostDatePoll" ADD CONSTRAINT "PostDatePoll_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "UserProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostDatePoll" ADD CONSTRAINT "PostDatePoll_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "GuildEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostDatePoll" ADD CONSTRAINT "PostDatePoll_djPostId_fkey" FOREIGN KEY ("djPostId") REFERENCES "DjSearchPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostDatePoll" ADD CONSTRAINT "PostDatePoll_dreamRunId_fkey" FOREIGN KEY ("dreamRunId") REFERENCES "DreamRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostDatePollOption" ADD CONSTRAINT "PostDatePollOption_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "PostDatePoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostDatePollVote" ADD CONSTRAINT "PostDatePollVote_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "PostDatePollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostDatePollVote" ADD CONSTRAINT "PostDatePollVote_voterProfileId_fkey" FOREIGN KEY ("voterProfileId") REFERENCES "UserProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DiscordPoll" ADD CONSTRAINT "DiscordPoll_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiscordPoll" ADD CONSTRAINT "DiscordPoll_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "UserProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiscordPollOption" ADD CONSTRAINT "DiscordPollOption_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "DiscordPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiscordPollVote" ADD CONSTRAINT "DiscordPollVote_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "DiscordPollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiscordPollVote" ADD CONSTRAINT "DiscordPollVote_voterProfileId_fkey" FOREIGN KEY ("voterProfileId") REFERENCES "UserProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
