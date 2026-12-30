/**
 * Outil copilote `docs` — documentation officielle (`OFFICIAL_DOCS`) et pages
 * `DocPage` publiées de la guilde ou globales.
 *
 * Fail-closed : `canRun` exige `canViewDocs`. Les fiches `ADMIN` ne sont
 * chargées et retournées que si `canViewAdminDocs` est vrai. La base prime sur
 * le catalogue officiel pour un même slug (une fiche masquée en base masque
 * aussi son secours catalogue).
 */
import type { CopilotCard, CopilotFact } from "@/lib/search/contract";
import { OFFICIAL_DOCS } from "@/lib/docs-catalog";
import { db } from "@/lib/prisma";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";
import type { UserContext } from "@/server/actions/user-actions";
import {
    clampLimit,
    isInternalHref,
    resolveSearchTerm,
    sanitizeText,
    scoreSearch,
    stripHtmlToText,
    truncateText,
} from "./_helpers";

type DocAccess = "PUBLIC" | "MEMBER" | "ADMIN";

type DocCandidate = {
    slug: string;
    title: string;
    category: string;
    accessLevel: DocAccess;
    content: string;
    order: number;
};

const ACCESS_LABELS: Record<DocAccess, string> = {
    PUBLIC: "Public",
    MEMBER: "Membre",
    ADMIN: "Administrateur",
};

function isDocAccess(value: unknown): value is DocAccess {
    return value === "PUBLIC" || value === "MEMBER" || value === "ADMIN";
}

function excerptAround(plainText: string, query: string, max: number): string {
    const clean = truncateText(sanitizeText(plainText, 20_000), 20_000);
    if (!clean) return "";
    const rawNeedle = query.trim().toLowerCase();
    let start = 0;
    if (rawNeedle) {
        const direct = clean.toLowerCase().indexOf(rawNeedle);
        if (direct > 40) start = direct - 40;
    }
    return truncateText(clean.slice(start, start + max * 2), max);
}

export const docsTool: CopilotTool = {
    id: "docs",
    label: "Documentation",
    canRun(ctx: UserContext): boolean {
        return Boolean(ctx?.isAuthenticated && ctx.canViewDocs);
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        const { intent, scope, limit } = input;
        const term = resolveSearchTerm(intent);
        if (!term || !scope?.guildId) return { cards: [] };
        const ctx = scope.ctx;
        if (ctx?.canViewDocs !== true) return { cards: [] };

        const allowedLevels: DocAccess[] =
            ctx.canViewAdminDocs === true ? ["PUBLIC", "MEMBER", "ADMIN"] : ["PUBLIC", "MEMBER"];
        const guildScope = { OR: [{ guildId: null }, { guildId: scope.guildId }] };

        const visibleWhere = {
            ...guildScope,
            isPublished: true,
            accessLevel: { in: allowedLevels },
        };
        // Contenu jamais chargé en masse (jusqu'à 5 Mo par fiche) : on ne lit que les
        // métadonnées, puis au plus 5 contenus correspondant au terme via SQL borné.
        const [dbMetaRows, contentRows, allScopedSlugs] = await Promise.all([
            db.docPage.findMany({
                where: visibleWhere,
                select: {
                    slug: true,
                    title: true,
                    category: true,
                    accessLevel: true,
                    isPublished: true,
                    order: true,
                },
                orderBy: [{ category: "asc" }, { order: "asc" }],
                take: 500,
            }),
            db.docPage.findMany({
                where: {
                    ...visibleWhere,
                    content: { contains: term, mode: "insensitive" },
                },
                select: { slug: true, content: true },
                take: 5,
            }),
            db.docPage.findMany({
                where: guildScope,
                select: { slug: true },
                take: 1000,
            }),
        ]);

        const contentBySlug = new Map(contentRows.map((row) => [row.slug, row.content]));
        const dbSlugs = new Set(allScopedSlugs.map((row) => row.slug));
        const dbCandidates: DocCandidate[] = dbMetaRows
            .filter((row) => row.isPublished === true && isDocAccess(row.accessLevel) && allowedLevels.includes(row.accessLevel))
            .map((row) => ({
                slug: row.slug,
                title: row.title,
                category: row.category,
                accessLevel: row.accessLevel as DocAccess,
                content: contentBySlug.get(row.slug) ?? "",
                order: row.order,
            }));

        const catalogCandidates: DocCandidate[] = OFFICIAL_DOCS.filter((doc) => {
            const level: DocAccess = isDocAccess(doc.accessLevel) ? doc.accessLevel : "ADMIN";
            return !dbSlugs.has(doc.slug) && allowedLevels.includes(level);
        }).map((doc, index) => ({
            slug: doc.slug,
            title: doc.title,
            category: doc.category,
            accessLevel: isDocAccess(doc.accessLevel) ? doc.accessLevel : "ADMIN",
            content: doc.content,
            order: index,
        }));

        const candidates = [...dbCandidates, ...catalogCandidates];
        const scored = candidates
            .map((doc) => {
                const plain = stripHtmlToText(doc.content, 20_000);
                const score = Math.max(
                    scoreSearch(doc.title, term),
                    scoreSearch(doc.category, term) * 0.95,
                    // Le contenu peut être long : on borne l'entrée avant normalisation.
                    scoreSearch(plain.slice(0, 20_000), term) * 0.9,
                );
                return { doc, plain, score };
            })
            .filter((entry) => entry.score > 0)
            .sort((a, b) => b.score - a.score || a.doc.title.localeCompare(b.doc.title, "fr"));

        const maxCards = clampLimit(limit);
        const cards: CopilotCard[] = [];
        const seen = new Set<string>();
        for (const { doc, plain } of scored) {
            if (seen.has(doc.slug)) continue;
            seen.add(doc.slug);
            const slugPath = doc.slug.replace(/[^a-zA-Z0-9/_-]/g, "");
            if (!slugPath) continue;
            const href = `/docs/${slugPath}`;
            const category = sanitizeText(doc.category, 80);
            const excerpt = excerptAround(plain, term, 160);
            const facts: CopilotFact[] = [
                { label: "Catégorie", value: category || "Documentation" },
                { label: "Accès", value: ACCESS_LABELS[doc.accessLevel] },
            ];
            if (excerpt) facts.push({ label: "Extrait", value: excerpt });
            cards.push({
                id: `doc:${truncateText(sanitizeText(doc.slug, 80), 80)}`,
                kind: "doc",
                domain: "docs",
                title: truncateText(sanitizeText(doc.title, 120), 120),
                subtitle: category || "Documentation",
                facts: facts.slice(0, 4),
                href: isInternalHref(href) ? href : "/docs",
            });
            if (cards.length >= maxCards) break;
        }

        if (cards.length === 0) return { cards: [] };
        return {
            answer:
                cards.length === 1
                    ? `Guide trouvé — ${cards[0].title} (${cards[0].subtitle}).`
                    : `${cards.length} guides trouvés — ${cards[0].title}.`,
            cards,
        };
    },
};
