/**
 * Sondages — **cœur du vote** (web ET Discord), sans directive serveur.
 *
 * Pourquoi ce fichier existe : le vote était exporté comme server action
 * (`processPollVote`) avec un paramètre `verifiedUserId` qui court-circuitait
 * `auth()`. Un client pouvait donc appeler l'action avec l'identité de
 * n'importe qui. Ici, l'identité `userId` est **toujours** fournie par un
 * appelant serveur qui l'a déjà prouvée :
 *   - `castVote` : session NextAuth ;
 *   - route Discord `/api/discord/interactions` : signature Ed25519 vérifiée
 *     puis compte Discord → `User.id`.
 *
 * Le profil est re-résolu en base (ACTIVE dans la guilde), jamais reçu du
 * client. Le fichier ne porte pas la directive serveur : il n'est jamais
 * exposé à l'UI.
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { revalidatePath } from "next/cache";
import { rateLimit } from "@/lib/ratelimit";
import { deleteChannelMessage } from "@/server/discord";
import { publishPollToDiscord } from "@/server/polls/publish";

export type PollVoteActionResult =
    | { success: true; data: { action: "voted" | "removed" } }
    | { success: false; error: string };

export async function processPollVoteCore(input: {
    discordGuildId: string;
    /** Identité interne SigilOS déjà authentifiée côté serveur (jamais un profil client). */
    userId: string;
    optionId: string;
}): Promise<PollVoteActionResult> {
    const { discordGuildId, userId, optionId } = input;
    if (!userId) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUniqueOrThrow({ where: { discordGuildId } });

        // Re-vérification en DB : le profil doit être ACTIVE dans cette guilde.
        const me = await db.userProfile.findFirst({
            where: { userId, guildId: guildConfig.id, status: "ACTIVE" },
            select: { id: true },
        });
        if (!me) return { success: false, error: "Profil introuvable ou inactif dans cette guilde" };
        const effectiveProfileId = me.id;

        // Un seul rate-limit par vote (le chemin web ne double plus celui du core).
        const rl = await rateLimit(`poll:vote:${userId}:${discordGuildId}`, 30, 60_000);
        if (!rl.success) return { success: false, error: "Trop de votes, réessaie dans une minute." };

        // Get option + poll
        const option = await db.pollOption.findUnique({
            where: { id: optionId },
            include: { poll: true },
        });
        if (!option) return { success: false, error: "Option introuvable" };
        if (option.poll.guildId !== guildConfig.id) return { success: false, error: "Access denied" };
        if (option.poll.status !== "ACTIVE") return { success: false, error: "Ce sondage n'est plus actif" };

        // Check expiry
        if (option.poll.expiresAt && option.poll.expiresAt < new Date()) {
            // Fermeture conditionnelle (garde d'état) : deux votes simultanés ne clôturent qu'une fois.
            const closed = await (db as any).poll.updateMany({
                where: { id: option.poll.id, status: "ACTIVE" },
                data: { status: "CLOSED", closedAt: new Date() },
            });
            // 🐛 Mesure du 17/11/2026 : ce chemin fermait le sondage SANS supprimer l'embed,
            // qui restait cliquable et affichait des résultats figés. Les deux autres chemins
            // (clôture manuelle, cron) supprimaient déjà le message : règle alignée.
            if (closed?.count > 0 && option.poll.discordChannelId && option.poll.discordMessageId) {
                await deleteChannelMessage(option.poll.discordChannelId, option.poll.discordMessageId).catch(() => null);
            }
            return { success: false, error: "Ce sondage a expiré" };
        }

        // Check existing vote on this option
        const existingVote = await db.pollVote.findUnique({
            where: { optionId_voterId: { optionId, voterId: effectiveProfileId } },
        });

        if (existingVote) {
            // Toggle off (unvote)
            await db.pollVote.delete({ where: { id: existingVote.id } });
            revalidatePath(`/dashboard/${discordGuildId}/sondages`);
            revalidatePath(`/dashboard/${discordGuildId}/sondages/${option.poll.id}`);
            return { success: true, data: { action: "removed" } };
        }

        // If single vote mode, remove any existing vote on OTHER options
        if (!option.poll.allowMultipleVotes) {
            await (db as any).pollVote.deleteMany({
                where: {
                    voterId: effectiveProfileId,
                    option: { pollId: option.poll.id },
                },
            });
        }

        // Cast vote
        await (db as any).pollVote.create({
            data: { optionId, voterId: effectiveProfileId },
        });

        revalidatePath(`/dashboard/${discordGuildId}/sondages`);
        revalidatePath(`/dashboard/${discordGuildId}/sondages/${option.poll.id}`);

        // Update Discord Message if it exists
        if (option.poll.discordMessageId && option.poll.discordChannelId) {
            publishPollToDiscord(
                discordGuildId,
                option.poll.id,
                option.poll.discordChannelId,
                false, // Don't re-mention
                undefined,
                true // Is update
            ).catch(err => logger.error("[Polls] Failed to sync Discord vote", { error: err }));
        }

        return { success: true, data: { action: "voted" } };
    } catch (error) {
        logger.error("[Polls] processPollVote error", { error, optionId });
        return { success: false, error: "Erreur lors du vote" };
    }
}
