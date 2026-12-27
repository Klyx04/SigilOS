import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import AccessDenied from "@/components/access-denied";
import { SuccesDefiTab } from "@/components/succes/SuccesDefiTab";
import { SuccesHeaderActions } from "@/components/succes/SuccesHeaderActions";
import { GameDataVersionBadge } from "@/components/shared/game-data-version-badge";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export const metadata = {
    title: "Défis de Guilde | SigilOS",
    description:
        "Défis PvM officiels et personnalisés de la guilde : critères, progression, entraide et palmarès.",
};

export default async function DefisPage({
    params,
}: {
    params: Promise<{ guildId: string }>;
}) {
    const { guildId } = await params;
    const user = await getUserContext(guildId);

    if (!user.isSuperAdmin && !(await isModuleEnabled(guildId, "defis"))) {
        redirect(`/dashboard/${guildId}`);
    }
    if (!user.canViewDefis) {
        return <AccessDenied />;
    }

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-defis-page space-y-6 pb-12">
            <UnifiedModuleHeader
                title="Défis de Guilde"
                description="Les défis PvM officiels et les challenges créés par le staff — coche tes réussites et monte un groupe."
                imageSrc="/assets/dofus/icons/challenges.png"
                backHref={`/dashboard/${guildId}`}
                actions={
                    <>
                        <GameDataVersionBadge />
                        <SuccesHeaderActions guildId={guildId} />
                    </>
                }
                gouache
                sceneSrc="/assets/landing/communaute-camp.webp"
                className="da-defis-header"
            />

            <Suspense
                fallback={
                    <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                        Chargement des défis…
                    </div>
                }
            >
                <SuccesDefiTab
                    guildId={guildId}
                    canEdit={user.canViewDefis}
                    canManage={user.canManageChallenges}
                />
            </Suspense>
        </div>
    );
}
