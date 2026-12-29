/**
 * Sondages — clôture automatique des sondages expirés (cron `close-old-polls`).
 *
 * Fichier **sans directive serveur** : l'ancienne action `autoCloseExpiredPolls`
 * était exportée depuis un fichier de server actions et donc appelable par
 * n'importe quel client. Ce core n'est importé que par la route cron protégée
 * par `verifyCronSecret`.
 *
 * Borné : au plus 200 sondages par exécution (le cron est quotidien et
 * rejouable), avec garde d'état `status: "ACTIVE"` dans le WHERE.
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { deleteChannelMessage } from "@/server/discord";

// Durée max d'un sondage : 30 jours. Un sondage « sans date » (expiresAt null)
// est fermé automatiquement par ce cron après 30 jours.
const MAX_POLL_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
export const AUTO_CLOSE_POLLS_BATCH_SIZE = 200;

export async function autoCloseExpiredPolls(): Promise<{ closed: number; deletedEmbeds: number }> {
    const now = new Date();
    const cutoff = new Date(Date.now() - MAX_POLL_DURATION_MS);

    const targets = await db.poll.findMany({
        where: {
            status: "ACTIVE",
            OR: [
                { expiresAt: { lt: now } },
                { expiresAt: null, createdAt: { lt: cutoff } },
            ],
        },
        select: { id: true, discordChannelId: true, discordMessageId: true },
        take: AUTO_CLOSE_POLLS_BATCH_SIZE,
    });

    if (targets.length === 0) return { closed: 0, deletedEmbeds: 0 };

    const updated = await db.poll.updateMany({
        where: { id: { in: targets.map((t) => t.id) }, status: "ACTIVE" },
        data: { status: "CLOSED", closedAt: now },
    });

    let deletedEmbeds = 0;
    for (const t of targets) {
        if (t.discordChannelId && t.discordMessageId) {
            await deleteChannelMessage(t.discordChannelId, t.discordMessageId).catch((error) => {
                logger.warn("[Polls] Suppression de l'embed en échec (cron)", { error: String(error) });
            });
            deletedEmbeds++;
        }
    }
    return { closed: typeof updated?.count === "number" ? updated.count : targets.length, deletedEmbeds };
}
