/**
 * Outil `members` du copilote : membres actifs de la guilde courante.
 *
 * Garde : `canViewRoster` (fail-closed). La requête est toujours scopée par
 * `scope.guildId` (jamais le texte), le `select` est minimal (aucun e-mail ni
 * identifiant Discord/snowflake) et `take` est borné. Les filtres qui ne
 * peuvent pas s'exprimer en SQL simple (classe accentuée, staff via rôles
 * persistés, doyenneté) s'appliquent en mémoire sur un lot borné.
 */
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import { formatParisYmd } from "@/lib/search/intent";
import { FRENCH_STOPWORDS, normalizeSearchText, tokenizeSearchText } from "@/lib/search/normalize";
import { db } from "@/lib/prisma";
import { getDisplayName } from "@/lib/display-name";
import { hasStaffPermission } from "@/lib/permissions";
import { buildProfileHref } from "@/lib/profile-slug";
import type { UserContext } from "@/server/actions/user-actions";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

/** Plafond du lot lu en mémoire quand un filtre non SQL est demandé. */
export const MEMBERS_SCAN_TAKE = 200;

type MemberRoleGrant = {
    role: {
        label: string;
        permissions: string[];
    };
};

type MemberRow = {
    id: string;
    userId: string;
    pseudoDofus: string | null;
    discordNickname: string | null;
    classe: string | null;
    guildJoinedAt: Date | null;
    discordJoinedAt: Date | null;
    createdAt: Date;
    /** Chargé uniquement pour une recherche staff par un profil habilité. */
    roleGrants?: MemberRoleGrant[];
};

type EnrichedMember = {
    row: MemberRow;
    staffLabels: string[];
    isOwner: boolean;
    isStaff: boolean;
    entryDate: Date;
};

const STAFF_QUERY_WORDS = ["staff", "admin", "administrateur", "moderation", "moderateur", "moderatrice", "equipe"];
const DOYEN_QUERY_WORDS = ["doyen", "doyenne", "ancien", "ancienne", "anciennete"];

const MEMBER_NAME_EXCLUDED: ReadonlySet<string> = new Set(
    [
        ...FRENCH_STOPWORDS,
        "membre",
        "membres",
        "staff",
        "equipe",
        "roster",
        "annuaire",
        "doyen",
        "doyenne",
        "ancien",
        "ancienne",
        "anciennete",
        "classe",
        "niveau",
        "niv",
        "lvl",
        "level",
        "cherche",
        "chercher",
        "trouve",
        "trouver",
        "montre",
        "montrer",
        "voir",
        "liste",
        "lister",
        "joueur",
        "joueurs",
        "pseudo",
        "pseudos",
        "guilde",
        "guild",
        "admin",
        "administrateur",
        "moderation",
        "moderateur",
        "moderatrice",
    ]
        .map((word) => normalizeSearchText(word))
        .filter(Boolean),
);

function canRun(ctx: UserContext): boolean {
    return ctx.isAuthenticated === true && ctx.isMember === true && ctx.canViewRoster === true;
}

/**
 * Les rôles staff (droits persistés, propriétaire) ne sont cherchables que par
 * un profil déjà habilité à gérer les membres ou le RBAC : un simple membre ne
 * peut pas énumérer le staff via le copilote.
 */
function canSeeStaffRoles(ctx: UserContext): boolean {
    if (!canRun(ctx)) return false;
    return ctx.isAdmin === true || ctx.canManageMembers === true || ctx.canManageRBAC === true;
}

function safeLimit(limit: number): number {
    if (!Number.isFinite(limit)) return 0;
    return Math.max(0, Math.min(Math.trunc(limit), COPILOT_LIMITS.perDomainCards));
}

function isStaffQuery(intent: { rawQuery: string; normalizedQuery: string }): boolean {
    const tokens = tokenizeSearchText(intent.rawQuery);
    if (tokens.some((token) => STAFF_QUERY_WORDS.includes(token))) return true;
    return intent.normalizedQuery.includes("membre du staff") || intent.normalizedQuery.includes("membre de l equipe");
}

function isDoyenQuery(intent: { rawQuery: string; normalizedQuery: string }): boolean {
    const tokens = tokenizeSearchText(intent.rawQuery);
    if (tokens.some((token) => DOYEN_QUERY_WORDS.includes(token))) return true;
    return (
        intent.normalizedQuery.includes("plus ancien") ||
        intent.normalizedQuery.includes("plus vieux") ||
        intent.normalizedQuery.includes("le plus vieux")
    );
}

function extractNameTokens(intent: {
    rawQuery: string;
    filters: { author?: string; className?: string; elements?: string[] };
}): string[] {
    if (intent.filters.author) return [intent.filters.author];
    const rawParts = intent.rawQuery.match(/[\p{L}\p{N}_-]+/gu) ?? [];
    const excluded = new Set<string>(MEMBER_NAME_EXCLUDED);
    if (intent.filters.className) excluded.add(normalizeSearchText(intent.filters.className));
    for (const element of intent.filters.elements ?? []) excluded.add(normalizeSearchText(element));

    const tokens: string[] = [];
    for (const part of rawParts) {
        const normalized = normalizeSearchText(part);
        if (!normalized || excluded.has(normalized) || /^\d+$/.test(normalized)) continue;
        tokens.push(part);
        if (tokens.length >= 3) break;
    }
    return tokens;
}

function toValidDate(value: unknown): Date | null {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    if (typeof value === "string" && value.trim()) {
        const parsed = new Date(value);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return null;
}

function resolveEntryDate(row: MemberRow): Date {
    return (
        toValidDate(row.guildJoinedAt) ??
        toValidDate(row.discordJoinedAt) ??
        toValidDate(row.createdAt) ??
        new Date(0)
    );
}

function staffLabelsFor(row: MemberRow): string[] {
    const labels: string[] = [];
    for (const grant of row.roleGrants ?? []) {
        const permissions = grant.role?.permissions;
        if (hasStaffPermission(permissions)) {
            const label = grant.role?.label;
            if (label) labels.push(label);
        }
    }
    return [...new Set(labels)];
}

function buildFacts(member: EnrichedMember, doyenQuery: boolean): CopilotFact[] {
    const row = member.row;
    const facts: CopilotFact[] = [];

    if (member.isOwner) {
        facts.push({ label: "Rôle", value: "Propriétaire" });
    } else if (member.staffLabels.length > 0) {
        facts.push({ label: "Rôle", value: member.staffLabels[0] });
    }
    if (row.classe) facts.push({ label: "Classe", value: row.classe });
    if (doyenQuery) facts.push({ label: "Arrivée", value: formatParisYmd(member.entryDate) });

    if (facts.length < 2) {
        if (row.pseudoDofus) facts.push({ label: "Pseudo Dofus", value: row.pseudoDofus });
    }
    if (facts.length < 2) facts.push({ label: "Statut", value: "Membre actif" });
    if (facts.length < 2) facts.push({ label: "Arrivée", value: formatParisYmd(member.entryDate) });

    return facts.slice(0, COPILOT_LIMITS.factsMax);
}

export const membersTool: CopilotTool = {
    id: "members",
    label: "Membres",

    canRun,

    async run({ intent, scope, limit }: CopilotToolInput): Promise<CopilotToolOutput> {
        if (!canRun(scope.ctx)) return { cards: [] };
        const maxCards = safeLimit(limit);
        if (maxCards === 0) return { cards: [] };

        const wantsStaff = isStaffQuery(intent);
        if (wantsStaff && !canSeeStaffRoles(scope.ctx)) return { cards: [] };
        const staffQuery = wantsStaff;
        const doyenQuery = isDoyenQuery(intent);
        const className = intent.filters.className;
        const needsInMemory = staffQuery || doyenQuery || Boolean(className);
        const nameTokens = extractNameTokens(intent);

        const where: {
            guild: { discordGuildId: string };
            status: "ACTIVE";
            OR?: Array<
                | { discordNickname: { contains: string; mode: "insensitive" } }
                | { pseudoDofus: { contains: string; mode: "insensitive" } }
                | { ankamaId: { contains: string; mode: "insensitive" } }
            >;
        } = {
            guild: { discordGuildId: scope.guildId },
            status: "ACTIVE",
        };
        if (nameTokens.length > 0) {
            where.OR = nameTokens.flatMap((term) => [
                { discordNickname: { contains: term, mode: "insensitive" as const } },
                { pseudoDofus: { contains: term, mode: "insensitive" as const } },
                { ankamaId: { contains: term, mode: "insensitive" as const } },
            ]);
        }

        let ownerId: string | null = null;
        if (staffQuery) {
            const guildConfig = await db.guildConfig.findUnique({
                where: { discordGuildId: scope.guildId },
                select: { ownerId: true },
            });
            ownerId = typeof guildConfig?.ownerId === "string" ? guildConfig.ownerId : null;
        }

        const now = new Date();
        const rows = (await db.userProfile.findMany({
            where,
            select: {
                id: true,
                userId: true,
                pseudoDofus: true,
                discordNickname: true,
                classe: true,
                guildJoinedAt: true,
                discordJoinedAt: true,
                createdAt: true,
                ...(staffQuery
                    ? {
                          roleGrants: {
                              where: {
                                  revokedAt: null,
                                  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                              },
                              select: {
                                  role: {
                                      select: {
                                          label: true,
                                          permissions: true,
                                      },
                                  },
                              },
                          },
                      }
                    : {}),
            },
            take: needsInMemory ? MEMBERS_SCAN_TAKE : maxCards,
            orderBy: needsInMemory ? { createdAt: "asc" } : { discordNickname: "asc" },
        })) as unknown as MemberRow[];

        let enriched: EnrichedMember[] = rows.map((row) => {
            const staffLabels = staffLabelsFor(row);
            const isOwner = ownerId !== null && row.userId === ownerId;
            return {
                row,
                staffLabels,
                isOwner,
                isStaff: isOwner || staffLabels.length > 0,
                entryDate: resolveEntryDate(row),
            };
        });

        if (staffQuery) enriched = enriched.filter((member) => member.isStaff);
        if (className) {
            const target = normalizeSearchText(className);
            enriched = enriched.filter(
                (member) => member.row.classe !== null && normalizeSearchText(member.row.classe) === target,
            );
        }
        if (doyenQuery) {
            enriched.sort((left, right) => {
                const delta = left.entryDate.getTime() - right.entryDate.getTime();
                if (delta !== 0) return delta;
                return left.row.id.localeCompare(right.row.id);
            });
        }

        const limited = enriched.slice(0, maxCards);
        const cards: CopilotCard[] = limited.map((member) => {
            const row = member.row;
            const title = getDisplayName(row);
            const subtitle = row.pseudoDofus ? `Pseudo Dofus : ${row.pseudoDofus}` : "Membre de guilde";
            return {
                id: `member:${row.id}`,
                kind: "member",
                domain: "members",
                title,
                subtitle,
                facts: buildFacts(member, doyenQuery),
                href: buildProfileHref(scope.guildId, row),
            };
        });

        if (cards.length === 0) return { cards: [] };

        const pluralSuffix = cards.length > 1 ? "s" : "";
        let answer: string;
        if (doyenQuery) {
            answer = `Le doyen de la guilde est ${cards[0].title}.`;
        } else if (staffQuery) {
            answer = `${cards.length} membre${pluralSuffix} du staff trouvé${pluralSuffix}.`;
        } else {
            answer = `${cards.length} membre${pluralSuffix} trouvé${pluralSuffix}.`;
        }
        return { answer, cards };
    },
};
