import { auth } from "@/auth";
import { redirect, notFound } from "next/navigation";
import { getMemberProfileBySlug } from "@/server/actions/profile-actions";
import { attachItemSetsToBuilds } from "@/server/build-item-sets";
import { getGuildHeaderData } from "@/server/actions/guild-actions";
import { getUserContext } from "@/server/actions/user-actions";
import { ProfileBentoGrid } from "@/components/profile/profile-bento-grid";
import { ArchiMatchingWidget } from "@/components/profile/archi-matching-widget";
import type { AvailabilityMap } from "@/lib/dofus-assets";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Palmtree, UserCircle } from "lucide-react";
import { SolicitAction } from "@/components/profile/solicit-action";
import { getDisplayName } from "@/lib/display-name";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { ProfileEssaiNav } from "@/components/profile/profile-essai-nav";
import { TrialChecklistTab } from "@/components/profile/trial-checklist-tab";
import { getTrialChecklistForProfile } from "@/server/actions/trial-checklist-actions";

export default async function MemberProfilePage({
    params,
    searchParams,
}: {
    params: Promise<{ guildId: string; slug: string }>;
    searchParams: Promise<{ vue?: string }>;
}) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId, slug } = await params;
    const { vue } = await searchParams;

    const [profileResult, guildData, viewerContext] = await Promise.all([
        getMemberProfileBySlug(guildId, slug),
        getGuildHeaderData(guildId),
        getUserContext(guildId)
    ]);

    if (!viewerContext.canViewRoster) {
        redirect(`/dashboard/${guildId}`);
    }

    if (!profileResult.success || !profileResult.data) {
        notFound();
    }

    const profile = profileResult.data;
    /**
     * 🔗 Bonus de panoplie des variantes : résolus **côté serveur** (cf. `attachItemSetsToBuilds`).
     * Sans ce contexte, la variante n'est pas calculée et l'UI le dit explicitement.
     */
    const dofusBookLinks = await attachItemSetsToBuilds((profile.dofusBookLinks as any[]) || []);

    const stats = {
        xp: profile.xp || 0,
        weeklyXp: profile.weeklyXp || 0,
        guildatons: 0,
        missionsValidated: profile.validatedMissionsCount || 0,
        weeklyMissions: profile.weeklyMissions || 0,
        joinedAt: profile.discordInfo?.joinedAt ? new Date(profile.discordInfo.joinedAt) : null,
        lastActivity: profile.lastActivityAt
            ? { description: "Activité", date: new Date(profile.lastActivityAt) }
            : null,
        weeklyActivity: [] as { week: string; submissions: number; validated: number }[],
        missionsByCategory: [] as { category: string; count: number; validated: number }[],
        totalGuildMissions: profile.totalGuildMissions || 0,
    };

    const roleColor = profile.discordInfo?.roleColor || 0;
    const discordNickname = profile.discordInfo?.nickname || null;
    const displayName = getDisplayName(profile);

    const now = new Date();
    const vacationStart = profile.vacationStart ? new Date(profile.vacationStart) : null;
    const vacationEnd = profile.vacationEnd ? new Date(profile.vacationEnd) : null;
    const isOnVacation = !!(vacationStart && vacationStart <= now && (!vacationEnd || vacationEnd >= now));

    const isOnline = !!(profile.lastActivityAt && (now.getTime() - new Date(profile.lastActivityAt).getTime() < 2 * 60 * 1000));
    const trialChecklistResult = vue === "essai" ? await getTrialChecklistForProfile(guildId, profile.id).catch(() => null) : null;
    const trialChecklist = trialChecklistResult?.success ? (trialChecklistResult.data ?? null) : null;

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-profil-page da-galerie-page space-y-6 pb-24">
            <UnifiedModuleHeader
                title={`Profil de ${displayName}`}
                description="Fiche membre en lecture seule — identité, stuffs, disponibilités et parcours d'essai."
                icon={UserCircle}
                backHref={`/dashboard/${guildId}/members`}
                backLabel="Annuaire"
                actions={
                    session.user.id !== profile.userId ? (
                        <SolicitAction
                            targetUserId={profile.userId}
                            targetName={displayName}
                            guildId={guildId}
                            capabilities={{
                                jobs: (profile.metiers as string[]) || [],
                                alignment: profile.alignment,
                                alignmentOrder: profile.alignmentOrder,
                                legendaryCrafts: profile.legendaryCrafts || [],
                                services: (profile.activeServices as any[]) || [],
                            }}
                        />
                    ) : undefined
                }
                gouache
                sceneSrc="/assets/illustrations/profil/entete-profil.webp"
                className="da-profil-header"
            />

            {isOnVacation && (
                <div className="da-profil-vacation" role="status">
                    <Palmtree className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>
                        <strong>{displayName}</strong> est absent
                        {vacationStart && ` du ${format(vacationStart, "d MMMM yyyy", { locale: fr })}`}
                        {vacationEnd ? ` au ${format(vacationEnd, "d MMMM yyyy", { locale: fr })}` : " (date de retour indéfinie)"}
                    </span>
                </div>
            )}

            <div className="da-profil-panel flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
                <div className="flex items-center gap-2 text-caption font-semibold uppercase tracking-widest text-muted-foreground">
                    <span className="h-1 w-1 rounded-full bg-muted" aria-hidden="true" />
                    Dernière mise à jour du profil
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {isOnline && (
                        <span className="da-profil-chip text-success">
                            <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                            En ligne
                        </span>
                    )}
                    <span className="text-caption font-semibold text-muted-foreground">
                        {profile.userUpdatedAt
                            ? format(new Date(profile.userUpdatedAt), "d MMMM yyyy 'à' HH:mm", { locale: fr })
                            : profile.updatedAt
                              ? format(new Date(profile.updatedAt), "d MMMM yyyy 'à' HH:mm", { locale: fr })
                              : "Inconnue"}
                    </span>
                </div>
            </div>

            <ProfileEssaiNav
                baseHref={`/dashboard/${guildId}/members/${encodeURIComponent(slug)}`}
                active={vue === "essai" ? "essai" : "profil"}
            />

            {vue === "essai" ? (
                <TrialChecklistTab checklist={trialChecklist} title="Parcours d'essai" />
            ) : (
            <ProfileBentoGrid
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
                    altPseudos: (profile.altPseudos as string[]) || [],
                    metamobPseudo: profile.metamobPseudo,
                    metamobVerified: profile.metamobVerified,
                    metamobLastSync: profile.metamobLastSync ? new Date(profile.metamobLastSync) : null,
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
                    alignment: profile.alignment,
                    alignmentOrder: profile.alignmentOrder,
                    alignmentLevel: profile.alignmentLevel,
                }}
                user={{
                    name: getDisplayName(profile),
                    image: profile.user.image,
                }}
                stats={stats}
                guildId={guildId}
                guildName={guildData.name}
                discordNickname={discordNickname}
                roleColor={roleColor}
                welcomeBadgeName={guildData.welcomeBadgeName}
                readOnly={true}
                isSuperAdmin={viewerContext.isSuperAdmin}
                isAdmin={profile.discordInfo?.isAdmin || false}
                permissions={{
                    canViewOcre: viewerContext.canViewOcre,
                    canViewSonges: viewerContext.canViewSonges,
                    canViewLadder: viewerContext.canViewLadder,
                    canManualSyncLadder: viewerContext.canManualSyncLadder,
                    canViewMissions: viewerContext.canViewMissions,
                    missionVitrineMode: !!viewerContext.missionVitrineMode,
                }}
            />
            )}

            {viewerContext.canViewOcre && vue !== "essai" && (
                <ArchiMatchingWidget
                    guildId={guildId}
                    profileId={profile.id}
                    ownerDisplayName={displayName}
                />
            )}
        </div>
    );
}
