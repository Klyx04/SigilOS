/**
 * Fan-out des notifications de **compte** à la publication d'un changelog
 * (rang 65, lot N2).
 *
 * Une publication God crée **une seule** notification par compte, jamais une par
 * guilde : le scope est `userId` + `guildId: null` (`accountNotificationScope`).
 * Les lots sont bornés pour ne pas charger toute la table `User` en mémoire et
 * pour laisser la main au reste du serveur.
 *
 * Ne lève jamais : l'appelant (action God) déclenche ce fan-out en `after()` et
 * une panne d'écriture ne doit pas transformer une publication réussie en échec.
 */

import { NotificationCategory, NotificationType } from "@prisma/client";
import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { accountNotificationScope } from "@/server/account-notifications";

/** Comptes traités par `createMany` — borne mémoire et durée d'un lot. */
export const CHANGELOG_FANOUT_BATCH_SIZE = 500;

/** Borne de sécurité : 200 lots = 100 000 comptes par publication. */
export const CHANGELOG_FANOUT_MAX_BATCHES = 200;

/** Destination de repli d'une notification de changelog : la boîte du compte (N3). */
export const CHANGELOG_NOTIFICATION_LINK = "/espace-visiteur/notifications";

/**
 * Lien d'une notification de changelog.
 *  · si le compte a une guilde active identifiable → la page Mises à jour de sa guilde
 *    (avec l'entrée en focus) ;
 *  · sinon → sa boîte compte, avec `?focus=<entryId>` pour retrouver l'entrée.
 */
export function buildChangelogNotificationLink(
    entryId: string,
    discordGuildId?: string | null,
): string {
    const safeEntry = encodeURIComponent(entryId);
    const safeGuild = typeof discordGuildId === "string" ? discordGuildId.trim() : "";
    if (/^[A-Za-z0-9_-]{1,64}$/.test(safeGuild)) {
        return `/dashboard/${safeGuild}/changelog?focus=${safeEntry}#entry-${safeEntry}`;
    }
    return `${CHANGELOG_NOTIFICATION_LINK}?focus=${safeEntry}`;
}

export type ChangelogPublishedInput = {
    id: string;
    version: string;
    title: string;
    summary: string | null;
};

export type ChangelogFanoutResult = {
    success: boolean;
    sent: number;
};

/** Retire le balisage de l'éditeur riche : une notification est du texte brut. */
function toPlainText(html: string | null): string {
    if (!html) return "";
    return html
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/** Titre et message bornés aux limites de la boîte compte (160 / 1 000). */
function buildCopy(entry: ChangelogPublishedInput): { title: string; message: string } {
    const title = `Nouveauté SigilOS — ${entry.version}`.slice(0, 160);
    const summary = toPlainText(entry.summary).slice(0, 280);
    const message = `${entry.title}${summary ? `\n\n${summary}` : ""}`.slice(0, 1_000);
    return { title, message };
}

/**
 * Émet une notification de compte pour chaque `User`, par lots de 500.
 * Retourne `sent` pour la traçabilité ; une panne au lot N laisse les lots
 * précédents écrits (best-effort assumé).
 */
export async function notifyChangelogPublished(
    entry: ChangelogPublishedInput
): Promise<ChangelogFanoutResult> {
    const { title, message } = buildCopy(entry);
    let cursor: string | undefined;
    let sent = 0;

    try {
        for (let pass = 0; pass < CHANGELOG_FANOUT_MAX_BATCHES; pass += 1) {
            const users = await db.user.findMany({
                where: { accountNotificationsEnabled: true },
                select: {
                    id: true,
                    // Première guilde active du compte (si elle existe) : lien vers sa page changelog.
                    profiles: {
                        where: { status: "ACTIVE" },
                        orderBy: { createdAt: "asc" },
                        take: 1,
                        select: { guild: { select: { discordGuildId: true } } },
                    },
                },
                orderBy: { id: "asc" },
                take: CHANGELOG_FANOUT_BATCH_SIZE,
                ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            });

            if (users.length === 0) break;

            // Dédup sans migration (pas de colonne `dedupKey`) : on relit les notifications
            // déjà écrites pour CETTE entrée (type + lien contenant son id) et on ne réécrit
            // que les comptes manquants — un retry après panne partielle ne double rien.
            const userIds = users.map((user) => user.id);
            const existing = await db.notification.findMany({
                where: {
                    userId: { in: userIds },
                    type: NotificationType.CHANGELOG_PUBLISHED,
                    link: { contains: entry.id },
                },
                select: { userId: true },
            });
            const alreadySent = new Set(existing.map((row) => row.userId));
            const recipients = users.filter((user) => !alreadySent.has(user.id));

            if (recipients.length > 0) {
                await db.notification.createMany({
                    data: recipients.map((user) => ({
                        ...accountNotificationScope(user.id),
                        type: NotificationType.CHANGELOG_PUBLISHED,
                        category: NotificationCategory.SYSTEM,
                        title,
                        message,
                        link: buildChangelogNotificationLink(
                            entry.id,
                            user.profiles?.[0]?.guild?.discordGuildId ?? null,
                        ),
                    })),
                });
            }

            sent += recipients.length;
            cursor = users[users.length - 1].id;

            if (users.length < CHANGELOG_FANOUT_BATCH_SIZE) break;
        }

        if (sent >= CHANGELOG_FANOUT_MAX_BATCHES * CHANGELOG_FANOUT_BATCH_SIZE) {
            logger.warn("[Changelog] fan-out tronqué à la borne de sécurité", {
                entryId: entry.id,
                sent,
            });
        }

        logger.info("[Changelog] notifications de compte émises", {
            entryId: entry.id,
            sent,
        });
        return { success: true, sent };
    } catch (error) {
        logger.error("[Changelog] fan-out des notifications impossible", {
            entryId: entry.id,
            sent,
            error: (error as Error).message,
        });
        return { success: false, sent };
    }
}

/**
 * Purge les notifications liées à une entrée de changelog supprimée.
 * Repère sans colonne dédiée : `type = CHANGELOG_PUBLISHED` + `link` contenant l'id de
 * l'entrée (les liens guilde comme compte le portent). Best-effort, ne lève jamais.
 */
export async function purgeChangelogNotifications(
    entryId: string,
): Promise<{ success: boolean; deleted: number }> {
    const id = typeof entryId === "string" ? entryId.trim() : "";
    if (!id || id.length > 64) {
        return { success: false, deleted: 0 };
    }
    try {
        const result = await db.notification.deleteMany({
            where: {
                type: NotificationType.CHANGELOG_PUBLISHED,
                link: { contains: id },
            },
        });
        logger.info("[Changelog] notifications liées purgées", {
            entryId: id,
            deleted: result.count,
        });
        return { success: true, deleted: result.count };
    } catch (error) {
        logger.error("[Changelog] purge des notifications impossible", {
            entryId: id,
            error: (error as Error).message,
        });
        return { success: false, deleted: 0 };
    }
}
