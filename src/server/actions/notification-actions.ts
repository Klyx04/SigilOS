"use server";

import { auth } from "@/auth";
import { db } from "@/lib/prisma";
import { NotificationType, NotificationCategory, type Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { redis } from "@/lib/redis";
import { rateLimit } from "@/lib/ratelimit";
import { invalidateUnreadCache, resolveInternalGuildId } from "@/server/notifications/create";
import { getUserContext } from "./user-actions";

// --- Types ---

export type Notification = {
    id: string;
    title: string;
    message: string;
    type: NotificationType;
    category: NotificationCategory;
    read: boolean;
    link: string | null;
    createdAt: Date;
    /** Avatar Discord de l'émetteur (`User.image`) — `null` ⇒ repli sur le picto de catégorie. */
    actorImage: string | null;
    /** Asset de l'objet annoncé (illustration de donjon, icône de Dofus…) — `null` ⇒ picto de catégorie. */
    imageUrl: string | null;
    /** Ce que l'asset représente (`NotificationImageKind`). */
    imageKind: string | null;
};

/** Ligne lue **avec** l'avatar de l'émetteur (une jointure, aucun aller-retour par ligne). */
type NotificationRow = Prisma.NotificationGetPayload<{
    include: { user: { select: { image: true } } };
}>;

/**
 * Met la ligne à plat pour l'affichage : l'avatar remonte au même niveau que le reste.
 *
 * Pourquoi une jointure et pas une colonne : `Notification.userId` existe **déjà** — l'avatar
 * est à une jointure de distance, aucune migration n'est nécessaire pour l'afficher. Le coût
 * est nul en pratique : la lecture est mise en cache Redis (10 s) et plafonnée à 50 lignes.
 */
function toNotificationView(row: NotificationRow): Notification {
    const { user, ...rest } = row;
    return {
        id: rest.id,
        title: rest.title,
        message: rest.message,
        type: rest.type,
        category: rest.category,
        read: rest.read,
        link: rest.link,
        createdAt: rest.createdAt,
        actorImage: user?.image ?? null,
        imageUrl: rest.imageUrl ?? null,
        imageKind: rest.imageKind ?? null,
    };
}

// --- Helpers ---

const notificationIdSchema = z.string().trim().min(1).max(64);
const guildIdInputSchema = z.string().trim().min(1).max(64);

/** Plafond serveur de lecture (jamais un `take` arbitraire venu du client). */
const NOTIFICATION_READ_LIMIT_MAX = 100;
/** Fenêtre commune des rate limits de mutation (gestes d'interface fréquents). */
const NOTIFICATION_RATE_WINDOW_MS = 60_000;
const READ_RATE_LIMIT = 60;
const READ_ALL_RATE_LIMIT = 10;
const DELETE_RATE_LIMIT = 30;

function clampNotificationLimit(limit: unknown): number {
    if (typeof limit !== "number" || !Number.isFinite(limit)) return NOTIFICATION_READ_LIMIT_MAX;
    return Math.min(NOTIFICATION_READ_LIMIT_MAX, Math.max(1, Math.trunc(limit)));
}

/**
 * Construit le filtre `where` de scope multi-tenant.
 *
 * 🛡️ **Strictement par guilde depuis le 15/10/2026** : la branche `guildId: null`
 * (« notifications système globales », rétrocompatibilité) a été **retirée**. C'était le **seul**
 * chemin par lequel une notification pouvait s'afficher dans une guilde alors qu'elle appartenait
 * à une autre — et sur ce chemin, le garde RBAC des `ADMIN_ALERT` était évalué avec le contexte de
 * la guilde **consultée** (franchissement de privilège).
 *
 * Mesure qui a tranché (base bêta, 15/10/2026) : **7 340 lignes sans guilde sur 11 722 (63 %)**,
 * mais **toutes antérieures au 03/08/2026** — le commit `0b1c592d` qui a introduit l'isolation
 * (`0` depuis septembre) — et **0 destinataire multi-guilde sur 81** ⇒ **aucune fuite effective**.
 * Le trou n'était donc pas actif : il était **hérité**. On le ferme quand même, parce que le
 * premier membre à rejoindre une 2ᵉ guilde (chantier `feat/inter-guilde`) l'aurait réveillé.
 */
function buildGuildScopeFilter(internalGuildId?: string) {
    if (!internalGuildId) return {};
    return { guildId: internalGuildId };
}

// --- Actions ---

export async function getUnreadNotifications(guildId?: string): Promise<{ success: boolean; data?: Notification[]; error?: string }> {
    const start = Date.now();
    const session = await auth();
    const authDone = Date.now();

    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    // 🛡️ Fail-closed (15/10/2026) : sans guilde, la lecture n'était **pas scopée** (toutes les
    // guildes de la personne). Aucun appelant ne l'omet aujourd'hui — le garde rend la règle
    // explicite au lieu de dépendre d'un appel correct.
    if (!guildId) {
        logger.warn("[Notification] lecture refusée : guilde absente");
        return { success: false, error: "Guild required" };
    }

    const cacheKey = `notifs:unread:${session.user.id}:${guildId}`;

    try {
        // 1. SECURITY (I-XX): guild isolation — appartenance vérifiée AVANT toute lecture du
        //    cache pour un membre (un seul getUserContext : le même contexte sert au RBAC).
        const ctx = await getUserContext(guildId);
        if (!ctx.isMember) {
            logger.warn(`[Notification] Blocked unread notifications access for user ${session.user.id} on unauthorized guild ${guildId}`);
            return { success: false, error: "Forbidden: Member access required" };
        }

        // 2. Cache scoped user + guilde (TTL 10s, aligné sur le polling du hook partagé).
        const cached = await redis.get(cacheKey).catch(() => null);
        if (cached) {
            logger.debug(`[PERF] getUnreadNotifications: Returned from CACHE (${Date.now() - start}ms)`);
            return { success: true, data: JSON.parse(cached) as Notification[] };
        }

        // 3. DB query — l'avatar de l'émetteur vient avec la ligne (une jointure, pas N+1).
        const internalGuildId = await resolveInternalGuildId(guildId);
        const notifications = await db.notification.findMany({
            where: {
                userId: session.user.id,
                read: false,
                ...buildGuildScopeFilter(internalGuildId),
            },
            orderBy: { createdAt: "desc" },
            take: 50, // PERF: limit results to prevent unbounded accumulation
            include: { user: { select: { image: true } } },
        });

        // 4. SECURITY RBAC: Filtrer les notifications administratives si l'utilisateur n'a pas la RBAC
        const filtered = notifications.filter(n => {
            if (n.category === "ADMIN_ALERT") {
                return !!(ctx.isAdmin || ctx.canValidateMissions || ctx.canManageMembers);
            }
            return true;
        });

        const views = filtered.map(toNotificationView);

        // 5. Cache 10s (aligné sur le polling sidebar 10s => quasi-100% de hits)
        await redis.set(cacheKey, JSON.stringify(views), "EX", 10).catch(() => {});

        logger.debug(`[PERF] getUnreadNotifications: DB Fetch ${Date.now() - start}ms (Auth: ${authDone - start}ms, DB: ${Date.now() - authDone}ms)`);
        return { success: true, data: views };
    } catch (error) {
        logger.error("Get Notifications Error:", error);
        return { success: false, error: "Database error" };
    }
}

export async function getAllNotifications(guildId?: string, limit = 100): Promise<{ success: boolean; data?: Notification[]; error?: string }> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    // 🛡️ Fail-closed (15/10/2026) — même règle que `getUnreadNotifications`.
    if (!guildId) {
        logger.warn("[Notification] lecture refusée : guilde absente");
        return { success: false, error: "Guild required" };
    }
    const parsedGuild = guildIdInputSchema.safeParse(guildId);
    if (!parsedGuild.success) {
        return { success: false, error: "Invalid guild" };
    }
    const scopedGuildId = parsedGuild.data;
    const take = clampNotificationLimit(limit);

    const ctx = await getUserContext(scopedGuildId);
    if (!ctx.isMember) {
        return { success: false, error: "Forbidden: Member access required" };
    }
    const internalGuildId = await resolveInternalGuildId(scopedGuildId);

    try {
        const notifications = await db.notification.findMany({
            where: {
                userId: session.user.id,
                ...buildGuildScopeFilter(internalGuildId),
            },
            orderBy: { createdAt: "desc" },
            take,
            include: { user: { select: { image: true } } },
        });

        // SECURITY RBAC: Filtrer les notifications administratives si l'utilisateur n'a pas la RBAC
        const filtered = notifications.filter(n => {
            if (n.category === "ADMIN_ALERT") {
                return !!(ctx?.isAdmin || ctx?.canValidateMissions || ctx?.canManageMembers);
            }
            return true;
        });

        return { success: true, data: filtered.map(toNotificationView) };
    } catch (error) {
        logger.error("Get All Notifications Error:", error);
        return { success: false, error: "Database error" };
    }
}


export async function markAsRead(
    notificationId: string,
    guildId?: string
): Promise<{ success: boolean; error?: string }> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const parsedId = notificationIdSchema.safeParse(notificationId);
    if (!parsedId.success) {
        logger.warn("[Notification] markAsRead refusé : identifiant invalide");
        return { success: false, error: "Notification invalide" };
    }

    // 🛡️ Fail-closed (15/10/2026) : sans guilde, le `updateMany` n'était pas scopé (il ne pouvait
    // toucher qu'un id, donc une ligne appartenant déjà à l'appelant — mais la règle est la même
    // partout, on ne dépend pas de cette nuance).
    if (!guildId) {
        logger.warn("[Notification] markAsRead refusé : guilde absente");
        return { success: false, error: "Guild required" };
    }
    const parsedGuild = guildIdInputSchema.safeParse(guildId);
    if (!parsedGuild.success) {
        logger.warn("[Notification] markAsRead refusé : guilde invalide");
        return { success: false, error: "Guilde invalide" };
    }
    const scopedGuildId = parsedGuild.data;

    // SECURITY: verrouillage par guilde si fournie (cohérence multi-tenant)
    const ctx = await getUserContext(scopedGuildId);
    if (!ctx.isMember) {
        logger.warn(`[Notification] Blocked mark-read for user ${session.user.id} on unauthorized guild ${scopedGuildId}`);
        return { success: false, error: "Forbidden: Member access required" };
    }

    const limited = await rateLimit(
        `notifications:read:${session.user.id}`,
        READ_RATE_LIMIT,
        NOTIFICATION_RATE_WINDOW_MS
    );
    if (!limited.success) {
        logger.warn("[Notification] markAsRead refusé : rate limit");
        return { success: false, error: "Trop de requêtes. Réessaie dans une minute." };
    }

    try {
        const internalGuildId = await resolveInternalGuildId(scopedGuildId);
        await db.notification.updateMany({
            where: {
                id: parsedId.data,
                userId: session.user.id,
                read: false,
                ...buildGuildScopeFilter(internalGuildId),
            },
            data: { read: true },
        });
        // #28 — purge du cache « unread » (sinon la bulle persiste jusqu'au TTL 10s).
        invalidateUnreadCache(session.user.id, scopedGuildId);
        revalidatePath("/");
        return { success: true };
    } catch (error) {
        logger.error("Mark Read Error:", error);
        return { success: false, error: "Mise à jour impossible" };
    }
}

/**
 * Supprime définitivement une notification (bouton ✕ du centre).
 * Scopée comme les lectures : propriétaire + guilde (fail-closed).
 */
export async function deleteNotification(
    notificationId: string,
    guildId?: string
): Promise<{ success: boolean; error?: string }> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const parsedId = notificationIdSchema.safeParse(notificationId);
    if (!parsedId.success) {
        return { success: false, error: "Notification invalide" };
    }

    // 🛡️ Fail-closed (15/10/2026) — une suppression sans guilde n'était pas scopée.
    if (!guildId) {
        logger.warn("[Notification] suppression refusée : guilde absente");
        return { success: false, error: "Guild required" };
    }
    const parsedGuild = guildIdInputSchema.safeParse(guildId);
    if (!parsedGuild.success) {
        return { success: false, error: "Guilde invalide" };
    }
    const scopedGuildId = parsedGuild.data;

    const ctx = await getUserContext(scopedGuildId);
    if (!ctx.isMember) {
        logger.warn(`[Notification] Blocked delete for user ${session.user.id} on unauthorized guild ${scopedGuildId}`);
        return { success: false, error: "Forbidden: Member access required" };
    }

    const limited = await rateLimit(
        `notifications:delete:${session.user.id}`,
        DELETE_RATE_LIMIT,
        NOTIFICATION_RATE_WINDOW_MS
    );
    if (!limited.success) {
        logger.warn("[Notification] suppression refusée : rate limit");
        return { success: false, error: "Trop de requêtes. Réessaie dans une minute." };
    }

    try {
        const internalGuildId = await resolveInternalGuildId(scopedGuildId);
        const res = await db.notification.deleteMany({
            where: {
                id: parsedId.data,
                userId: session.user.id,
                ...buildGuildScopeFilter(internalGuildId),
            },
        });
        if (res.count === 0) return { success: false, error: "Notification introuvable" };
        invalidateUnreadCache(session.user.id, scopedGuildId);
        revalidatePath("/");
        return { success: true };
    } catch (error) {
        logger.error("Delete Notification Error:", error);
        return { success: false, error: "Suppression impossible" };
    }
}

export async function markAllAsRead(
    guildId?: string
): Promise<{ success: boolean; error?: string }> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    // 🛡️ Fail-closed (15/10/2026) : sans guilde, ce `updateMany` marquait comme lues **toutes** les
    // notifications de la personne, toutes guildes confondues.
    if (!guildId) {
        logger.warn("[Notification] markAllAsRead refusé : guilde absente");
        return { success: false, error: "Guild required" };
    }
    const parsedGuild = guildIdInputSchema.safeParse(guildId);
    if (!parsedGuild.success) {
        logger.warn("[Notification] markAllAsRead refusé : guilde invalide");
        return { success: false, error: "Guilde invalide" };
    }
    const scopedGuildId = parsedGuild.data;

    // SECURITY: guild isolation en écriture
    const ctx = await getUserContext(scopedGuildId);
    if (!ctx.isMember) {
        logger.warn(`[Notification] Blocked mark-all-read for user ${session.user.id} on unauthorized guild ${scopedGuildId}`);
        return { success: false, error: "Forbidden: Member access required" };
    }

    const limited = await rateLimit(
        `notifications:read-all:${session.user.id}`,
        READ_ALL_RATE_LIMIT,
        NOTIFICATION_RATE_WINDOW_MS
    );
    if (!limited.success) {
        logger.warn("[Notification] markAllAsRead refusé : rate limit");
        return { success: false, error: "Trop de requêtes. Réessaie dans une minute." };
    }

    try {
        const internalGuildId = await resolveInternalGuildId(scopedGuildId);
        await db.notification.updateMany({
            where: {
                userId: session.user.id,
                read: false,
                ...buildGuildScopeFilter(internalGuildId),
            },
            data: { read: true },
        });
        // #28 — purge du cache « unread » (sinon la bulle persiste jusqu'au TTL 10s).
        invalidateUnreadCache(session.user.id, scopedGuildId);
        revalidatePath("/");
        return { success: true };
    } catch (error) {
        logger.error("Mark All Read Error:", error);
        return { success: false, error: "Mise à jour impossible" };
    }
}
