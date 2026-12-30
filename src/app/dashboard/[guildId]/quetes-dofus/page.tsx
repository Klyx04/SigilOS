import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { Gem } from "lucide-react";
import { getDofusListWithProgress, getGuildDofusStats } from "@/server/actions/dofus-quest-actions";
import { getOptimizedGuideDetail, getGuildOptimizedGuideProgress } from "@/server/actions/optimized-guide-actions";
import { getActivePresence } from "@/server/actions/presence-actions";
import { DofusQuestHub } from "@/components/dofus-quests/DofusQuestHub";
import { CharacterQuestSelector } from "@/components/dofus-quests/CharacterQuestSelector";
import { buildRushHubSummary, type RushHubMilestoneLike } from "@/lib/rush-hub-summary";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { ModuleTourReplayButton } from "@/components/tour/module-tour-replay-button";

type Props = {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function QuetesDofusPage({ params, searchParams }: Props) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId } = await params;
    const resolvedSearchParams = await searchParams;
    const character = (resolvedSearchParams?.character as string) || "PRINCIPAL";
    const altPseudo = character !== "PRINCIPAL" ? character : undefined;

    const user = await getUserContext(guildId);
    if (!user.canViewQuests) return <AccessDenied />;

    const enabled = await isModuleEnabled(guildId, "quests");
    if (!enabled && !user.isSuperAdmin) return <AccessDenied />;

    const characterQuery = character !== "PRINCIPAL" ? `?character=${encodeURIComponent(character)}` : "";

    // L'ancien onglet de guides optimisés et le paramètre legacy « guide » sont retirés (L2).
    if (resolvedSearchParams?.tab === "guide") {
        redirect(`/dashboard/${guildId}/quetes-dofus${characterQuery}`);
    }
    const legacyGuide = typeof resolvedSearchParams?.guide === "string" ? resolvedSearchParams.guide : null;
    if (legacyGuide) {
        if (legacyGuide === "rush-sylvestre") {
            redirect(`/dashboard/${guildId}/quetes-dofus/guide/rush-sylvestre${characterQuery}`);
        }
        redirect(`/dashboard/${guildId}/quetes-dofus${characterQuery}`);
    }

    // Fetch data in parallel — uniquement ce que le hub affiche (L2 : props mortes retirées).
    const [dofusResult, guildStatsResult, rushDetail, rushGuildProgress, presenceResult] = await Promise.all([
        getDofusListWithProgress(guildId, character),
        getGuildDofusStats(guildId),
        getOptimizedGuideDetail("rush-sylvestre", guildId, altPseudo).catch((error) => {
            logger.warn("[Quest Page] Rush detail fetch failed (non-fatal)", { error });
            return null;
        }),
        getGuildOptimizedGuideProgress("rush-sylvestre", guildId).catch(() => null),
        getActivePresence(guildId, 1).catch(() => null),
    ]);

    const dofusList = dofusResult.success ? (dofusResult.data ?? []) : [];
    const guildStats = guildStatsResult.success ? guildStatsResult.data ?? null : null;

    // Le détail du guide porte déjà les scalaires du guide (include complet) :
    // aucune seconde lecture en cas normal. Si le détail échoue (ou sans profil),
    // on relit uniquement les deux drapeaux pour préserver le badge « en construction ».
    let rushGuide: { isUnderConstruction: boolean; isActive: boolean } | null;
    if (rushDetail?.success && rushDetail.guide) {
        rushGuide = {
            isUnderConstruction: (rushDetail.guide as { isUnderConstruction?: boolean }).isUnderConstruction ?? false,
            isActive: (rushDetail.guide as { isActive?: boolean }).isActive ?? false,
        };
    } else {
        rushGuide = await loadRushGuideFallbackFlags();
    }

    const rushMilestones: RushHubMilestoneLike[] =
        rushDetail?.success && rushDetail.guide
            ? (((rushDetail.guide as { milestones?: unknown }).milestones as RushHubMilestoneLike[]) ?? [])
            : [];
    const rushSummary = rushMilestones.length > 0 ? buildRushHubSummary(rushMilestones) : null;

    const rushAllProgress = rushGuildProgress?.success ? (rushGuildProgress.allProgress ?? []) : [];
    const rushActiveMembers = new Set(rushAllProgress.map((row) => row.profileId)).size;
    const onlineMembers = presenceResult?.success ? (presenceResult.totalActive ?? 0) : 0;

    return (
        <div className="relative min-h-[calc(100vh-4rem)] pb-12">
            <div className="relative z-10 max-w-7xl mx-auto space-y-8">
                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6" data-tour="quetes-header">
                    <UnifiedModuleHeader
                        title="Objectif Dofus"
                        description="Suivez votre progression vers chaque Dofus et comparez-vous à votre guilde"
                        imageSrc="/assets/dofus/game-icons/dofus.png"
                        backHref={`/dashboard/${guildId}`}
                        actions={<ModuleTourReplayButton phase="quetesDofus" />}
                    />

                    <div className="flex-shrink-0 lg:mb-1" data-tour="quetes-character">
                        <CharacterQuestSelector
                            mainCharacter={{
                                pseudo: user.pseudoDofus || user.name || "Principal",
                                classe: user.classe,
                            }}
                            mules={user.altPseudos as any || []}
                        />
                    </div>
                </div>

                {dofusList.length === 0 ? (
                    <EmptyState guildId={guildId} isAdmin={user.isAdmin} />
                ) : (
                    <div data-tour="quetes-board">
                        <DofusQuestHub
                            dofusList={dofusList}
                            guildStats={guildStats}
                            rushSylvestreGuide={rushGuide}
                            rushSummary={rushSummary}
                            rushActiveMembers={rushActiveMembers}
                            onlineMembers={onlineMembers}
                            guildId={guildId}
                            selectedCharacter={character}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}

/** Repli hors chemin nominal : uniquement les drapeaux affichés par le hub Rush. */
async function loadRushGuideFallbackFlags() {
    const guide = await db.optimizedGuide.findUnique({
        where: { slug: "rush-sylvestre" },
        select: { isUnderConstruction: true, isActive: true },
    }).catch(() => null);
    return guide
        ? {
            isUnderConstruction: guide.isUnderConstruction ?? false,
            isActive: guide.isActive ?? false,
        }
        : null;
}

function EmptyState({ isAdmin }: { guildId: string; isAdmin: boolean }) {
    return (
        <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
            <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center"
                style={{ background: "rgba(99,102,241,0.12)", border: "1px solid rgba(99,102,241,0.3)" }}
            >
                <Gem className="w-8 h-8 text-info" />
            </div>
            <div className="max-w-sm">
                <h3 className="text-foreground/80 font-semibold text-lg mb-1">Données en cours d'initialisation</h3>
                <p className="text-foreground/40 text-sm">
                    Les données des Dofus doivent encore être chargées dans la base de données.
                </p>
                {isAdmin && (
                    <p className="text-info/70 text-xs mt-3">
                        (Admin) Utilisez le panneau d'administration pour lancer le seed des données Dofus.
                    </p>
                )}
            </div>
        </div>
    );
}
