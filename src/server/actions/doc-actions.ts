"use server";

import { db } from "@/lib/prisma";
import { getUserContext, ActionResponse } from "@/server/actions/user-actions";
import { revalidatePath } from "next/cache";
import { logger } from "@/lib/logger";
import { docSlugOrFallback } from "@/lib/doc-slug";
import { auth } from "@/auth";
import { rateLimit } from "@/lib/ratelimit";
import { z } from "zod";

// --- TYPES ---

export type DocPageData = {
    id: string;
    slug: string;
    title: string;
    content: string;
    category: string;
    order: number;
    isPublished: boolean;
    accessLevel: "PUBLIC" | "MEMBER" | "ADMIN";
    guildId?: string | null;
    updatedAt: string | null;
    createdAt: string | null;
};

export type CreateDocInput = {
    slug: string;
    title: string;
    content: string;
    category: string;
    order?: number;
    isPublished?: boolean;
    accessLevel?: "PUBLIC" | "MEMBER" | "ADMIN";
    guildId?: string | null;
};

type DocAccessLevel = "PUBLIC" | "MEMBER" | "ADMIN";

const DOC_RATE_WINDOW_MS = 60_000;
const DOC_SAVE_RATE_LIMIT = 20;
const DOC_DELETE_RATE_LIMIT = 20;
const DOC_COVERAGE_RATE_LIMIT = 5;

const docAccessLevelSchema = z.enum(["PUBLIC", "MEMBER", "ADMIN"]);

const saveDocSchema = z.object({
    id: z.string().trim().min(1).max(64).optional(),
    slug: z.string().trim().max(120),
    title: z.string().trim().min(1).max(200),
    content: z.string().max(5_000_000),
    category: z.string().trim().min(1).max(100),
    order: z.number().int().min(-10_000).max(10_000).optional(),
    isPublished: z.boolean().optional(),
    accessLevel: docAccessLevelSchema.optional(),
    guildId: z.string().trim().min(1).max(64).nullable().optional(),
});

const deleteDocSchema = z.object({
    id: z.string().trim().min(1).max(64),
});

/** Aucun paramètre attendu : tout payload inattendu est refusé (fail-closed). */
const createMissingDocsInputSchema = z.object({}).strict();

// --- HELPERS (internes, jamais exportés) ---

/**
 * Un contexte est « membre résolu » uniquement s'il est authentifié, membre,
 * et — quand une guilde est demandée — rattaché à cette guilde précise.
 */
function isResolvedGuildMember(ctx: any, guildId?: string): boolean {
    if (!ctx?.isAuthenticated || !ctx?.isMember) return false;
    if (guildId && ctx.guildId !== guildId) return false;
    return true;
}

/**
 * Accès aux fiches ADMIN : super-admin (God) ou délégation explicite
 * `canViewAdminDocs` (permission `staff:content`). Une permission de tickets
 * ou toute autre permission staff n'ouvre pas la documentation administrateur.
 */
async function canReadAdminDocs(ctx: any): Promise<boolean> {
    if (ctx?.canViewAdminDocs) return true;
    const { isSuperAdmin } = await import("@/server/actions/super-admin-actions");
    return Boolean(await isSuperAdmin());
}

async function allowedLevelsFor(ctx: any, guildId?: string): Promise<DocAccessLevel[]> {
    if (await canReadAdminDocs(ctx)) return ["PUBLIC", "MEMBER", "ADMIN"];
    if (isResolvedGuildMember(ctx, guildId)) return ["PUBLIC", "MEMBER"];
    return ["PUBLIC"];
}

function buildExcerpt(content?: string | null): string {
    return (
        content
            ?.replace(/<[^>]*>/g, " ") // Strip HTML tags
            .replace(/#{1,6}\s/g, "")
            .replace(/(\*\*|__)(.*?)\1/g, "$2")
            .replace(/(\*|_)(.*?)\1/g, "$2")
            .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
            .replace(/`{1,3}[^`]*`{1,3}/g, "")
            .replace(/\n/g, " ")
            .replace(/\s+/g, " ") // Clean up spaces
            .trim()
            .slice(0, 200) || ""
    );
}

/** Slug unique : la base prime, on suffixe `-2`, `-3`… en cas de collision. */
async function resolveUniqueDocSlug(desired: string, excludeId?: string): Promise<string> {
    let slug = desired;
    let suffix = 1;
    while (await db.docPage.findUnique({ where: { slug }, select: { id: true } }).then((existing) => Boolean(existing && existing.id !== excludeId))) {
        suffix += 1;
        slug = `${desired}-${suffix}`;
    }
    return slug;
}

/**
 * Catalogue de secours + base, sans doublon de slug (la base prime).
 * Les lignes non publiées ou hors niveau restent comptées dans `dbSlugs`
 * pour ne jamais révéler une fiche de secours à la place d'une fiche masquée.
 */
async function loadVisibleDocs(guildId: string | undefined, allowedLevels: DocAccessLevel[]) {
    const guildScope: any = guildId
        ? { OR: [{ guildId: null }, { guildId }] }
        : { guildId: null };

    const rows: any[] = (await (db.docPage as any).findMany({
        where: guildScope,
        select: {
            id: true,
            slug: true,
            title: true,
            content: true,
            category: true,
            order: true,
            isPublished: true,
            accessLevel: true,
            guildId: true,
            updatedAt: true,
            createdAt: true,
        },
        orderBy: [
            { category: "asc" },
            { order: "asc" },
        ],
    })) || [];

    const dbSlugs = new Set(rows.map((doc) => doc.slug));
    const visibleDbDocs = rows.filter(
        (doc) => doc.isPublished === true && allowedLevels.includes(doc.accessLevel),
    );

    const { OFFICIAL_DOCS } = await import("@/lib/docs-catalog");
    const catalogDocs = OFFICIAL_DOCS
        .filter((doc) => {
            const level = (doc.accessLevel || "ADMIN") as DocAccessLevel;
            return !dbSlugs.has(doc.slug) && allowedLevels.includes(level);
        })
        .map((doc, index) => ({
            id: `official-${doc.slug}`,
            slug: doc.slug,
            title: doc.title,
            content: doc.content,
            category: doc.category,
            order: index,
            isPublished: true,
            accessLevel: (doc.accessLevel || "ADMIN") as DocAccessLevel,
            guildId: null as string | null,
            updatedAt: null as string | null,
            createdAt: null as string | null,
        }));

    return { visibleDbDocs, catalogDocs };
}

// --- PUBLIC FETCHERS ---

export async function getDocBySlug(slug: string, guildId?: string): Promise<DocPageData | null> {
    try {
        const ctx = await getUserContext(guildId);
        let doc: any = await (db.docPage as any).findUnique({
            where: { slug }
        });

        if (!doc) {
            const { OFFICIAL_DOCS } = await import("@/lib/docs-catalog");
            const official = OFFICIAL_DOCS.find((d) => d.slug === slug);
            if (official) {
                doc = {
                    id: "official-" + official.slug,
                    slug: official.slug,
                    title: official.title,
                    content: official.content,
                    category: official.category,
                    order: 0,
                    isPublished: true,
                    accessLevel: official.accessLevel || "ADMIN",
                    guildId: null,
                    updatedAt: null,
                    createdAt: null,
                };
            }
        }

        if (!doc || !doc.isPublished) return null;

        const accessLevel = (doc.accessLevel || "ADMIN") as DocAccessLevel;

        // RBAC Check (Admin pages) : God ou `canViewAdminDocs` uniquement.
        if (accessLevel === "ADMIN") {
            const { isSuperAdmin } = await import("@/server/actions/super-admin-actions");
            const isGod = await isSuperAdmin();
            if (!isGod && !ctx?.canViewAdminDocs) return null;
        }

        // RBAC Check (Member pages) : membre authentifié et rattaché à la guilde demandée.
        if (accessLevel === "MEMBER") {
            if (!isResolvedGuildMember(ctx, guildId)) return null;
        }

        if (accessLevel !== "PUBLIC" && accessLevel !== "ADMIN" && accessLevel !== "MEMBER") {
            // Niveau inconnu : refus par défaut.
            return null;
        }

        // Guild Isolation Check
        if (doc.guildId && doc.guildId !== guildId) return null;

        return {
            id: doc.id,
            slug: doc.slug,
            title: doc.title,
            content: doc.content,
            category: doc.category,
            order: doc.order,
            isPublished: doc.isPublished,
            accessLevel,
            guildId: doc.guildId,
            updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
            createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
        };
    } catch (error) {
        logger.error("Error fetching doc:", error);
        return null;
    }
}

export async function getAllDocs(guildId?: string): Promise<Omit<DocPageData, "content" | "updatedAt" | "createdAt">[]> {
    try {
        const ctx = await getUserContext(guildId);
        const allowedLevels = await allowedLevelsFor(ctx, guildId);
        const { visibleDbDocs, catalogDocs } = await loadVisibleDocs(guildId, allowedLevels);

        const dbItems = visibleDbDocs.map((doc: any) => ({
            id: doc.id,
            slug: doc.slug,
            title: doc.title,
            category: doc.category,
            order: doc.order,
            isPublished: doc.isPublished,
            accessLevel: doc.accessLevel,
            guildId: doc.guildId,
        }));

        const catalogItems = catalogDocs.map((doc) => ({
            id: doc.id,
            slug: doc.slug,
            title: doc.title,
            category: doc.category,
            order: doc.order,
            isPublished: doc.isPublished,
            accessLevel: doc.accessLevel,
            guildId: doc.guildId,
        }));

        return [...dbItems, ...catalogItems].sort(
            (a, b) =>
                String(a.category).localeCompare(String(b.category), "fr") ||
                a.order - b.order ||
                String(a.title).localeCompare(String(b.title), "fr"),
        );
    } catch (error) {
        logger.error("Error fetching all docs", { error, guildId });
        return [];
    }
}

// Optimized for search (lightweight but deep)
export async function getSearchableDocs(guildId?: string) {
    try {
        const ctx = await getUserContext(guildId);
        const allowedLevels = await allowedLevelsFor(ctx, guildId);
        const { visibleDbDocs, catalogDocs } = await loadVisibleDocs(guildId, allowedLevels);

        const dbItems = visibleDbDocs.map((doc: any) => ({
            title: doc.title,
            slug: doc.slug,
            category: doc.category,
            excerpt: buildExcerpt(doc.content),
        }));

        const catalogItems = catalogDocs.map((doc) => ({
            title: doc.title,
            slug: doc.slug,
            category: doc.category,
            excerpt: buildExcerpt(doc.content),
        }));

        return [...dbItems, ...catalogItems].sort((a, b) =>
            String(a.title).localeCompare(String(b.title), "fr"),
        );
    } catch (error) {
        logger.error("Error fetching searchable docs:", error);
        return [];
    }
}

// --- ADMIN ACTIONS ---

export async function saveDoc(data: CreateDocInput & { id?: string }): Promise<ActionResponse<DocPageData>> {
    const { isSuperAdmin, canAccessBrick } = await import("@/server/actions/super-admin-actions");
    const isAdmin = await isSuperAdmin();
    const isBrick = await canAccessBrick("docs");
    if (!isAdmin && !isBrick) return { success: false, error: "Unauthorized: Admins only" };
    const isSubGod = !isAdmin && isBrick;

    const parsed = saveDocSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: "Données invalides" };
    }
    data = parsed.data;

    const session = await auth();
    const limited = await rateLimit(
        `docs:save:${session?.user?.id ?? "system"}`,
        DOC_SAVE_RATE_LIMIT,
        DOC_RATE_WINDOW_MS,
    );
    if (!limited.success) {
        return { success: false, error: "Trop de requêtes. Réessaie dans une minute." };
    }

    // 🔒 La démo PUBLIQUE de la documentation n'existe plus : tout niveau autre
    // qu'ADMIN est ramené à MEMBER (le staff seul garde ADMIN). Le défaut Prisma
    // `PUBLIC` reste à migrer (hors lot : migration interdite ici).
    if (data.accessLevel !== "ADMIN") data.accessLevel = "MEMBER";

    const { sanitizeHtml } = await import("@/lib/security");

    // Sanitize content (allow rich HTML but strip scripts)
    const sanitizedContent = sanitizeHtml(data.content, 5000000, false) || "";

    try {
        let doc: any;
        if (data.id) {
            // Update — le slug est recalculé depuis le titre et dédoublonné
            // hors de la fiche courante (jamais de collision unique constraint).
            const desired = docSlugOrFallback((data.slug ?? "").trim() || data.title);
            const slug = await resolveUniqueDocSlug(desired, data.id);
            doc = await (db.docPage as any).update({
                where: { id: data.id },
                data: {
                    slug,
                    title: data.title,
                    content: sanitizedContent,
                    category: data.category,
                    order: data.order ?? 0,
                    isPublished: data.isPublished ?? true,
                    // 🔒 Défaut **MEMBER**, pas PUBLIC (10/12/2026) : la doc est réservée aux
                    // membres de guildes — `/docs` exige une session *et* une guilde. Une fiche
                    // créée sans niveau explicite ne doit pas atterrir sur le niveau le plus large.
                    accessLevel: data.accessLevel || "MEMBER",
                    guildId: data.guildId
                }
            });
        } else {
            // Create — le slug se déduit du titre et une collision est suffixée
            // (`-2`, `-3`…) au lieu de renvoyer une erreur à l'auteur.
            const desired = docSlugOrFallback((data.slug ?? "").trim() || data.title);
            const slug = await resolveUniqueDocSlug(desired);

            doc = await (db.docPage as any).create({
                data: {
                    slug,
                    title: data.title,
                    content: sanitizedContent,
                    category: data.category,
                    order: data.order ?? 0,
                    isPublished: data.isPublished ?? true,
                    accessLevel: data.accessLevel || "MEMBER",
                    guildId: data.guildId
                }
            });
        }

        if (isSubGod) {
            const { createGodAuditLog } = await import("@/server/actions/audit-actions");
            await createGodAuditLog({
                action: "GOD_DOC_UPDATE",
                targetType: "DATA_SYNC",
                targetId: String(doc?.id ?? ""),
                metadata: { op: data.id ? "update-doc" : "create-doc", slug: doc?.slug },
            });
        }
        revalidatePath("/docs");
        revalidatePath(`/docs/${doc.slug}`);
        return { success: true, data: doc as unknown as DocPageData };

    } catch (error) {
        logger.error("Error saving doc:", error);
        return { success: false, error: "Database error" };
    }
}

export async function deleteDoc(id: string): Promise<ActionResponse<void>> {
    const { isSuperAdmin, canAccessBrick } = await import("@/server/actions/super-admin-actions");
    const isAdmin = await isSuperAdmin();
    const isBrick = await canAccessBrick("docs");
    if (!isAdmin && !isBrick) return { success: false, error: "Unauthorized" };

    const parsed = deleteDocSchema.safeParse({ id });
    if (!parsed.success) {
        return { success: false, error: "Identifiant invalide" };
    }

    const session = await auth();
    const limited = await rateLimit(
        `docs:delete:${session?.user?.id ?? "system"}`,
        DOC_DELETE_RATE_LIMIT,
        DOC_RATE_WINDOW_MS,
    );
    if (!limited.success) {
        return { success: false, error: "Trop de requêtes. Réessaie dans une minute." };
    }

    try {
        await db.docPage.delete({ where: { id: parsed.data.id } });
        if (!isAdmin) {
            const { createGodAuditLog } = await import("@/server/actions/audit-actions");
            await createGodAuditLog({
                action: "GOD_DOC_UPDATE",
                targetType: "DATA_SYNC",
                targetId: parsed.data.id,
                metadata: { op: "delete-doc" },
            });
        }
        revalidatePath("/docs");
        return { success: true };
    } catch (error) {
        return { success: false, error: "Failed to delete" };
    }
}

// Admin Fetcher (Gets unpublished too)
export async function getAdminDocs(): Promise<DocPageData[]> {
    const { isSuperAdmin, canAccessBrick } = await import("@/server/actions/super-admin-actions");
    const isAdmin = await isSuperAdmin();
    // P2 — même gate que la page /god/docs : un sous-god avec la brique "docs" liste aussi.
    if (!isAdmin && !(await canAccessBrick("docs"))) return [];

    const docs = await (db.docPage as any).findMany({
        orderBy: [
            { category: 'asc' },
            { order: 'asc' }
        ]
    });

    return docs as DocPageData[];
}

/**
 * Crée les pages de couverture manquantes « un module = une fiche »
 * (`MODULE_DOC_COVERAGE`) — création **seule** : un slug existant n'est
 * jamais touché (ni écrasé, ni republié). Idempotente : rejouable sans effet.
 */
export async function createMissingModuleDocsAction(input?: unknown): Promise<ActionResponse<{ created: string[] }>> {
    const { isSuperAdmin, canAccessBrick } = await import("@/server/actions/super-admin-actions");
    const isAdmin = await isSuperAdmin();
    const isBrick = await canAccessBrick("docs");
    if (!isAdmin && !isBrick) return { success: false, error: "Non autorisé" };

    if (!createMissingDocsInputSchema.safeParse(input ?? {}).success) {
        return { success: false, error: "Données invalides" };
    }
    const session = await auth();
    const limited = await rateLimit(
        `docs:coverage:${session?.user?.id ?? "system"}`,
        DOC_COVERAGE_RATE_LIMIT,
        DOC_RATE_WINDOW_MS,
    );
    if (!limited.success) return { success: false, error: "Trop de requêtes. Réessaie dans une minute." };

    try {
        const { missingModuleDocSlugs, missingDocStarterContent } = await import("@/lib/docs-modules");
        const { moduleLabel } = await import("@/lib/module-catalog");
        const { sanitizeHtml } = await import("@/lib/security");

        const existing = await (db.docPage as any).findMany({ select: { slug: true } });
        const missing = missingModuleDocSlugs(existing.map((d: any) => d.slug));

        const created: string[] = [];
        for (const page of missing) {
            const already = await (db.docPage as any).findUnique({
                where: { slug: page.slug },
                select: { id: true },
            });
            if (already) continue;
            await (db.docPage as any).create({
                data: {
                    slug: page.slug,
                    title: page.title,
                    content: sanitizeHtml(
                        missingDocStarterContent(page.title, moduleLabel(page.moduleKey), page.scope),
                        5000000,
                        false
                    ) || "",
                    category: page.category,
                    order: 0,
                    isPublished: true,
                    accessLevel: page.accessLevel,
                    guildId: null,
                },
            });
            created.push(page.slug);
        }

        if (!isAdmin) {
            const { createGodAuditLog } = await import("@/server/actions/audit-actions");
            await createGodAuditLog({
                action: "GOD_DOC_UPDATE",
                targetType: "DATA_SYNC",
                targetId: "missing-module-docs",
                metadata: { op: "create-missing-docs", created },
            });
        }
        revalidatePath("/docs");
        revalidatePath("/god/docs");
        logger.info(`[DOCS] Pages de couverture créées : ${created.length}`, { created });

        return { success: true, data: { created } };
    } catch (error) {
        logger.error("Error creating missing module docs:", error);
        return { success: false, error: "Erreur lors de la création des pages manquantes" };
    }
}
