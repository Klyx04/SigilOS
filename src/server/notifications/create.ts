/**
 * Création interne de notifications de **guilde** — helper serveur ordinaire.
 *
 * ⚠️ Ce module n'est **pas** une Server Action (pas de `"use server"`) : `createNotification`
 * est appelée par des actions internes, workers et services avec des identifiants forgés
 * côté serveur. L'exposer dans un fichier `"use server"` en faisait une action publique
 * appelable sans auth, avec titre/message/lien non bornés (audit N-1, P0).
 */

import { NotificationType, NotificationCategory, type Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { redis } from "@/lib/redis";
import { isMarketNotificationEnabled, type MarketNotificationType } from "@/lib/market/notifications";
import { isNotificationImageKind, sanitizeNotificationImageUrl } from "@/lib/notification-categories";

/**
 * Lien de notification accepté :
 *  · chemin interne commençant par `/` (jamais `//`, pas de remontée `..`) ;
 *  · URL `https://` — nécessaire aux appelants existants qui passent un lien absolu
 *    construit avec `getAppBaseUrl()` (cas réel : `notifyPollParticipants` dans
 *    `poll-actions.ts`). Aucun `http://`, `javascript:`, ni schéma exotique.
 */
function isAllowedNotificationLink(value: string): boolean {
    if (value.startsWith("/")) {
        return !value.startsWith("//") && !value.includes("\\") && !value.includes("..");
    }
    if (/^https:\/\//i.test(value)) {
        try {
            const url = new URL(value);
            return url.protocol === "https:";
        } catch {
            return false;
        }
    }
    return false;
}

const createNotificationSchema = z.object({
    userId: z.string().trim().min(1).max(64),
    type: z.nativeEnum(NotificationType),
    title: z.string().trim().min(1).max(160),
    message: z.string().trim().min(1).max(1_000),
    link: z
        .string()
        .trim()
        .max(2_048)
        .refine(isAllowedNotificationLink, { message: "Lien de notification invalide" })
        .nullable()
        .optional(),
    guildId: z.string().trim().min(1).max(64).nullable().optional(),
    category: z.nativeEnum(NotificationCategory).nullable().optional(),
    imageUrl: z.string().trim().max(512).nullable().optional(),
    imageKind: z.string().trim().max(40).nullable().optional(),
});

/**
 * Table **exhaustive** `NotificationType → NotificationCategory` (source unique).
 *
 * Avant, la catégorie était devinée par des mots-clés du **titre** (`"sondage"`, `"donjon"`…),
 * donc une notification métier dont le titre ne contenait pas le mot attendu tombait dans
 * `SYSTEM` — la seule catégorie qu'un membre ne peut pas couper. Les appelants qui utilisent
 * un type générique (`SYSTEM_INFO`) passent désormais une `category` explicite ; ici on range
 * les types dédiés, et le `Record<NotificationType, …>` casse la compilation si un type est
 * ajouté à l'enum sans être classé.
 */
export const NOTIFICATION_TYPE_CATEGORY: Record<NotificationType, NotificationCategory> = {
    MISSION_VALIDATED: NotificationCategory.MISSION,
    MISSION_REJECTED: NotificationCategory.MISSION,
    NEW_SUBMISSION_PENDING: NotificationCategory.ADMIN_ALERT,
    SYSTEM_INFO: NotificationCategory.SYSTEM,
    CHANGELOG_PUBLISHED: NotificationCategory.SYSTEM,
    SONGES_JOIN_REQUEST: NotificationCategory.SONGES,
    EVENT_REMINDER: NotificationCategory.EVENT,
    POLL_CREATED: NotificationCategory.POLL,
    POLL_CLOSED: NotificationCategory.POLL,
    ACHIEVEMENT_VALIDATED: NotificationCategory.SUCCESS,
    ACHIEVEMENT_REJECTED: NotificationCategory.SUCCESS,
    OCRE_TRADE_REQUEST: NotificationCategory.OCRE,
    OCRE_TRADE_ACCEPTED: NotificationCategory.OCRE,
    OCRE_TRADE_REJECTED: NotificationCategory.OCRE,
    FINDER_JOIN_REQUEST: NotificationCategory.DONJONS,
    FINDER_POST_FULL: NotificationCategory.DONJONS,
    FINDER_POST_CLOSED: NotificationCategory.DONJONS,
    SERVICE_REQUEST: NotificationCategory.SYSTEM,
    SERVICE_REPLY: NotificationCategory.SYSTEM,
    MARKET_OFFER_RECEIVED: NotificationCategory.MARKET,
    MARKET_RESERVED: NotificationCategory.MARKET,
    MARKET_RESERVATION_ENDED: NotificationCategory.MARKET,
    MARKET_OFFER_ANSWERED: NotificationCategory.MARKET,
    MARKET_SOLD: NotificationCategory.MARKET,
    MARKET_REMINDER: NotificationCategory.MARKET,
    MARKET_ARCHIVED: NotificationCategory.MARKET,
    MARKET_REPORT_OPENED: NotificationCategory.MARKET,
};

/** Catégorie retenue : l'explicite de l'appelant, sinon la table du type. */
export function resolveNotificationCategory(
    type: NotificationType,
    explicit?: NotificationCategory | null,
): NotificationCategory {
    return explicit ?? NOTIFICATION_TYPE_CATEGORY[type] ?? NotificationCategory.SYSTEM;
}

/**
 * Clés `notificationPrefs` lues **par type** quand la catégorie est trop large pour choisir
 * (ex. `SUCCESS` couvre les succès validés (`succes`) et, historiquement, le ladder (`ladder`)).
 */
const NOTIFICATION_PREF_KEY_BY_TYPE: Partial<Record<NotificationType, string>> = {
    MISSION_VALIDATED: "missions",
    MISSION_REJECTED: "missions",
    NEW_SUBMISSION_PENDING: "admin_validations",
    SONGES_JOIN_REQUEST: "songes",
    EVENT_REMINDER: "events",
    POLL_CREATED: "polls",
    POLL_CLOSED: "polls",
    ACHIEVEMENT_VALIDATED: "succes",
    ACHIEVEMENT_REJECTED: "succes",
    OCRE_TRADE_REQUEST: "ocre",
    OCRE_TRADE_ACCEPTED: "ocre",
    OCRE_TRADE_REJECTED: "ocre",
    FINDER_JOIN_REQUEST: "donjons",
    FINDER_POST_FULL: "donjons",
    FINDER_POST_CLOSED: "donjons",
};

/** Repli par catégorie pour les types génériques (`SYSTEM_INFO` + catégorie explicite). */
const NOTIFICATION_PREF_KEY_BY_CATEGORY: Partial<Record<NotificationCategory, string>> = {
    MISSION: "missions",
    SUCCESS: "ladder",
    SONGES: "songes",
    EVENT: "events",
    POLL: "polls",
    OCRE: "ocre",
    DONJONS: "donjons",
    ADMIN_ALERT: "admin_validations",
};

/**
 * Règle **pure** des préférences pour une notification de guilde.
 * Défaut = ON ; seul un `false` explicite coupe (même patron que le Marché §11.9).
 * `SYSTEM` reste volontairement non filtrable (informatif).
 * Les clés `objectifs`, `paliers`, `dofus` et `succes` sont portées par l'activité de guilde
 * (`shouldNotifyGuildActivity`) ; `succes` est aussi la clé des types `ACHIEVEMENT_*`.
 */
export function isNotificationAllowedByPreferences(
    type: NotificationType,
    category: NotificationCategory,
    prefs: unknown,
): boolean {
    if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) return true;
    const map = prefs as Record<string, unknown>;

    if (category === "MARKET") {
        return isMarketNotificationEnabled(map, type as MarketNotificationType);
    }

    // La catégorie finale fait foi (un `EVENT_REMINDER` reclassé `DONJONS` suit `donjons`) ;
    // seuls les `ACHIEVEMENT_*` gardent leur clé dédiée `succes` au sein de `SUCCESS`.
    const isAchievement = type === "ACHIEVEMENT_VALIDATED" || type === "ACHIEVEMENT_REJECTED";
    const key = isAchievement
        ? NOTIFICATION_PREF_KEY_BY_TYPE[type]
        : NOTIFICATION_PREF_KEY_BY_CATEGORY[category] ?? NOTIFICATION_PREF_KEY_BY_TYPE[type];
    if (!key) return true;
    if (map[key] === false) return false;

    // Rétrocompatibilité : un profil antérieur à la clé `succes` n'avait que `ladder`.
    if (
        (type === "ACHIEVEMENT_VALIDATED" || type === "ACHIEVEMENT_REJECTED") &&
        map.succes === undefined &&
        map.ladder === false
    ) {
        return false;
    }
    return true;
}

/**
 * Résout un guildId (qui peut être un discordGuildId si length > 15) vers l'ID interne
 * de GuildConfig. Retourne `undefined` si non résoluble (guilde introuvable).
 */
export async function resolveInternalGuildId(guildId?: string): Promise<string | undefined> {
    if (!guildId) return undefined;
    let internalGuildId = guildId;
    if (guildId.length > 15) { // Discord ID lookup
        const guild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (guild) internalGuildId = guild.id;
    }
    return internalGuildId;
}

/**
 * #28 — purge les caches Redis « unread » (TTL 10s) après une lecture/écriture pour
 * que la bulle de notifications se mette à jour immédiatement, partout (sidebar/topbar).
 */
export function invalidateUnreadCache(userId: string, guildId?: string) {
    const keys = [
        `notifs:unread:${userId}`,
        ...(guildId ? [`notifs:unread:${userId}:${guildId}`] : []),
    ];
    Promise.all(keys.map(k => redis.del(k).catch(() => {}))).catch(() => {});
}

/**
 * Internal Helper to create notification
 * Respects user preferences stored in UserProfile
 */
export async function createNotification(
    userId: string,
    type: NotificationType,
    title: string,
    message: string,
    link?: string,
    guildId?: string,
    category?: NotificationCategory,
    /**
     * Asset de l'objet annoncé (illustration de donjon, icône de Dofus, picto de succès) —
     * `null`/absent ⇒ repli sur le picto de la catégorie. C'est le **seul** moyen d'afficher
     * *quoi* est annoncé : le `link` n'est qu'un chemin d'écran, sans identifiant d'entité.
     */
    imageUrl?: string | null,
    /** Ce que l'asset représente (`NotificationImageKind`) — ignoré si le type est inconnu. */
    imageKind?: string | null
) {
    const parsed = createNotificationSchema.safeParse({
        userId,
        type,
        title,
        message,
        link: typeof link === "string" && link.trim().length > 0 ? link : null,
        guildId: guildId ?? null,
        category: category ?? null,
        imageUrl: imageUrl ?? null,
        imageKind: imageKind ?? null,
    });
    if (!parsed.success) {
        logger.warn("[Notification] annonce refusée : entrée invalide", {
            type: typeof type === "string" ? type : null,
            fields: parsed.error.issues.map((issue) => issue.path.join(".")),
        });
        return;
    }

    const input = parsed.data;

    try {
        const finalCategory = resolveNotificationCategory(input.type, input.category);

        // Résolution de l'ID interne de guilde (snowflake Discord → id interne) avant toute écriture.
        let internalGuildId: string | null = null;
        if (input.guildId) {
            const resolved = await resolveInternalGuildId(input.guildId);
            // ⚠️ `resolveInternalGuildId` rend l'entrée **telle quelle** quand la recherche par
            // snowflake échoue : un identifiant Discord long **inchangé** n'est donc pas un id
            // interne (il n'existe pas dans `GuildConfig`). On le traite comme « non résolu » ici,
            // plutôt que de laisser Prisma rejeter une clé étrangère (l'erreur ne disait pas
            // pourquoi, et l'annonce disparaissait dans un `logger.error` générique).
            internalGuildId = resolved && !(input.guildId.length > 15 && resolved === input.guildId) ? resolved : null;
        }

        // 🛡️ **FAIL-CLOSED (15/10/2026) — aucune notification sans guilde.**
        //
        // Avant, une guilde non résolue (`guildId` absent, ou snowflake Discord inconnu de
        // `GuildConfig` : fenêtre d'onboarding, identifiant passé sous une autre forme) produisait
        // une ligne `guildId: null`, et **sautait au passage le contrôle de préférences** (il était
        // niché dans le `if (internalGuildId)`). Deux défauts pour un : une annonce que le membre
        // ne pouvait **pas** couper, et qu'il voyait dans **toutes** ses guildes.
        //
        // Conséquence assumée : une annonce dont la guilde ne peut pas être identifiée est
        // **perdue** (journalisée) au lieu d'être mal rangée. Les émetteurs qui passaient un
        // identifiant non résolu (`geoguesser-multi-actions`, `metamob-worker`, DJ, feedback) ont
        // été corrigés dans le même lot : soit ils passent la guilde, soit ils n'écrivent rien.
        if (!internalGuildId) {
            logger.warn("[Notification] annonce non écrite : guilde non résolue", {
                type: input.type,
                guildId: input.guildId ?? null,
                userId: input.userId,
            });
            return;
        }

        // Contrôle des préférences du membre — **toujours atteint** désormais (la guilde est
        // résolue), donc plus aucun interrupteur ne peut être contourné.
        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: input.userId, guildId: internalGuildId } },
            select: { notificationPrefs: true }
        });

        if (
            profile?.notificationPrefs &&
            !isNotificationAllowedByPreferences(input.type, finalCategory, profile.notificationPrefs)
        ) {
            return;
        }

        // 2. Create Notification
        await db.notification.create({
            data: {
                userId: input.userId,
                type: input.type,
                category: finalCategory,
                title: input.title,
                message: input.message,
                link: input.link || null,
                guildId: internalGuildId,
                // Asset de l'objet : borné au chemin servi par l'app, jamais une URL arbitraire
                // (une notification ne doit pas pouvoir pointer n'importe où).
                imageUrl: sanitizeNotificationImageUrl(input.imageUrl),
                imageKind: isNotificationImageKind(input.imageKind) ? input.imageKind : null,
            }
        });

        // #28 — invalide le cache « unread » du destinataire → bulle à jour sans attendre le TTL 10s.
        invalidateUnreadCache(input.userId, input.guildId ?? undefined);
    } catch (error) {
        logger.error("[Notification] Creation Failed:", error);
    }
}

/** Type de ligne lue par les actions — exporté pour rester unique. */
export type NotificationRow = Prisma.NotificationGetPayload<{
    include: { user: { select: { image: true } } };
}>;
