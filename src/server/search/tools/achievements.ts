import type { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import {
    clampToolLimit,
    isSignalAborted,
    matchesSearchText,
    truncateText,
} from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type AchievementProfile = { id: string; pseudoDofus: string | null; discordNickname: string | null };

type UserAchievementRow = {
    id: string;
    completedAt: Date;
    characterSlot: string;
    user: AchievementProfile;
    dungeonAchievement: {
        id: string;
        points: number;
        description: string | null;
        challenge: { name: string };
        dungeon: {
            id: string;
            name: string;
            bossName: string;
            isAnomalyBoss: boolean;
            slug: string;
        };
    };
};

const ACHIEVEMENT_SELECT = {
    id: true,
    completedAt: true,
    characterSlot: true,
    user: { select: { id: true, pseudoDofus: true, discordNickname: true } },
    dungeonAchievement: {
        select: {
            id: true,
            points: true,
            description: true,
            challenge: { select: { name: true } },
            dungeon: {
                select: {
                    id: true,
                    name: true,
                    bossName: true,
                    isAnomalyBoss: true,
                    slug: true,
                },
            },
        },
    },
} as const;

function memberName(profile: AchievementProfile): string {
    return truncateText(profile.pseudoDofus || profile.discordNickname || "Membre", 60);
}

function toCard(
    group: {
        achievement: UserAchievementRow["dungeonAchievement"];
        rows: UserAchievementRow[];
    },
    guildId: string,
): CopilotCard {
    const { achievement, rows } = group;
    const seen = new Set<string>();
    const names: string[] = [];
    for (const row of rows) {
        if (seen.has(row.user.id)) continue;
        seen.add(row.user.id);
        names.push(memberName(row.user));
    }
    const facts: CopilotFact[] = [
        { label: "Membres", value: truncateText(names.join(", "), 160) || "Aucun membre" },
        { label: "Points", value: `${achievement.points} pts` },
        { label: "Donjon", value: truncateText(achievement.dungeon.name, 80) },
        {
            label: "Type",
            value: achievement.dungeon.isAnomalyBoss ? "Boss d'anomalie" : "Donjon",
        },
    ];
    const bossSuffix = achievement.dungeon.isAnomalyBoss ? " (boss d'anomalie)" : "";
    return {
        id: `achievements:${achievement.id}`,
        kind: "dungeon",
        domain: "achievements",
        title: truncateText(`${achievement.challenge.name} — ${achievement.dungeon.name}`, 160),
        subtitle: truncateText(`${achievement.dungeon.bossName}${bossSuffix}`, 160) || undefined,
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/succes`,
    };
}

export const achievementsTool: CopilotTool = {
    id: "achievements",
    label: "Succès de donjon",
    canRun(ctx) {
        try {
            return ctx?.isAuthenticated === true && ctx?.isMember === true && ctx?.canViewSucces === true;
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

        const userWhere: Prisma.UserProfileWhereInput = {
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

        const where: Prisma.UserDungeonAchievementWhereInput = {
            user: userWhere,
            ...(target
                ? {
                      dungeonAchievement: {
                          OR: [
                              { challenge: { name: { contains: target, mode: "insensitive" } } },
                              { description: { contains: target, mode: "insensitive" } },
                              { dungeon: { name: { contains: target, mode: "insensitive" } } },
                              { dungeon: { bossName: { contains: target, mode: "insensitive" } } },
                          ],
                      },
                  }
                : {}),
        };

        let rows: UserAchievementRow[] = await db.userDungeonAchievement.findMany({
            where,
            select: ACHIEVEMENT_SELECT,
            orderBy: { completedAt: "desc" },
            take: limit,
        });

        if (rows.length === 0 && (target || author) && !isSignalAborted(input.signal)) {
            const fallback: UserAchievementRow[] = await db.userDungeonAchievement.findMany({
                where: { user: { guild: { discordGuildId: guildId }, status: "ACTIVE" } },
                select: ACHIEVEMENT_SELECT,
                orderBy: { completedAt: "desc" },
                take: limit,
            });
            rows = fallback;
        }

        const filtered = rows.filter((row) => {
            if (isSignalAborted(input.signal)) return false;
            if (author && !matchesSearchText(author, [row.user.pseudoDofus, row.user.discordNickname])) {
                return false;
            }
            if (
                target &&
                !matchesSearchText(target, [
                    row.dungeonAchievement.challenge.name,
                    row.dungeonAchievement.description ?? "",
                    row.dungeonAchievement.dungeon.name,
                    row.dungeonAchievement.dungeon.bossName,
                    row.dungeonAchievement.dungeon.isAnomalyBoss ? "anomalie" : "",
                ])
            ) {
                return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            return {
                cards: [],
                answer: target
                    ? `Aucun succès de donjon ne correspond à « ${truncateText(target, 60)} ».`
                    : "Aucun succès de donjon enregistré dans la guilde.",
                suggestions: target ? ["Voir les succès de donjon de la guilde"] : [],
            };
        }

        const groups = new Map<
            string,
            { achievement: UserAchievementRow["dungeonAchievement"]; rows: UserAchievementRow[] }
        >();
        for (const row of filtered) {
            const key = row.dungeonAchievement.id;
            const existing = groups.get(key);
            if (existing) existing.rows.push(row);
            else groups.set(key, { achievement: row.dungeonAchievement, rows: [row] });
        }

        const cards = Array.from(groups.values())
            .slice(0, limit)
            .map((group) => toCard(group, guildId));
        const label = target ? ` pour « ${truncateText(target, 60)} »` : "";
        return {
            cards,
            answer: `${cards.length} succès de donjon trouvé${cards.length > 1 ? "s" : ""}${label}.`,
            suggestions: [],
        };
    },
};
