/**
 * Destinataires des rappels automatiques : on ne ping plus les membres dont le
 * profil de guilde est ARCHIVED/BANNED (partis, exclus, bannis) ni les comptes
 * sans profil actif quand la guilde les connaît.
 *
 * Fail-safe : si la lecture des profils échoue, on considère tout le monde
 * inactif (aucun ping) plutôt que de risquer de mentionner un membre parti.
 */
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export async function inactiveGuildMemberIds(guildConfigId: string, userIds: string[]): Promise<Set<string>> {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (!guildConfigId || unique.length === 0) return new Set();
    try {
        // On raisonne par profils ACTIVE : un utilisateur sans AUCUN profil dans
        // cette guilde (profil purgé alors qu'il a une autre guilde) est inactif ici.
        const activeRows = await db.userProfile.findMany({
            where: {
                guildId: guildConfigId,
                userId: { in: unique },
                status: "ACTIVE",
            },
            select: { userId: true },
        });
        const active = new Set(activeRows.map((row) => row.userId));
        return new Set(unique.filter((id) => !active.has(id)));
    } catch (error) {
        logger.warn("[ReminderRecipients] lecture des profils impossible — aucun ping", {
            err: error instanceof Error ? error.message : String(error),
        });
        return new Set(unique);
    }
}
