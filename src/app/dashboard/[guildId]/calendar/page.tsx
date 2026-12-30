import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Suspense } from "react";
import { getUserContext } from "@/server/actions/user-actions";
import { CalendarDashboard } from "@/components/calendar/calendar-dashboard";
import { Calendar as CalendarIcon } from "lucide-react";
import Link from "next/link";
import AccessDenied from "@/components/access-denied";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { ModuleTourReplayButton } from "@/components/tour/module-tour-replay-button";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface CalendarPageProps {
    params: Promise<{ guildId: string }>;
}

export default async function CalendarPage({ params }: CalendarPageProps) {
    const [{ guildId }, session] = await Promise.all([params, auth()]);

    if (!session?.user?.id) {
        redirect("/login");
    }

    const ctx = await getUserContext(guildId);

    // Module guard (seul le God plateforme contourne : « désactivé = invisible »,
    // verrou God inclus — cf. `applyGodLocks` dans getUserContext)
    if (!ctx.isSuperAdmin && !(await isModuleEnabled(guildId, "calendar"))) {
        redirect(`/dashboard/${guildId}`);
    }

    // Check view permission
    if (!ctx.canViewCalendar) {
        return <AccessDenied />;
    }

    const canManage = ctx.canManageCalendar;

    // Deux lectures indépendantes : config Discord de la guilde + personnages du membre.
    const { db } = await import("@/lib/prisma");
    const [guildConfig, myProfile] = await Promise.all([
        db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: {
                calendarNotifyChannelId: true,
                raidNotifyChannelId: true,
                raidGigalodonNotifyChannelId: true,
                raidSanctuaireNotifyChannelId: true,
            }
        }),
        // Personnages Dofus du membre (classe principale + secondaires) : alimente le
        // raccourci « Mes personnages » des modales d'inscription — aucun autre usage.
        db.userProfile.findFirst({
            where: { userId: session.user.id, guild: { discordGuildId: guildId } },
            select: { classe: true, classeSecondaires: true },
        }),
    ]);
    const discordChannels = {
        calendarNotifyChannelId: guildConfig?.calendarNotifyChannelId,
        raidNotifyChannelId: guildConfig?.raidNotifyChannelId,
        raidGigalodonNotifyChannelId: guildConfig?.raidGigalodonNotifyChannelId,
        raidSanctuaireNotifyChannelId: guildConfig?.raidSanctuaireNotifyChannelId,
    };
    const myCharacters = {
        main: myProfile?.classe ?? null,
        secondaries: Array.isArray(myProfile?.classeSecondaires)
            ? (myProfile!.classeSecondaires as unknown[]).filter(
                (c): c is string => typeof c === "string" && c.trim().length > 0
            )
            : [],
    };

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal flex h-full flex-col pb-12">
            <main className="flex-1 overflow-auto">
                <div className="mx-auto max-w-[1600px] space-y-8">
                    <div data-tour="calendar-header">
                        <UnifiedModuleHeader
                            title="Calendrier des Événements"
                            description="Ne manquez aucun rendez-vous important de la vie de guilde."
                            imageSrc="/assets/illustrations/calendar/entete-calendrier.webp"
                            backHref={`/dashboard/${guildId}`}
                            actions={<ModuleTourReplayButton phase="calendar" />}
                            gouache
                        />
                    </div>

                    {/* Main Dashboard */}
                    <div data-tour="calendar-board">
                        <Suspense fallback={<div className="p-12 text-center text-sm text-muted-foreground">Chargement du calendrier...</div>}>
                            <CalendarDashboard
                                guildId={guildId}
                                currentUserId={session.user.id}
                                canManage={canManage}
                                discordChannels={discordChannels}
                                canManageRaid={ctx.canManageRaid}
                                userPseudo={ctx.pseudoDofus || ctx.name}
                                isAdmin={ctx.isAdmin}
                                myCharacters={myCharacters}
                                currentProfileId={ctx.profileId}
                            />
                        </Suspense>
                    </div>
                </div>
            </main>
        </div>
    );
}
