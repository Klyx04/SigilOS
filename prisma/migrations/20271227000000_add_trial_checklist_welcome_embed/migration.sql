-- AlterTable
ALTER TABLE "GuildConfig" ADD COLUMN     "welcomeChannelType" TEXT NOT NULL DEFAULT 'text',
ADD COLUMN     "welcomeEmbedTitle" TEXT,
ADD COLUMN     "welcomeEmbedDescription" TEXT,
ADD COLUMN     "welcomePingRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "TrialChecklistTemplate" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "autoValidate" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrialChecklistTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrialChecklistTemplateItem" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "targetId" TEXT,
    "targetName" TEXT,
    "targetImageUrl" TEXT,
    "targetMeta" JSONB,

    CONSTRAINT "TrialChecklistTemplateItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberTrialChecklist" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "profileId" TEXT,
    "discordId" TEXT,
    "templateId" TEXT,
    "templateName" TEXT,
    "autoValidate" BOOLEAN NOT NULL DEFAULT false,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assignedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "validatedAt" TIMESTAMP(3),

    CONSTRAINT "MemberTrialChecklist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberTrialChecklistItem" (
    "id" TEXT NOT NULL,
    "checklistId" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "targetId" TEXT,
    "targetName" TEXT,
    "targetImageUrl" TEXT,
    "targetMeta" JSONB,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "checkedAt" TIMESTAMP(3),
    "checkedById" TEXT,
    "checkedByName" TEXT,
    "note" TEXT,

    CONSTRAINT "MemberTrialChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TrialChecklistTemplate_guildId_isDefault_idx" ON "TrialChecklistTemplate"("guildId", "isDefault");

-- CreateIndex
CREATE INDEX "TrialChecklistTemplateItem_templateId_order_idx" ON "TrialChecklistTemplateItem"("templateId", "order");

-- CreateIndex
CREATE INDEX "MemberTrialChecklist_guildId_profileId_idx" ON "MemberTrialChecklist"("guildId", "profileId");

-- CreateIndex
CREATE INDEX "MemberTrialChecklist_guildId_discordId_idx" ON "MemberTrialChecklist"("guildId", "discordId");

-- CreateIndex
CREATE INDEX "MemberTrialChecklistItem_checklistId_order_idx" ON "MemberTrialChecklistItem"("checklistId", "order");

-- AddForeignKey
ALTER TABLE "TrialChecklistTemplate" ADD CONSTRAINT "TrialChecklistTemplate_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrialChecklistTemplateItem" ADD CONSTRAINT "TrialChecklistTemplateItem_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TrialChecklistTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberTrialChecklist" ADD CONSTRAINT "MemberTrialChecklist_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberTrialChecklist" ADD CONSTRAINT "MemberTrialChecklist_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TrialChecklistTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberTrialChecklistItem" ADD CONSTRAINT "MemberTrialChecklistItem_checklistId_fkey" FOREIGN KEY ("checklistId") REFERENCES "MemberTrialChecklist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
