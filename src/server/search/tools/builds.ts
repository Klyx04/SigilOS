/**
 * Outil `builds` du copilote de recherche — builds de la galerie de stuff.
 *
 * Source : table `GalleryBuild` (double écrite depuis `UserProfile.dofusBookLinks`),
 * filtrée **côté serveur** par `GuildConfig.id` ET par guilde du profil (`guild.discordGuildId` = `scope.guildId`), profil ACTIF. Les filtres
 * élément / niveau / stats / auteur sont résolus par la logique pure
 * `src/lib/search/build-filters.ts`. Aucune URL externe (Dofusbook) n'est exposée
 * dans les cartes : le lien pointe uniquement vers la galerie interne.
 */
import type { Prisma } from "@prisma/client";
import { getGameDisplayName } from "@/lib/display-name";
import {
    COPILOT_LIMITS,
    type CopilotCard,
    type CopilotFact,
    type SearchElement,
} from "@/lib/search/contract";
import {
    ELEMENT_LABEL,
    LEVEL_TOLERANCE,
    MAX_BUILD_LEVEL,
    MIN_BUILD_LEVEL,
    extractBuildCriteria,
    extractBuildKeyStats,
    getBuildClassInfo,
    rankBuilds,
    type BuildCandidate,
    type BuildKeyStats,
    type BuildSearchCriteria,
} from "@/lib/search/build-filters";
import { db } from "@/lib/prisma";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";
import { resolveGuildConfigId } from "./_helpers";

/** Nombre maximal de builds analysés en mémoire par requête (requête Prisma bornée). */
export const BUILD_SCAN_LIMIT = 200;

const GALLERY_ROUTE_SEGMENT = "galerie-stuff";

const ELEMENT_ICONS: Readonly<Record<Exclude<SearchElement, "multi">, string>> = {
    terre: "/assets/module-succes/terre.png",
    feu: "/assets/module-succes/Intelligence.png",
    eau: "/assets/module-succes/eau.png",
    air: "/assets/module-succes/Agility.png",
};

function formatNumber(value: number): string {
    const rounded = Math.round(value);
    const sign = rounded < 0 ? "-" : "";
    return `${sign}${Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ")}`;
}

function pluralize(count: number, singular: string, plural: string): string {
    return count > 1 ? plural : singular;
}

function describeCriteria(criteria: BuildSearchCriteria): string {
    const parts: string[] = [];
    if (criteria.elements.length > 0) {
        parts.push(criteria.elements.map((element) => ELEMENT_LABEL[element].toLowerCase()).join("/"));
    }
    if (criteria.exactLevel !== null) {
        parts.push(`niveau ${criteria.exactLevel}`);
    } else if (criteria.minLevel !== null && criteria.maxLevel !== null) {
        parts.push(`niveau ${criteria.minLevel}–${criteria.maxLevel}`);
    }
    const classInfo = getBuildClassInfo(criteria.classId);
    if (classInfo) parts.push(classInfo.name);
    if (criteria.author) parts.push(`de ${criteria.author}`);
    return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

function buildFacts(build: BuildCandidate, authorName: string, keyStats: BuildKeyStats): CopilotFact[] {
    const facts: CopilotFact[] = [];

    const paPm: string[] = [];
    if (keyStats.pa !== null) paPm.push(`${formatNumber(keyStats.pa)} PA`);
    if (keyStats.pm !== null) paPm.push(`${formatNumber(keyStats.pm)} PM`);
    if (paPm.length > 0) facts.push({ label: "PA / PM", value: paPm.join(" · ") });

    if (keyStats.dominantElements.length > 0) {
        const top = keyStats.dominantElements.slice(0, 2);
        let value = top
            .map((entry) => `${ELEMENT_LABEL[entry.element]} ${formatNumber(entry.value)}`)
            .join(" · ");
        if (keyStats.dominantElements.length > 2) value += " · …";
        if (top.length === 1) {
            const percent = keyStats.elementPercents[top[0].element];
            if (percent !== undefined) value += ` · ${formatNumber(percent)} % Do ${ELEMENT_LABEL[top[0].element]}`;
        }
        facts.push({ label: keyStats.isMulti ? "Éléments (multi)" : "Élément", value });
    }

    facts.push({ label: "Auteur", value: authorName || "Membre" });

    const votes = Number.isFinite(build.votesCount) ? Math.max(0, Math.floor(Number(build.votesCount))) : 0;
    facts.push({ label: "Votes", value: `${votes} ${pluralize(votes, "vote", "votes")}` });

    return facts.slice(0, COPILOT_LIMITS.factsMax);
}

function buildHref(guildId: string): string {
    // Route réelle de la galerie : la fiche du build s'ouvre dans une modale côté client,
    // il n'existe pas de page dédiée par build dans le dépôt.
    return `/dashboard/${encodeURIComponent(guildId)}/${GALLERY_ROUTE_SEGMENT}`;
}

function toCard(build: BuildCandidate, guildId: string): CopilotCard {
    const authorName = build.authorPseudo || "Membre";
    const keyStats = extractBuildKeyStats(build);

    const subtitleParts: string[] = [];
    if (keyStats.className) subtitleParts.push(keyStats.className);
    if (keyStats.level !== null) subtitleParts.push(`Niveau ${formatNumber(keyStats.level)}`);

    const primaryElement = keyStats.dominantElements[0]?.element;
    const icon = keyStats.classIcon ?? (primaryElement ? ELEMENT_ICONS[primaryElement] : undefined);

    const title = typeof build.name === "string" && build.name.trim() ? build.name.trim() : "Build sans nom";
    const card: CopilotCard = {
        id: `builds:${build.id}`,
        kind: "build",
        domain: "builds",
        title,
        facts: buildFacts(build, authorName, keyStats),
        href: buildHref(guildId),
    };
    if (subtitleParts.length > 0) card.subtitle = subtitleParts.join(" · ");
    if (icon) card.icon = icon;
    return card;
}

function buildEmptySuggestions(criteria: BuildSearchCriteria): string[] {
    const suggestions = new Set<string>(["Voir tous les builds"]);
    if (criteria.minLevel !== null && criteria.maxLevel !== null) {
        const low = Math.max(MIN_BUILD_LEVEL, criteria.minLevel - LEVEL_TOLERANCE);
        const high = Math.min(MAX_BUILD_LEVEL, criteria.maxLevel + LEVEL_TOLERANCE);
        if (low !== criteria.minLevel || high !== criteria.maxLevel) {
            suggestions.add(`Élargir au niveau ${low}–${high}`);
        }
    }
    if (criteria.author) {
        suggestions.add("Chercher dans tous les auteurs");
    } else {
        const classInfo = getBuildClassInfo(criteria.classId);
        if (classInfo) suggestions.add(`Voir les builds ${classInfo.name}`);
    }
    return [...suggestions].slice(0, COPILOT_LIMITS.suggestionsMax);
}

function buildWhere(
    input: CopilotToolInput,
    criteria: BuildSearchCriteria,
    internalGuildId: string,
): Prisma.GalleryBuildWhereInput {
    // Double verrou : `GalleryBuild.guildId` ET la guilde du profil doivent tous deux
    // désigner la guilde de la session. `GalleryBuild.guildId` stocke `GuildConfig.id`,
    // jamais le snowflake Discord.
    const profileWhere: Prisma.UserProfileWhereInput = {
        status: "ACTIVE",
        guild: { discordGuildId: input.scope.guildId },
    };
    if (criteria.author) {
        const authorQuery = criteria.author.slice(0, 80);
        profileWhere.OR = [
            { pseudoDofus: { contains: authorQuery, mode: "insensitive" } },
            { discordNickname: { contains: authorQuery, mode: "insensitive" } },
        ];
    }
    const where: Prisma.GalleryBuildWhereInput = {
        guildId: internalGuildId,
        profile: { is: profileWhere },
    };
    if (criteria.classId) where.classId = criteria.classId;
    return where;
}

function resolveLimit(limit: number): number {
    if (!Number.isFinite(limit)) return COPILOT_LIMITS.perDomainCards;
    return Math.max(0, Math.min(COPILOT_LIMITS.perDomainCards, Math.floor(limit)));
}

async function runBuildsTool(input: CopilotToolInput): Promise<CopilotToolOutput> {
    if (input.signal?.aborted) return { cards: [] };

    const criteria = extractBuildCriteria(input.intent);
    const limit = resolveLimit(input.limit);
    const internalGuildId = await resolveGuildConfigId(input.scope.guildId);
    if (!internalGuildId || input.signal?.aborted) return { cards: [] };
    const where = buildWhere(input, criteria, internalGuildId);

    const rows = await db.galleryBuild.findMany({
        where,
        select: {
            id: true,
            name: true,
            tags: true,
            classId: true,
            previewData: true,
            votesCount: true,
            profile: {
                select: {
                    pseudoDofus: true,
                    discordNickname: true,
                },
            },
        },
        orderBy: [{ votesCount: "desc" }, { updatedAt: "desc" }],
        take: BUILD_SCAN_LIMIT,
    });

    if (input.signal?.aborted) return { cards: [] };

    const candidates: BuildCandidate[] = rows.map((row) => {
        const authorName = getGameDisplayName(row.profile);
        return {
            id: row.id,
            name: row.name,
            tags: row.tags ?? [],
            classId: row.classId,
            previewData: row.previewData,
            votesCount: row.votesCount,
            authorPseudo: authorName,
            authorAliases: [row.profile?.pseudoDofus ?? null, row.profile?.discordNickname ?? null],
        };
    });

    const ranked = rankBuilds(candidates, input.intent);
    const descriptor = describeCriteria(criteria);

    if (ranked.length === 0) {
        return {
            answer: `Aucun build${descriptor} dans la galerie.`,
            cards: [],
            suggestions: buildEmptySuggestions(criteria),
        };
    }

    let topVoted = ranked[0];
    let topVotes = Math.max(0, Math.floor(Number(topVoted.votesCount) || 0));
    for (const build of ranked.slice(1)) {
        const votes = Math.max(0, Math.floor(Number(build.votesCount) || 0));
        if (votes > topVotes) {
            topVoted = build;
            topVotes = votes;
        }
    }

    const buildWord = pluralize(ranked.length, "build", "builds");
    const foundWord = pluralize(ranked.length, "trouvé", "trouvés");
    const topVotesSuffix = topVotes > 0 ? ` (${topVotes} ${pluralize(topVotes, "vote", "votes")})` : "";
    const answer = `${ranked.length} ${buildWord}${descriptor} ${foundWord} — le mieux voté : ${topVoted.name}${topVotesSuffix}`;

    const cards = ranked.slice(0, limit).map((build) => toCard(build, input.scope.guildId));

    return { answer, cards };
}

export const buildsTool: CopilotTool = {
    id: "builds",
    label: "Galerie de stuff",
    canRun(ctx) {
        // `canViewStuffGallery` porte déjà la permission ET le module (getUserContext).
        return ctx?.canViewStuffGallery === true;
    },
    run: runBuildsTool,
};
