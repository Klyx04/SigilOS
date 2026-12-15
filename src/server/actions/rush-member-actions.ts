"use server";

/**
 * Progression Rush Sylvestre d'un membre ciblé (modale « Fiche du membre » du hub).
 *
 * Remplace l'ancienne lecture « tous les guides actifs » (guides/archives Ganymède inclus) :
 * on ne renvoie plus que le résumé Rush Sylvestre.
 */
import { db } from "@/lib/prisma";
import { getInternalGuildId } from "@/server/guild-id";
import { buildRushHubSummary, type RushHubMilestoneLike } from "@/lib/rush-hub-summary";
import { getUserContext } from "./user-actions";

export type MemberRushSummary = {
    activeBlock: { chapter: number | null; title: string } | null;
    completedSteps: number;
    totalSteps: number;
    percent: number;
    started: boolean;
};

export async function getMemberRushProgress(
    profileId: string,
    guildId: string,
    characterName: string = "PRINCIPAL",
): Promise<{ success: boolean; error?: string; data?: MemberRushSummary }> {
    const characterSlot = characterName && characterName !== "PRINCIPAL" ? characterName : "PRINCIPAL";
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) {
        return { success: false, error: "Accès refusé" };
    }

    const internalGuildId = await getInternalGuildId(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

    // Isolation guilde : le profil ciblé doit appartenir ACTIVE à cette guilde.
    const target = await db.userProfile.findFirst({
        where: { id: profileId, guildId: internalGuildId, status: "ACTIVE" },
        select: { id: true },
    });
    if (!target) return { success: false, error: "Membre introuvable" };

    const guide = await db.optimizedGuide.findUnique({
        where: { slug: "rush-sylvestre" },
        select: {
            milestones: {
                orderBy: { order: "asc" },
                select: {
                    id: true,
                    title: true,
                    type: true,
                    order: true,
                    sequences: { select: { id: true, activityTags: true } },
                    playerProgress: {
                        where: { profileId, characterSlot },
                        select: { isCompleted: true, completedSteps: true, currentStep: true },
                    },
                },
            },
        },
    });
    if (!guide) return { success: false, error: "Guide Rush introuvable" };

    const summary = buildRushHubSummary(guide.milestones as unknown as RushHubMilestoneLike[]);
    return {
        success: true,
        data: {
            activeBlock: summary.activeBlock
                ? { chapter: summary.activeBlock.chapter, title: summary.activeBlock.title }
                : null,
            completedSteps: summary.completedSteps,
            totalSteps: summary.totalSteps,
            percent: summary.percent,
            started: summary.started,
        },
    };
}
