"use server";
import { logger } from "@/lib/logger";
import { z } from "zod";
import { buildProfileHref } from "@/lib/profile-slug";

import { db } from "@/lib/prisma";
import { getUserContext } from "./user-actions";

export type SearchResult = {
    id: string;
    title: string;
    subtitle?: string;
    type: "MEMBER" | "MISSION" | "PAGE" | "GAME_DATA" | "SERVICE" | "LOAN" | "SKIN" | "EVENT" | "ACTION" | "DOC";
    href: string;
    icon?: string;
};

const GlobalSearchSchema = z.object({
    query: z.string().trim().min(2).max(80),
    guildId: z.string().regex(/^\d{1,20}$/),
});

export async function globalSearch(query: string, guildId: string): Promise<SearchResult[]> {
    const parsed = GlobalSearchSchema.safeParse({ query, guildId });
    if (!parsed.success) return [];
    query = parsed.data.query;
    guildId = parsed.data.guildId;
    const ctx = await getUserContext(guildId);
    
    if (!ctx.isAuthenticated || !ctx.isMember) {
        return [];
    }

    const results: SearchResult[] = [];
    const lowerQuery = query.toLowerCase();

    // 1. Search Members (Profiles) — scoped strictly to the requested guild
    if (ctx.canViewRoster) {
        const members = await db.userProfile.findMany({
            where: {
                guild: { discordGuildId: guildId },
                status: "ACTIVE",
                OR: [
                    { discordNickname: { contains: query, mode: "insensitive" } },
                    { pseudoDofus: { contains: query, mode: "insensitive" } },
                    { ankamaId: { contains: query, mode: "insensitive" } },
                ],
            },
            take: 5,
        });

        members.forEach((m) => {
            results.push({
                id: m.id,
                title: m.discordNickname || m.pseudoDofus || "Membre",
                subtitle: m.pseudoDofus ? `Dofus: ${m.pseudoDofus}` : "Membre de guilde",
                type: "MEMBER",
                href: buildProfileHref(guildId, m),
            });
        });
    }

    // 2. Search Missions — scoped strictly to the requested guild
    if (ctx.canViewMissions) {
        const missions = await db.mission.findMany({
            where: {
                guild: { discordGuildId: guildId },
                status: "ACTIVE",
                title: { contains: query, mode: "insensitive" },
            },
            take: 5,
        });

        missions.forEach((m) => {
            results.push({
                id: m.id,
                title: m.title || "Mission",
                subtitle: `Mission Tier ${m.tier}`,
                type: "MISSION",
                href: `/dashboard/${guildId}/missions`,
            });
        });
    }

    // 3. Static Pages (all modules + admin surfaces, filtered by real permissions)
    const pages = [
        { title: "Tableau de bord", href: `/dashboard/${guildId}`, perm: ctx.canViewDashboard, keywords: ["dashboard", "accueil", "tableau"] },
        { title: "Missions hebdomadaires", href: `/dashboard/${guildId}/missions`, perm: ctx.canViewMissions, keywords: ["mission", "hebdo", "guildatons", "xp"] },
        { title: "Ladder", href: `/dashboard/${guildId}/ladder`, perm: ctx.canViewLadder, keywords: ["classement", "score", "top"] },
        { title: "Succès", href: `/dashboard/${guildId}/succes`, perm: ctx.canViewSucces, keywords: ["succes", "haut fait", "objectif"] },
        { title: "Défis de Guilde", href: `/dashboard/${guildId}/defis`, perm: ctx.canViewDefis, keywords: ["defi", "challenge", "pvm"] },
        { title: "Objectif Dofus", href: `/dashboard/${guildId}/quetes-dofus`, perm: ctx.canViewQuests, keywords: ["dofus", "quete", "objectif"] },
        { title: "Encyclopédie", href: `/dashboard/${guildId}/encyclopedie`, perm: ctx.canViewEncyclopedie, keywords: ["encyclopedie", "objet", "item", "monstre", "boss"] },
        { title: "Donjons & Quêtes", href: `/dashboard/${guildId}/donjons-et-quetes`, perm: ctx.canViewQuests, keywords: ["donjon", "dj", "boss", "quete"] },
        { title: "Songes Infinis", href: `/dashboard/${guildId}/songes`, perm: ctx.canViewSonges, keywords: ["songe", "etage", "reve"] },
        { title: "Galerie de Stuff", href: `/dashboard/${guildId}/galerie-stuff`, perm: ctx.canViewStuffGallery, keywords: ["stuff", "skin", "equipement", "mode", "galerie", "build"] },
        { title: "Services & Artisans", href: `/dashboard/${guildId}/services`, perm: ctx.canViewServices, keywords: ["artisan", "metier", "craft", "passage", "pret", "service"] },
        { title: "Marché", href: `/dashboard/${guildId}/marche`, perm: ctx.canViewMarket, keywords: ["marche", "vente", "achat", "annonce", "kama"] },
        { title: "Planning", href: `/dashboard/${guildId}/planning`, perm: ctx.canViewAvailability, keywords: ["planning", "disponibilite", "absence", "vacances"] },
        { title: "Carte du Monde", href: `/dashboard/${guildId}/worldmap`, perm: ctx.canViewWorldmap, keywords: ["carte", "map", "monde", "avis", "recherche"] },
        { title: "Mini-Jeux", href: `/dashboard/${guildId}/mini-jeux`, perm: ctx.canViewMiniGames, keywords: ["jeu", "mini", "gartic", "geoguess", "bomb", "atelier"] },
        { title: "Sondages", href: `/dashboard/${guildId}/sondages`, perm: ctx.canViewPolls, keywords: ["sondage", "vote", "poll"] },
        { title: "Annuaire des membres", href: `/dashboard/${guildId}/members`, perm: ctx.canViewRoster, keywords: ["annuaire", "membre", "joueur", "roster"] },
        { title: "Calendrier", href: `/dashboard/${guildId}/calendar`, perm: ctx.canViewCalendar, keywords: ["calendrier", "evenement", "sortie", "agenda"] },
        { title: "La Guilde (Hub)", href: `/dashboard/${guildId}/guild-hub`, perm: ctx.isMember, keywords: ["hub", "guilde", "kama", "banque"] },
        { title: "Ressources communautaires", href: `/dashboard/${guildId}/ressources`, perm: ctx.canViewResources, keywords: ["ressource", "almanax", "actualite", "lien", "outil"] },
        { title: "Commandes du bot Discord", href: `/dashboard/${guildId}/commandes`, perm: ctx.canViewCommands, keywords: ["discord", "commande", "bot", "slash"] },
        { title: "Documentation", href: "/docs", perm: ctx.canViewDocs, keywords: ["doc", "documentation", "guide", "tuto", "aide"] },
        { title: "Mises à jour / Changelog", href: `/dashboard/${guildId}/changelog`, perm: ctx.isMember, keywords: ["changelog", "mise a jour", "nouveaute", "release", "version"] },
        { title: "Tracker de signalements", href: `/dashboard/${guildId}/tracker`, perm: ctx.isMember, keywords: ["tracker", "bug", "signalement", "feedback"] },
        { title: "Profil", href: `/dashboard/${guildId}/profile`, perm: ctx.canViewProfile, keywords: ["profil", "perso", "compte", "absence", "build", "stuff"] },
        { title: "Quête Ocre", href: `/dashboard/${guildId}/profile?tab=ocre`, perm: ctx.canViewProfile, keywords: ["ocre", "archi", "monstre", "ame", "metamob"] },
        { title: "Réglages du profil", href: `/dashboard/${guildId}/profile?tab=settings`, perm: ctx.canViewProfile, keywords: ["reglage", "parametre", "compte", "notification"] },
        { title: "Gestion des Missions", href: `/dashboard/${guildId}/missions/manage`, perm: ctx.canManageMissions, keywords: ["admin", "mission", "gerer"] },
        { title: "Validation", href: `/dashboard/${guildId}/admin/validation`, perm: ctx.canValidateMissions, keywords: ["valider", "admin", "validation"] },
        { title: "Membres & Recrutement", href: `/dashboard/${guildId}/admin/members`, perm: ctx.canManageMembers || ctx.canManageRelance, keywords: ["admin", "membre", "recrutement", "staff", "essai", "blacklist"] },
        { title: "Suivi des absences", href: `/dashboard/${guildId}/admin/absence`, perm: ctx.canManageMembers || ctx.canViewAvailability, keywords: ["admin", "absence", "vacances", "planning"] },
        { title: "Paramètres Admin", href: `/dashboard/${guildId}/admin/settings`, perm: ctx.canViewSettings, keywords: ["parametre", "admin", "config", "reglage"] },
        { title: "Rôles & Permissions", href: `/dashboard/${guildId}/admin/permissions`, perm: ctx.canManageRBAC, keywords: ["rbac", "permission", "role", "admin"] },
        { title: "Modules de la guilde", href: `/dashboard/${guildId}/admin/modules`, perm: ctx.isAdmin, keywords: ["module", "activation", "admin"] },
        { title: "Logs d'audit", href: `/dashboard/${guildId}/admin/logs`, perm: ctx.canViewAuditLogs, keywords: ["log", "audit", "historique", "admin"] },
        { title: "Points de contribution", href: `/dashboard/${guildId}/admin/points`, perm: ctx.canManagePoints, keywords: ["point", "contribution", "kama", "admin"] },
    ];

    const matches = (haystack: string, needle: string) => haystack.includes(needle);
    pages.forEach((p) => {
        const title = p.title.toLowerCase();
        if (p.perm && (matches(title, lowerQuery) || p.keywords?.some(k => k.toLowerCase().includes(lowerQuery) || lowerQuery.includes(k.toLowerCase())))) {
            results.push({
                id: p.href,
                title: p.title,
                type: "PAGE",
                href: p.href,
            });
        }
    });

    // 3 bis. Documentation (guides accessibles au contexte, sans importer l'action doc)
    if (ctx.isMember && ctx.canViewDocs) {
        try {
            const allowedLevels: Array<"PUBLIC" | "MEMBER" | "ADMIN"> = ctx.canViewAdminDocs
                ? ["PUBLIC", "MEMBER", "ADMIN"]
                : ["PUBLIC", "MEMBER"];
            const allDbDocs = await db.docPage.findMany({
                where: { OR: [{ guildId: null }, { guildId }] },
                select: { slug: true, title: true, category: true, content: true, isPublished: true, accessLevel: true },
                take: 500,
            });
            const dbSlugs = new Set(allDbDocs.map((doc) => doc.slug));
            const dbDocs = allDbDocs.filter(
                (doc) => doc.isPublished === true && allowedLevels.includes(doc.accessLevel as "PUBLIC" | "MEMBER" | "ADMIN"),
            );
            const { OFFICIAL_DOCS } = await import("@/lib/docs-catalog");
            const catalogDocs = OFFICIAL_DOCS
                .filter((doc) => {
                    const level = doc.accessLevel || "ADMIN";
                    return !dbSlugs.has(doc.slug) && allowedLevels.includes(level);
                })
                .map((doc) => ({
                    slug: doc.slug,
                    title: doc.title,
                    category: doc.category,
                    content: doc.content,
                }));
            const matchesDoc = (doc: { title: string; category: string; content: string }) => {
                const title = doc.title.toLowerCase();
                const category = doc.category.toLowerCase();
                const excerpt = doc.content.replace(/<[^>]*>/g, " ").toLowerCase();
                return title.includes(lowerQuery) || category.includes(lowerQuery) || excerpt.includes(lowerQuery);
            };
            [...dbDocs, ...catalogDocs]
                .filter(matchesDoc)
                .slice(0, 5)
                .forEach((doc) => {
                    results.push({
                        id: `doc-${doc.slug}`,
                        title: doc.title,
                        subtitle: `Documentation — ${doc.category}`,
                        type: "DOC",
                        href: `/docs/${doc.slug}`,
                    });
                });
        } catch (error) {
            logger.warn("[globalSearch] Documentation indisponible", { error });
        }
    }

    // 4. Intelligent Game Data Search (Dungeons, Monsters, Bounties)
    if (ctx.isMember && query.length >= 3) {
        // Find in Dungeons
        const dungeons = await db.dungeon.findMany({
            where: { 
                OR: [
                    { name: { contains: query, mode: "insensitive" } }, 
                    { bossName: { contains: query, mode: "insensitive" } }
                ] 
            },
            take: 3
        });
        dungeons.forEach(d => {
            results.push({
                id: `dj-${d.id}`,
                title: d.name,
                subtitle: `Donjon Nv. ${d.level} — Boss: ${d.bossName}`,
                type: "GAME_DATA",
                href: `/dashboard/${guildId}/donjons-et-quetes?search=${encodeURIComponent(d.name)}`,
            });
        });

        // Find in Bounties
        const bounties = await db.bounty.findMany({
             where: { name: { contains: query, mode: "insensitive" } },
             take: 2
        });
        bounties.forEach(b => {
             results.push({
                 id: `b-${b.id}`,
                 title: b.name,
                 subtitle: `Avis de recherche Nv. ${b.level} — ${b.zoneName || "Zone Inconnue"}`,
                 type: "GAME_DATA",
                 href: `/dashboard/${guildId}/worldmap?bounty=${encodeURIComponent(b.name)}`,
             });
        });

        // Find in Zones
        const zones = await db.zone.findMany({
            where: { name: { contains: query, mode: "insensitive" } },
            take: 2
        });
        zones.forEach(z => {
             results.push({
                 id: `z-${z.id}`,
                 title: z.name,
                 subtitle: `Zone Nv. ${z.level}`,
                 type: "GAME_DATA",
                 href: `/dashboard/${guildId}/worldmap?zone=${encodeURIComponent(z.name)}`,
             });
        });

        // Find in Dofus & Quests
        const dofusMatches = await db.dofusItem.findMany({
            where: {
                OR: [
                    { name: { contains: query, mode: "insensitive" } },
                    { nameShort: { contains: query, mode: "insensitive" } },
                ]
            },
            take: 3
        });
        dofusMatches.forEach(d => {
            results.push({
                id: `dofus-${d.id}`,
                title: d.name,
                subtitle: `Quête Dofus — ${d.filterCategory || "Dofus"}`,
                type: "GAME_DATA",
                href: `/dashboard/${guildId}/quetes-dofus/${d.slug}`,
            });
        });

        const questMatches = await db.dofusQuestEntry.findMany({
            where: { name: { contains: query, mode: "insensitive" } },
            take: 3,
            include: { chain: { include: { dofus: true } } }
        });
        questMatches.forEach(q => {
            results.push({
                id: `quest-${q.id}`,
                title: q.name,
                subtitle: `Étape de quête (${q.chain.dofus.name})`,
                type: "GAME_DATA",
                href: `/dashboard/${guildId}/quetes-dofus/${q.chain.dofus.slug}`,
            });
        });

        // Find in Ocre Monsters (Archimonstres, etc)
        const ocreMonsters = await db.ocreMonsterTemplate.findMany({
            where: { name: { contains: query, mode: "insensitive" } },
            take: 3
        });
        ocreMonsters.forEach(m => {
             results.push({
                 id: `ocre-${m.id}`,
                 title: m.name,
                 subtitle: `Quête Ocre — ${m.type === "ARCHIMONSTRE" ? "Archimonstre" : m.type === "BOSS" ? "Gardien de Donjon" : "Monstre"}`,
                 type: "GAME_DATA",
                 href: `/dashboard/${guildId}/profile?tab=ocre&search=${encodeURIComponent(m.name)}`,
             });
        });
    }

    // 5. Search in Guild Services / Offerings
    if (ctx.isMember && ctx.canViewServices) {
        const services = await db.serviceListing.findMany({
            where: {
                guildId,
                status: "ACTIVE",
                OR: [
                    { title: { contains: query, mode: "insensitive" } },
                    { description: { contains: query, mode: "insensitive" } }
                ]
            },
            take: 3,
            include: { profile: true }
        });

        services.forEach(s => {
            results.push({
                id: `svc-${s.id}`,
                title: s.title,
                subtitle: `Service par ${s.profile.pseudoDofus || "Membre"}`,
                type: "SERVICE",
                href: `/dashboard/${guildId}/services`,
            });
        });

        // Loans
        const loans = await db.guildLoan.findMany({
             where: { guildId, status: "ACTIVE", OR: [{ linkedItemName: { contains: query, mode: "insensitive" } }, { description: { contains: query, mode: "insensitive" } }] },
             take: 2,
             include: { lender: true }
        });
        loans.forEach(l => {
             results.push({
                 id: `loan-${l.id}`,
                 title: l.linkedItemName || l.description,
                 subtitle: `Prêt proposé par ${l.lender.pseudoDofus || "Membre"}`,
                 type: "LOAN",
                 href: `/dashboard/${guildId}/services`,
             });
        });
    }

    if (ctx.isMember && ctx.canViewStuffGallery) {
        // Skins
        const skins = await db.userSkin.findMany({
             where: { profile: { guildId }, name: { contains: query, mode: "insensitive" } },
             take: 2,
             include: { profile: true }
        });
        skins.forEach(s => {
             results.push({
                 id: `skin-${s.id}`,
                 title: s.name,
                 subtitle: `Galerie de Stuff — Proposé par ${s.profile.pseudoDofus || "Membre"}`,
                 type: "SKIN",
                 href: `/dashboard/${guildId}/stuff-hub`,
             });
        });
    }

    if (ctx.isMember && ctx.canViewCalendar) {
        // Events
        const events = await db.guildEvent.findMany({
             where: { guildId, title: { contains: query, mode: "insensitive" } },
             take: 2
        });
        events.forEach(e => {
             results.push({
                 id: `evt-${e.id}`,
                 title: e.title,
                 subtitle: `Événement programmé`,
                 type: "EVENT",
                 href: `/dashboard/${guildId}/calendar`,
             });
        });
    }

    // 6. Quick Actions
    const quickActions = [
        { title: "Créer une mission", action: "Gestion", href: `/dashboard/${guildId}/missions/manage`, perm: ctx.canManageMissions },
        { title: "Proposer un service", action: "Services", href: `/dashboard/${guildId}/services`, perm: ctx.canViewServices },
        { title: "Déclarer une absence", action: "Profil", href: `/dashboard/${guildId}/profile`, perm: ctx.isMember },
        { title: "Créer un événement", action: "Calendrier", href: `/dashboard/${guildId}/calendar`, perm: ctx.canManageCalendar },
        { title: "Faire un don de kamas", action: "Hub", href: `/dashboard/${guildId}/guild-hub`, perm: ctx.isMember },
    ];

    quickActions.forEach(a => {
        if (a.perm && a.title.toLowerCase().includes(lowerQuery)) {
            results.push({
                id: `qa-${a.title}`,
                title: a.title,
                subtitle: `Action Rapide — ${a.action}`,
                type: "ACTION",
                href: a.href,
            });
        }
    });

    return results;
}

// ===========================================================================
// Recherche de membres scopée guilde (chantier #36 — « Membres En Ligne »)
// ===========================================================================

export type GuildMemberSearchResult = {
    profileId: string;
    name: string;
    image: string | null;
    pseudoDofus: string | null;
    classe: string | null;
    slug: string;
};

const MemberSearchSchema = z.object({
    guildId: z.string().regex(/^\d{17,20}$/, "guildId invalide"),
    query: z
        .string()
        .trim()
        .min(2, "Recherche trop courte")
        .max(60, "Recherche trop longue")
        .refine((q) => !/[\u0000-\u001f\u007f]/.test(q), { message: "Caractères de contrôle interdits" }),
});

/**
 * Recherche des membres ACTIFS de la guilde par pseudo/nick/ankamaId.
 * Fail-closed : contexte requis, membre de la guilde, droit `canViewRoster` —
 * sinon retour [] (jamais d'accès hors guilde, jamais de fail-open).
 * Retour : résultats prêts à lier vers la page lecture seule du membre
 * `/dashboard/{guildId}/members/{slug}`.
 */
export async function searchGuildMembers(guildId: string, query: string): Promise<GuildMemberSearchResult[]> {
    const parsed = MemberSearchSchema.safeParse({ guildId, query });
    if (!parsed.success) {
        logger.warn("[searchGuildMembers] Requête rejetée (validation Zod)", { error: parsed.error.flatten() });
        return [];
    }
    const { guildId: safeGuildId, query: safeQuery } = parsed.data;

    // Fail-closed : le contexte est calculé pour CETTE guilde — un appelant d'une
    // autre guilde est refusé, un non-membre est refusé.
    const ctx = await getUserContext(safeGuildId);
    if (!ctx.isAuthenticated || !ctx.isMember || !ctx.canViewRoster) {
        logger.warn(`[searchGuildMembers] Accès refusé pour ${ctx.isAuthenticated ? ctx.id : "anonyme"} sur ${safeGuildId} (isMember=${ctx.isMember}, canViewRoster=${ctx.canViewRoster})`);
        return [];
    }

    try {
        const members = await db.userProfile.findMany({
            where: {
                guild: { discordGuildId: safeGuildId },
                status: "ACTIVE",
                OR: [
                    { discordNickname: { contains: safeQuery, mode: "insensitive" } },
                    { pseudoDofus: { contains: safeQuery, mode: "insensitive" } },
                    { ankamaId: { contains: safeQuery, mode: "insensitive" } },
                ],
            },
            select: {
                id: true,
                discordNickname: true,
                pseudoDofus: true,
                classe: true,
                user: { select: { image: true } },
            },
            take: 8,
            orderBy: { discordNickname: "asc" },
        });

        return members.map((m) => ({
            profileId: m.id,
            name: m.discordNickname || m.pseudoDofus || "Membre",
            image: m.user.image,
            pseudoDofus: m.pseudoDofus,
            classe: m.classe,
            slug: m.pseudoDofus || m.discordNickname || m.id,
        }));
    } catch (error) {
        logger.error("[searchGuildMembers] Erreur:", error);
        return [];
    }
}
