import { Suspense } from "react";
import { LadderClient } from "./_components/ladder-client";
import { getUserContext } from "@/server/actions/user-actions";
import AccessDenied from "@/components/access-denied";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { redirect } from "next/navigation";
import { db } from "@/lib/prisma";
import { ModuleTourReplayButton } from "@/components/tour/module-tour-replay-button";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

type Props = {
    params: Promise<{ guildId: string }>;
};

export default async function LadderPage({ params }: Props) {
    const { guildId } = await params;

    // RBAC: Check permission to view Ladder
    const user = await getUserContext(guildId);

    // Module guard (verrou inclus) — le God garde l'accès (`bypassModules = isGod`)
    if (!user.isSuperAdmin && !await isModuleEnabled(guildId, "ladder")) {
        redirect(`/dashboard/${guildId}`);
    }

    if (!user.canViewLadder) {
        return <AccessDenied />;
    }

    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { missionVitrineMode: true }
    });

    // Mode vitrine : les onglets « Activité » / « Guildatons » sont masqués pour TOUS
    // (membres ET admins / God) — une vitrine reste une vitrine, personne ne la contourne.
    const vitrineMode = !!guildConfig?.missionVitrineMode;

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-ladder-page mx-auto max-w-6xl space-y-6 pb-12">
            <div data-tour="ladder-header">
                <UnifiedModuleHeader
                    title="Classement de Guilde"
                    description="Découvrez les membres les plus actifs et leur progression en jeu."
                    imageSrc="/assets/dofus/game-icons/ranking-gold.png"
                    backHref={`/dashboard/${guildId}`}
                    actions={<ModuleTourReplayButton phase="ladder" />}
                    gouache
                    sceneSrc="/assets/landing/communaute-camp.webp"
                    className="da-ladder-header"
                />
            </div>

            {/* Main Client Module */}
            <Suspense fallback={<LadderSkeleton />}>
                <div data-tour="ladder-board">
                    <LadderClient
                        guildId={guildId}
                        canValidate={user.canValidateMissions}
                        hasPseudoIssue={user.hasPseudoIssue}
                        pseudoDofus={user.pseudoDofus}
                        vitrineMode={vitrineMode}
                    />
                </div>
            </Suspense>
        </div>
    );
}

function LadderSkeleton() {
    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {[...Array(3)].map((_, i) => (
                    <div key={i} className="h-28 animate-pulse rounded-lg border border-border bg-surface" />
                ))}
            </div>
            <div className="space-y-2">
                {[...Array(5)].map((_, i) => (
                    <div key={i} className="h-14 animate-pulse rounded-lg border border-border bg-surface" />
                ))}
            </div>
        </div>
    );
}
