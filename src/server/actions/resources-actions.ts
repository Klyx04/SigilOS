"use server";

import { db } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { isSuperAdmin } from "./super-admin-actions";
import { logger } from "@/lib/logger";
import { sanitizeHtml } from "@/lib/security";
import { auth } from "@/auth";

// ─── Guards ────────────────────────────────────────────────────────────────────

/**
 * Gestion des liens/catégories/créateurs : **God uniquement** (10/10/2026, décision
 * propriétaire — fin de la délégation #127 aux officiers : la permission
 * `resources:manage` (« Gérer les Ressources ») n'existe plus). Les guildes voient
 * la page Ressources en **lecture seule** ; toute écriture passe par la page God.
 */
async function requireResourcesManage(guildId: string): Promise<void> {
    const session = await auth();
    if (!session?.user?.id) throw new Error("Non authentifié");
    const superAdmin = await isSuperAdmin();
    if (!superAdmin) {
        throw new Error("Accès refusé : la gestion des ressources se fait côté God");
    }
}

// ─── Sélection officielle (seed God additif) ──────────────────────────────────

const CURATED_LINK_CATEGORIES = [
    {
        label: "Référence & Quêtes",
        color: "#10b981",
        order: 0,
        links: [
            { title: "Dofus Pour Les Noobs", description: "Le wiki de référence pour toutes les quêtes et donjons", url: "https://www.dofuspourlesnoobs.com", emoji: "📖" },
            { title: "DofusDB", description: "Base complète pour objets, monstres, recettes et quêtes", url: "https://dofusdb.fr/", emoji: "📚" },
            { title: "Metamob", description: "Outil indispensable pour l'Éternelle Moisson (Ocre)", url: "https://www.metamob.fr/", emoji: "🐙" },
            { title: "Barbofus", description: "Aides, quêtes et outils pratiques", url: "https://barbofus.com/", emoji: "🧔" },
            { title: "Doflinks", description: "Annuaire des outils et sites Dofus", url: "https://doflinks.fr/", emoji: "🔗" },
        ],
    },
    {
        label: "Builds & Solveurs",
        color: "#a855f7",
        order: 1,
        links: [
            { title: "DofusRoom & Insight", description: "Calculateur de builds avancé et statistiques PvP", url: "https://www.dofusroom.com/insightroom", emoji: "📈" },
            { title: "DofusBook", description: "Simulateur d'équipement et de stuff complet", url: "https://www.dofusbook.net", emoji: "⚔️" },
            { title: "Comte Harebourg", description: "Solveurs tactiques et mini-jeux Dofus", url: "https://www.comteharebourg.com/", emoji: "🦉" },
        ],
    },
    {
        label: "Économie, FM & Élevage",
        color: "#f59e0b",
        order: 2,
        links: [
            { title: "Dofocus", description: "Simulateur et calcul du coefficient de brisage des objets", url: "https://dofocus.fr/guide", emoji: "💥" },
            { title: "Dofus Élevage", description: "Généalogie, cycles de gestation et gestion d'enclos", url: "https://dofuselevage.fr/guide", emoji: "🐴" },
            { title: "Huzounet", description: "Outils de forgemagie, rentabilité et élevage", url: "https://huzounet.fr/", emoji: "🔨" },
            { title: "Dofus-Map", description: "Carte interactive des nœuds de récolte par métier", url: "https://dofus-map.com", emoji: "🗺️" },
            { title: "XP Familiers", description: "Tableau détaillé de l'expérience des familiers", url: "https://www.dofustool.com/tableau-xp-familier-dofus/", emoji: "🐾" },
        ],
    },
    {
        label: "Officiel Ankama",
        color: "#ef4444",
        order: 3,
        links: [
            { title: "Site Officiel Dofus", description: "Portail officiel du jeu et de la communauté", url: "https://www.dofus.com/fr", emoji: "🌐", isOfficial: true },
            { title: "Ankama Forum (Discord)", description: "Rejoins le Discord officiel Dofus pour les annonces", url: "https://discord.gg/dofus", emoji: "💬", isOfficial: true },
        ],
    },
] as const;

const CURATED_CREATORS = [
    { name: "Huzounet", role: "Streamer & créateur Dofus", youtube: "https://www.youtube.com/@Huzounet", twitch: "https://www.twitch.tv/huzounet", handle: "huzounet", color: "#f59e0b" },
    { name: "Skyzio", role: "Streamer & créateur Dofus", youtube: "https://www.youtube.com/@Skyzio", twitch: "https://www.twitch.tv/skyziotv", handle: "skyziotv", color: "#3b82f6" },
    { name: "Laniyelle", role: "Créatrice Dofus", youtube: "https://www.youtube.com/@Laniyelle", twitch: "https://www.twitch.tv/laniyelle", handle: "laniyelle", color: "#ec4899" },
    { name: "BarbeDouce", role: "Créateur Dofus", youtube: "https://www.youtube.com/@BarbeDouce-YT", twitch: "https://www.twitch.tv/barbe___douce", handle: "barbe___douce", color: "#10b981" },
    { name: "SAPEUH", role: "Créateur Dofus", youtube: "https://www.youtube.com/@SAPEUH1", twitch: "https://www.twitch.tv/sapeuh", handle: "sapeuh", color: "#8b5cf6" },
    { name: "Liche", role: "Créateur Dofus", youtube: "https://www.youtube.com/@Liche_fr", twitch: "https://www.twitch.tv/lichefr", handle: "liche", color: "#ef4444" },
    { name: "Gryfox", role: "Créateur Dofus · PvP, Forgemagie, PvM", youtube: "https://www.youtube.com/@Gryfox", twitch: "https://www.twitch.tv/gryfoxgaming", handle: "gryfox", color: "#f97316" },
    { name: "Mooglih", role: "Streamer Dofus · Team & PvM", youtube: null, twitch: "https://www.twitch.tv/mooglihroublard", handle: "mooglihroublard", color: "#0ea5e9" },
    { name: "ProTeam", role: "Streamer Dofus · Optimisation & Dofus Rétro", youtube: null, twitch: "https://www.twitch.tv/proteamsurtwiitch", handle: "proteamsurtwiitch", color: "#22c55e" },
    { name: "Volcasaurus", role: "Créateur Dofus · PvM hardcore & défis", youtube: "https://www.youtube.com/@Volcasaurus", twitch: null, handle: "volcasaurus", color: "#a855f7" },
] as const;

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AlmanaxItem {
    date: string;
    bonus: {
        description: string;
        type: { name: string };
    };
    tribute: {
        item: {
            name: string;
            image_urls: { icon: string; sd: string };
        };
        quantity: number;
    };
    reward_kamas?: number;
}

// ─── Almanax (7 prochains jours) ─────────────────────────────────────────────

/**
 * Borne d'un appel externe Almanax. Le direct a 2 s ; le repli proxy n'est lancé que si le
 * direct échoue ou dépasse `ALMANAX_FALLBACK_DELAY_MS` (700 ms), avec son propre délai de 2 s.
 * Pire cas (direct lent puis proxy muet) : ~2,7 s — jamais 4 s + 4 s, sans double trafic
 * amont quand le direct répond normalement.
 */
const ALMANAX_TIMEOUT_MS = 2_000;
const ALMANAX_FALLBACK_DELAY_MS = 700;
/** Cache mémoire court positif (les données changent 1×/jour, l'ISR/`next.revalidate` fait 6 h). */
const ALMANAX_CACHE_TTL_MS = 5 * 60 * 1000;
/** Cache négatif court : une panne amont ne martèle pas l'API à chaque visite. */
const ALMANAX_NEGATIVE_TTL_MS = 60 * 1000;
/** fr + en (+ marge) : cache borné, jamais une croissance non maîtrisée. */
const ALMANAX_CACHE_MAX_ENTRIES = 4;

const almanaxCache = new Map<string, { items: AlmanaxItem[]; expiresAt: number }>();
/** Single-flight : deux requêtes concurrentes sur la même langue partagent un seul appel amont. */
const almanaxInFlight = new Map<string, Promise<AlmanaxItem[]>>();

function storeAlmanaxCache(lang: string, items: AlmanaxItem[]): void {
    if (!almanaxCache.has(lang) && almanaxCache.size >= ALMANAX_CACHE_MAX_ENTRIES) {
        const oldest = almanaxCache.keys().next().value;
        if (oldest !== undefined) almanaxCache.delete(oldest);
    }
    almanaxCache.set(lang, {
        items,
        expiresAt: Date.now() + (items.length > 0 ? ALMANAX_CACHE_TTL_MS : ALMANAX_NEGATIVE_TTL_MS),
    });
}

async function fetchAlmanaxDirect(url: string): Promise<AlmanaxItem[] | null> {
    try {
        const res = await fetch(url, {
            headers: {
                "Accept": "application/json",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
            },
            next: { revalidate: 3600 * 6 }, // Cache 6h
            signal: AbortSignal.timeout(ALMANAX_TIMEOUT_MS),
        });
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) return data as AlmanaxItem[];
            logger.warn("Direct fetch for Almanax returned non-array data");
            // Comportement historique : une réponse 200 non-tableau vaut liste vide (sans repli).
            return [];
        }
        logger.warn("Direct fetch for Almanax failed", { status: res.status });
    } catch (e: unknown) {
        logger.warn("Direct fetch for Almanax error", { error: (e as Error).message });
    }
    return null;
}

async function fetchAlmanaxProxy(url: string): Promise<AlmanaxItem[] | null> {
    const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(url)}`;
    try {
        const pRes = await fetch(proxyUrl, {
            headers: { "User-Agent": "SigilOS/1.0" },
            next: { revalidate: 3600 * 6 },
            signal: AbortSignal.timeout(ALMANAX_TIMEOUT_MS),
        });

        if (pRes.ok) {
            const text = await pRes.text();
            const json = JSON.parse(text);
            if (json.contents) {
                const parsed = JSON.parse(json.contents);
                if (Array.isArray(parsed)) return parsed as AlmanaxItem[];
            }
        }
    } catch (e: unknown) {
        logger.warn("Proxy fetch for Almanax error", { error: (e as Error).message });
    }
    return null;
}

/** Premier résultat non nul ; `null` seulement quand les deux promesses ont échoué. */
async function firstUsableAlmanax(
    ...promises: Array<Promise<AlmanaxItem[] | null>>
): Promise<AlmanaxItem[] | null> {
    return new Promise((resolve) => {
        let settled = 0;
        for (const promise of promises) {
            void promise.then((items) => {
                settled += 1;
                if (items !== null) resolve(items);
                else if (settled === promises.length) resolve(null);
            });
        }
    });
}

async function fetchAlmanax(lang: "fr" | "en"): Promise<AlmanaxItem[]> {
    const url = `https://api.dofusdu.de/dofus3/v1/${lang}/almanax?timezone=Europe/Paris&range%5Bsize%5D=30`;
    const directPromise = fetchAlmanaxDirect(url);

    // Repli différé : on laisse une courte grâce au direct avant de solliciter AllOrigins.
    // Un échec direct immédiat écourte cette attente (Promise.race résout `null` tout de suite).
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    const fallbackDelay = new Promise<null>((resolve) => {
        fallbackTimer = setTimeout(() => resolve(null), ALMANAX_FALLBACK_DELAY_MS);
    });
    const early = await Promise.race([directPromise, fallbackDelay]);
    if (fallbackTimer) clearTimeout(fallbackTimer);
    if (early) return early;

    // Direct en échec ou toujours en vol : le proxy prend le relais, sans attendre le direct
    // s'il répond avant, et sans dépasser son propre timeout de 2 s (pire cas ~2,7 s).
    const proxyPromise = fetchAlmanaxProxy(url);
    return (await firstUsableAlmanax(directPromise, proxyPromise)) ?? [];
}

export async function getUpcomingAlmanax(locale: string = "fr"): Promise<AlmanaxItem[]> {
    const lang = locale === "en" ? "en" : "fr";
    const cached = almanaxCache.get(lang);
    if (cached && cached.expiresAt > Date.now()) return cached.items;
    const inFlight = almanaxInFlight.get(lang);
    if (inFlight) return inFlight;

    const request = fetchAlmanax(lang)
        .then((items) => {
            storeAlmanaxCache(lang, items);
            return items;
        })
        .finally(() => {
            almanaxInFlight.delete(lang);
        });
    almanaxInFlight.set(lang, request);
    return request;
}

// ─── Resources Management ───────────────────────────────────────────────────

async function getDbGuildId(id: string): Promise<string> {
    if (!id) return id;
    // If it looks like a CUID (starts with c and long), assume it's already a DB ID
    if (id.startsWith('c') && id.length >= 20) return id;

    const guild = await db.guildConfig.findUnique({
        where: { discordGuildId: id },
        select: { id: true }
    });

    if (!guild) {
        logger.error(`[Resources] Could not resolve GuildConfig CUID for Discord ID: ${id}`);
        // If it's a numeric ID but not in DB, we're in trouble for foreign keys
        return id;
    }
    return guild.id;
}

export async function getResourceCategories(guildId: string) {
    const targetId = await getDbGuildId(guildId);
    const categories = await db.resourceCategory.findMany({
        where: { guildId: targetId },
        include: { links: { orderBy: { order: "asc" } } },
        orderBy: { order: "asc" }
    });

    if (categories.length === 0) {
        // #127 — les guildes neuves reçoivent les catégories/liens officiels gérés par le
        // God dans la guilde de référence (/god/resources) au lieu du pool codé en dur.
        const referenceGuild = await db.guildConfig.findFirst({
            where: { isActive: true },
            orderBy: { createdAt: "asc" as const },
            select: { id: true },
        });
        if (referenceGuild && referenceGuild.id !== targetId) {
            const refCats = await db.resourceCategory.findMany({
                where: { guildId: referenceGuild.id },
                include: { links: { orderBy: { order: "asc" } } },
                orderBy: { order: "asc" },
            });
            if (refCats.length > 0) {
                for (const cat of refCats) {
                    await db.resourceCategory.create({
                        data: {
                            label: cat.label, color: cat.color, order: cat.order, guildId: targetId,
                            links: {
                                create: (cat.links || []).map((l: any, idx: number) => ({
                                    title: l.title, description: l.description, url: l.url,
                                    emoji: l.emoji, isOfficial: l.isOfficial || false, order: l.order ?? idx,
                                })),
                            },
                        },
                    });
                }
                return await db.resourceCategory.findMany({
                    where: { guildId: targetId },
                    include: { links: { orderBy: { order: "asc" } } },
                    orderBy: { order: "asc" },
                });
            }
        }

        const defaultCats = CURATED_LINK_CATEGORIES;

        for (const cat of defaultCats) {
            await db.resourceCategory.create({
                data: {
                    label: cat.label, color: cat.color, order: cat.order, guildId: targetId,
                    links: { create: cat.links.map((l: any, idx) => ({ ...l, order: idx })) }
                }
            });
        }
        return await db.resourceCategory.findMany({ where: { guildId: targetId }, include: { links: { orderBy: { order: "asc" } } }, orderBy: { order: "asc" } });
    }
    return categories;
}

/**
 * Seed God **additif** : ajoute les catégories/liens manquants de la sélection
 * officielle à la guilde cible (aucune suppression, aucun existant modifié).
 */
export async function seedCuratedResourceLinks(guildId: string): Promise<{
    success: boolean;
    error?: string;
    createdCategories?: number;
    createdLinks?: number;
}> {
    await requireResourcesManage(guildId);
    const targetId = await getDbGuildId(guildId);
    try {
        let createdCategories = 0;
        let createdLinks = 0;
        const existingCats = await db.resourceCategory.findMany({
            where: { guildId: targetId },
            include: { links: { select: { url: true, title: true } } },
        });
        for (const cat of CURATED_LINK_CATEGORIES) {
            let category = existingCats.find((c) => c.label.trim().toLowerCase() === cat.label.toLowerCase());
            if (!category) {
                category = await db.resourceCategory.create({
                    data: { guildId: targetId, label: cat.label, color: cat.color, order: cat.order },
                    include: { links: { select: { url: true, title: true } } },
                });
                existingCats.push(category as never);
                createdCategories += 1;
            }
            const existingUrls = new Set(category.links.map((l) => l.url.toLowerCase().replace(/\/$/, "")));
            const existingTitles = new Set(category.links.map((l) => l.title.toLowerCase()));
            for (const [index, link] of cat.links.entries()) {
                const normalizedUrl = link.url.toLowerCase().replace(/\/$/, "");
                if (existingUrls.has(normalizedUrl) || existingTitles.has(link.title.toLowerCase())) continue;
                await db.resourceLink.create({
                    data: {
                        categoryId: category.id,
                        title: link.title,
                        description: link.description,
                        url: link.url,
                        emoji: link.emoji,
                        isOfficial: "isOfficial" in link ? Boolean(link.isOfficial) : false,
                        order: category.links.length + index,
                    },
                });
                existingUrls.add(normalizedUrl);
                existingTitles.add(link.title.toLowerCase());
                createdLinks += 1;
            }
        }
        revalidatePath(`/dashboard/${guildId}/ressources`);
        return { success: true, createdCategories, createdLinks };
    } catch (error) {
        logger.error("[seedCuratedResourceLinks]", error);
        return { success: false, error: "Seed des liens impossible" };
    }
}

/** Seed God **additif** des créateurs suivis : n'enlève ni ne modifie aucun existant. */
export async function seedCuratedContentCreators(guildId: string): Promise<{
    success: boolean;
    error?: string;
    created?: number;
}> {
    await requireResourcesManage(guildId);
    const targetId = await getDbGuildId(guildId);
    try {
        const existing = await db.contentCreator.findMany({
            where: { guildId: targetId },
            select: { name: true, handle: true },
        });
        const names = new Set(existing.map((c) => c.name.toLowerCase()));
        const handles = new Set(existing.map((c) => (c.handle || "").toLowerCase()));
        let created = 0;
        let order = existing.length;
        for (const creator of CURATED_CREATORS) {
            if (names.has(creator.name.toLowerCase()) || handles.has(creator.handle.toLowerCase())) continue;
            await db.contentCreator.create({
                data: {
                    guildId: targetId,
                    name: creator.name,
                    role: creator.role,
                    youtube: creator.youtube,
                    twitch: creator.twitch,
                    handle: creator.handle,
                    color: creator.color,
                    order,
                },
            });
            order += 1;
            created += 1;
        }
        revalidatePath(`/dashboard/${guildId}/ressources`);
        return { success: true, created };
    } catch (error) {
        logger.error("[seedCuratedContentCreators]", error);
        return { success: false, error: "Seed des créateurs impossible" };
    }
}

export async function upsertResourceCategory(guildId: string, data: any) {
    await requireResourcesManage(guildId);
    const targetId = await getDbGuildId(guildId);

    // #127 — isolation : un officier ne peut modifier/supprimer que SA guilde.
    if (data?.id) {
        const existing = await db.resourceCategory.findFirst({
            where: { id: data.id, guildId: targetId },
            select: { id: true },
        });
        if (!existing) throw new Error("Accès refusé : cette catégorie n'appartient pas à votre guilde");
    }

    const res = await db.resourceCategory.upsert({
        where: { id: data.id || "new-cat" },
        update: { label: data.label, color: data.color, order: data.order },
        create: { guildId: targetId, label: data.label, color: data.color, order: data.order }
    });
    revalidatePath(`/dashboard/${guildId}/ressources`);
    return { success: true, data: res };
}

export async function deleteResourceCategory(id: string, guildId: string) {
    await requireResourcesManage(guildId);
    const targetId = await getDbGuildId(guildId);

    // #127 — isolation : fail-closed si la catégorie n'appartient pas à la guilde.
    const existing = await db.resourceCategory.findFirst({
        where: { id, guildId: targetId },
        select: { id: true },
    });
    if (!existing) throw new Error("Accès refusé : cette catégorie n'appartient pas à votre guilde");

    await db.resourceCategory.delete({ where: { id } });
    revalidatePath(`/dashboard/${guildId}/ressources`);
    return { success: true };
}

export async function upsertResourceLink(guildId: string, data: any) {
    await requireResourcesManage(guildId);
    const targetId = await getDbGuildId(guildId);

    // #127 — la catégorie cible doit appartenir à la guilde (pas de cross-guild via categoryId).
    if (!data?.categoryId) throw new Error("Catégorie manquante");
    const category = await db.resourceCategory.findFirst({
        where: { id: data.categoryId, guildId: targetId },
        select: { id: true },
    });
    if (!category) throw new Error("Accès refusé : cette catégorie n'appartient pas à votre guilde");

    // #127 — si édition d'un lien existant, il doit appartenir à la guilde.
    if (data?.id) {
        const existingLink = await db.resourceLink.findFirst({
            where: { id: data.id, category: { guildId: targetId } },
            select: { id: true },
        });
        if (!existingLink) throw new Error("Accès refusé : ce lien n'appartient pas à votre guilde");
    }

    // SECURITY (F-11): sanitize free-text HTML fields (description) and bound/validate URL
    const description = sanitizeHtml(data.description ?? null, 2000) || null;
    const url = typeof data.url === "string" ? data.url.slice(0, 2048) : "";
    const title = typeof data.title === "string" ? data.title.slice(0, 200) : "";
    const res = await db.resourceLink.upsert({
        where: { id: data.id || "new-link" },
        update: { title, description, url, emoji: data.emoji, isOfficial: data.isOfficial, order: data.order },
        create: { categoryId: data.categoryId, title, description, url, emoji: data.emoji || "🔗", isOfficial: data.isOfficial || false, order: data.order }
    });
    revalidatePath(`/dashboard/${guildId}/ressources`);
    return { success: true, data: res };
}

export async function deleteResourceLink(id: string, guildId: string) {
    await requireResourcesManage(guildId);
    const targetId = await getDbGuildId(guildId);

    // #127 — isolation : fail-closed si le lien n'appartient pas à la guilde.
    const existing = await db.resourceLink.findFirst({
        where: { id, category: { guildId: targetId } },
        select: { id: true },
    });
    if (!existing) throw new Error("Accès refusé : ce lien n'appartient pas à votre guilde");

    await db.resourceLink.delete({ where: { id } });
    revalidatePath(`/dashboard/${guildId}/ressources`);
    return { success: true };
}

// ─── Content Creators ─────────────────────────────────────────────────────────

export async function getContentCreators(guildId: string) {
    try {
        const targetId = await getDbGuildId(guildId);

        // #127 — Source officielle : les créateurs gérés par le God dans la guilde de
        // référence (/god/resources). Ajouts / MAJ / suppressions du God propagés à
        // TOUTES les guildes (l'UI God annonce « distribués sur toutes les guildes »).
        const referenceGuild = await db.guildConfig.findFirst({
            where: { isActive: true },
            orderBy: { createdAt: "asc" as const },
            select: { id: true },
        });

        if (!referenceGuild) {
            return await db.contentCreator.findMany({
                where: { guildId: targetId },
                orderBy: { order: "asc" },
            });
        }

        const officialCreators = await db.contentCreator.findMany({
            where: { guildId: referenceGuild.id },
            orderBy: { order: "asc" },
        });

        // La guilde de référence EST la source → retour direct.
        if (referenceGuild.id === targetId) {
            return officialCreators;
        }

        let creators = await db.contentCreator.findMany({
            where: { guildId: targetId },
            orderBy: { order: "asc" },
        });

        const officialByHandle = new Map<string, any>();
        for (const off of officialCreators) {
            const key = String(off.handle || "").toLowerCase();
            if (key) officialByHandle.set(key, off);
        }

        let changed = false;

        // 1. Ajouts + MAJ (identifiant stable = handle).
        for (const off of officialCreators) {
            const key = String(off.handle || "").toLowerCase();
            if (!key) continue;
            const local = creators.find((c: any) => String(c.handle || "").toLowerCase() === key);
            if (!local) {
                await db.contentCreator.create({
                    data: {
                        guildId: targetId,
                        name: off.name?.trim(),
                        role: off.role?.trim(),
                        youtube: off.youtube?.trim(),
                        twitch: off.twitch?.trim(),
                        handle: off.handle,
                        color: off.color || "#3b82f6",
                        order: off.order ?? 0,
                    },
                });
                changed = true;
            } else if (
                local.name !== off.name ||
                local.role !== off.role ||
                local.youtube !== off.youtube ||
                local.twitch !== off.twitch ||
                local.color !== off.color ||
                local.order !== off.order
            ) {
                await db.contentCreator.update({
                    where: { id: local.id },
                    data: {
                        name: off.name?.trim(),
                        role: off.role?.trim(),
                        youtube: off.youtube?.trim(),
                        twitch: off.twitch?.trim(),
                        color: off.color || "#3b82f6",
                        order: off.order ?? 0,
                    },
                });
                changed = true;
            }
        }

        // 2. Suppressions : un créateur local qui suivait le pool officiel (handle connu)
        // et qui n'est plus dans la liste officielle → retiré (distribution God).
        // Les créateurs sans handle (ajouts manuels d'officiers) ne sont jamais touchés.
        for (const local of creators) {
            const key = String(local.handle || "").toLowerCase();
            if (!key) continue;
            if (officialByHandle.has(key)) continue;
            await db.contentCreator.delete({ where: { id: local.id } });
            changed = true;
        }

        if (changed) {
            creators = await db.contentCreator.findMany({
                where: { guildId: targetId },
                orderBy: { order: "asc" },
            });
        }

        return creators;
    } catch (e) {
        logger.error("Failed to get content creators", { error: (e as Error).message });
        return [];
    }
}

export async function upsertContentCreator(guildId: string, data: any) {
    await requireResourcesManage(guildId);

    const targetId = await getDbGuildId(guildId);

    // #127 — isolation : un officier ne modifie que les créateurs de SA guilde.
    if (data?.id) {
        const existing = await db.contentCreator.findFirst({
            where: { id: data.id, guildId: targetId },
            select: { id: true },
        });
        if (!existing) throw new Error("Accès refusé : ce créateur n'appartient pas à votre guilde");
    }

    // Limit guild creators to 50 max (#82)
    const existingCount = await db.contentCreator.count({
        where: { guildId: targetId }
    });
    if (!data.id && existingCount >= 50) {
        throw new Error("Limite atteinte : Maximum 50 créateurs autorisés par guilde.");
    }

    // Clean handles to avoid logic breaks (remove @ from handle if it's there)
    const cleanHandle = data.handle?.replace('@', '').toLowerCase().trim();

    const res = await db.contentCreator.upsert({
        where: { id: data.id || "new-creator" },
        update: { 
            name: data.name?.trim(), 
            role: data.role?.trim(), 
            youtube: data.youtube?.trim(), 
            twitch: data.twitch?.trim(), 
            handle: cleanHandle, 
            color: data.color || "#3b82f6", 
            order: data.order ?? 0 
        },
        create: { 
            guildId: targetId, 
            name: data.name?.trim(), 
            role: data.role?.trim(), 
            youtube: data.youtube?.trim(), 
            twitch: data.twitch?.trim(), 
            handle: cleanHandle, 
            color: data.color || "#3b82f6", 
            order: data.order ?? 0 
        }
    });

    revalidatePath(`/dashboard/${guildId}/ressources`);
    return { success: true, data: res };
}

export async function deleteContentCreator(id: string, guildId: string) {
    await requireResourcesManage(guildId);
    const targetId = await getDbGuildId(guildId);

    // #127 — isolation : fail-closed si le créateur n'appartient pas à la guilde.
    const existing = await db.contentCreator.findFirst({
        where: { id, guildId: targetId },
        select: { id: true },
    });
    if (!existing) throw new Error("Accès refusé : ce créateur n'appartient pas à votre guilde");

    await db.contentCreator.delete({ where: { id } });
    revalidatePath(`/dashboard/${guildId}/ressources`);
    return { success: true };
}

/**
 * Diagnostic de santé des liens externes de ressources (#82)
 */
export async function checkResourceLinksHealth(guildId: string) {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const superAdmin = await isSuperAdmin();
    if (!superAdmin) return { success: false, error: "Réservé au SuperAdmin / God" };

    const categories = await getResourceCategories(guildId);
    const brokenLinks: { name: string; url: string; status: number | string }[] = [];

    const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

    for (const cat of categories) {
        for (const link of cat.links) {
            try {
                // Essai GET avec user-agent navigateur standard et suivi des redirections
                const res = await fetch(link.url, { 
                    method: "GET", 
                    signal: AbortSignal.timeout(8000),
                    redirect: "follow",
                    headers: { 
                        "User-Agent": BROWSER_UA,
                        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
                    }
                });

                // Si le site renvoie 2xx, 3xx ou 403/401 (Cloudflare WAF / protection bot), il est en ligne
                if (!res.ok && res.status !== 403 && res.status !== 401) {
                    brokenLinks.push({ name: link.title, url: link.url, status: res.status });
                }
            } catch (err: any) {
                brokenLinks.push({ name: link.title, url: link.url, status: "TIMEOUT_OR_UNREACHABLE" });
            }
        }
    }

    return { 
        success: true, 
        data: { 
            totalChecked: categories.reduce((acc, c) => acc + c.links.length, 0),
            brokenLinks 
        } 
    };
}
