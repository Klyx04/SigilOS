import type { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import {
    clampToolLimit,
    formatDateFr,
    isSignalAborted,
    matchesSearchText,
    truncateText,
} from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const MODE_LABELS: Record<string, string> = {
    DONJON: "Donjon",
    QUETE: "Quête",
    DEFI: "Défi",
    TITAN: "Titan",
};

const DJ_STATUS_LABELS: Record<string, string> = {
    OPEN: "Ouverte",
    FULL: "Complète",
    CLOSED: "Clôturée",
    EXPIRED: "Expirée",
};

const QUEST_STATUS_LABELS: Record<string, string> = {
    NOT_STARTED: "Non commencée",
    IN_PROGRESS: "En cours",
    COMPLETED: "Terminée",
    SKIPPED: "Abandonnée",
};

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type MiniProfile = { id: string; pseudoDofus: string | null; discordNickname: string | null };

type DjRow = {
    id: string;
    mode: string;
    questName: string | null;
    message: string | null;
    targetDate: Date | null;
    status: string;
    maxParticipants: number;
    defiName: string | null;
    titanName: string | null;
    dungeon: { name: string; bossName: string } | null;
    profile: MiniProfile;
    _count: { participants: number };
};

type QuestProgressRow = {
    id: string;
    status: string;
    completedAt: Date | null;
    characterName: string;
    profile: MiniProfile;
    quest: {
        id: string;
        name: string;
        chain: { dofus: { name: string; slug: string } };
    };
};

type DungeonProgressRow = {
    id: string;
    completedAt: Date;
    characterSlot: string;
    profile: MiniProfile;
    dungeon: { id: string; name: string; bossName: string };
    achievement: {
        id: string;
        challenge: { name: string };
    };
};

const DJ_SELECT = {
    id: true,
    mode: true,
    questName: true,
    message: true,
    targetDate: true,
    status: true,
    maxParticipants: true,
    defiName: true,
    titanName: true,
    dungeon: { select: { name: true, bossName: true } },
    profile: { select: { id: true, pseudoDofus: true, discordNickname: true } },
    _count: { select: { participants: true } },
} as const;

const QUEST_SELECT = {
    id: true,
    status: true,
    completedAt: true,
    characterName: true,
    profile: { select: { id: true, pseudoDofus: true, discordNickname: true } },
    quest: {
        select: {
            id: true,
            name: true,
            chain: {
                select: {
                    dofus: { select: { name: true, slug: true } },
                },
            },
        },
    },
} as const;

const DUNGEON_PROGRESS_SELECT = {
    id: true,
    completedAt: true,
    characterSlot: true,
    profile: { select: { id: true, pseudoDofus: true, discordNickname: true } },
    dungeon: { select: { id: true, name: true, bossName: true } },
    achievement: {
        select: {
            id: true,
            challenge: { select: { name: true } },
        },
    },
} as const;

function profileName(profile: MiniProfile): string {
    return truncateText(profile.pseudoDofus || profile.discordNickname || "Membre", 60);
}

function djCard(row: DjRow, guildId: string): CopilotCard {
    const titleBase =
        row.dungeon?.name || row.questName || row.defiName || row.titanName || `Recherche ${MODE_LABELS[row.mode] ?? row.mode}`;
    const subtitleParts: string[] = [];
    if (row.targetDate) subtitleParts.push(`Prévu le ${formatDateFr(row.targetDate)}`);
    if (row.message && row.message.trim()) subtitleParts.push(truncateText(row.message, 200));
    const facts: CopilotFact[] = [
        { label: "Mode", value: MODE_LABELS[row.mode] ?? truncateText(row.mode, 30) },
        { label: "Statut", value: DJ_STATUS_LABELS[row.status] ?? truncateText(row.status, 30) },
        { label: "Participants", value: `${row._count.participants}/${row.maxParticipants}` },
        { label: "Organisateur", value: profileName(row.profile) },
    ];
    return {
        id: `dungeons:dj:${row.id}`,
        kind: row.mode === "QUETE" ? "quest" : "dungeon",
        domain: "dungeons",
        title: truncateText(titleBase, 160) || "Recherche de donjon",
        ...(subtitleParts.length > 0 ? { subtitle: truncateText(subtitleParts.join(" — "), 300) } : {}),
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/donjons-et-quetes`,
    };
}

function questCard(row: QuestProgressRow, guildId: string): CopilotCard {
    const dofus = row.quest.chain.dofus;
    const facts: CopilotFact[] = [
        { label: "Membre", value: profileName(row.profile) },
        { label: "Statut", value: QUEST_STATUS_LABELS[row.status] ?? truncateText(row.status, 30) },
        { label: "Dofus", value: truncateText(dofus.name, 80) },
        { label: "Personnage", value: truncateText(row.characterName || "PRINCIPAL", 60) },
    ];
    return {
        id: `dungeons:quest:${row.id}`,
        kind: "quest",
        domain: "dungeons",
        title: truncateText(row.quest.name, 160) || "Quête",
        subtitle: `${profileName(row.profile)} — ${truncateText(dofus.name, 80)}`,
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/quetes-dofus/${encodeURIComponent(dofus.slug)}`,
    };
}

function dungeonProgressCard(row: DungeonProgressRow, guildId: string): CopilotCard {
    const facts: CopilotFact[] = [
        { label: "Membre", value: profileName(row.profile) },
        { label: "Donjon", value: truncateText(row.dungeon.name, 80) },
        { label: "Boss", value: truncateText(row.dungeon.bossName, 80) },
        { label: "Succès", value: truncateText(row.achievement.challenge.name, 100) },
    ];
    return {
        id: `dungeons:progress:${row.id}`,
        kind: "dungeon",
        domain: "dungeons",
        title: truncateText(row.dungeon.name, 160) || "Donjon",
        subtitle: `${profileName(row.profile)} — ${truncateText(row.achievement.challenge.name, 120)}`,
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/succes`,
    };
}

export const dungeonsTool: CopilotTool = {
    id: "dungeons",
    label: "Donjons & quêtes",
    canRun(ctx) {
        try {
            return ctx?.isAuthenticated === true && ctx?.isMember === true && ctx?.canViewQuests === true;
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const limit = clampToolLimit(input.limit);
        const guildId = input.scope.guildId;
        const target = (input.intent.filters.target ?? "").trim();
        const author = (input.intent.filters.author ?? "").trim();
        const now = new Date();

        const cards: CopilotCard[] = [];

        // Section 1 — recherches de donjon / quête en cours (DjSearchPost)
        const djWhere: Prisma.DjSearchPostWhereInput = {
            guild: { discordGuildId: guildId },
            status: { in: ["OPEN", "FULL"] },
            expiresAt: { gt: now },
            ...(author
                ? {
                      profile: {
                          guild: { discordGuildId: guildId },
                          status: "ACTIVE",
                          OR: [
                              { pseudoDofus: { contains: author, mode: "insensitive" } },
                              { discordNickname: { contains: author, mode: "insensitive" } },
                          ],
                      },
                  }
                : {}),
            ...(target
                ? {
                      OR: [
                          { questName: { contains: target, mode: "insensitive" } },
                          { message: { contains: target, mode: "insensitive" } },
                          { defiName: { contains: target, mode: "insensitive" } },
                          { titanName: { contains: target, mode: "insensitive" } },
                          { dungeon: { OR: [{ name: { contains: target, mode: "insensitive" } }, { bossName: { contains: target, mode: "insensitive" } }] } },
                      ],
                  }
                : {}),
        };

        const djRows: DjRow[] = await db.djSearchPost.findMany({
            where: djWhere,
            select: DJ_SELECT,
            orderBy: { createdAt: "desc" },
            take: limit,
        });

        for (const row of djRows) {
            if (cards.length >= limit || isSignalAborted(input.signal)) break;
            if (author && !matchesSearchText(author, [row.profile.pseudoDofus, row.profile.discordNickname])) {
                continue;
            }
            if (
                target &&
                !matchesSearchText(target, [
                    row.dungeon?.name ?? "",
                    row.dungeon?.bossName ?? "",
                    row.questName ?? "",
                    row.defiName ?? "",
                    row.titanName ?? "",
                    row.message ?? "",
                ])
            ) {
                continue;
            }
            cards.push(djCard(row, guildId));
        }

        // Section 2 — progression de quêtes Dofus en cours (PlayerDofusQuestProgress)
        const remainingAfterDj = limit - cards.length;
        if (remainingAfterDj > 0 && !isSignalAborted(input.signal)) {
            const profileWhere: Prisma.UserProfileWhereInput = {
                guild: { discordGuildId: guildId },
                status: "ACTIVE",
                ...(author
                    ? {
                          OR: [
                              { pseudoDofus: { contains: author, mode: "insensitive" } },
                              { discordNickname: { contains: author, mode: "insensitive" } },
                          ],
                      }
                    : {}),
            };
            const questWhere: Prisma.PlayerDofusQuestProgressWhereInput = {
                profile: profileWhere,
                status: "IN_PROGRESS",
                ...(target
                    ? {
                          quest: {
                              OR: [
                                  { name: { contains: target, mode: "insensitive" } },
                                  { chain: { dofus: { name: { contains: target, mode: "insensitive" } } } },
                              ],
                          },
                      }
                    : {}),
            };
            const questRows: QuestProgressRow[] = await db.playerDofusQuestProgress.findMany({
                where: questWhere,
                select: QUEST_SELECT,
                orderBy: { updatedAt: "desc" },
                take: remainingAfterDj,
            });
            for (const row of questRows) {
                if (cards.length >= limit || isSignalAborted(input.signal)) break;
                if (author && !matchesSearchText(author, [row.profile.pseudoDofus, row.profile.discordNickname])) {
                    continue;
                }
                if (
                    target &&
                    !matchesSearchText(target, [
                        row.quest.name,
                        row.quest.chain.dofus.name,
                        row.quest.chain.dofus.slug,
                    ])
                ) {
                    continue;
                }
                cards.push(questCard(row, guildId));
            }
        }

        // Section 3 — progression donjons/succès du membre (UserDungeonProgress)
        const remainingAfterQuest = limit - cards.length;
        if (remainingAfterQuest > 0 && !isSignalAborted(input.signal)) {
            const profileWhere: Prisma.UserProfileWhereInput = {
                guild: { discordGuildId: guildId },
                status: "ACTIVE",
                ...(author
                    ? {
                          OR: [
                              { pseudoDofus: { contains: author, mode: "insensitive" } },
                              { discordNickname: { contains: author, mode: "insensitive" } },
                          ],
                      }
                    : {}),
            };
            const progressWhere: Prisma.UserDungeonProgressWhereInput = {
                profile: profileWhere,
                ...(target
                    ? {
                          OR: [
                              { dungeon: { name: { contains: target, mode: "insensitive" } } },
                              { dungeon: { bossName: { contains: target, mode: "insensitive" } } },
                              { achievement: { challenge: { name: { contains: target, mode: "insensitive" } } } },
                          ],
                      }
                    : {}),
            };
            const progressRows: DungeonProgressRow[] = await db.userDungeonProgress.findMany({
                where: progressWhere,
                select: DUNGEON_PROGRESS_SELECT,
                orderBy: { completedAt: "desc" },
                take: remainingAfterQuest,
            });
            for (const row of progressRows) {
                if (cards.length >= limit || isSignalAborted(input.signal)) break;
                if (author && !matchesSearchText(author, [row.profile.pseudoDofus, row.profile.discordNickname])) {
                    continue;
                }
                if (
                    target &&
                    !matchesSearchText(target, [
                        row.dungeon.name,
                        row.dungeon.bossName,
                        row.achievement.challenge.name,
                    ])
                ) {
                    continue;
                }
                cards.push(dungeonProgressCard(row, guildId));
            }
        }

        if (cards.length === 0) {
            return {
                cards: [],
                answer: "Aucune recherche de donjon ni progression de quête en cours.",
                suggestions: [],
            };
        }

        const djCount = cards.filter((card) => card.id.startsWith("dungeons:dj:")).length;
        const questCount = cards.length - djCount;
        const parts: string[] = [];
        if (djCount > 0) parts.push(`${djCount} recherche${djCount > 1 ? "s" : ""} de donjon`);
        if (questCount > 0) parts.push(`${questCount} progression${questCount > 1 ? "s" : ""} de quête ou donjon`);
        return {
            cards,
            answer: `${parts.join(" et ")} en cours.`,
            suggestions: [],
        };
    },
};
