import type { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { buildProfileHref } from "@/lib/profile-slug";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import {
    clampToolLimit,
    formatDateFr,
    isSignalAborted,
    matchesSearchText,
    truncateText,
} from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type DofusProfile = { id: string; pseudoDofus: string | null; discordNickname: string | null };

type ProgressRow = {
    id: string;
    isObtained: boolean;
    obtainedAt: Date | null;
    completionPercent: number;
    characterName: string;
    profile: DofusProfile;
    dofus: { id: string; slug: string; name: string; nameShort: string };
};

const PROGRESS_SELECT = {
    id: true,
    isObtained: true,
    obtainedAt: true,
    completionPercent: true,
    characterName: true,
    profile: {
        select: { id: true, pseudoDofus: true, discordNickname: true },
    },
    dofus: {
        select: { id: true, slug: true, name: true, nameShort: true },
    },
} as const;

function memberName(profile: DofusProfile): string {
    return truncateText(profile.pseudoDofus || profile.discordNickname || "Membre", 60);
}

function dofusHref(guildId: string, slug: string): string {
    return `/dashboard/${guildId}/quetes-dofus/${encodeURIComponent(slug)}`;
}

function toMemberCard(row: ProgressRow, guildId: string): CopilotCard {
    const name = memberName(row.profile);
    const statusLabel = row.isObtained
        ? row.obtainedAt
            ? `Obtenu le ${formatDateFr(row.obtainedAt)}`
            : "Obtenu"
        : "Non obtenu";
    const facts: CopilotFact[] = [
        { label: "Membre", value: name },
        { label: "Statut", value: statusLabel },
        { label: "Personnage", value: truncateText(row.characterName || "PRINCIPAL", 60) },
        { label: "Progression", value: `${Math.max(0, Math.min(100, row.completionPercent))} %` },
    ];
    return {
        id: `dofusProgress:member:${row.id}`,
        kind: "dofus",
        domain: "dofusProgress",
        title: truncateText(row.dofus.name, 160) || "Dofus",
        subtitle: name,
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: buildProfileHref(guildId, row.profile),
    };
}

function toAggregateCard(
    group: { dofus: ProgressRow["dofus"]; rows: ProgressRow[] },
    guildId: string,
): CopilotCard {
    const obtainedRows = group.rows.filter((row) => row.isObtained);
    const pendingRows = group.rows.filter((row) => !row.isObtained);
    const distinctNames = (rows: ProgressRow[]) => {
        const seen = new Set<string>();
        const names: string[] = [];
        for (const row of rows) {
            const key = row.profile.id;
            if (seen.has(key)) continue;
            seen.add(key);
            names.push(memberName(row.profile));
        }
        return names;
    };
    const obtainedNames = distinctNames(obtainedRows);
    const pendingNames = distinctNames(pendingRows);
    const totalMembers = distinctNames(group.rows).length;

    const facts: CopilotFact[] = [
        {
            label: "Obtenu par",
            value: `${obtainedNames.length}/${totalMembers} membre${totalMembers > 1 ? "s" : ""}`,
        },
        {
            label: "Membres",
            value:
                obtainedNames.length > 0
                    ? truncateText(obtainedNames.join(", "), 160)
                    : "Aucun membre pour l'instant",
        },
    ];
    if (pendingNames.length > 0) {
        facts.push({ label: "En cours", value: truncateText(pendingNames.join(", "), 160) });
    }

    return {
        id: `dofusProgress:dofus:${group.dofus.id}`,
        kind: "dofus",
        domain: "dofusProgress",
        title: truncateText(group.dofus.name, 160) || "Dofus",
        subtitle: truncateText(group.dofus.nameShort, 80) || "Suivi Dofus",
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: dofusHref(guildId, group.dofus.slug),
    };
}

export const dofusProgressTool: CopilotTool = {
    id: "dofusProgress",
    label: "Progression Dofus",
    canRun(ctx) {
        try {
            return (
                ctx?.isAuthenticated === true &&
                ctx?.isMember === true &&
                (ctx?.canViewQuests === true || ctx?.canViewRoster === true)
            );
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
        const baseWhere: Prisma.PlayerDofusProgressWhereInput = {
            profile: profileWhere,
            ...(target
                ? {
                      dofus: {
                          OR: [
                              { name: { contains: target, mode: "insensitive" } },
                              { nameShort: { contains: target, mode: "insensitive" } },
                              { slug: { contains: target, mode: "insensitive" } },
                          ],
                      },
                  }
                : {}),
        };

        let rows: ProgressRow[] = await db.playerDofusProgress.findMany({
            where: baseWhere,
            select: PROGRESS_SELECT,
            orderBy: [{ isObtained: "desc" }, { updatedAt: "desc" }],
            take: limit,
        });

        if (rows.length === 0 && (target || author) && !isSignalAborted(input.signal)) {
            // Repli borné : tolère les accents et fautes simples sur le Dofus ou le pseudo.
            const fallback: ProgressRow[] = await db.playerDofusProgress.findMany({
                where: { profile: { guild: { discordGuildId: guildId }, status: "ACTIVE" } },
                select: PROGRESS_SELECT,
                orderBy: [{ isObtained: "desc" }, { updatedAt: "desc" }],
                take: limit,
            });
            rows = fallback;
        }

        const filtered = rows
            .filter((row) => {
                if (isSignalAborted(input.signal)) return false;
                if (author && !matchesSearchText(author, [row.profile.pseudoDofus, row.profile.discordNickname])) {
                    return false;
                }
                if (
                    target &&
                    !matchesSearchText(target, [row.dofus.name, row.dofus.nameShort, row.dofus.slug])
                ) {
                    return false;
                }
                return true;
            })
            .slice(0, limit);

        if (filtered.length === 0) {
            const detail = target
                ? ` pour « ${truncateText(target, 60)} »`
                : author
                  ? ` pour « ${truncateText(author, 60)} »`
                  : "";
            return {
                cards: [],
                answer: `Aucune progression Dofus trouvée${detail} dans la guilde.`,
                suggestions: [],
            };
        }

        if (author) {
            const cards = filtered.slice(0, limit).map((row) => toMemberCard(row, guildId));
            return {
                answer: `${cards.length} progression${cards.length > 1 ? "s" : ""} Dofus pour « ${truncateText(author, 60)} ».`,
                cards,
                suggestions: [],
            };
        }

        const groups = new Map<string, { dofus: ProgressRow["dofus"]; rows: ProgressRow[] }>();
        for (const row of filtered) {
            const existing = groups.get(row.dofus.id);
            if (existing) existing.rows.push(row);
            else groups.set(row.dofus.id, { dofus: row.dofus, rows: [row] });
        }
        const cards = Array.from(groups.values())
            .slice(0, limit)
            .map((group) => toAggregateCard(group, guildId));
        const label = target ? ` pour « ${truncateText(target, 60)} »` : "";
        return {
            answer: `${cards.length} Dofus suivi${cards.length > 1 ? "s" : ""}${label} dans la guilde.`,
            cards,
            suggestions: [],
        };
    },
};
