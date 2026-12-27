import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import AccessDenied from "@/components/access-denied";
import { SuccesAvisClient } from "@/components/succes/SuccesAvisClient";
import { SuccesHeaderActions } from "@/components/succes/SuccesHeaderActions";
import { GameDataVersionBadge } from "@/components/shared/game-data-version-badge";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export const metadata = {
    title: "Succès & Avis | SigilOS",
    description:
        "Coche tes succès de donjons et d'avis de recherche, signale ce que tu cherches et monte un groupe avec ta guilde.",
};

const FICHE_VIEW_TO_TAB: Record<string, string> = {
    boss: "boss",
    anomalies: "anomalies",
    titans: "titans",
    raids: "raids",
    monstres: "monstres",
    bounties: "avis",
    fiches: "boss",
    quetes: "boss",
};

export default async function SuccesPage({
    params,
    searchParams,
}: {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const { guildId } = await params;
    const sp = await searchParams;

    // Compatibilité des anciens liens `?view=…` (overlay, worldmap, Discord, profil).
    const rawView = typeof sp.view === "string" ? sp.view : null;
    if (rawView) {
        const paramsOut = new URLSearchParams();
        for (const key of ["dungeon", "titan", "q", "status", "anomaly", "onglet"]) {
            const value = sp[key];
            if (typeof value === "string" && value) paramsOut.set(key, value);
        }

        if (rawView === "defi") {
            redirect(`/dashboard/${guildId}/defis`);
        }
        const ficheTab = FICHE_VIEW_TO_TAB[rawView];
        if (ficheTab) {
            paramsOut.set("onglet", rawView === "quetes" ? "boss" : ficheTab);
            if (rawView === "quetes") paramsOut.set("ongletDetail", "quetes");
            redirect(`/dashboard/${guildId}/encyclopedie?${paramsOut.toString()}`);
        }
        if (rawView === "avis") {
            paramsOut.set("onglet", "avis");
            redirect(`/dashboard/${guildId}/succes?${paramsOut.toString()}`);
        }
        if (rawView === "guilde") {
            paramsOut.set("mode", "guilde");
            redirect(`/dashboard/${guildId}/succes?${paramsOut.toString()}`);
        }
        if (rawView === "moi") {
            const qs = paramsOut.toString();
            redirect(`/dashboard/${guildId}/succes${qs ? `?${qs}` : ""}`);
        }
    }

    // Module guard (#138) — RBAC dédiée, indépendante du finder DJ.
    const user = await getUserContext(guildId);
    if (!user.canViewSucces) {
        return <AccessDenied />;
    }

    if (!user.isSuperAdmin && !(await isModuleEnabled(guildId, "succes"))) {
        redirect(`/dashboard/${guildId}`);
    }

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-succes-page space-y-6 pb-12">
            <UnifiedModuleHeader
                title="Succès & Avis"
                description="Ta progression donjon par donjon, la recherche active de partenaires et les avis de recherche — sans mur de pseudos."
                imageSrc="/assets/dofus/icons/success.png"
                backHref={`/dashboard/${guildId}`}
                actions={
                    <>
                        <GameDataVersionBadge />
                        <SuccesHeaderActions guildId={guildId} />
                    </>
                }
                gouache
                sceneSrc="/assets/landing/overlays-donjon.webp"
                className="da-succes-header"
            />

            <Suspense
                fallback={
                    <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                        Chargement de tes succès…
                    </div>
                }
            >
                <SuccesAvisClient
                    guildId={guildId}
                    canEditOwnSucces={user.canEditOwnSucces}
                    canViewGuildSucces={user.canViewGuildSucces}
                    canViewEncyclopedie={user.canViewEncyclopedie}
                />
            </Suspense>
        </div>
    );
}
