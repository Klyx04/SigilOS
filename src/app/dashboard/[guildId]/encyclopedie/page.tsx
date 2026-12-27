import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import AccessDenied from "@/components/access-denied";
import { EncyclopedieClient } from "@/components/encyclopedie/EncyclopedieClient";
import { SuccesHeaderActions } from "@/components/succes/SuccesHeaderActions";
import { GameDataVersionBadge } from "@/components/shared/game-data-version-badge";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export const metadata = {
    title: "Encyclopédie | SigilOS",
    description:
        "Fiches de jeu : boss, avis de recherche, anomalies, titans, raids et monstres — sorts, quêtes liées, butin et simulation.",
};

export default async function EncyclopediePage({
    params,
}: {
    params: Promise<{ guildId: string }>;
}) {
    const { guildId } = await params;
    const user = await getUserContext(guildId);

    if (!user.isSuperAdmin && !(await isModuleEnabled(guildId, "encyclopedie"))) {
        redirect(`/dashboard/${guildId}`);
    }
    if (!user.canViewEncyclopedie) {
        return <AccessDenied />;
    }

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-encyclo-page space-y-6 pb-12">
            <UnifiedModuleHeader
                title="Encyclopédie"
                description="Toutes les fiches de jeu au même endroit : boss, avis de recherche, anomalies, titans, raids et monstres."
                imageSrc="/assets/dofus/modules/encyclopedia_2x.png"
                backHref={`/dashboard/${guildId}`}
                actions={
                    <>
                        <GameDataVersionBadge />
                        <SuccesHeaderActions guildId={guildId} />
                    </>
                }
                gouache
                sceneSrc="/assets/landing/dofusdex-sanctuaire.webp"
                className="da-encyclo-header"
            />

            <Suspense
                fallback={
                    <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                        Chargement de l&apos;encyclopédie…
                    </div>
                }
            >
                <EncyclopedieClient
                    guildId={guildId}
                    canEditOwnSucces={user.canEditOwnSucces}
                />
            </Suspense>
        </div>
    );
}
