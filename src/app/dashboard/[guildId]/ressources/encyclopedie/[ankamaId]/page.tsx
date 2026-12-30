import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import AccessDenied from "@/components/access-denied";
import { EncyclopediaItemDetail } from "@/components/ressources/EncyclopediaItemDetail";
import { getEncyclopediaItemDetail } from "@/server/actions/encyclopedia-actions";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

const DETAIL_TABS = ["Obtention", "Recette", "Utilisation", "Achat / Échange PNJ"] as const;

export default async function EncyclopediaItemPage({
    params,
}: {
    params: Promise<{ guildId: string; ankamaId: string }>;
}) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId, ankamaId } = await params;
    const user = await getUserContext(guildId);
    if (!user.canViewResources) return <AccessDenied />;
    if (!user.isSuperAdmin && !(await isModuleEnabled(guildId, "resources"))) {
        redirect(`/dashboard/${guildId}`);
    }

    const result = await getEncyclopediaItemDetail(guildId, ankamaId);
    if (!result.success) return <AccessDenied />;
    if (!result.data) notFound();

    return (
        <div
            {...DA_DASHBOARD_SCOPE}
            className="da-portal da-ressources-page space-y-4 pb-20"
        >
            <div className="da-ressources-crumb flex flex-wrap items-center justify-between gap-2">
                <p className="reg-eyebrow">Encyclopédie · Fiche objet</p>
                <span className="text-caption text-muted-foreground">Catalogue local Dofus</span>
            </div>
            <EncyclopediaItemDetail guildId={guildId} detail={result.data} tabs={DETAIL_TABS} />
        </div>
    );
}
