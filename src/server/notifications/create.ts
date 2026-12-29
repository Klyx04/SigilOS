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
 * Infer category from notification type or content for legacy support
 */
function inferCategory(type: NotificationType, title: string): NotificationCategory {
    if (["MISSION_VALIDATED", "MISSION_REJECTED"].includes(type)) return "MISSION";
    if (["ACHIEVEMENT_VALIDATED", "ACHIEVEMENT_REJECTED"].includes(type)) return "SUCCESS";
    if (type === "NEW_SUBMISSION_PENDING") return "ADMIN_ALERT";
    if (type === "SONGES_JOIN_REQUEST" || title.toLowerCase().includes("songes")) return "SONGES";
    if (type === "EVENT_REMINDER" || title.toLowerCase().includes("rappel") || title.toLowerCase().includes("event")) return "EVENT";
    if (type === "POLL_CREATED" || type === "POLL_CLOSED" || title.toLowerCase().includes("sondage")) return "POLL";
    if (type.startsWith("OCRE_") || title.toLowerCase().includes("ocre")) return "OCRE";
    if (type.startsWith("FINDER_") || title.toLowerCase().includes("donjon")) return "DONJONS";
    if (type.startsWith("MARKET_")) return "MARKET";
    return "SYSTEM";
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
        const finalCategory = input.category ?? inferCategory(input.type, input.title);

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

        if (profile?.notificationPrefs) {
            const prefs = profile.notificationPrefs as Record<string, unknown>;

            // Stop if preference is explicitly false
            if (finalCategory === "MISSION" && prefs.missions === false) return;
            if (finalCategory === "SUCCESS" && prefs.ladder === false) return;
            if (finalCategory === "SONGES" && prefs.songes === false) return;
            if (finalCategory === "EVENT" && prefs.events === false) return;
            if (finalCategory === "POLL" && prefs.polls === false) return;
            if (finalCategory === "OCRE" && prefs.ocre === false) return;
            if (finalCategory === "DONJONS" && prefs.donjons === false) return;
            if (finalCategory === "ADMIN_ALERT" && prefs.admin_validations === false) return;
            // §11.9 — Marché : un booléen **par type** (`market.<clé>`),
            // défaut activé ; seul un `false` explicite coupe la notif.
            if (
                finalCategory === "MARKET"
                && !isMarketNotificationEnabled(prefs, input.type as MarketNotificationType)
            ) return;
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
