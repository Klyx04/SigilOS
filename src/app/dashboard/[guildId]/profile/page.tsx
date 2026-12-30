import { auth } from "@/auth";
import { getUserProfile, getProfileStats } from "@/server/actions/profile-actions";
import { attachItemSetsToBuilds } from "@/server/build-item-sets";
import { getUserContext } from "@/server/actions/user-actions";
import { db } from "@/lib/prisma";
import { ProfileBentoGrid } from "@/components/profile/profile-bento-grid";
import { redirect } from "next/navigation";
import { UserCircle } from "lucide-react";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import type { AvailabilityMap } from "@/lib/dofus-assets";
import AccessDenied from "@/components/access-denied";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { ProfileTourReplayButton } from "@/components/profile/profile-tour-replay-button";
import { ProfileEssaiNav } from "@/components/profile/profile-essai-nav";
import { TrialChecklistTab } from "@/components/profile/trial-checklist-tab";
import { getMyTrialChecklist } from "@/server/actions/trial-checklist-actions";

export default async function ProfilePage({ params, searchParams }: {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ tab?: string; vue?: string; search?: string }>;
}) {
    const [session, { guildId }, { tab: initialTab, vue, search: initialOcreSearch }] = await Promise.all([
        auth(),
        params,
        searchParams,
    ]);
    if (!session?.user) redirect("/");

    // Fetch all data in parallel to avoid waterfalls
    const [userContext, profileResponse, statsResponse, guildConfig] = await Promise.all([
        getUserContext(guildId),
        getUserProfile(guildId),
        getProfileStats(guildId),
        db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { absenceChannelId: true, ocreNotifyChannelId: true },
        })
    ]);

    // RBAC: Must be authenticated member of the guild with profile view permission
    if (!userContext.isAuthenticated || !userContext.isMember || !userContext.canViewProfile) {
        return <AccessDenied />;
    }

    // 🔒 Verrou de module (guilde ∪ plateforme) + toggle admin : une URL directe reboucle (A1).
    // Le God plateforme garde l'accès (`bypassModules = isGod`).
    if (!userContext.isSuperAdmin) {
        const { isModuleLocked, isModuleEnabled } = await import("@/server/actions/module-actions");
        const [locked, enabled] = await Promise.all([
            isModuleLocked(guildId, "profile"),
            isModuleEnabled(guildId, "profile"),
        ]);
        if (locked) redirect(`/dashboard/${guildId}`);
        if (!enabled) redirect(`/dashboard/${guildId}`);
    }

    if (!profileResponse.success || !profileResponse.data) {
        return (
            <div className="p-8 text-center text-danger">
                <h2 className="text-xl font-bold">Erreur de chargement</h2>
                <p>{profileResponse.error}</p>
            </div>
        );
    }

    const profile = profileResponse.data;
    /**
     * 🔗 Bonus de panoplie des variantes : résolus **côté serveur** (la variante stockée ne
     * porte pas l'id de panoplie, et le catalogue complet n'a rien à faire côté client).
     * Sans ce contexte, `applyVariantsToBuild` refuse la variante (fail-closed, message explicite).
     */
    const [dofusBookLinks, trialChecklistResult] = await Promise.all([
        attachItemSetsToBuilds((profile.dofusBookLinks as any[]) || []),
        vue === "essai" ? getMyTrialChecklist(guildId).catch(() => null) : Promise.resolve(null),
    ]);
    const stats = statsResponse.success && statsResponse.data
        ? {
            ...statsResponse.data,
            joinedAt: (userContext.joinedAt ?? statsResponse.data.joinedAt) as string | null,
            totalGuildMissions: (statsResponse.data as any).totalGuildMissions ?? 0
        }
        : {
            xp: profile.xp || 0,
            weeklyXp: 0,
            guildatons: profile.guildatons || 0,
            missionsValidated: 0,
            weeklyMissions: 0,
            lastActivity: null as { description: string; date: string | Date } | null,
            joinedAt: (userContext.joinedAt || null) as string | null,
            weeklyActivity: [],
            missionsByCategory: [],
            totalGuildMissions: 0,
            discordStats: statsResponse.success && (statsResponse.data as any).discordStats ? (statsResponse.data as any).discordStats : {
                weekly: { messages: 0, voice: 0 },
                monthly: { messages: 0, voice: 0 },
                total: { messages: 0, voice: 0 }
            }
        };

    const trialChecklist = trialChecklistResult?.success ? (trialChecklistResult.data ?? null) : null;

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-profil-page da-galerie-page space-y-6 pb-24">
            <div className="space-y-6">
                <UnifiedModuleHeader
                    title="Mon Profil"
                    description="Ton identité de guilde, ta classe, tes métiers, tes builds et tes skins."
                    icon={UserCircle}
                    backHref={`/dashboard/${guildId}`}
                    actions={<ProfileTourReplayButton />}
                    gouache
                    sceneSrc="/assets/illustrations/profil/entete-profil.webp"
                    className="da-profil-header"
                />

                <ProfileEssaiNav baseHref={`/dashboard/${guildId}/profile`} active={vue === "essai" ? "essai" : "profil"} />

                {vue === "essai" ? (
                    <TrialChecklistTab
                        checklist={trialChecklist}
                        emptyLabel="Aucune checklist d'essai n'est encore affectée à ton profil. Le staff peut t'en attribuer une."
                    />
                ) : (
                <ProfileBentoGrid
                    initialTab={initialTab}
                    initialOcreSearch={initialOcreSearch}
                    hasOcreChannel={!!guildConfig?.ocreNotifyChannelId}
                    profile={{
                        id: profile.id,
                        userId: profile.userId,
                        pseudoDofus: profile.pseudoDofus,
                        classe: profile.classe,
                        classeSecondaires: (profile.classeSecondaires as string[]) || [],
                        metiers: (profile.metiers as string[]) || [],
                        forgemagieStatus: profile.forgemagieStatus,
                        fmPriceClassic: profile.fmPriceClassic,
                        fmPriceTrans: profile.fmPriceTrans,
                        fmPriceExo: profile.fmPriceExo,
                        availability: (profile.availability as AvailabilityMap) || {},
                        vacationStart: profile.vacationStart ? new Date(profile.vacationStart) : null,
                        vacationEnd: profile.vacationEnd ? new Date(profile.vacationEnd) : null,
                        vacationNotify: profile.vacationNotify || false,
                        vacationReason: profile.vacationReason || null,
                        absences: Array.isArray(profile.absences) ? profile.absences : [],
                        metamobPseudo: profile.metamobPseudo,
                        metamobVerified: profile.metamobVerified,
                        metamobLastSync: profile.metamobLastSync ? new Date(profile.metamobLastSync) : null,
                        altPseudos: (profile.altPseudos as string[]) || [],
                        dofusBookLinks,
                        introduction: profile.introduction,
                        objectifs: profile.objectifs,
                        preferredActivities: (profile.preferredActivities as string[]) || [],
                        discordContact: profile.discordContact,
                        activeServices: profile.activeServices || [],
                        lastSeen: profile.lastSeen,
                        lastActivityAt: profile.lastActivityAt,
                        notificationPrefs: profile.notificationPrefs as any,
                        successPoints: profile.successPoints,
                        lastLadderUpdate: profile.lastLadderUpdate ? new Date(profile.lastLadderUpdate) : null,
                        roleGrants: profile.roleGrants || [],
                        skins: profile.skins || [],
                        alignment: profile.alignment,
                        alignmentOrder: profile.alignmentOrder,
                        alignmentLevel: profile.alignmentLevel,
                        hasLegendaryPet: profile.hasLegendaryPet ?? false,
                    }}
                    user={{
                        name: profile.user.name,
                        image: profile.user.image,
                    }}
                    stats={stats}
                    guildId={guildId}
                    guildName={userContext.guildName}
                    dofusServerId={userContext.dofusServerId}
                    discordNickname={userContext.name}
                    isAdmin={userContext.isAdmin}
                    permissions={{
                        canViewSonges: userContext.canViewSonges,
                        canViewLadder: userContext.canViewLadder,
                        canSyncLadder: userContext.canSyncLadder,
                        canManualSyncLadder: userContext.canManualSyncLadder,
                        canViewMissions: userContext.canViewMissions,
                        missionVitrineMode: !!userContext.missionVitrineMode,
                    }}
                    roleName={userContext.roleName}
                    roleColor={userContext.roleColor}
                    readOnly={false}
                    isSuperAdmin={userContext.isSuperAdmin}
                    hasAbsenceChannel={!!guildConfig?.absenceChannelId}
                    canViewPlanning={!!userContext.canViewAvailability}
                />
                )}
            </div>
        </div>
    );
}
