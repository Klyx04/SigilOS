import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { getUserContext } from "@/server/actions/user-actions";
import { getUserProfile } from "@/server/actions/profile-actions";
import { getPlanningMembers } from "@/server/actions/planning-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { GuildAbsenceCalendar } from "@/components/directory/guild-absence-calendar";
import { PlanningEditButton } from "@/components/directory/planning-edit-button";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import AccessDenied from "@/components/access-denied";
import { db } from "@/lib/prisma";

import { ModuleHelpActions } from "@/components/doc/module-help-actions";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

type Props = {
    params: Promise<{ guildId: string }>;
};

export default async function PlanningPage({ params }: Props) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId } = await params;

    // RBAC : module Disponibilités (permission incluse) requis
    const user = await getUserContext(guildId);
    if (!user.canViewAvailability) {
        return <AccessDenied />;
    }

    // Garde-fou module : même un admin ne voit pas la page si le module est OFF
    // (le `bypass` de getUserContext s'applique aux pages internes, pas à celle-ci).
    const [moduleEnabled, membersRes, profileRes, guildConfig] = await Promise.all([
        isModuleEnabled(guildId, "availability"),
        getPlanningMembers(guildId),
        getUserProfile(guildId),
        db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { absenceChannelId: true },
        }),
    ]);
    if (!moduleEnabled) return <AccessDenied />;

    if (!membersRes.success) {
        return <AccessDenied />;
    }

    // DTO déjà sérialisable (dates ISO, aucun BigInt) : pas de JSON.parse/stringify.
    const members = membersRes.data ?? [];
    const myProfile = profileRes.success && profileRes.data ? profileRes.data : null;
    // #132 — le bouton « Éditer mon planning » pré-charge la disponibilité et les absences du membre courant.
    const myAvailability = myProfile ? (myProfile.availability as any) : null;
    const myVacationStart = myProfile?.vacationStart ? new Date(myProfile.vacationStart) : null;
    const myVacationEnd = myProfile?.vacationEnd ? new Date(myProfile.vacationEnd) : null;
    const myVacationNotify = myProfile?.vacationNotify ?? false;
    const myVacationReason = myProfile?.vacationReason ?? null;
    const myAbsences = Array.isArray(myProfile?.absences) ? myProfile.absences : [];
    const myProfileId = myProfile?.id ?? user.profileId ?? "";
    const myPseudo = myProfile?.pseudoDofus || user.name || "Membre";

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-planning-page max-w-7xl mx-auto space-y-6 pb-12">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div data-tour="planning-header" className="flex-1 min-w-0">
                    <UnifiedModuleHeader
                        title="Planning de Guilde"
                        description="Disponibilités et absences de tous les membres, semaine par semaine."
                        imageSrc="/assets/dofus/modules/calendar.png"
                        backHref={`/dashboard/${guildId}`}
                        actions={<ModuleHelpActions docSlug="planning" docTitle="Planning & Disponibilités" />}
                        gouache
                        sceneSrc="/assets/illustrations/planning/entete-planning.webp"
                        className="da-planning-header"
                    />
                </div>
                <PlanningEditButton
                    guildId={guildId}
                    initialAvailability={myAvailability}
                    vacationStart={myVacationStart}
                    vacationEnd={myVacationEnd}
                    vacationNotify={myVacationNotify}
                    vacationReason={myVacationReason}
                    absences={myAbsences}
                    pseudo={myPseudo}
                    profileId={myProfileId}
                    hasAbsenceChannel={!!guildConfig?.absenceChannelId}
                />
            </div>

            <div data-tour="planning-board">
                <GuildAbsenceCalendar
                    members={members}
                    guildId={guildId}
                    highlightProfileId={user.profileId || undefined}
                />
            </div>
        </div>
    );
}
