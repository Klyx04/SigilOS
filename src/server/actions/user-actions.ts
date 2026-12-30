"use server";

import { auth } from "@/auth";
import { fetchGuildRoles, fetchGuild, fetchGuildMember, fetchGuildExists, invalidateDiscordCache } from "@/server/discord";
import { db } from "@/lib/prisma";
import { toTotalDofusLevel } from "@/lib/dofus-level";
import { PERMISSIONS, type PermissionId } from "@/lib/permissions";
import { DEFAULT_MODULES, type ModuleKey } from "@/lib/module-types";
import { applyGodLocks, normalizeGodLocks } from "@/lib/module-lock";
import { getPlatformModuleState } from "@/server/platform-module-state";
import { logger } from "@/lib/logger";
import { GUILD_LIMIT_DEFAULT } from "@/lib/guild-limit";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { type AuditLogEntry, logAction } from "./audit-actions";
import { emitGuildActivity } from "./activity-actions";
import { getDisplayName, getGameDisplayName } from "@/lib/display-name";
import { PresenceManager } from "@/lib/presence";
import { isSuperAdmin, isGuildAllowed } from "@/server/actions/super-admin-actions";
import { buildDiscordAvatarUrl, buildGuildAvatarUrl, isDiscordAvatarUrl } from "@/lib/discord-avatars";
import { resolveIsMember } from "@/lib/guild-membership";
import { matchesGuildOwner } from "@/lib/god-guild-owner";
import { revokeUserSessions } from "@/lib/session-revocation";

import { redis } from "@/lib/redis";
import { withSpan } from "@/lib/perf-span";
import { isCompleteCachedGuildConfig } from "@/lib/guild-config-cache";
import { getAppBaseUrl } from "@/lib/utils";

// In-memory cache for configs and user context
const configCache = new Map<string, { data: any, expiresAt: number }>();
const profileCache = new Map<string, { data: any, expiresAt: number }>();
const MEMORY_CACHE_TTL_MS = 60 * 1000; // 60 seconds in milliseconds
const REDIS_CACHE_TTL_SEC = 60; // 60 seconds for Redis EX
// I-02: Bound the in-memory caches to prevent unbounded growth (OOM risk in prod).
// Simple manual LRU (Map preserves insertion order) — no external dependency needed.
const MAX_CACHE_ENTRIES = 500;

/** Evict expired entries, then if still over capacity evict the oldest (LRU). */
function setBoundedCache(map: Map<string, { data: any, expiresAt: number }>, key: string, value: { data: any, expiresAt: number }) {
    // 1. Opportunistic sweep of expired entries
    const now = Date.now();
    for (const [k, v] of map) {
        if (now > v.expiresAt) map.delete(k);
    }
    // 2. If still at/over capacity, evict the oldest entries (Map iterates in insertion order)
    while (map.size >= MAX_CACHE_ENTRIES) {
        const oldest = map.keys().next();
        if (oldest.done) break;
        map.delete(oldest.value);
    }
    map.set(key, value);
}

/**
 * Invalidate cache for a specific user in a specific guild.
 * Handles both the in-memory profile cache (uses DB UUID) 
 * and the Redis context cache (uses Discord Guild ID).
 */
export async function invalidateUserContextCache(userId: string, guildId: string, discordGuildId?: string) {
    // 1. Clear In-memory profile cache (covers both internal UUID and Discord ID mapping)
    profileCache.delete(`profile:${userId}:${guildId}`);
    if (discordGuildId) profileCache.delete(`profile:${userId}:${discordGuildId}`);

    // 🔁 Auto-guérison : si `guildId` est un snowflake Discord (et non l'UUID interne),
    // on résout l'UUID interne depuis la BDD pour purger AUSSI la clé mémoire
    // `profile:{userId}:{internalGuildId}` — celle que getUserContext lit réellement.
    // Sans ça, un changement de statut (archivage/réactivation) reste "périmé"
    // jusqu'à expiration du TTL de 60s → accès non actualisé instantanément.
    if (/^\d{17,20}$/.test(guildId)) {
        try {
            const config = await db.guildConfig.findFirst({
                where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
                select: { id: true },
            });
            if (config?.id) {
                profileCache.delete(`profile:${userId}:${config.id}`);
                await redis.del(`user:ctx:${userId}:${config.id}`).catch(() => { });
            }
        } catch { /* non bloquant */ }
    }

    // 2. Clear Redis context cache (covers both potential key types)
    await redis.del(`user:ctx:${userId}:${guildId}`).catch(() => { });
    if (discordGuildId) await redis.del(`user:ctx:${userId}:${discordGuildId}`).catch(() => { });
}

/**
 * Invalidate cache for a whole guild configuration.
 * Clears BOTH Redis AND in-memory config cache to prevent stale rolesMapping.
 */
export async function invalidateGuildCache(guildId: string) {
    // 1. Redis cache
    await redis.del(`config:${guildId}`).catch(() => { });
    // 2. In-memory configCache — CRITICAL: without this, the stale rolesMapping
    //    persists in the Node.js process for up to 60s after an RBAC update,
    //    causing noRolesConfigured=true even when roles ARE configured.
    configCache.delete(`config:${guildId}`);
}

/**
 * Flush ALL user context caches for an entire guild.
 * MUST be called after any RBAC change so stale permissions
 * don't persist in Redis across all members.
 *
 * Uses SCAN to avoid blocking Redis with KEYS *.
 */
export async function flushGuildUserContextCache(discordGuildId: string) {
    try {
        // Pattern covers both key formats: user:ctx:{userId}:{discordGuildId} and user:ctx:{userId}:{internalId}
        const pattern = `user:ctx:*:${discordGuildId}`;
        let cursor = "0";
        do {
            const [nextCursor, keys] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 100);
            cursor = nextCursor;
            if (keys.length > 0) {
                await redis.del(...keys).catch(() => { });
            }
        } while (cursor !== "0");
    } catch (e) {
        logger.error("[RBAC] flushGuildUserContextCache failed:", e);
    }
}

/**
 * Force a manual revalidation of the user context (clears caches)
 * Useful when a user just joined a Discord server.
 */
export async function revalidateUserContext(guildId?: string) {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const userId = session.user.id;
    // discordId (snowflake Discord) porté par la session depuis auth.ts → utilisée pour
    // purger le cache membre (clé `member:{guildId}:{discordId}`). Assertion typée étroite
    // (le champ est ajouté dynamiquement à la session, absent du type NextAuth).
    const discordUserId = (session as unknown as { user?: { discordId?: string } }).user?.discordId;

    // 1. Clear in-memory + Redis context caches.
    //    ⚠️ Clés différentes : le cache profil mémoire est clé sur l'ID INTERNE de
    //    guildConfig (`profile:{userId}:{guildConfig.id}`), le cache Redis `user:ctx`
    //    sur l'ID DISCORD. On résout l'id interne pour purger la bonne clé profil,
    //    et on passe l'id Discord en 3ᵉ arg (couvre Redis + l'autre forme de clé).
    let internalGuildId = guildId || "";
    if (guildId) {
        try {
            const config = await db.guildConfig.findFirst({
                where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
                select: { id: true }
            });
            if (config?.id) internalGuildId = config.id;
        } catch { /* non bloquant */ }
        // 1bis. Purge aussi le cache de CONFIG guilde (`config:{guildId}`, TTL 60 s).
        // `isOnboardingComplete` lit `dofusServerId`/`rolesMapping` depuis ce cache ;
        // sans ça un membre restait sur « Configuration en cours » ~60 s après une
        // modif d'onboarding, même en spammant « Synchroniser » (qui ne purgeait que
        // `user:ctx` + caches membre/rôles). Voir retour beta (Vidou).
        await invalidateGuildCache(guildId).catch(() => {});
    }
    await invalidateUserContextCache(userId, internalGuildId, guildId);

    // 2. Clear Discord member/roles cache.
    //    ⚠️ CRITIQUE : fetchGuildMember stocke les RÔLES sous
    //    `member:{guildId}:{discordId}` (snowflake Discord). Utiliser
    //    `session.user.id` (UUID interne) ne matche jamais la clé → le rôle
    //    fraîchement octroyé restait ignoré jusqu'au TTL 15s. La bonne identité est
    //    `session.user.discordId`, alignée sur l'invalidation faite à la création de
    //    profil (voir getUserContext → invalidateDiscordCache(`member:...:${discordUserId}`)).
    if (discordUserId && guildId) {
        try {
            const { invalidateDiscordCache } = await import("@/server/discord");
            invalidateDiscordCache(`member:${guildId}:${discordUserId}`);
            invalidateDiscordCache(`roles:${guildId}`);
        } catch { /* non bloquant */ }
    }

    // 3. Revalidate all relevant paths so the sidebar guild switcher picks up
    //    the newly created UserProfile on the very first connection.
    //    Without this, getUserGuilds() returns [] until a hard refresh because
    //    the profile is created during render and the layout cache is stale.
    revalidatePath(`/dashboard/${guildId || ""}`, "layout");
    revalidatePath("/", "layout"); // Invalidate root layout (guild switcher data)

    return { success: true };
}

export type UserContext = {
    isAuthenticated: boolean;
    /** `User.id` interne (cuid Prisma) — clé de la base, **jamais** un identifiant Discord. */
    id?: string;
    /**
     * 🆕 Snowflake Discord du membre (`session.user.discordId`) — **seule** valeur
     * utilisable dans un `<@…>` ou dans une colonne `*DiscordId`. Distincte de `id`
     * (cuid) : les confondre affichait `<@cmlozn4dj000g01mj6d1lz4iw>` (mention morte).
     */
    discordId?: string | null;
    name?: string;
    image?: string;
    roleName?: string;
    roleNames: string[];
    pseudo?: string;
    roleColor?: number;
    // Core Status & Section Visibility
    canViewDashboard: boolean;
    canViewPresentation: boolean;
    canViewWelcome: boolean;
    canViewDocs: boolean;
    canViewAdminDocs: boolean;
    canViewResources: boolean;
    canViewCommands: boolean;
    canViewProfile: boolean;
    canManageMembers: boolean;
    /** Suppression DÉFINITIVE d'un profil de guilde (permission dédiée `staff:member_delete`, B-3). */
    canDeleteMembers: boolean;
    /**
     * Bannissement **plateforme** (action God) — cause distincte d'une exclusion de guilde.
     * Retourné avec `isAuthenticated: false`, pour que l'écran dise « compte suspendu » au lieu
     * de « bêta fermée » (mesure du 25/10/2026).
     */
    isPlatformBanned?: boolean;
    /** Motif du bannissement plateforme, tel que saisi par le God (affiché au membre). */
    platformBanReason?: string | null;
    // Modules
    canViewMissions: boolean;
    canManageMissions: boolean;
    canValidateMissions: boolean;
    canManageBonus: boolean;
    canViewRoster: boolean;
    canViewAvailability: boolean;
    canViewSonges: boolean;
    canCreateSonges: boolean;
    canJoinSonges: boolean;
    /** Modération des activités (`game:moderate` ou admin) : clôture/rouvre toute run de la guilde. */
    canManageSonges: boolean;
    canViewOcre: boolean;
    canViewLadder: boolean;
    canSyncLadder: boolean;
    canManualSyncLadder: boolean;
    canViewQuests: boolean;
    canViewWorldmap: boolean;
    canViewFinder: boolean;
    /** Modération des activités (`game:moderate` ou admin) : ferme le post d'un autre membre. */
    canManageFinder: boolean;
    canViewSucces: boolean;
    canEditOwnSucces: boolean;
    canViewGuildSucces: boolean;
    /** Module Encyclopédie (fiches de jeu) — membres connectés quand le module est actif. */
    canViewEncyclopedie: boolean;
    /** Module Défis de Guilde : voir + cocher « je l'ai fait » (module `defis` + `success:view`). */
    canViewDefis: boolean;
    /** Éditeur staff des défis PvM de guilde (`challenges:manage` ou admin). */
    canManageChallenges: boolean;
    canViewServices: boolean;
    /** Marché — voir le catalogue / publier / réserver (module `marche` + `market:trade`). */
    canViewMarket: boolean;
    /** Marché — modération des annonces et signalements (`market:moderate`). */
    canManageMarket: boolean;
    canViewStuffGallery: boolean;
    canViewMiniGames: boolean;
    canViewPolls: boolean;
    /** Sondages — créer/modifier ses sondages (`polls:create`, admin ou rôle permanent attribué via RBAC). */
    canCreatePolls: boolean;
    /** Sondages programmés (staff) : créer / annuler des créneaux (module `scheduledPolls` + `staff:scheduled_polls`). */
    canSchedulePolls: boolean;
    canViewCalendar: boolean;
    canManageCalendar: boolean;
    canManageRaid: boolean;
    canJoinRaid: boolean;
    canEditVacation: boolean;
    // Admin Tools
    canEditPresentation: boolean;
    canManageRelance: boolean;
    canManageReactionRoles: boolean;
    canManageTickets: boolean;
    canManageRBAC: boolean;
    canManagePoints: boolean;
    canViewSettings: boolean;
    canViewAuditLogs: boolean;
    // Global Access
    isAdmin: boolean;
    isFirstAdminForGuild?: boolean;
    isDiscordAdmin: boolean;
    /**
     * Propriétaire **live** du serveur Discord (`owner_id`), jamais un simple administrateur et
     * jamais God par défaut. Seul ce drapeau ouvre les actions qui engagent le serveur.
     */
    isGuildOwner: boolean;
    isSuperAdmin: boolean;
    isMember: boolean;
    // Timeout Discord (« Exclure temporairement ») — suspension temporaire d'accès.
    isTimedOut?: boolean;
    timedOutUntil?: string | null;
    // Data & Identity
    hasPseudoIssue: boolean;
    /** true si le membre a déjà sélectionné ≥1 activité (bloc « Activités & Contenu préféré »). */
    hasPreferredActivities: boolean;
    /** true si la modale de bienvenue a déjà été vue/fermée (séquence onboarding). */
    hasSeenWelcome: boolean;
    pseudoDofus?: string | null;
    ankamaId?: string | null;
    profileId?: string;
    guildName?: string;
    dofusServerId?: string | null;
    joinedAt?: string | null;
    guildId?: string;
    roles: string[];
    isCapacityFull?: boolean;
    scheduledDeletion?: string | null;
    createdAt?: string;
    metamobPseudo?: string | null;
    classe?: string | null;
    dofusLevel?: number | null;
    altPseudos?: any[] | null;
    pinnedNavItems?: string[];
    hiddenNavItems?: string[];
    newsBroadcastEnabled?: boolean;
    hasPendingReactivation?: boolean;
    isOnboardingComplete: boolean;
    missionVitrineMode?: boolean;
};

export type ActionResponse<T = any> = {
    success: boolean;
    error?: string;
    data?: T;
};

/**
 * Centralized Multi-Tenant Security Guard
 * Ensures a user actually belongs to a guild before allowing any action.
 * Returns the UserProfile if valid, throws/returns error otherwise.
 */
export async function validateGuildOwnership(userId: string, discordGuildId: string) {
    const profile = await db.userProfile.findFirst({
        where: {
            userId,
            guild: { discordGuildId },
            status: "ACTIVE"
        },
        select: { id: true, guildId: true }
    });

    if (!profile) {
        logger.error(`[Security] Deep Isolation Violation: User ${userId} tried to access guild ${discordGuildId}`);
        throw new Error("Violation d'isolation multi-tenant. Action bloquée.");
    }

    return profile;
}

import { cache } from "react";

/**
 * Main function to fetch the user context for a specific guild.
 * USES REACT CACHE to avoid redundant Discord/DB calls in a single request.
 */
export const getUserContext = cache(async (targetGuildId?: string): Promise<UserContext> => {
    return _getUserContext(targetGuildId);
});

/**
 * Contexte restreint « onboarding en attente » : la guilde est whitelistée
 * (bot détecté) mais sans GuildConfig (jamais déployée). Si l'utilisateur est
 * un admin Discord prouvé, on l'autorise JUSTE assez pour ouvrir la mise en
 * route — qui créera la config. Tout le reste reste à false (la sidebar et le
 * layout verrouillent le reste tant que l'onboarding n'est pas complet).
 * Retourne null si les conditions ne sont pas réunies (→ Bêta Fermée).
 */
async function getPendingOnboardingContext(
    discordGuildId: string,
    sessionUserId: string,
    baseContext: any,
    authPartial: any,
): Promise<any | null> {
    try {
        const { isGuildAllowed } = await import("./super-admin-actions");
        if (!(await isGuildAllowed(discordGuildId))) return null;

        const { requireGuildAdmin } = await import("@/server/guards");
        const guard = await requireGuildAdmin(discordGuildId, "Onboarding en attente", { allowOnboarding: true });
        if (!guard.isAuthorized) return null;

        const { db: prismaDb } = await import("@/lib/prisma");
        const allowedEntry = await prismaDb.allowedGuild.findUnique({
            where: { discordGuildId },
            select: { name: true },
        }).catch(() => null);

        return {
            ...baseContext,
            ...authPartial,
            isMember: true,
            isAdmin: true,
            isDiscordAdmin: true,
            isGuildOwner: false,
            isSuperAdmin: false,
            isOnboardingComplete: false,
            canViewDashboard: true,
            // Juste de quoi faire les 2 étapes obligatoires (serveur + rôles).
            canManageRBAC: true,
            canViewSettings: true,
            guildId: discordGuildId,
            guildName: allowedEntry?.name || "Nouvelle guilde",
            roles: [],
            roleNames: [],
            pinnedNavItems: [],
            hiddenNavItems: [],
        };
    } catch {
        return null;
    }
}

/**
 * Select COMPLET de la config guilde, mis en cache sous `config:{guildId}`.
 *
 * ⚠️ SOURCE UNIQUE : `getUserContext` (dashboard) ET `internalCheckPermission`
 * (interactions du bot) lisent cet objet. Toute clé ajoutée au select doit aussi
 * figurer dans `CACHED_GUILD_CONFIG_KEYS` (`src/lib/guild-config-cache.ts`),
 * sinon le cache est considéré comme incomplet et relu en BDD à chaque appel.
 */
const GUILD_CONFIG_CACHE_SELECT = {
    id: true,
    discordGuildId: true,
    rolesMapping: true,
    usersMapping: true,
    name: true,
    isActive: true,
    deletedAt: true,
    // Échéance de suppression : lue par l'écran « Serveur Supprimé » (compte à rebours J+30).
    scheduledDeletion: true,
    // Propriétaire enregistré : comparé au `owner_id` live pour réconcilier un transfert Discord.
    ownerId: true,
    dofusServerId: true,
    welcomeEnabled: true,
    welcomeDashboardEnabled: true,
    welcomeDiscordEnabled: true,
    welcomeNotifyChannelId: true,
    welcomeMentionRoleId: true,
    welcomeMessageTemplate: true,
    welcomeDiscordMessageTemplate: true,
    welcomeBadgeName: true,
    newsBroadcastEnabled: true,
    missionVitrineMode: true,
    modules: {
        select: {
            missions: true,
            songes: true,
            ocre: true,
            ladder: true,
            calendar: true,
            services: true,
            donjons: true,
            docs: true,
            profile: true,
            roster: true,
            presentation: true,
            polls: true,
            scheduledPolls: true,
            logs: true,
            quests: true,
            worldmap: true,
            resources: true,
            gallery: true,
            ladderSync: true,
            manualLadderSync: true,
            minigames: true,
            availability: true,
            succes: true,
            encyclopedie: true,
            defis: true,
            // 🐛 FIX (13/09) — `marche` (et `reactionRoles`/`tickets`/`commandes`/`admin`)
            // manquaient ici : `mod.marche` valait donc `undefined` ⇒
            // `applyModule(false, perm)` = false pour TOUT LE MONDE sauf le God
            // (seul `bypassModules`), quel que soit l'état réel du module en base.
            // Le toggle guilde était bien enregistré, mais jamais lu.
            marche: true,
            reactionRoles: true,
            tickets: true,
            commandes: true,
            admin: true,
            // 🔒 Verrou God (audit 24/09) — SANS cette clé, `getUserContext` ne voyait
            // pas le verrou posé par le staff : `canView*/canManage*` restaient `true`
            // alors que la sidebar (`getGuildModules`) masquait le module ⇒
            // admin Discord qui atteint la page en URL directe, et commandes du bot
            // qui répondent toujours. Lu par `applyGodLocks` (règle pure partagée).
            disabledByGod: true,
        }
    }
} satisfies Prisma.GuildConfigSelect;

/** Payload garanti par `GUILD_CONFIG_CACHE_SELECT`. */
type CachedGuildConfig = Prisma.GuildConfigGetPayload<{ select: typeof GUILD_CONFIG_CACHE_SELECT }>;

/**
 * SOURCE UNIQUE de lecture (avec cache mémoire borné 60 s) de la config guilde
 * sous la clé `config:{guildId}`.
 *
 * ⚠️ Toute lecture/écriture de ce cache DOIT passer par ici. Historiquement
 * `internalCheckPermission` (appelé à CHAQUE interaction du bot `/dj`,
 * `/songes`, `/missions`) y écrivait sa propre version tronquée du select
 * (`{ id, discordGuildId, rolesMapping, usersMapping }`) ⇒ le membre qui
 * chargeait le dashboard dans les 60 s recevait « Configuration en cours — Le
 * tableau de bord de **Serveur Inconnu** … » alors que sa guilde était
 * parfaitement configurée (`name` absent → « Serveur Inconnu »,
 * `dofusServerId` absent → `isOnboardingComplete: false`, `modules` absent →
 * navbar grisée). Voir chantier #184.
 *
 * Garde-fou : une entrée de forme incomplète (cache écrit par une version
 * antérieure du code, déploiement progressif, futur appelant distrait) est
 * jetée et relue en BDD plutôt que servie.
 */
async function getCachedGuildConfig(effectiveGuildId: string): Promise<CachedGuildConfig | null> {
    const cacheKey = `config:${effectiveGuildId}`;
    const cached = configCache.get(cacheKey);
    if (cached?.expiresAt && cached.expiresAt > Date.now() && isCompleteCachedGuildConfig(cached.data)) {
        return cached.data as CachedGuildConfig;
    }
    if (cached) configCache.delete(cacheKey); // entrée de forme incomplète → relecture BDD

    const guildConfig = await withSpan("userContext.guildConfig.read", "db", () =>
        db.guildConfig.findFirst({
            where: {
                OR: [
                    { id: effectiveGuildId },
                    { discordGuildId: effectiveGuildId }
                ]
            },
            select: GUILD_CONFIG_CACHE_SELECT
        })
    );
    if (guildConfig) setBoundedCache(configCache, cacheKey, { data: guildConfig, expiresAt: Date.now() + MEMORY_CACHE_TTL_MS });
    return guildConfig;
}

async function _getUserContext(targetGuildId?: string): Promise<UserContext> {
    const session = await auth();
    if (!session?.user?.id) return { isAuthenticated: false } as any;
    // Session marquée en erreur (token expiré ou révoqué côté serveur) : accès refusé.
    if ((session as any).error) return { isAuthenticated: false } as any;

    // Fail-closed AVANT le cache Redis : un cookie JWT encore valide ne doit pas
    // ouvrir un contexte (même en cache 60 s) si le compte a été supprimé.
    const existingUser = await db.user.findUnique({
        where: { id: session.user.id },
        select: { id: true },
    }).catch((error) => {
        logger.error("[UserContext] Vérification d'existence utilisateur impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return null;
    });
    if (!existingUser) {
        logger.warn("[UserContext] Session sans User en base — accès refusé");
        return { isAuthenticated: false } as any;
    }

    // D-A (02/11/2026) : mesure d'activité réelle, au plus une écriture par heure et par personne
    // (throttle Redis). Best-effort — ne bloque jamais le contexte, ne jette jamais.
    try {
        const { touchLastSeen } = await import("@/server/last-seen");
        await touchLastSeen(session.user.id);
    } catch {
        // jamais bloquant
    }

    const guildId = targetGuildId || process.env.DISCORD_GUILD_ID || "";
    const redisKey = `user:ctx:${session.user.id}:${guildId}`;

    // 1. Try Redis Cache first
    try {
        const cached = await withSpan("userContext.redis.get", "cache.get", () => redis.get(redisKey));
        if (cached) {
            const data = JSON.parse(cached);
            // Verify session integrity (optional but safe)
            if (data.id === session.user.id) return data;
        }
    } catch (e) {
        logger.error("[UserContext] Redis fetch error:", e);
    }

    // Default context for non-authenticated or base cases
    const baseContext: UserContext = {
        isAuthenticated: !!session?.user?.id,
        isAdmin: false,
        isDiscordAdmin: false,
        isGuildOwner: false,
        isSuperAdmin: false,
        isMember: false,
        canViewDashboard: false,
        canViewPresentation: false,
        canViewWelcome: false,
        canViewDocs: false,
        canViewAdminDocs: false,
        canViewResources: false,
        canViewCommands: false,
        canViewProfile: false,
        canManageMembers: false,
        canDeleteMembers: false,
        canViewMissions: false,
        canManageMissions: false,
        canValidateMissions: false,
        canManageBonus: false,
        canViewRoster: false,
        canViewAvailability: false,
        canViewSonges: false,
        canCreateSonges: false,
        canJoinSonges: false,
        canManageSonges: false,
        canViewOcre: false,
        canViewLadder: false,
        canSyncLadder: false,
        canManualSyncLadder: false,
        canViewQuests: false,
        canViewWorldmap: false,
        canViewFinder: false,
        canManageFinder: false,
        canViewSucces: false,
        canEditOwnSucces: false,
        canViewGuildSucces: false,
        canViewEncyclopedie: false,
        canViewDefis: false,
        canManageChallenges: false,
        canViewServices: false,
        canViewMarket: false,
        canManageMarket: false,
        canViewStuffGallery: false,
        canViewMiniGames: false,
        canViewPolls: false,
        canCreatePolls: false,
        canSchedulePolls: false,
        canViewCalendar: false,
        canManageCalendar: false,
        canManageRaid: false,
        canJoinRaid: false,
        canEditVacation: false,
        canEditPresentation: false,
        canManageRelance: false,
        canManageReactionRoles: false,
        canManageTickets: false,
        canManageRBAC: false,
        canManagePoints: false,
        canViewSettings: false,
        canViewAuditLogs: false,
        hasPseudoIssue: false,
        hasPreferredActivities: false,
        hasSeenWelcome: true,
        roles: [],
        roleNames: [],
        newsBroadcastEnabled: true,
        metamobPseudo: null,
        isOnboardingComplete: true,
    };

    if (!session?.user?.id) return { ...baseContext, isAuthenticated: false };

    // Common data for authenticated users (to avoid crashes in TopNav/NotificationBell)
    const authPartial = {
        isAuthenticated: true,
        id: session.user.id,
        name: session.user.name || "Voyageur",
        image: session.user.image || undefined,
    };

    const effectiveGuildId = targetGuildId || process.env.DISCORD_GUILD_ID;
    if (!effectiveGuildId || !/^\d+$/.test(effectiveGuildId)) return { ...baseContext, ...authPartial };

    // --- SECURITY: SUPER ADMIN BYPASS ---
    const isGod = await isSuperAdmin();

    // 1. Get Guild Config for Mappings — lecture via la SOURCE UNIQUE
    //    (`getCachedGuildConfig`), seul écrivain légitime du cache
    //    `config:{guildId}`. Voir le commentaire du helper : un select partiel
    //    écrit par un autre appelant faisait apparaître « Configuration en cours
    //    — Serveur Inconnu » (#184).
    const guildConfig = await getCachedGuildConfig(effectiveGuildId);

    if (!guildConfig) {
        // Pas de config MAIS whitelist active (bot détecté via Gateway, jamais
        // déployé) : au lieu du cul-de-sac « Bêta Fermée », on rend un contexte
        // restreint à l'admin Discord prouvé — juste de quoi ouvrir la
        // mise en route qui créera la config (fini le « pas encore autorisé »).
        const pendingCtx = await getPendingOnboardingContext(
            effectiveGuildId,
            session.user.id,
            baseContext,
            authPartial,
        );
        if (pendingCtx) return pendingCtx;
        logger.warn(`[UserContext] GuildConfig not found in database for guild ${effectiveGuildId}`);
        return { ...baseContext, isAuthenticated: false };
    }

    const actualDiscordGuildId = guildConfig.discordGuildId || effectiveGuildId;

    // --- SECURITY: DEEP WHITELIST CHECK ---
    const allowed = await isGuildAllowed(actualDiscordGuildId);

    // Only block if not allowed AND not a God
    if (!allowed && !isGod) {
        logger.warn(`[Security] Blocked access to unauthorized guild: ${actualDiscordGuildId}`);
        return { ...baseContext, isAuthenticated: false };
    }

    // ── GUILDE SUPPRIMÉE/DÉSACTIVÉE (God) : écran « Serveur Supprimé »
    // immédiat, AVANT les branches archivé/banni (un membre d'une guilde
    // supprimée voit l'état de la guilde, pas celui de son profil).
    // Combiné à purgeGuildCaches() côté God, fini l'accès fantôme + le crash
    // de la boundary « Section Indisponible ».
    if (((guildConfig as any)?.deletedAt || (guildConfig as any)?.isActive === false) && !isGod) {
        return {
            ...baseContext,
            isAuthenticated: true,
            id: session.user.id,
            name: session.user.name || "Voyageur",
            image: session.user.image || undefined,
            isMember: false,
            isServerDeleted: true,
            guildName: guildConfig?.name || "Serveur Inconnu",
            // Échéance de la purge réelle (cron `guild-purge`) : l'écran affiche le compte à rebours.
            scheduledDeletion: guildConfig?.scheduledDeletion?.toISOString() ?? null,
        } as any;
    }

    // 2. Get Discord ID — already stored in JWT token by auth.ts jwt() callback
    // This avoids a db.account.findFirst() on every single page load.
    let discordUserId = (session as any).user?.discordId as string | undefined;
    if (!discordUserId) {
        // Fallback: fetch from DB for old sessions created before discordId was stored in JWT
        const account = await db.account.findFirst({
            where: { userId: session.user.id, provider: "discord" },
            select: { providerAccountId: true }
        });
        if (!account) return { ...baseContext, ...authPartial };
        discordUserId = account.providerAccountId;
    }


    // --- PLATFORM SECURITY: BAN CHECK ---
    const platformBan = await db.platformBan.findUnique({
        where: { discordId: discordUserId }
    });
    if (platformBan && platformBan.entityType === "USER" && !isGod) {
        logger.warn(`[Security] Blocked access for PLATFORM BANNED user: ${discordUserId}`);
        // `isAuthenticated: false` seul ne distinguait pas « guilde non whitelistée » d'un
        // bannissement plateforme : le membre banni voyait « Bêta Fermée » (mesure du 25/10/2026).
        return {
            ...baseContext,
            isAuthenticated: false,
            isPlatformBanned: true,
            platformBanReason: platformBan.reason ?? null,
        };
    }

    // --- GUILD-SCOPED BAN CHECK (GuildMemberBan / tombstone) — F-01 ---
    // Fail-closed : un membre banni OU supprimé par un admin reste exclu du dashboard
    // même si son UserProfile a été purgé (il ne peut PAS être ré-provisionné
    // automatiquement au prochain accès). Vérifié AVANT la création de profil.
    if (guildConfig && !isGod && discordUserId) {
        // ⚠️ F-01 — on ne bloque que les exclusions ACTIVES (`liftedAt: null`).
        // Sans ce filtre, une exclusion « levée » restait trouvée → le membre réintégré
        // restait coincé sur « Accès Banni » et disparaissait de l'onglet « Exclus ».
        const guildBan = await db.guildMemberBan.findFirst({
            where: { guildId: guildConfig.id, discordId: discordUserId, liftedAt: null },
            select: { id: true, reason: true }
        }).catch(() => null);
        if (guildBan) {
            logger.warn(`[Security] Blocked access for GUILD-BANNED user ${discordUserId} in guild ${guildConfig.id} (${guildBan.reason})`);
            return {
                ...baseContext,
                isAuthenticated: true,
                id: session.user.id,
                name: session.user.name || "Voyageur",
                image: session.user.image || undefined,
                isMember: false,
                isBanned: true,
                // Motif de l'exclusion (F-01) — affiché au membre sur l'écran « Accès Banni ».
                banReason: guildBan.reason,
                guildName: guildConfig?.name || "Serveur Inconnu",
            } as any;
        }
    }

    // --- ENSURE USER PROFILE EXISTS ---
    const profileCacheKey = `profile:${session.user.id}:${guildConfig?.id || ""}`;
    let profile = profileCache.get(profileCacheKey)?.expiresAt && profileCache.get(profileCacheKey)!.expiresAt > Date.now()
        ? profileCache.get(profileCacheKey)!.data
        : null;

    if (!profile) {
        profile = await db.userProfile.findUnique({
            where: {
                userId_guildId: {
                    userId: session.user.id,
                    guildId: guildConfig?.id || ""
                }
            }
        });
        if (profile) setBoundedCache(profileCache, profileCacheKey, { data: profile, expiresAt: Date.now() + MEMORY_CACHE_TTL_MS });
    }

    let memberFetchFailed = false;
    const [member, guildInfo, allRoles] = await withSpan("userContext.discord.fetch", "http.client", () =>
        Promise.all([
            fetchGuildMember(actualDiscordGuildId, discordUserId).catch((err) => {
                // Discord API error (rate-limit, network, 5xx) — NOT a "member not found" case.
                // We must NOT block the user: they are likely still a valid member.
                logger.error("[UserContext] fetchGuildMember failed (Discord API error):", err?.message || err);
                memberFetchFailed = true;
                return null; // Treated as unknown, NOT as "absent"
            }),
            fetchGuild(actualDiscordGuildId).catch(() => null),
            fetchGuildRoles(actualDiscordGuildId, { excludeManaged: false }).catch(() => [])
        ])
    );

    let memberRoles: string[] = [];
    let myRoles: any[] = [];
    let roleColor = 0;
    let roleName = "Membre";
    let displayName = session.user.name || "Voyageur";

    if (member) {
        memberRoles = member.roles;
        if (member.nick) displayName = member.nick;
        else if (member.user?.global_name) displayName = member.user.global_name;
        else if (member.user?.username) displayName = member.user.username;

        myRoles = allRoles.filter(r => memberRoles.includes(r.id));
        if (myRoles.length > 0) {
            const topRole = myRoles[0];
            roleName = topRole.name;
            roleColor = topRole.color;
        }

        if (roleName === "Membre") {
            const hasAdminRole = myRoles.some(r => (BigInt(r.permissions) & 0x8n) === 0x8n);
            const isOwner = guildInfo && guildInfo.owner_id === discordUserId;

            if (hasAdminRole || isOwner) {
                roleName = "Administrateur";
                roleColor = 0x5865F2;
            }
        }

    }

    // ── TIMEOUT DISCORD (« Exclure temporairement » / `communication_disabled_until`) ──
    // Un membre timeout garde SON rôle et reste membre, mais Discord lui coupe la parole.
    // On reflète cette modération : `isTimedOut` suspend l'accès dashboard pendant la durée
    // (géré côté layout : écran explicite + compte à rebours). Le membre n'est PAS exclu.
    let isTimedOut = false;
    let timedOutUntil: string | null = null;
    if (member && (member as any).communication_disabled_until) {
        const until = new Date((member as any).communication_disabled_until);
        if (!Number.isNaN(until.getTime()) && until.getTime() > Date.now()) {
            isTimedOut = true;
            timedOutUntil = until.toISOString();
        }
    }

    // ── SECURITY: Block ARCHIVED and BANNED — they cannot self-reactivate even if they re-join Discord ──
    if (profile?.status === "ARCHIVED" && !isGod) {
        return {
            ...baseContext,
            isAuthenticated: true,
            id: session.user.id,
            name: displayName,
            image: session.user.image || undefined,
            isMember: false,
            guildName: guildConfig?.name || "Serveur Inconnu",
            isArchived: true,
            scheduledDeletion: profile.scheduledDeletion?.toISOString() || null,
            hasPendingReactivation: !!profile.reactivationRequestedAt
        } as any;
    }

    if (profile?.status === "BANNED" && !isGod) {
        return {
            ...baseContext,
            isAuthenticated: true,
            id: session.user.id,
            name: displayName,
            image: session.user.image || undefined,
            isMember: false,
            guildName: guildConfig?.name || "Serveur Inconnu",
            isBanned: true,
            // Cause réelle du blocage, dite au membre (jamais un texte générique) : le motif
            // saisi à l'exclusion, ou celui du départ enregistré.
            banReason: profile.departureReason ?? null,
            scheduledDeletion: profile.scheduledDeletion?.toISOString() || null
        } as any;
    }

    // --- SERVER DELETED vs MEMBER KICKED DETECTION ---
    // If guildInfo is null AND member is null AND no Discord API error:
    // → the Discord server itself was deleted (the bot can't see the guild either)
    // If guildInfo exists but member is null:
    // → the user personally left/was kicked from the server (but server exists)
    // IMPORTANT: If memberFetchFailed (Discord API error, rate-limit, etc.) we skip this block
    // entirely to avoid false positives that would block legitimate admins/members.
    // ANTI-FANTÔME : quand guildInfo est null (cache 120s ou 404 frais), on revérifie
    // l'existence de la guilde HORS CACHE. Sans ça, le cache guilde maintenait
    // l'accès (ou un mauvais statut) jusqu'à 2 min après suppression du serveur
    // Discord. Ce chemin ne s'exécute que quand le membre est introuvable → coût
    // nul en trafic normal. Si Discord est injoignable, on ne conclut PAS à une
    // suppression (fail-safe) et on retombe sur le statut archivé — bloquant aussi.
    if (!memberFetchFailed && guildConfig && !member && profile && profile.status === "ACTIVE") {
        let serverDeleted = !guildInfo;
        if (serverDeleted) {
            try {
                serverDeleted = !(await fetchGuildExists(actualDiscordGuildId));
            } catch {
                serverDeleted = false;
            }
        }
        const isServerDeleted = serverDeleted;
        if (!isGod) {
            if (isServerDeleted) {
                // Server was deleted — force sign-out by returning isServerDeleted: true
                // The dashboard layout will handle the specific message + signout
                return {
                    ...baseContext,
                    isAuthenticated: true,
                    isMember: false,
                    isServerDeleted: true,
                    guildName: guildConfig?.name || "Serveur Inconnu",
                } as any;
            }
            // User left/was kicked — show "archived" as before
            return {
                ...baseContext,
                isAuthenticated: true,
                isMember: false,
                isArchived: true,
                guildName: guildConfig?.name || "Serveur Inconnu",
                scheduledDeletion: null,
            } as any;
        }
    }


    // --- NON-MEMBER CHECK (Not on Discord and not already handled) ---
    // RESILIENCE: If fetchGuildMember failed due to Discord API issue (rate-limit, timeout),
    // but the user has an active profile in the DB, we trust the DB and don't block them.
    // Effectif en projection finale via `resolveIsMember` (le fall-through seul
    // ne suffisait pas : `isMember` y était recalculé à `false`).
    if (!member && profile && profile.status === "ACTIVE" && memberFetchFailed) {
        // Discord API errored, but DB says user is active — trust DB, fall through to RBAC
        logger.warn(`[UserContext] Discord API error for known active member ${discordUserId} — falling back to DB`);
    } else if (!member) {
        return {
            ...baseContext,
            isAuthenticated: true,
            id: session.user.id,
            name: displayName,
            isMember: false,
            isArchived: profile?.status === "ARCHIVED",
            isBanned: profile?.status === "BANNED",
            banReason: profile?.status === "BANNED" ? profile.departureReason ?? null : null,
            guildName: guildConfig?.name || "Serveur Inconnu",
            isSuperAdmin: !!isGod,
        } as any;
    }

    // --- CAPACITY CHECK ---
    if (guildConfig && member) {
        if (!profile || profile.status !== "ACTIVE") {
            const activeMemberCount = await db.userProfile.count({
                where: { guildId: guildConfig.id, status: "ACTIVE" }
            });
            const maxMembers = (guildConfig as any).maxMembers || 350;

            if (activeMemberCount >= maxMembers) {
                return {
                    ...baseContext,
                    isAuthenticated: true,
                    id: session.user.id,
                    name: displayName,
                    isMember: true,
                    isCapacityFull: true
                };
            }
        }

        // NOTE: Profile creation is DEFERRED until after the DASHBOARD_ACCESS gatekeeper below.
        // This prevents unauthorized Discord members from getting auto-provisioned profiles.
    }

    // 1. Roles & Admin check
    const rolesMapping = (guildConfig?.rolesMapping as Record<string, PermissionId[]>) || {};
    // Chantier #72 — kill-switch God « Membres Spécifiques » : quand la plateforme
    // désactive les permissions individuelles, usersMapping est TOTALEMENT ignoré
    // (fail-closed). Aucune permission individuelle ne s'applique.
    const { getRbacUsersMappingEnabled } = await import("@/lib/platform-rbac");
    const rbacUsersMappingEnabled = await getRbacUsersMappingEnabled();
    const individualMapping = rbacUsersMappingEnabled
        ? ((guildConfig?.usersMapping as Record<string, PermissionId[]>) || {})
        : {};

    // Fail-closed : `dashboard:login` accordé au rôle @everyone (id = id Discord
    // de la guilde) ne configure PAS le RBAC — sinon tout le serveur entrerait
    // sans contrôle. Seul un rôle explicite compte (cohérent onboarding-actions).
    const { isRbacConfigured: isRbacExcludingEveryone } = await import("@/lib/onboarding-gating");
    const isRbacConfigured = isRbacExcludingEveryone(rolesMapping, effectiveGuildId);
    // Onboarding complet = serveur de jeu configuré (dofusServerId) ET rôles & permissions (RBAC).
    // Cohérent avec onboarding-actions.ts (2 étapes obligatoires).
    const isOnboardingComplete = isRbacConfigured && !!guildConfig?.dofusServerId;

    const hasDiscordAdminRole = myRoles.some(r => (BigInt(r.permissions || 0) & 0x8n) === 0x8n);
    const isOwner = guildInfo && guildInfo.owner_id === discordUserId;
    const hasDiscordAdmin = hasDiscordAdminRole || isOwner;

    // 🔄 Réconciliation du **propriétaire** : un transfert de serveur Discord n'émet aucun événement
    // que le site écoute. Le propriétaire live est la vérité ; on aligne la colonne une seule fois.
    // D7 — la colonne cible l'**identifiant interne** (`User.id`), jamais le snowflake : un
    // snowflake transitoire (onboarding) est remplacé ici à la première visite du propriétaire.
    // ⚠️ `ownerId` peut être `null` (STELLIUM) : `{ not }` seul ne matche pas `NULL` en SQL, d'où le `OR`.
    if (isOwner && guildConfig && guildConfig.ownerId !== session.user.id) {
        await db.guildConfig
            .updateMany({
                where: {
                    id: guildConfig.id,
                    OR: [{ ownerId: null }, { ownerId: { not: session.user.id } }],
                },
                data: { ownerId: session.user.id },
            })
            .catch(() => {
                /* best-effort : la visite suivante rejouera l'alignement */
            });
    }

    // MASTER ADMIN: Must be checked against the USER'S OWN roles, not all guild roles
    const userHasAdminPermission = memberRoles.some(rId => {
        const perms = rolesMapping[rId];
        return perms && perms.includes(PERMISSIONS.SYSTEM_GOD);
    }) || individualMapping[discordUserId]?.includes(PERMISSIONS.SYSTEM_GOD);

    const isAdmin = userHasAdminPermission || hasDiscordAdmin || isGod;
    const isAdminFinal = isAdmin;

    // ── Tour admin : flag "premier admin de la guilde" (source de vérité serveur, atomique) ──
    // Seul le TOUT PREMIER admin NON-God qui ouvre le Dashboard de CETTE guilde reçoit
    // le tour des modules (une seule fois). Un God ne "consomme" jamais ce flag.
    // updateMany conditionnel (!=update() unique) : si firstAdminViewAt IS NULL → ce code
    // le pose (count===1 => c'est le premier) ; sinon count===0 => un autre est déjà passé.
    // Fail-closed : si la BDD échoue, on n'accorde PAS le tour.
    let isFirstAdminForGuild = false;
    if (isAdminFinal && !isGod && guildConfig) {
        try {
            const firstAdminResult = await db.guildConfig.updateMany({
                where: { id: guildConfig.id, firstAdminViewAt: null } as any,
                data: { firstAdminViewAt: new Date() }
            });
            isFirstAdminForGuild = firstAdminResult.count > 0;
        } catch (err) {
            logger.error("[Tour Admin] Échec de la pose du flag premier admin", { guildId, error: err });
            isFirstAdminForGuild = false;
        }
    }

    // 2. Authorization Check (The Gatekeeper) — STRICT DENY-BY-DEFAULT
    // DASHBOARD_LOGIN is the ONLY permission that grants dashboard access.
    // COMMUNITY_ACCESS is a feature permission (Annuaire/Calendrier), NOT a login permission.
    // The onboarding flow enforces this: admins MUST assign dashboard:login to at least one role.
    const hasAuthorizedRole = memberRoles.some(rId => {
        const perms = rolesMapping[rId];
        if (!perms || perms.length === 0) return false;
        return perms.includes(PERMISSIONS.DASHBOARD_LOGIN);
    }) || individualMapping[discordUserId]?.some(p => p === PERMISSIONS.DASHBOARD_LOGIN);

    // SECURITY FIX (fail-open RBAC):
    // Previously, `memberFetchFailed` alone granted access to ANY authenticated user
    // even without a DB profile (the case `!member && memberFetchFailed` fell through
    // the gate below). An attacker could provoke a Discord API failure (rate-limit)
    // to bypass the role check entirely.
    //
    // Conservative fix: keep the resilience fallback ONLY when the user provably
    // has an ACTIVE profile in this guild in the DB (known member). A random
    // authenticated user with no profile now gets DENIED.
    const hasKnownActiveProfile = !!profile && profile.status === "ACTIVE";
    const isAuthorizedMember = hasAuthorizedRole || isAdminFinal || (memberFetchFailed && hasKnownActiveProfile);

    if (!member && !memberFetchFailed || !isAuthorizedMember) {
        return {
            ...baseContext,
            isAuthenticated: true,
            id: session.user.id,
            name: displayName,
            isMember: !!member || isGod,
            guildName: guildConfig?.name || "Serveur Inconnu",
            canViewDashboard: false,
            error: !isGod ? "Vous n'avez pas de rôle autorisé." : undefined
        } as any;
    }

    // 3. User Profile Creation / Maintenance
    // Track whether the profile already existed to prevent welcome spam
    const profileAlreadyExisted = !!profile;
    if (guildConfig && member && isAuthorizedMember) {
        const now = new Date();
        const joinedAt = member.joined_at ? new Date(member.joined_at) : null;

        if (!profile) {
            try {
                // 🔒 G1 — limite de guildes (`docs/ROADMAP.md`, chantier « limite-guildes ») : on ne crée un
                // profil que si l'utilisateur a encore de la place. Le comptage n'a lieu **qu'ici**
                // (chemin d'arrivée), jamais en haut de `_getUserContext` : ce serait un N+1 sur tout
                // le dashboard pour une règle qui ne concerne que les arrivées.
                const { isGuildLimitReached } = await import("@/server/guild-limit");
                if (await isGuildLimitReached(session.user.id)) {
                    return {
                        ...baseContext,
                        isAuthenticated: true,
                        id: session.user.id,
                        name: displayName,
                        isMember: !!member || isGod,
                        guildName: guildConfig?.name || "Serveur Inconnu",
                        canViewDashboard: false,
                        guildLimitReached: true,
                        error: "Vous faites déjà partie du nombre maximum de guildes.",
                    } as any;
                }

                // B-2 : le staff a pu remplir une ligne de registre **avant** l'inscription
                // (pseudo Dofus, tag Ankama, date d'arrivée, recruteur, essai, mules). Sans reprise,
                // ces informations resteraient invisibles : l'affichage donne la priorité au profil,
                // qui naîtrait vide. On les reporte donc sur le profil, puis on libère la ligne.
                const registryEntry = await db.memberRegistryEntry.findUnique({
                    where: { guildId_discordId: { guildId: guildConfig.id, discordId: discordUserId } },
                });

                profile = await db.userProfile.create({
                    data: {
                        userId: session.user.id,
                        guildId: guildConfig.id,
                        discordNickname: displayName,
                        discordRoleName: roleName,
                        discordRoleColor: roleColor,
                        discordJoinedAt: joinedAt,
                        discordCacheUpdatedAt: now,
                        lastActivityAt: now,
                        ...(registryEntry
                            ? {
                                pseudoDofus: registryEntry.pseudoDofus,
                                ankamaId: registryEntry.ankamaId,
                                guildJoinedAt: registryEntry.guildJoinedAt,
                                recruitedById: registryEntry.recruitedById,
                                trialValidated: registryEntry.trialValidated,
                                trialEndsAt: registryEntry.trialEndsAt,
                                altPseudos: registryEntry.altPseudos ?? undefined,
                            }
                            : {}),
                    }
                });

                if (registryEntry) {
                    // Les commentaires du staff suivent la fiche : ils visent désormais le profil
                    // (le schéma interdit les deux cibles à la fois — on bascule, on ne duplique pas).
                    try {
                        await db.memberRegistryComment.updateMany({
                            where: { guildId: guildConfig.id, discordId: discordUserId },
                            data: { profileId: profile.id, discordId: null },
                        });
                        await db.memberRegistryEntry.delete({ where: { id: registryEntry.id } });
                    } catch (e) {
                        // Non bloquant : le profil est créé et porte déjà les informations reportées.
                        logger.error("[UserContext] Reprise du registre impossible:", e);
                    }
                }

                // Invalidation du cache membre/rôles Discord pour que le rôle
                // octroyé au membre soit pris en compte immédiatement (évite le
                // cache 15s périmé qui retardait l'accès d'un nouvel arrivant).
                try {
                    invalidateDiscordCache(`member:${actualDiscordGuildId}:${discordUserId}`);
                    invalidateDiscordCache(`roles:${actualDiscordGuildId}`);
                } catch { /* non bloquant */ }

                // Audit & Onboarding — ONLY on genuine first-time creation (not P2002 fallback)
                (async () => {
                    try {
                        const { createAuditLog } = await import("./audit-actions");
                        await createAuditLog({
                            guildId: actualDiscordGuildId,
                            actorUserId: "SYSTEM",
                            actorName: "Platform System",
                            action: "PLATFORM_ARRIVAL",
                            targetType: "PROFILE",
                            targetId: profile!.id,
                            metadata: { description: displayName },
                            newValue: { displayName, roleName, discordJoinedAt: joinedAt }
                        });
                        if (guildConfig.welcomeEnabled) {
                            const { sendWelcomeNotifications } = await import("@/server/actions/onboarding-actions");
                            await sendWelcomeNotifications(guildConfig, profile!.id, displayName);
                        }
                    } catch (e) {
                        logger.error("[UserContext] Arrival processing error:", e);
                    }
                })();
            } catch (e: any) {
                if (e.code === 'P2002') {
                    // Profile already exists (race condition) — read it, do NOT re-send welcome
                    profile = await db.userProfile.findUnique({
                        where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } }
                    });
                } else {
                    // Ne jamais poursuivre avec un profil absent sur une erreur DB/FK :
                    // le contexte accordait sinon les permissions sur les seuls rôles Discord.
                    logger.error("[UserContext] Échec critique de création du profil", {
                        code: e?.code ?? null,
                        error: e?.message ?? String(e),
                    });
                    return { ...baseContext, isAuthenticated: false };
                }
            }
        } else {
            // SYNC DISCORD IDENTITY TO DB (Avoid stale nicknames in other modules like Polls)
            if (profile.discordNickname !== displayName) {
                try {
                    await db.userProfile.update({
                        where: { id: profile.id },
                        data: { discordNickname: displayName }
                    });
                } catch (e) {
                    logger.error("[getUserContext] Failed to sync discordNickname:", e);
                }
            }

            try { await PresenceManager.updatePresence(guildConfig.id, session.user.id); } catch { }
        }
    }

    // 4. Permissions Calculation
    const LEGACY_MAPPING: Record<string, PermissionId> = {
        "dashboard:access": PERMISSIONS.DASHBOARD_LOGIN,
        "bienvenue:view": PERMISSIONS.DASHBOARD_LOGIN,
        "resources:view": PERMISSIONS.DASHBOARD_LOGIN,
        "docs:view": PERMISSIONS.DASHBOARD_LOGIN,
        "profile:view_all": PERMISSIONS.COMMUNITY_ACCESS,
        "polls:view": PERMISSIONS.COMMUNITY_ACCESS,
        "calendar:view": PERMISSIONS.COMMUNITY_ACCESS,
        "chat:view": PERMISSIONS.COMMUNITY_ACCESS,
        "chat:moderate": PERMISSIONS.COMMUNITY_MOD,
        "calendar:manage": PERMISSIONS.COMMUNITY_MOD,
        "missions:view": PERMISSIONS.MISSIONS_PLAY,
        "missions:manage": PERMISSIONS.MISSIONS_OFFICER,
        "missions:validate": PERMISSIONS.MISSIONS_OFFICER,
        "game:ocre_view": PERMISSIONS.GAME_VIEW,
        "game:ladder_view": PERMISSIONS.GAME_VIEW,
        "game:quests_view": PERMISSIONS.GAME_VIEW,
        "game:worldmap_view": PERMISSIONS.GAME_VIEW,
        "game:minigames_view": PERMISSIONS.GAME_VIEW,
        "songes:view": PERMISSIONS.GAME_OPERATIONS,
        "songes:create": PERMISSIONS.GAME_OPERATIONS,
        "songes:join": PERMISSIONS.GAME_OPERATIONS,
        "game:services_view": PERMISSIONS.GAME_OPERATIONS,
        "game:dj_quests_view": PERMISSIONS.GAME_OPERATIONS,
        "admin:member_manage": PERMISSIONS.STAFF_MEMBER_MGMT,
        "admin:relance_manage": PERMISSIONS.STAFF_MEMBER_MGMT,
        "admin:member_vacation_edit": PERMISSIONS.STAFF_MEMBER_MGMT,
        "presentation:edit": PERMISSIONS.STAFF_CONTENT,
        "docs:view_admin": PERMISSIONS.STAFF_CONTENT,
        "admin:audit": PERMISSIONS.STAFF_AUDIT,
        // NOTE: l'ancienne permission "stats:view" n'est PAS remappée vers STAFF_AUDIT :
        // le faire octroyait par accident l'accès Audit Logs à tout rôle legacy "stats:view".
        "admin:settings": PERMISSIONS.SYSTEM_CONFIG,
        "admin:full": PERMISSIONS.SYSTEM_GOD,
    };

    const permissionSet = new Set<PermissionId>();
    memberRoles.forEach(rId => {
        const perms = rolesMapping[rId];
        if (perms) perms.forEach(p => {
            permissionSet.add(p as PermissionId);
            if (LEGACY_MAPPING[p]) permissionSet.add(LEGACY_MAPPING[p]);
        });
    });

    const personalPerms = individualMapping[discordUserId];
    if (personalPerms) personalPerms.forEach(p => {
        permissionSet.add(p as PermissionId);
        if (LEGACY_MAPPING[p]) permissionSet.add(LEGACY_MAPPING[p]);
    });

    // noRolesConfigured (guilde fraîche sans mapping) : avant, le fallback ouvrait
    // La guilde / dispos à TOUS les membres avant même la config RBAC (fuite
    // everyone). Désormais seuls les ADMINS gardent l'accès (via isAdminFinal) —
    // les membres attendent le mapping explicite (fail-closed).
    const canViewWelcome = permissionSet.has(PERMISSIONS.DASHBOARD_LOGIN) || isAdminFinal;
    const canViewPresentation = permissionSet.has(PERMISSIONS.PRESENTATION_VIEW) || isAdminFinal;
    const canEditPresentation = permissionSet.has(PERMISSIONS.STAFF_CONTENT) || isAdminFinal;
    const canViewDocs = permissionSet.has(PERMISSIONS.DASHBOARD_LOGIN) || isAdminFinal;
    const canViewAdminDocs = permissionSet.has(PERMISSIONS.STAFF_CONTENT) || isAdminFinal;
    const canViewCommands = permissionSet.has(PERMISSIONS.COMMANDS_VIEW) || isAdminFinal;
    const canViewRoster = permissionSet.has(PERMISSIONS.COMMUNITY_ACCESS) || isAdminFinal;
    // Module Disponibilités : accès communauté OU permission dédiée `availability:view`.
    // Le module toggle (`mod.availability`) reste le verrou principal (applyModule).
    const canViewAvailability = permissionSet.has(PERMISSIONS.COMMUNITY_ACCESS) || permissionSet.has(PERMISSIONS.AVAILABILITY_VIEW) || isAdminFinal;
    const canManageMembers = permissionSet.has(PERMISSIONS.STAFF_MEMBER_MGMT) || isAdminFinal;
    // Suppression définitive (B-3) : permission dédiée, **fail-closed** — jamais accordée par défaut.
    const canDeleteMembers = permissionSet.has(PERMISSIONS.STAFF_MEMBER_DELETE) || isAdminFinal;
    const canManagePoints = permissionSet.has(PERMISSIONS.POINTS_MANAGE) || isAdminFinal;
    const canViewMissions = permissionSet.has(PERMISSIONS.MISSIONS_PLAY) || isAdminFinal;
    const canManageMissions = permissionSet.has(PERMISSIONS.MISSIONS_OFFICER) || isAdminFinal;
    const canValidateMissions = permissionSet.has(PERMISSIONS.MISSIONS_OFFICER) || isAdminFinal;
    const canManageBonus = permissionSet.has(PERMISSIONS.MISSIONS_OFFICER) || isAdminFinal;
    // La modération des activités ouvre la consultation des pages Songes / Donjons & Quêtes
    // (pour voir et clôturer les posts/runs des autres) sans donner création ni inscription.
    const canViewSonges = permissionSet.has(PERMISSIONS.GAME_OPERATIONS) || permissionSet.has(PERMISSIONS.GAME_MODERATE) || isAdminFinal;
    const canCreateSonges = permissionSet.has(PERMISSIONS.GAME_OPERATIONS) || isAdminFinal;
    const canJoinSonges = permissionSet.has(PERMISSIONS.GAME_OPERATIONS) || isAdminFinal;
    // Modération des activités : clôturer/rouvrir la run d'un autre membre (permission dédiée,
    // distincte de l'organisation de ses propres runs).
    const canManageSonges = permissionSet.has(PERMISSIONS.GAME_MODERATE) || isAdminFinal;
    const canViewOcre = permissionSet.has(PERMISSIONS.GAME_VIEW) || isAdminFinal;
    // #66bis : la Galerie Stuff appartient à "Encyclopédie de jeu" (GAME_VIEW) uniquement.
    // Avant : COMMUNITY_ACCESS suffisait (chevauchement non documenté). Décision produit 16/08.
    const canViewStuffGallery = permissionSet.has(PERMISSIONS.GAME_VIEW) || isAdminFinal;
    const canViewLadder = permissionSet.has(PERMISSIONS.GAME_VIEW) || isAdminFinal;
    const canViewQuests = permissionSet.has(PERMISSIONS.GAME_VIEW) || isAdminFinal;
    const canViewWorldmap = permissionSet.has(PERMISSIONS.GAME_VIEW) || isAdminFinal;
    const canViewDJQuests = permissionSet.has(PERMISSIONS.GAME_OPERATIONS) || permissionSet.has(PERMISSIONS.GAME_MODERATE) || isAdminFinal;
    // Modération des activités : fermer le post d'un autre membre (clôture tracée par motif),
    // en plus du créateur et de l'admin. Distinct de GAME_OPERATIONS (ses propres posts).
    const canManageFinder = permissionSet.has(PERMISSIONS.GAME_MODERATE) || isAdminFinal;
    // #138 — Module Succès dédié : indépendant du finder DJ (GAME_OPERATIONS). Permission
    // `success:view` seule pour v1 — canEditOwnSucces / canViewGuildSucces exposés séparément
    // pour granularité future (ex. « cocher pour un autre » = permission dédiée plus tard).
    const canViewSucces = permissionSet.has(PERMISSIONS.SUCCESS_VIEW) || isAdminFinal;
    const canEditOwnSucces = canViewSucces;
    const canViewGuildSucces = canViewSucces;
    const canManageChallenges = permissionSet.has(PERMISSIONS.CHALLENGES_MANAGE) || isAdminFinal;
    const canViewDefis = permissionSet.has(PERMISSIONS.SUCCESS_VIEW) || isAdminFinal;
    const canViewServices = permissionSet.has(PERMISSIONS.GAME_OPERATIONS) || isAdminFinal;
    // Marché — une permission unique porte « participer » (voir, publier, réserver,
    // offrir) ; `market:moderate` est réservée à la modération (sensible).
    const canViewMarket = permissionSet.has(PERMISSIONS.MARKET_TRADE) || isAdminFinal;
    const canManageMarket = permissionSet.has(PERMISSIONS.MARKET_MODERATE) || isAdminFinal;
    const canViewMiniGames = permissionSet.has(PERMISSIONS.GAME_VIEW) || isAdminFinal;
    const canViewCalendar = permissionSet.has(PERMISSIONS.COMMUNITY_ACCESS) || isAdminFinal;
    const canManageCalendar = permissionSet.has(PERMISSIONS.COMMUNITY_MOD) || isAdminFinal;
    const canManageRaid = permissionSet.has(PERMISSIONS.RAID_OFFICER) || isAdminFinal;
    const canJoinRaid = permissionSet.has(PERMISSIONS.RAID_MEMBER) || isAdminFinal;
    const canEditVacation = permissionSet.has(PERMISSIONS.STAFF_MEMBER_MGMT) || isAdminFinal;
    const canViewPolls = permissionSet.has(PERMISSIONS.COMMUNITY_ACCESS) || isAdminFinal;
    const canCreatePolls = permissionSet.has(PERMISSIONS.POLLS_CREATE) || isAdminFinal;
    const canManageRelance = permissionSet.has(PERMISSIONS.STAFF_MEMBER_MGMT) || isAdminFinal;
    const canManageReactionRoles = permissionSet.has(PERMISSIONS.STAFF_REACTION_ROLES) || isAdminFinal;
    const canManageTickets = permissionSet.has(PERMISSIONS.STAFF_TICKETS) || isAdminFinal;
    // Sondages programmés (module staff) : la permission dédiée ouvre la page et
    // les actions ; le module effectif est appliqué à la projection (plus bas).
    const canSchedulePolls = permissionSet.has(PERMISSIONS.STAFF_SCHEDULED_POLLS) || isAdminFinal;
    const canManageRBAC = permissionSet.has(PERMISSIONS.SYSTEM_RBAC) || hasDiscordAdmin || isGod;
    const canViewSettings = permissionSet.has(PERMISSIONS.SYSTEM_CONFIG) || isAdminFinal;
    const canViewAuditLogs = permissionSet.has(PERMISSIONS.STAFF_AUDIT) || isAdminFinal;

    // BUGFIX: Fall back to DEFAULT_MODULES when no GuildModules record exists in DB.
    // Without this, mod = null → !!mod?.X = false → applyModule(false, perm) = false for ALL non-admins.
    const rawModules = (guildConfig as any)?.modules ?? DEFAULT_MODULES;
    // 🔒 Verrou God (guilde ∪ plateforme) : règle PURE partagée
    // (`src/lib/module-lock.ts`) — un module coupé par le God (pour cette guilde
    // **ou** pour toute la plateforme) est OFF effectif « y compris pour
    // l'admin », donc `canView*/canManage*` doivent le refléter. Sans cette
    // ligne, la sidebar masquait le module mais les pages/URL directes et le bot
    // l'ouvraient encore.
    const mod = applyGodLocks(rawModules, [
        ...normalizeGodLocks((rawModules as any)?.disabledByGod),
        ...(await getPlatformModuleState()).locks,
    ]);
    // Refonte onboarding §9 — seul le God plateforme contourne les modules
    // désactivés. Ni les natifs Discord ni les dieux délégués : « désactivé =
    // invisible », y compris pour l'admin (le verrou God et les toggles
    // s'appliquent à tout le monde sauf staff plateforme).
    const bypassModules = isGod;

    const applyModule = (moduleEnabled: any, perm: boolean): boolean =>
        !!(bypassModules ? perm : (moduleEnabled !== false) && perm);

    // #23 — persiste l'avatar FRAIS (hash live Discord) sur `User.image` quand il est périmé.
    // Les URLs OAuth persistées (`cdn.discordapp.com/.../hash.png` sans `?size`) deviennent
    // lourdes ET 404 quand le membre change son avatar → on les rafraîchit en écriture
    // conditionnelle (aucun écrit si déjà à jour → pas de write amplification).
    try {
        if (member?.user?.avatar && session.user.id && discordUserId) {
            const freshAvatarUrl = buildDiscordAvatarUrl(discordUserId, member.user.avatar);
            const storedImage = session.user.image;
            if (freshAvatarUrl && storedImage && storedImage !== freshAvatarUrl && isDiscordAvatarUrl(storedImage)) {
                void db.user.update({ where: { id: session.user.id }, data: { image: freshAvatarUrl } }).catch(() => { });
            }
        }
    } catch { /* non bloquant */ }

    const finalContext = {
        isAuthenticated: true,
        id: session.user.id,
        // 🔴 Identité Discord **distincte** de `id` : tout ce qui est pingé sur Discord
        // ou écrit dans une colonne `*DiscordId` (prise en charge, clôture, audit) doit
        // utiliser ce flocon. Le confondre avec `session.user.id` (cuid) produisait la
        // mention morte `<@cmlozn4dj000g01mj6d1lz4iw>` constatée en bêta (16/10/2026).
        discordId: discordUserId ?? null,
        name: displayName,
        image: (() => {
            // #23 — avatars Discord bornés en taille (`?size=256`, webp) → chargement fiable.
            if (member?.user?.avatar) {
                return buildDiscordAvatarUrl(discordUserId, member.user.avatar) || undefined;
            }
            if (member?.avatar) {
                return buildGuildAvatarUrl(effectiveGuildId, discordUserId, member.avatar) || undefined;
            }
            return session.user.image || undefined;
        })(),
        roleName: isGod && roleName === "Membre" ? "Administrateur" : roleName,
        roleNames: memberRoles.map(rId => (guildInfo as any)?.roles?.find((r: any) => r.id === rId)?.name || "Inconnu"),
        roleColor: isGod && roleColor === 0 ? 0x5865F2 : roleColor,
        canViewDashboard: true,
        canViewPresentation: !!applyModule(!!mod?.presentation, !!canViewPresentation),
        canViewWelcome: !!applyModule(!!(guildConfig?.welcomeEnabled && guildConfig?.welcomeDashboardEnabled), !!canViewWelcome),
        canViewDocs: !!applyModule(!!mod?.docs, !!canViewDocs),
        canViewAdminDocs: !!canViewAdminDocs,
        canViewCommands: !!applyModule(!!mod?.commandes, !!canViewCommands),
        // Ressources : avant, perm `true` en dur → visible par TOUS dès le module
        // actif (fuite everyone). Désormais permission COMMUNITY_ACCESS requise.
        canViewResources: !!applyModule(!!mod?.resources, permissionSet.has(PERMISSIONS.COMMUNITY_ACCESS) || isAdminFinal),
        canViewProfile: !!applyModule(!!mod?.profile, true),
        canManageMembers: !!canManageMembers,
        canDeleteMembers: !!canDeleteMembers,
        canViewMissions: !!applyModule(!!mod?.missions, !!canViewMissions),
        canManageMissions: !!applyModule(!!mod?.missions, !!canManageMissions),
        canValidateMissions: !!applyModule(!!mod?.missions, !!canValidateMissions),
        canManageBonus: !!canManageBonus,
        canViewRoster: !!applyModule(!!mod?.roster, !!canViewRoster),
        canViewAvailability: !!applyModule(!!mod?.availability, !!canViewAvailability),
        canViewSonges: !!applyModule(!!mod?.songes, !!canViewSonges),
        canCreateSonges: !!applyModule(!!mod?.songes, !!canCreateSonges),
        canJoinSonges: !!applyModule(!!mod?.songes, !!canJoinSonges),
        canManageSonges: !!applyModule(!!mod?.songes, !!canManageSonges),
        canViewOcre: !!applyModule(!!mod?.ocre, !!canViewOcre),
        canViewLadder: !!applyModule(!!mod?.ladder, !!canViewLadder) && !!guildConfig?.dofusServerId,
        canSyncLadder: !!applyModule(!!mod?.ladderSync, !!isAdminFinal),
        canManualSyncLadder: !!mod?.manualLadderSync,
        canViewQuests: !!applyModule(!!mod?.quests, !!canViewQuests),
        canViewWorldmap: !!applyModule(!!mod?.worldmap, !!canViewWorldmap),
        canViewFinder: !!applyModule(!!mod?.donjons, !!canViewDJQuests),
        canManageFinder: !!applyModule(!!mod?.donjons, !!canManageFinder),
        canViewSucces: !!applyModule(!!mod?.succes, !!canViewSucces),
        canEditOwnSucces: !!applyModule(!!mod?.succes, !!canEditOwnSucces),
        canViewGuildSucces: !!applyModule(!!mod?.succes, !!canViewGuildSucces),
        canViewEncyclopedie: !!applyModule(!!mod?.encyclopedie, true),
        canViewDefis: !!applyModule(!!mod?.defis, !!canViewDefis),
        canManageChallenges: !!applyModule(!!mod?.defis, !!canManageChallenges),
        canViewServices: !!applyModule(!!mod?.services, !!canViewServices),
        canViewMarket: !!applyModule(!!mod?.marche, !!canViewMarket),
        canManageMarket: !!applyModule(!!mod?.marche, !!canManageMarket),
        canViewStuffGallery: !!applyModule(!!mod?.gallery, !!canViewStuffGallery),
        canViewMiniGames: !!applyModule(!!mod?.minigames, !!canViewMiniGames),
        canViewPolls: !!applyModule(!!mod?.polls, !!canViewPolls),
        canCreatePolls: !!applyModule(!!mod?.polls, !!canCreatePolls),
        canSchedulePolls: !!applyModule(!!mod?.scheduledPolls, !!canSchedulePolls),
        canViewCalendar: !!applyModule(!!mod?.calendar, !!canViewCalendar),
        canManageCalendar: !!applyModule(!!mod?.calendar, !!canManageCalendar),
        canManageRaid: !!applyModule(!!mod?.calendar, !!canManageRaid),
        canJoinRaid: !!applyModule(!!mod?.calendar, !!canJoinRaid),
        canEditVacation: !!canEditVacation,
        canViewDJQuests: !!applyModule(!!mod?.donjons, !!canViewDJQuests),
        canEditPresentation: !!applyModule(!!mod?.presentation, !!canEditPresentation),
        canManageRelance: !!canManageRelance,
        canManageReactionRoles: !!applyModule(!!mod?.reactionRoles, !!canManageReactionRoles),
        canManageTickets: !!applyModule(!!mod?.tickets, !!canManageTickets),
        canManageRBAC: !!canManageRBAC,
        canManagePoints: !!canManagePoints,
        canViewSettings: !!canViewSettings,
        canViewAuditLogs: !!canViewAuditLogs,
        isAdmin: !!isAdminFinal,
        isFirstAdminForGuild,
        isDiscordAdmin: !!(hasDiscordAdmin || isGod),
        isGuildOwner: !!isOwner,
        isSuperAdmin: !!isGod,
        // Résilience panne Discord : un membre connu et ACTIF en base reste
        // membre sur erreur API (repli BDD) ; un 404 (kick/départ) bloque
        // toujours — règle pure `resolveIsMember`, fail-closed préservé.
        isMember: resolveIsMember({
            memberPresent: !!member,
            isGod,
            memberFetchFailed,
            hasKnownActiveProfile,
        }),
        isTimedOut,
        timedOutUntil,
        hasPseudoIssue: !profile?.pseudoDofus || profile.pseudoDofus.startsWith("Voyageur"),
        hasPreferredActivities: !!((profile?.preferredActivities as string[])?.length),
        hasSeenWelcome: !!profile?.hasSeenWelcome,
        pseudoDofus: profile?.pseudoDofus,
        ankamaId: profile?.ankamaId,
        profileId: profile?.id,
        guildName: guildConfig?.name || "Serveur Inconnu",
        dofusServerId: guildConfig?.dofusServerId,
        joinedAt: member?.joined_at ? new Date(member.joined_at).toISOString() : null,
        guildId: effectiveGuildId,
        roles: memberRoles,
        isCapacityFull: false,
        scheduledDeletion: null,
        createdAt: profile?.createdAt?.toISOString() || null,
        newsBroadcastEnabled: guildConfig?.newsBroadcastEnabled || false,
        metamobPseudo: profile?.metamobPseudo,
        classe: profile?.classe,
        dofusLevel: toTotalDofusLevel(profile?.dofusLevel, profile?.totalXp),
        altPseudos: (profile?.altPseudos as any[]) || [],
        pinnedNavItems: profile?.pinnedNavItems || [],
        hiddenNavItems: profile?.hiddenNavItems || [],
        isOnboardingComplete: !!isOnboardingComplete,
        missionVitrineMode: !!guildConfig?.missionVitrineMode,
    };

    if (!isOnboardingComplete && !isGod) {
        // Verrou onboarding : l'admin ne garde que le Centre Admin (+ les
        // pages /admin/* atteignables). En particulier, ni « La guilde » ni
        // « Commandes Bot Discord » ne fuient dans la navbar à la 1re arrivée.
        finalContext.canViewWelcome = false;
        finalContext.canViewCommands = false;
        finalContext.canViewPresentation = false;
        finalContext.canViewDocs = false;
        finalContext.canViewAdminDocs = false;
        finalContext.canViewResources = false;
        finalContext.canViewProfile = false;
        finalContext.canManageMembers = false;
        finalContext.canDeleteMembers = false;
        finalContext.canViewMissions = false;
        finalContext.canManageMissions = false;
        finalContext.canValidateMissions = false;
        finalContext.canManageBonus = false;
        finalContext.canViewRoster = false;
        finalContext.canViewAvailability = false;
        finalContext.canViewSonges = false;
        finalContext.canCreateSonges = false;
        finalContext.canJoinSonges = false;
        finalContext.canManageSonges = false;
        finalContext.canViewOcre = false;
        finalContext.canViewLadder = false;
        finalContext.canSyncLadder = false;
        finalContext.canManualSyncLadder = false;
        finalContext.canViewQuests = false;
        finalContext.canViewWorldmap = false;
        finalContext.canViewFinder = false;
        finalContext.canManageFinder = false;
        finalContext.canViewSucces = false;
        finalContext.canEditOwnSucces = false;
        finalContext.canViewGuildSucces = false;
        finalContext.canViewEncyclopedie = false;
        finalContext.canViewDefis = false;
        finalContext.canManageChallenges = false;
        finalContext.canViewServices = false;
        finalContext.canViewMarket = false;
        finalContext.canManageMarket = false;
        finalContext.canViewStuffGallery = false;
        finalContext.canViewMiniGames = false;
        finalContext.canViewPolls = false;
        finalContext.canCreatePolls = false;
        finalContext.canSchedulePolls = false;
        finalContext.canViewCalendar = false;
        finalContext.canManageCalendar = false;
        finalContext.canManageRaid = false;
        finalContext.canJoinRaid = false;
        finalContext.canEditVacation = false;
        finalContext.canViewDJQuests = false;
        finalContext.canEditPresentation = false;
        finalContext.canManageRelance = false;
        finalContext.canManagePoints = false;
        finalContext.canViewAuditLogs = false;
    }

    // Store in Redis before returning.
    // SECURITY/UX: ne JAMAIS mettre en cache un contexte "refusé" (guilde non
    // autorisée OU rôle insuffisant) : sinon un rôle octroyé resterait ignoré
    // jusqu'à expiration du TTL (latence "il faut attendre" après l'octroi).
    // Ne JAMAIS mettre en cache un contexte incomplet (onboarding non terminé) :
    // sinon un "isOnboardingComplete: false" transitoire resterait actif 60s
    // même après que l'admin ait fini la configuration de la guilde.
    // Ni un verdict `isMember: false` : un flake Discord d'une seconde
    // verrouillerait sinon le membre 60 s (« Accès Restreint » fantôme).
    const isDeniedContext = !finalContext.isAuthenticated || !finalContext.canViewDashboard || !finalContext.isOnboardingComplete || !finalContext.isMember;
    if (!isDeniedContext) {
        await redis.set(redisKey, JSON.stringify(finalContext), "EX", REDIS_CACHE_TTL_SEC).catch(() => { });
    }

    return finalContext;
}

/**
 * Get all guilds where the user has an active profile.
 * Used for the guild switcher (multi-tenant support).
 */
/**
 * Cache **par requête** : le layout et les composants peuvent demander la même
 * liste sans refaire `auth()` + la requête profils. Jamais de cache partagé
 * (la liste est propre à l'utilisateur).
 */
export const getUserGuilds = cache(async () => {
    const session = await auth();
    if (!session?.user?.id) return [];

    // Capturé avant la closure du span : le narrowing de `session.user` ne survit pas
    // dans une fonction de rappel (TS18048).
    const userId = session.user.id;

    try {
        const profiles = await withSpan("userGuilds.query", "db", () =>
            db.userProfile.findMany({
                where: {
                    userId,
                    status: "ACTIVE"
                },
                include: {
                    guild: {
                        select: {
                            discordGuildId: true,
                            name: true,
                            iconUrl: true
                        }
                    }
                },
                orderBy: {
                    guild: {
                        name: 'asc'
                    }
                }
            })
        );

        return profiles.map(p => ({
            id: p.guild.discordGuildId,
            name: p.guild.name,
            iconUrl: p.guild.iconUrl
        }));
    } catch (error) {
        logger.error("Error fetching user guilds:", error);
        return [];
    }
});

/**
 * Liste des serveurs Discord du membre — SANS cache partagé.
 * L'ancien `next: { revalidate: 30 }` partageait la réponse entre
 * utilisateurs (la clé de cache Next est l'URL seule, pas le header
 * Authorization) : un membre pouvait recevoir la liste d'un autre
 * (fuite + portail vide fantôme). Le portail se visite rarement :
 * appel direct à chaque chargement (`no-store`).
 */
const fetchDiscordUserGuilds = async (accessToken: string) => {
    try {
        const res = await fetch("https://discord.com/api/v10/users/@me/guilds", {
            headers: { Authorization: `Bearer ${accessToken}` },
            cache: "no-store",
        });
        if (!res.ok) return { error: true, status: res.status, data: [] };
        const data = await res.json();
        if (!Array.isArray(data)) return { error: true, status: 502, data: [] };
        return { error: false, status: 200, data };
    } catch (e) {
        return { error: true, status: 500, data: [] };
    }
};

/**
 * Item du portail multi-guilde (getGuildsSeparated).
 * `hasAccess` = le membre a déjà franchi le gatekeeper RBAC (profil ACTIVE) OU est
 * admin Discord. `accessLabel` est un libellé HONNÊTE : un candidat (sans profil,
 * sans rôle autorisé) voit « Rôle d'accès requis » — jamais « Accès Membre ».
 */
export type GuildPortalItem = {
    id: string;
    name: string;
    icon: string | null;
    isAdmin: boolean;
    hasAccess: boolean;
    accessLabel: string;
};

export async function getGuildsSeparated(): Promise<{
    active: GuildPortalItem[];
    pending: Array<{ id: string; name: string; icon: string | null; isBotPresent?: boolean }>;
    /**
     * Serveurs où l'utilisateur est admin/owner mais EXCLUS du déploiement par
     * un gel explicite (whitelist désactivée) ou le kill-switch auto-onboarding.
     * Affichés « En attente de validation » au lieu de disparaître (piège §9 doc).
     * Guildes bannies : exclues silencieusement (fail-closed côté info).
     */
    awaiting: Array<{ id: string; name: string; icon: string | null }>;
    /**
     * Discord n'a **pas répondu** (429, scope refusé, 5xx, réseau, jeton absent) :
     * les listes vides ne prouvent rien. La porte visiteur reste fermée
     * (fail-closed) tant que ce drapeau est vrai — un échec **transitoire** ne
     * doit jamais être lu comme « aucune guilde ».
     */
    lookupFailed: boolean;
    rateLimited: boolean;
    /**
     * true quand Discord refuse le token (401/403) : le scope `guilds` manque
     * (autorisation ancienne sans ce scope, Discord ne redemande jamais tout
     * seul). Ni F5 ni déco/reco simple ne réparent : il faut un re-consentement
     * explicite (bouton « Reconnecter avec l'accès serveurs »).
     */
    needsReconnect: boolean;
    /**
     * Plafond de guildes atteint pour l'utilisateur courant — **source unique** de l'état :
     * le portail, le tiroir « Gestion SigilOS » et la carte de déploiement le lisent ici.
     * **Fail-closed** : tant que le comptage n'a pas réussi, vaut `true` (aucune offre).
     */
    guildLimitReached: boolean;
    /** Seuil courant, pour que l'écran l'écrive sans le recalculer. */
    guildLimit: number;
}> {
    const session = await auth();
    if (!session?.user?.id) {
        return {
            active: [],
            pending: [],
            awaiting: [],
            lookupFailed: false,
            rateLimited: false,
            needsReconnect: false,
            guildLimitReached: false,
            guildLimit: GUILD_LIMIT_DEFAULT,
        };
    }

    const userId = session.user.id;

    // 🔒 Plafond de guildes — mesuré **une seule fois**, ici. `isGuildLimitReached` est
    // fail-closed (God exempté) ; si la lecture échoue, on masque l'offre plutôt que de laisser
    // un écran promettre un déploiement que la garde G2 refusera.
    let guildLimitReached = true;
    let guildLimit = GUILD_LIMIT_DEFAULT;
    try {
        const { isGuildLimitReached, readGuildLimit } = await import("@/server/guild-limit");
        [guildLimitReached, guildLimit] = await Promise.all([
            isGuildLimitReached(userId),
            readGuildLimit(),
        ]);
    } catch {
        guildLimitReached = true;
    }

    // 1. Get all guilds where the Bot is active (from DB)
    const portalConfigs = await db.guildConfig.findMany({
        select: { discordGuildId: true, name: true, iconUrl: true, isActive: true, deletedAt: true },
    });
    const { isGuildUnavailableForDeployment } = await import("@/lib/onboarding-gating");
    const activeConfigs = portalConfigs.filter((config) => config.isActive && config.deletedAt == null);
    // Configs désactivées ou supprimées (deletedAt) : jamais proposées dans « Déploiement ».
    const unavailableConfigGuildIds = new Set(
        portalConfigs
            .filter((config) => isGuildUnavailableForDeployment(config))
            .map((config) => config.discordGuildId),
    );

    const { verifyGuildAccessibility } = await import("@/server/discord");
    const allowedGuildsDB = await db.allowedGuild.findMany({
        where: { isActive: true },
        select: { discordGuildId: true, isActive: true }
    });
    const allowedIdsWhitelist = new Set(allowedGuildsDB.map(g => g.discordGuildId));

    // Also fetch ALL allowed guilds (including inactive) to detect "deleted by GOD" status
    const allAllowedGuilds = await db.allowedGuild.findMany({
        select: { discordGuildId: true, isActive: true, name: true }
    });
    const allowedGuildStatusMap = new Map(allAllowedGuilds.map(g => [g.discordGuildId, { isActive: g.isActive, name: g.name }]));

    // Fetch platform bans for guilds to filter out banned servers
    const bannedGuilds = await db.platformBan.findMany({
        where: { entityType: "GUILD" },
        select: { discordId: true }
    });
    const bannedGuildIdSet = new Set(bannedGuilds.map(b => b.discordId));

    // Autonomous & Pre-whitelisted eligibility:
    // A guild is allowed for deployment if NOT banned in PlatformBan
    // AND NOT explicitly deactivated (isActive === false) in AllowedGuild by God
    // AND (already whitelisted OR auto-onboarding kill-switch ON).
    // Kill-switch OFF (God) = brand-new guilds go to the God queue, NOT to the
    // user portal. Existing active guilds are unaffected.
    const platformCfg = await db.platformConfig.findUnique({
        where: { id: "singleton" },
        select: { autoOnboardingEnabled: true },
    }).catch(() => null);
    const autoOnboardingOn = platformCfg?.autoOnboardingEnabled !== false;
    const isAllowedForDeployment = (guildId: string) => {
        if (bannedGuildIdSet.has(guildId)) return false;
        const status = allowedGuildStatusMap.get(guildId);
        if (status && status.isActive === false) return false;
        if (!status && !autoOnboardingOn) return false;
        return true;
    };

    const validatedActive = await Promise.all(
        activeConfigs.map(async (g) => {
            const isAccessible = await verifyGuildAccessibility(g.discordGuildId);
            return { ...g, isAccessible };
        })
    ).then(results => results.filter(r => r.isAccessible));

    const activeIds = new Set(validatedActive.map(g => g.discordGuildId));

    const account = await db.account.findFirst({
        where: { userId, provider: "discord" },
        select: { access_token: true, providerAccountId: true }
    });

    if (!account?.access_token) {
        // Aucun jeton Discord : on n'a **pas** pu interroger Discord. Un
        // re-consentement est la seule sortie (fail-closed, jamais « pas de guilde »).
        return {
            active: [],
            pending: [],
            awaiting: [],
            lookupFailed: true,
            rateLimited: false,
            needsReconnect: true,
            guildLimitReached,
            guildLimit,
        };
    }
    const discordUserIdForPortal = account.providerAccountId || null;

    // 🔁 Cache 60 s : le callback `signIn` a déjà lu cette liste. Sans lui, ce
    // second appel immédiat recevait un 429 (mesure du 16/11/2026). Cache absent
    // (expiré, Redis KO, entrée invalide) ⇒ appel Discord normal : le cache ne
    // décide jamais d'un accès.
    const { cacheDiscordUserGuilds, readDiscordUserGuildsCache } = await import(
        "@/server/discord-guilds-cache"
    );
    const cachedGuilds = discordUserIdForPortal
        ? await readDiscordUserGuildsCache(discordUserIdForPortal)
        : null;
    const { error, status, data: userGuildsData } = cachedGuilds
        ? { error: false, status: 200, data: cachedGuilds }
        : await fetchDiscordUserGuilds(account.access_token);
    if (!cachedGuilds && !error && discordUserIdForPortal) {
        // Alimente le cache pour la landing → portail (même session, < 60 s).
        await cacheDiscordUserGuilds(discordUserIdForPortal, userGuildsData);
    }

    if (error) {
        const dbProfiles = await db.userProfile.findMany({
            where: { userId, status: "ACTIVE", guild: { isActive: true, deletedAt: null } },
            include: { guild: true }
        });
        const baseFromDb = dbProfiles
            .filter(p => allowedIdsWhitelist.has(p.guild.discordGuildId))
            .map(p => ({
                id: p.guild.discordGuildId,
                name: p.guild.name,
                icon: p.guild.iconUrl,
                isAdmin: false,
                dbActive: true,
            }));
        // Repli Discord en panne : on tente quand même la vérif live (fail-safe
        // affichage — le gate dashboard reste fail-closed). Sans discordId ou en
        // cas d'erreur, on garde le statut base (repli historique).
        const { resolvePortalAccess } = await import("@/lib/onboarding-gating");
        const isGodFallback = await isSuperAdmin().catch(() => false);
        const activeFromDb = await Promise.all(
            baseFromDb.map(async (p) => {
                let liveOk: boolean | null = null;
                if (discordUserIdForPortal) {
                    try {
                        liveOk = await internalCheckPermission(p.id, discordUserIdForPortal, PERMISSIONS.DASHBOARD_LOGIN);
                    } catch {
                        liveOk = null;
                    }
                }
                const { hasAccess, accessLabel } = resolvePortalAccess({
                    isAdmin: false,
                    isGod: !!isGodFallback,
                    dbActive: p.dbActive,
                    liveOk,
                });
                return { id: p.id, name: p.name, icon: p.icon, isAdmin: false, hasAccess, accessLabel };
            })
        );
        const { classifyGuildsFetchError } = await import("@/lib/onboarding-gating");
        const errorKind = classifyGuildsFetchError(status);
        return {
            active: activeFromDb,
            pending: [],
            awaiting: [],
            // 429, scope refusé, 5xx et panne réseau : Discord n'a pas répondu.
            // Le drapeau couvre les trois cas — `rateLimited`/`needsReconnect` ne
            // servent qu'à choisir le message.
            lookupFailed: true,
            rateLimited: errorKind === "RATE_LIMIT",
            needsReconnect: errorKind === "SCOPE",
            guildLimitReached,
            guildLimit,
        };
    }

    const pendingCandidates: any[] = [];
    const awaitingCandidates: any[] = [];
    const userGuilds = userGuildsData as any[];

    for (const guild of userGuilds) {
        if (!guild || typeof guild.id !== "string") continue;
        if (activeIds.has(guild.id)) continue;
        // Guilde supprimée ou gelée (config inactive/deletedAt) : ni « Déploiement » ni
        // réactivation par le portail — la restauration passe par le support/God.
        if (unavailableConfigGuildIds.has(guild.id)) continue;
        // Permissions illisibles (champ absent / non numérique) : on ne peut
        // pas prouver le rôle admin → candidat ignoré (fail-closed), sans
        // faire planter tout le portail (BigInt throw sinon).
        let isAdmin = false;
        try {
            if (guild.permissions == null) continue;
            isAdmin = (BigInt(guild.permissions) & 0x8n) === 0x8n;
        } catch {
            continue;
        }
        if (!(isAdmin || guild.owner)) continue;
        const { buildPendingGuildIconUrl } = await import("@/lib/onboarding-gating");
        const entry = {
            id: guild.id,
            name: guild.name,
            // cdn.discordapp.com + ?size=128 : l'ancien host api/v10/icons sans
            // size renvoyait des 404 (icônes animées) sur le portail.
            icon: buildPendingGuildIconUrl(guild.id, guild.icon ?? null)
        };
        if (isAllowedForDeployment(guild.id)) {
            pendingCandidates.push(entry);
        } else if (!bannedGuildIdSet.has(guild.id)) {
            // Gel explicite OU kill-switch : visible « en attente », jamais fantôme.
            awaitingCandidates.push(entry);
        }
    }

    const pending = await Promise.all(pendingCandidates.map(async (g) => {
        const isBotPresent = await verifyGuildAccessibility(g.id);
        return { ...g, isBotPresent };
    }));

    const userGuildIds = new Set(userGuilds.map(ug => ug.id));

    // Get statuses from DB to filter out BANNED/ARCHIVED
    const userProfiles = await db.userProfile.findMany({
        where: { userId },
        select: { status: true, guild: { select: { discordGuildId: true } } }
    });
    const statusMap = new Map(userProfiles.map(p => [p.guild.discordGuildId, p.status]));

    const baseActive = validatedActive
        .filter(g => {
            const inDiscord = userGuildIds.has(g.discordGuildId);
            const status = statusMap.get(g.discordGuildId);
            return inDiscord && allowedIdsWhitelist.has(g.discordGuildId) && (status === "ACTIVE" || status === undefined);
        })
        .map(g => {
            const userGuild = userGuilds.find(ug => ug.id === g.discordGuildId);
            let perms = 0n;
            try {
                perms = userGuild?.permissions != null ? BigInt(userGuild.permissions) : 0n;
            } catch {
                perms = 0n;
            }
            const isAdmin = !!(userGuild?.owner || (perms & 0x8n) === 0x8n);
            const status = statusMap.get(g.discordGuildId);
            return {
                id: g.discordGuildId,
                name: g.name,
                icon: g.iconUrl,
                isAdmin,
                dbActive: status === "ACTIVE",
            };
        });

    // Vérif live du rôle (même gatekeeper que le dashboard : `dashboard:login`
    // via `internalCheckPermission`, rôles Discord frais, mapping frais). Sans
    // ça, un profil `ACTIVE` périmé (rôle retiré) restait affiché « Membre Actif »
    // alors que `/dashboard/[guildId]` refusait (03/10/2026, guilde SigilOS).
    // Fail-safe affichage : Discord KO → repli base (le gate reste fail-closed).
    const { resolvePortalAccess: resolvePortalAccessLive } = await import("@/lib/onboarding-gating");
    const isGodPortal = await isSuperAdmin().catch(() => false);
    const active = await Promise.all(
        baseActive.map(async (g) => {
            let liveOk: boolean | null = null;
            if (!g.isAdmin && !isGodPortal && discordUserIdForPortal) {
                try {
                    liveOk = await internalCheckPermission(g.id, discordUserIdForPortal, PERMISSIONS.DASHBOARD_LOGIN);
                } catch {
                    liveOk = null;
                }
            }
            const { hasAccess, accessLabel } = resolvePortalAccessLive({
                isAdmin: g.isAdmin,
                isGod: !!isGodPortal,
                dbActive: g.dbActive,
                liveOk,
            });
            return { id: g.id, name: g.name, icon: g.icon, isAdmin: g.isAdmin, hasAccess, accessLabel };
        })
    );

    return {
        active,
        pending,
        awaiting: awaitingCandidates,
        lookupFailed: false,
        rateLimited: false,
        needsReconnect: false,
        guildLimitReached,
        guildLimit,
    };
}

export async function searchGuildMembers(
    discordGuildId: string,
    query: string
): Promise<ActionResponse<any[]>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const { requireGuildMember } = await import("@/server/guards");
    const guard = await requireGuildMember(discordGuildId);
    if (!guard.isAuthorized) return { success: false, error: guard.error };

    if (!query || query.length < 2) return { success: true, data: [] };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guild not found" };

        const members = await db.userProfile.findMany({
            where: {
                guildId: guildConfig.id,
                status: "ACTIVE",
                OR: [
                    { discordNickname: { contains: query, mode: "insensitive" } },
                    { pseudoDofus: { contains: query, mode: "insensitive" } },
                    { user: { name: { contains: query, mode: "insensitive" } } }
                ]
            },
            take: 10,
            select: {
                id: true,
                discordNickname: true,
                pseudoDofus: true,
                user: {
                    select: {
                        image: true,
                        name: true
                    }
                }
            }
        });

        const formatted = members.map(m => ({
            id: m.id,
            name: getGameDisplayName(m),
            subtitle: m.discordNickname !== m.pseudoDofus ? m.discordNickname : undefined,
            image: m.user.image
        }));

        return { success: true, data: formatted };
    } catch (error) {
        logger.error("Search Members Error:", error);
        return { success: false, error: "Search failed" };
    }
}

// ============================================
// PERMISSION HELPERS
// ============================================

export async function internalCheckPermission(
    guildId: string,
    discordUserId: string,
    permission: PermissionId,
    /**
     * Module d'appartenance de l'interaction (`/songes`, bouton `mkt:`…).
     * ⚠️ On ne teste QUE le verrou God, jamais le toggle de guilde : le toggle a
     * un défaut « tout éteint » pour les guildes sans ligne `GuildModules`, et
     * l'imposer ici couperait des commandes qui fonctionnent aujourd'hui
     * (arbitrage produit distinct, hors de ce correctif).
     */
    options?: { module?: ModuleKey }
): Promise<boolean> {
    try {
        // God-mode check (platform-level override)
        const { isDiscordSuperAdmin } = await import("./super-admin-actions");
        if (await isDiscordSuperAdmin(discordUserId)) return true;

        // 1. Get cached config — SOURCE UNIQUE (`getCachedGuildConfig`), qui
        //    garantit un select COMPLET. ⚠️ NE JAMAIS revenir à un select
        //    partiel ici : cette fonction est appelée à chaque interaction du
        //    bot (/dj, /songes, /missions) et son ancien select tronqué (sans
        //    `name`, `dofusServerId`, `modules`) empoisonnait pendant 60 s le
        //    contexte du dashboard des membres (« Configuration en cours — Le
        //    tableau de bord de Serveur Inconnu… », chantier #184).
        const guildConfig = await getCachedGuildConfig(guildId);
        if (!guildConfig) return false;

        const actualGuildId = guildConfig.discordGuildId || guildId;

        // 1bis. 🔒 Verrou God (guilde ∪ plateforme) — contrôlé AVANT les bypass
        // propriétaire et admin Discord, parce qu'aucun d'eux ne doit rouvrir un
        // module coupé (« désactivé = invisible, y compris pour l'admin »). Règle
        // pure partagée avec `getGuildModules`, `getGuildModuleStates` et
        // `getUserContext`.
        if (options?.module) {
            const locks = normalizeGodLocks((guildConfig as any)?.modules?.disabledByGod);
            if (locks.includes(options.module)) return false;
            const platformLocks = (await getPlatformModuleState()).locks;
            if (platformLocks.includes(options.module)) return false;
        }

        // 2. Fetch member with caching
        const member = await fetchGuildMember(actualGuildId, discordUserId);
        if (!member) return false;

        // 3. Guild Owner bypass
        const guildInfo = await fetchGuild(actualGuildId).catch(() => null);
        if (guildInfo?.owner_id === discordUserId) return true;

        // 4. Discord Admin bypass - IMPORTANT: include managed roles for permission checks
        const guildRoles = await fetchGuildRoles(actualGuildId, { excludeManaged: false }).catch(() => []);
        const memberRoles = guildRoles.filter(r => member.roles.includes(r.id));
        const isDiscordAdmin = memberRoles.some(r => (BigInt(r.permissions) & 0x8n) === 0x8n);
        if (isDiscordAdmin) return true;

        // 5. Mapping check
        const mapping = (guildConfig.rolesMapping || {}) as Record<string, PermissionId[]>;
        const userMapping = (guildConfig.usersMapping || {}) as Record<string, PermissionId[]>;

        const allPerms = new Set<PermissionId>();
        member.roles.forEach((roleId: string) => {
            const perms = mapping[roleId];
            if (perms) perms.forEach((p: PermissionId) => allPerms.add(p));
        });

        const userPerms = userMapping[discordUserId];
        if (userPerms) userPerms.forEach((p: PermissionId) => allPerms.add(p));

        return allPerms.has(PERMISSIONS.SYSTEM_CONFIG) || allPerms.has(permission);
    } catch (e) {
        logger.error(`[PermissionCheck] Error for ${discordUserId} in ${guildId}:`, e);
        return false;
    }
}

export async function checkGuildPermission(
    session: any,
    guildId: string,
    permission: PermissionId
): Promise<{ allowed: boolean; error?: string }> {
    if (!session?.user?.id) return { allowed: false, error: "Unauthorized" };

    // OPTIM: Check session first to avoid DB query
    let providerAccountId = (session.user as any)?.discordId;

    if (!providerAccountId) {
        const account = await db.account.findFirst({
            where: { userId: session.user.id, provider: "discord" },
            select: { providerAccountId: true }
        });
        if (!account) return { allowed: false, error: "No Discord account linked" };
        providerAccountId = account.providerAccountId;
    }

    // Platform Guard: Is the guild allowed/active?
    const allowedPlatform = await isGuildAllowed(guildId);
    if (!allowedPlatform) return { allowed: false, error: "This guild is currently deactivated or banned." };

    const allowed = await internalCheckPermission(guildId, providerAccountId, permission);

    if (allowed) return { allowed: true };
    return { allowed: false, error: "Insufficient Permissions" };
}

/**
 * Get detailed member statistics for a guild (Admin/God view)
 */
export async function getGuildMemberStats(guildId: string) {
    const session = await auth();
    if (!session?.user) throw new Error("Unauthorized");

    const { requireGuildMember } = await import("@/server/guards");
    const guard = await requireGuildMember(guildId);
    if (!guard.isAuthorized) throw new Error(guard.error || "Prohibited");

    // 1. Get Guild Config (for maxMembers)
    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { maxMembers: true, id: true }
    });

    if (!guildConfig) throw new Error("Guild not found");

    // 2. Répartition par statut — **une** requête.
    // 🐛 Mesure du 19/10/2026 (`JAVASCRIPT-NEXTJS-1X`, `GET /dashboard/[guildId]/admin/members`) :
    // trois `count` successifs ne différaient que par la **valeur** du statut, que Sentry ne voit
    // pas dans le SQL paramétré (`status = $2`) ⇒ trois spans identiques dans la même transaction,
    // signalés comme N+1. Un `groupBy` rend une requête (et un span) pour le même résultat.
    const statusCounts = await db.userProfile.groupBy({
        by: ["status"],
        where: { guildId: guildConfig.id },
        _count: { _all: true },
    });

    const countByStatus = new Map(statusCounts.map((row) => [row.status, row._count._all]));
    const active = countByStatus.get("ACTIVE") ?? 0;
    const archived = countByStatus.get("ARCHIVED") ?? 0;
    const banned = countByStatus.get("BANNED") ?? 0;

    return {
        active,
        archived,
        banned,
        total: active + archived + banned,
        maxMembers: (guildConfig as any).maxMembers || 350
    };
}

/**
 * Get all members for a guild with filtered profiles
 */
export async function getGuildMembers(guildId: string) {
    const session = await auth();
    if (!session?.user) throw new Error("Unauthorized");

    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { id: true, name: true, ownerId: true }
    });

    if (!guildConfig) throw new Error("Guild not found");

    // SECURITY: Must be admin or have management/relance/RBAC permissions to list all members.
    // `system:rbac` ouvre la matrice des permissions (page + actions) à un successeur
    // désigné : il a besoin de l'annuaire pour attribuer des droits par membre.
    const user = await getUserContext(guildId);
    if (!user.isAdmin && !user.canManageMembers && !user.canManageRelance && !user.canManageRBAC) {
        throw new Error("Forbidden: Admin access required");
    }

    const members = await db.userProfile.findMany({
        where: { guildId: guildConfig.id },
        select: {
            id: true,
            userId: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            archivedAt: true,
            archiveReason: true,
            pseudoDofus: true,
            discordNickname: true,
            discordRoleName: true,
            discordRoleColor: true,
            ankamaId: true,
            discordMessageCountWeekly: true,
            discordVoiceTimeWeekly: true,
            scheduledDeletion: true,
            vacationStart: true,
            vacationEnd: true,
            user: {
                select: {
                    name: true,
                    image: true,
                    accounts: {
                        where: { provider: "discord" },
                        select: { providerAccountId: true, provider: true }
                    }
                }
            }
        },
        orderBy: { createdAt: "desc" }
    });

    return {
        ownerId: guildConfig.ownerId,
        members: members.map(m => ({
            id: m.id,
            userId: m.userId,
            status: m.status as "ACTIVE" | "ARCHIVED" | "BANNED",
            createdAt: m.createdAt.toISOString(),
            updatedAt: m.updatedAt.toISOString(),
            archivedAt: m.archivedAt?.toISOString() || null,
            archiveReason: m.archiveReason,
            pseudoDofus: m.pseudoDofus,
            discordNickname: m.discordNickname,
            discordRoleName: m.discordRoleName,
            discordRoleColor: m.discordRoleColor,
            ankamaId: m.ankamaId,
            discordMessageCountWeekly: m.discordMessageCountWeekly,
            discordVoiceTimeWeekly: m.discordVoiceTimeWeekly,
            scheduledDeletion: m.scheduledDeletion?.toISOString() || null,
            vacationStart: m.vacationStart?.toISOString() || null,
            vacationEnd: m.vacationEnd?.toISOString() || null,
            user: {
                name: getDisplayName(m),
                image: m.user.image,
                accounts: m.user.accounts
            }
        }))
    };
}

/**
 * Manually update a member's status (Archive/Reactivate/Ban)
 */


export async function updateMemberProfileStatus(
    profileId: string,
    status: "ACTIVE" | "ARCHIVED" | "BANNED",
    reason?: string,
    durationMonths?: number,
    adminMessage?: string
): Promise<{ success: boolean; error?: string; data?: any }> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const res = await internalUpdateMemberProfileStatus(profileId, status, reason, durationMonths, adminMessage, session.user.id);
        if (res && 'error' in res) {
            return res as any;
        }
        return { success: true, data: res };
    } catch (e: any) {
        logger.error("[updateMemberProfileStatus] Unexpected error:", e);
        return { success: false, error: e?.message || "Erreur interne" };
    }
}

/**
 * Internal version of status update (for Discord hooks or system actions)
 * Bypasses auth() but requires profileId and actorUserId
 */
export async function internalUpdateMemberProfileStatus(
    profileId: string,
    status: "ACTIVE" | "ARCHIVED" | "BANNED",
    reason?: string,
    durationMonths?: number,
    adminMessage?: string,
    actorUserId?: string
) {
    // 1. Get profile to find guildId
    const profile = await db.userProfile.findUnique({
        where: { id: profileId },
        include: {
            guild: { select: { discordGuildId: true, name: true } },
            user: { include: { accounts: { where: { provider: "discord" } } } }
        }
    });

    if (!profile) throw new Error("Profile not found");

    // 2. SECURITY: Check if called from a session or internally
    // If actorUserId is provided, we assume the caller handled security
    if (!actorUserId) {
        const session = await auth();
        if (!session?.user?.id) return { success: false, error: "Unauthorized" };
        actorUserId = session.user.id;
    }

    // 3. 🔒 Prevent self-ban/self-archive — admin cannot lock themselves out
    if (status !== "ACTIVE" && profile.userId === actorUserId) {
        return { success: false, error: "Vous ne pouvez pas modifier votre propre statut (Protection anti-lockout)" };
    }

    // 4. 🔒 Prevent banning/archiving the Discord guild OWNER
    // Fetch the guild owner to make sure we're not targeting them
    try {
        const guildOwnerCheck = await db.guildConfig.findFirst({
            where: {
                OR: [
                    { id: profile.guildId },
                    { discordGuildId: profile.guild?.discordGuildId || "" }
                ]
            },
            select: { ownerId: true }
        });
        const targetDiscordId = profile.user?.accounts?.find((a: any) => a.provider === "discord")?.providerAccountId;
        if (matchesGuildOwner(guildOwnerCheck?.ownerId, { userId: profile.userId, discordId: targetDiscordId }) && status !== "ACTIVE") {
            return { success: false, error: "Le propriétaire du serveur Discord ne peut pas être banni ou archivé depuis SigilOS." };
        }
    } catch (ownerErr) {
        logger.error("[GuildOwner] vérification propriétaire impossible — mutation refusée", {
            error: ownerErr instanceof Error ? ownerErr.message : String(ownerErr),
        });
        return { success: false, error: "Vérification du propriétaire impossible. Réessaie dans un instant." };
    }

    // 4. Update with retention policy
    let scheduledDeletion = null;
    if (status === "ARCHIVED") {
        // Rétention par défaut : 12 mois (aligné sur la politique d'archivage automatique).
        const days = durationMonths ? durationMonths * 30.5 : 365;
        scheduledDeletion = new Date(Date.now() + Math.floor(days * 24 * 60 * 60 * 1000));
    } else if (status === "BANNED") {
        scheduledDeletion = new Date(Date.now() + 24 * 60 * 60 * 1000);
    }

    const updated = await db.userProfile.update({
        where: { id: profileId },
        data: {
            status,
            archivedAt: status !== "ACTIVE" ? new Date() : null,
            archiveReason: status !== "ACTIVE" ? (reason || "MANUAL_ADMIN_ACTION") : null,
            archiveDuration: durationMonths || (status === "ARCHIVED" ? 12 : null),
            scheduledDeletion,
            reactivationRequestedAt: null,
            reactivationRequestReason: null
        }
    });

    // Invalidate Redis cache (⚠️ 2ᵉ arg = UUID interne de la guilde, sinon la clé mémoire
    // `profile:{userId}:{internalGuildId}` que lit getUserContext reste périmée 60s)
    await invalidateUserContextCache(updated.userId, profile.guildId, profile.guild.discordGuildId);
    if (status !== "ACTIVE") await revokeUserSessions(updated.userId);

    // ── F-01 : Tombstone guild-scopé — le ban persiste même si le profil est purgé plus tard ──
    const banDiscordId = profile.user?.accounts?.find((a: any) => a.provider === "discord")?.providerAccountId;
    if (banDiscordId) {
        try {
            if (status === "BANNED") {
                // #105 — pseudo du membre capturé pour l'onglet « Exclus ».
                const memberName = profile.pseudoDofus || profile.discordNickname || profile.user?.name || null;
                await db.guildMemberBan.upsert({
                    where: { guildId_discordId: { guildId: profile.guildId, discordId: banDiscordId } },
                    create: {
                        guildId: profile.guildId,
                        discordId: banDiscordId,
                        reason: reason || "MEMBER_BANNED",
                        bannedBy: actorUserId ?? "system",
                        bannedByName: "Admin",
                        memberName
                    },
                    update: {
                        reason: reason || "MEMBER_BANNED",
                        liftedAt: null,
                        liftedBy: null,
                        liftedByName: null,
                        memberName
                    }
                });
            } else if (status === "ACTIVE") {
                await db.guildMemberBan.updateMany({
                    where: { guildId: profile.guildId, discordId: banDiscordId, liftedAt: null },
                    data: { liftedAt: new Date(), liftedBy: actorUserId ?? "system", liftedByName: "Admin" }
                });
            }
        } catch (banErr) {
            logger.error("[GuildMemberBan] sync after status update failed:", banErr);
        }
    }

    // 5. Audit & Activity
    // ── Chantier #31 : ban/archive → fermer le contenu publié (posts DJ + runs songes + embeds Discord)
    if (status === "BANNED" || status === "ARCHIVED") {
        try {
            const { closeMemberPublishedContent } = await import("./lifecycle-actions");
            await closeMemberPublishedContent(
                profile.guild?.discordGuildId || profile.guildId,
                profileId,
                profile.userId,
                status === "BANNED" ? (reason || "MEMBER_BANNED") : "MEMBER_ARCHIVED"
            );
        } catch (closeErr) {
            logger.error("[closeMemberPublishedContent] after status update failed:", closeErr);
        }
    }

    const targetProfile = await db.userProfile.findUnique({
        where: { id: profileId },
        select: {
            discordNickname: true,
            pseudoDofus: true,
            user: { select: { name: true, image: true } }
        }
    });
    const targetName = targetProfile?.pseudoDofus || targetProfile?.discordNickname || targetProfile?.user?.name || profileId;

    await logAction({
        guildId: profile.guild.discordGuildId,
        action: status === "ACTIVE" ? "PROFILE_REACTIVATED" : status === "BANNED" ? "MEMBER_BANNED" : "PROFILE_ARCHIVED",
        targetType: "PROFILE",
        targetId: profileId,
        oldValue: { status: profile.status },
        newValue: { status },
        metadata: {
            operation: "MEMBER_STATUS_UPDATE",
            description: targetName,
            reason: reason || "Manual Action",
            adminMessage
        }
    });

    // 6. Send Discord DM for reactivation decisions
    if (reason === "REACTIVATION_APPROVED" || reason === "REACTIVATION_REJECTED") {
        const discordId = profile.user?.accounts?.[0]?.providerAccountId;
        if (discordId) {
            const { sendDirectMessage } = await import("@/server/discord");

            const dmTitle = status === "ACTIVE"
                ? `✅ Réintégration Acceptée — ${profile.guild.name}`
                : `❌ Réintégration Refusée — ${profile.guild.name}`;

            const dmColor = status === "ACTIVE" ? 0x10b981 : 0xef4444;

            let dmDesc = status === "ACTIVE"
                ? `Bonne nouvelle ! Ta demande de réintégration a été **acceptée** par le staff.\nTu as de nouveau accès à toutes les fonctionnalités du dashboard SigilOS.`
                : `Ta demande de réintégration a malheureusement été **refusée** par le staff.`;

            if (adminMessage) {
                dmDesc += `\n\n**📝 Message du staff :**\n> *${adminMessage}*`;
            }

            if (status === "ACTIVE") {
                const appUrl = getAppBaseUrl();
                dmDesc += `\n\n**🔗 [Accéder au Dashboard](${appUrl}/dashboard/${profile.guild.discordGuildId})**`;
            }

            await sendDirectMessage(discordId, "", {
                embedTitle: dmTitle,
                embedColor: dmColor,
                embedDescription: dmDesc
            }).catch(err => logger.error("Failed to send DM", err));
        }
    }

    revalidatePath(`/dashboard/${profile.guild.discordGuildId}/admin/settings`);

    // Emit activity feed event
    const activityType = status === "BANNED" ? "BANNED" : status === "ARCHIVED" ? "ARCHIVED" : "UNARCHIVED";
    await emitGuildActivity(
        profile.guildId,
        activityType,
        targetName,
        targetProfile?.user?.image ?? null,
        reason ? { reason } : undefined
    ).catch(() => { });

    return updated;
}

/**
 * Update a member's Dofus pseudo (Admin only)
 */
export async function updateMemberPseudo(profileId: string, pseudoDofus: string) {
    const session = await auth();
    if (!session?.user) throw new Error("Unauthorized");

    const profile = await db.userProfile.findUnique({
        where: { id: profileId },
        include: { guild: { select: { discordGuildId: true } } }
    });

    if (!profile) throw new Error("Profile not found");

    const actor = await getUserContext(profile.guild.discordGuildId);
    // Le droit de gérer les membres (`staff:member_mgmt`) vaut ici comme partout
    // ailleurs : l'écran expose l'édition du pseudo dès `canManageMembers`, le
    // serveur ne peut pas exiger davantage (constat : « ça marche pas même avec
    // les droits » = un staff voyait le champ et se faisait refuser l'écriture).
    if (!actor.isAdmin && !actor.canManageMembers) {
        throw new Error("Forbidden: permission « Gestion des Membres » requise pour modifier un pseudo manuellement");
    }

    const updated = await db.userProfile.update({
        where: { id: profileId },
        data: { pseudoDofus }
    });

    const targetName = updated.pseudoDofus || updated.discordNickname || profileId;

    const oldPseudo = profile.pseudoDofus || "aucun";
    await logAction({
        guildId: profile.guild.discordGuildId,
        action: "MEMBER_PSEUDO_UPDATE",
        targetType: "PROFILE",
        targetId: profileId,
        oldValue: { pseudo: profile.pseudoDofus },
        newValue: { pseudo: pseudoDofus },
        metadata: {
            operation: "MEMBER_PSEUDO_UPDATE",
            description: `Pseudo Dofus de ${targetName} modifié : "${oldPseudo}" → "${pseudoDofus}"`
        }
    });

    revalidatePath(`/dashboard/${profile.guild.discordGuildId}/admin/settings`);
    return { success: true, data: updated };
}

/**
 * Update a member's Ankama ID (Admin only)
 * Format: Name#1234 (max 50 chars before #, exactly 4 digits after #)
 */
export async function updateMemberAnkamaId(profileId: string, ankamaId: string) {
    const session = await auth();
    if (!session?.user) throw new Error("Unauthorized");

    const profile = await db.userProfile.findUnique({
        where: { id: profileId },
        include: { guild: { select: { discordGuildId: true } } }
    });

    if (!profile) throw new Error("Profile not found");

    const actor = await getUserContext(profile.guild.discordGuildId);
    // Même règle que le pseudo ci-dessus : la permission de gestion des membres
    // gouverne l'écriture, pas le seul rôle admin natif.
    if (!actor.isAdmin && !actor.canManageMembers) {
        throw new Error("Forbidden: permission « Gestion des Membres » requise pour modifier un ID Dofus manuellement");
    }

    // Validation
    const ankamaIdRegex = /^[a-zA-Z0-9\-]{1,50}#[0-9]{4}$/;
    if (!ankamaIdRegex.test(ankamaId)) {
        throw new Error("Format ID Dofus invalide. Exemple : Nom#1234 (max 50 caractères avant le #, tiret autorisé, et exactement 4 chiffres après)");
    }

    const updated = await db.userProfile.update({
        where: { id: profileId },
        data: { ankamaId }
    });

    const targetName = updated.pseudoDofus || updated.discordNickname || profileId;

    const oldAnkama = profile.ankamaId || "aucun";
    await logAction({
        guildId: profile.guild.discordGuildId,
        action: "MEMBER_ANKAMA_ID_UPDATE",
        targetType: "PROFILE",
        targetId: profileId,
        oldValue: { ankamaId: profile.ankamaId },
        newValue: { ankamaId: ankamaId },
        metadata: {
            operation: "MEMBER_ANKAMA_ID_UPDATE",
            description: `ID Dofus (Ankama) de ${targetName} modifié : "${oldAnkama}" → "${ankamaId}"`
        }
    });

    revalidatePath(`/dashboard/${profile.guild.discordGuildId}/admin/settings`);
    return { success: true, data: updated };
}

export async function getDiscordRolesAction(guildId: string, options?: { ignoreWhitelist?: boolean, context?: "calendar" | "dj" | "songes" | "polls" | "scheduledPolls" | "missions" | "legacy" | "raid" }) {
    const session = await auth();
    if (!session?.user) return { success: false, error: "Unauthorized" };

    // Security: Must be member to fetch guild roles (for finder/songes)
    const user = await getUserContext(guildId);
    if (!user.isMember) return { success: false, error: "Forbidden: Member access required" };

    try {
        const [roles, guildConfig] = await Promise.all([
            fetchGuildRoles(guildId, { excludeManaged: true }),
            db.guildConfig.findUnique({
                where: { discordGuildId: guildId },
                select: { allowedPingRoleIds: true, calendarPingRoleIds: true, raidPingRoleIds: true, djPingRoleIds: true, songesPingRoleIds: true, pollsPingRoleIds: true, missionPingRoleIds: true, missionNotifyRoleId: true, scheduledPollsPingRoleIds: true }
            })
        ]);

        let filteredRoles = roles;

        // Apply whitelist filtering (strict-whitelist-by-default for EVERYONE — members AND admins).
        // The whitelist is bypassed ONLY when explicitly requested (ignoreWhitelist: true in the
        // admin settings panels via PingRolesSelector). In creation modals (calendar/raid/songes/dj),
        // admins must see exactly the same whitelisted roles as any member. Fail-closed.
        const shouldIgnoreWhitelist = options?.ignoreWhitelist === true;
        if (!shouldIgnoreWhitelist) {
            let allowedIds: string[] = [];
            if (options?.context === "calendar") allowedIds = guildConfig?.calendarPingRoleIds || [];
            else if (options?.context === "raid") allowedIds = guildConfig?.raidPingRoleIds || [];
            else if (options?.context === "dj") allowedIds = guildConfig?.djPingRoleIds || [];
            else if (options?.context === "songes") allowedIds = guildConfig?.songesPingRoleIds || [];
            else if (options?.context === "polls") allowedIds = guildConfig?.pollsPingRoleIds || [];
            else if (options?.context === "scheduledPolls") allowedIds = guildConfig?.scheduledPollsPingRoleIds || [];
            else if (options?.context === "missions") {
                const baseAllowed = guildConfig?.missionPingRoleIds || [];
                const notifyRole = (guildConfig as any)?.missionNotifyRoleId;
                if (notifyRole && !baseAllowed.includes(notifyRole)) {
                    allowedIds = [...baseAllowed, notifyRole];
                } else {
                    allowedIds = baseAllowed;
                }
            }
            else allowedIds = guildConfig?.allowedPingRoleIds || [];

            filteredRoles = roles.filter(r => allowedIds.includes(r.id));
        }

        return {
            success: true,
            roles: filteredRoles.map(r => ({
                id: r.id,
                name: r.name,
                color: r.color
            }))
        };
    } catch (error) {
        logger.error("Get Discord Roles Error:", error);
        return { success: false, error: "Erreur lors de la récupération des rôles" };
    }
}

/**
 * Compte le nombre de membres Discord UNIQUES qui seront pingés pour une
 * combinaison de rôles. Une personne peut porter plusieurs rôles sélectionnés
 * → on déduplique par ID de membre. Fail-closed : auth membre requise.
 * Appelé une fois à l'ouverture d'une modale de création (coût Discord).
 */
export async function countPingedMembers(
    guildId: string,
    roleIds: string[]
): Promise<ActionResponse<{ count: number }>> {
    const session = await auth();
    if (!session?.user) return { success: false, error: "Unauthorized" };

    const user = await getUserContext(guildId);
    if (!user.isMember) return { success: false, error: "Forbidden: Member access required" };

    try {
        const { listGuildMembers } = await import("@/server/discord");
        const members = (await listGuildMembers(guildId)).map((m: any) => ({
            id: m?.user?.id || "",
            roles: Array.isArray(m?.roles) ? m.roles : [],
        }));

        const roleSet = new Set(roleIds);
        const uniqueIds = new Set<string>();
        for (const m of members) {
            if (!m.id) continue;
            if (m.roles.some((r: string) => roleSet.has(r))) {
                uniqueIds.add(m.id);
            }
        }

        return { success: true, data: { count: uniqueIds.size } };
    } catch (error) {
        logger.error("[countPingedMembers] failed", error);
        return { success: false, error: "Erreur lors du calcul du ping" };
    }
}

/**
 * Update the whitelist of allowed Discord roles for pings (Admin only)
 */
export async function updateAllowedPingRolesAction(guildId: string, roleIds: string[], context: "calendar" | "dj" | "songes" | "polls" | "scheduledPolls" | "missions" | "legacy" | "raid" = "legacy") {
    const session = await auth();
    if (!session?.user) return { success: false, error: "Unauthorized" };

    const { requireGuildConfigAccess } = await import("@/server/guards");
    const guard = await requireGuildConfigAccess(guildId);
    if (!guard.isAuthorized) return { success: false, error: guard.error || "Forbidden: Admin access required" };

    try {
        const data: any = {};
        if (context === "calendar") data.calendarPingRoleIds = roleIds;
        else if (context === "raid") data.raidPingRoleIds = roleIds;
        else if (context === "dj") data.djPingRoleIds = roleIds;
        else if (context === "songes") data.songesPingRoleIds = roleIds;
        else if (context === "polls") data.pollsPingRoleIds = roleIds;
        else if (context === "scheduledPolls") data.scheduledPollsPingRoleIds = roleIds;
        else if (context === "missions") data.missionPingRoleIds = roleIds;
        else data.allowedPingRoleIds = roleIds;

        await db.guildConfig.update({
            where: { discordGuildId: guildId },
            data
        });

        await logAction({
            guildId,
            action: "SETTINGS_UPDATED",
            targetType: "CONFIG",
            targetId: guildId,
            newValue: { roleIds },
            metadata: { description: `Mise à jour de la liste blanche des pings (${roleIds.length} rôles)` }
        });

        revalidatePath(`/dashboard/${guildId}/admin/settings`);
        return { success: true };
    } catch (error) {
        logger.error("Update Allowed Ping Roles Error:", error);
        return { success: false, error: "Erreur lors de la mise à jour des rôles autorisés" };
    }
}
