import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { getUpcomingAlmanax } from "@/server/actions/resources-actions";
import { AlmanaxWidget } from "@/components/ressources/AlmanaxWidget";
import { NewsGrid } from "@/components/ressources/NewsGrid";
import { UsefulLinksGrid } from "@/components/ressources/UsefulLinksGrid";
import { ItemSearchPanel } from "@/components/ressources/ItemSearchPanel";
import { CreatorsWidget } from "@/components/ressources/CreatorsWidget";
import { Library, Flame, BookOpen, Link2, Tv, BookMarked } from "lucide-react";
import { ResourcesTabs } from "@/components/ressources/ResourcesTabs";
import { GuidesGrid } from "@/components/ressources/GuidesGrid";
import { publishedGuides } from "@/content/guides";
import { ModuleTourReplayButton } from "@/components/tour/module-tour-replay-button";
import { GameDataVersionBadge } from "@/components/shared/game-data-version-badge";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export const metadata = {
    title: "Ressources Dofus | SigilOS",
    description: "Hub centralisé : Almanax, actualités Ankama, encyclopédie locale, guides, builds et outils communautaires Dofus.",
};

type Props = {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ tab?: string }>;
};

function SectionHeader({
    icon: Icon,
    label,
    hint,
}: {
    icon: any;
    label: string;
    hint?: string;
}) {
    return (
        <div className="da-ressources-section-head mb-4">
            <span className="da-ressources-section-icon" aria-hidden="true">
                <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
                <h2 className="da-ressources-section-title">{label}</h2>
                {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
            </div>
        </div>
    );
}

function GenericSkeleton({ height = "200px" }: { height?: string }) {
    return (
        <div
            className="da-ressources-panel w-full animate-pulse"
            style={{ height }}
        />
    );
}

async function AlmanaxSection() {
    const items = await getUpcomingAlmanax();
    return <AlmanaxWidget items={items} />;
}

export default async function RessourcesPage({ params, searchParams }: Props) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId } = await params;
    const { tab } = await searchParams;
    const initialTab = tab || "almanax";

    const user = await getUserContext(guildId);
    if (!user.canViewResources) return <AccessDenied />;

    const enabled = await isModuleEnabled(guildId, "resources");
    if (!enabled && !user.isSuperAdmin) return <AccessDenied />;

    return (
        <div
            {...DA_DASHBOARD_SCOPE}
            className="da-portal da-ressources-page space-y-6 pb-24"
        >
            <div data-tour="ressources-header">
                <UnifiedModuleHeader
                    title="Ressources Dofus"
                    description="Hub centralisé : Almanax, actualités Ankama, encyclopédie locale et outils communautaires."
                    icon={Library}
                    iconColor="#ffffff"
                    backHref={`/dashboard/${guildId}`}
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            <GameDataVersionBadge />
                            <ModuleTourReplayButton phase="ressources" />
                        </div>
                    }
                    gouache
                    sceneSrc="/assets/illustrations/ressources/entete-ressources.webp"
                    className="da-ressources-header"
                />
            </div>

            <ResourcesTabs
                initialTab={initialTab}
                guildId={guildId}
                isSuperAdmin={user.isSuperAdmin}
                almanaxSection={
                    <section data-tour="ressources-almanax">
                        <SectionHeader icon={Flame} label="Almanax — Hub temporel" hint="Offrande du jour, 30 prochains jours et bonus par type." />
                        <Suspense fallback={<GenericSkeleton height="350px" />}>
                            <AlmanaxSection />
                        </Suspense>
                    </section>
                }
                newsSection={
                    <section data-tour="ressources-news" className="space-y-5">
                        <SectionHeader icon={BookOpen} label="Actualités des mondes" hint="Ankama, patch notes et Dofuspourlesnoobs - flux mis en cache côté serveur (30 min à 1 h)." />
                        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
                            <NewsGrid defaultFeed="news" title="Actualités Ankama" maxItems={6} showKralamoure={false} />
                            <NewsGrid defaultFeed="dpln" title="Dofuspourlesnoobs (DPLN)" maxItems={6} showKralamoure={false} />
                        </div>
                        <div className="border-t border-border pt-5">
                            <NewsGrid defaultFeed="changelog" title="Patch notes & correctifs" maxItems={5} layout="list" />
                        </div>
                    </section>
                }
                encyclopediaSection={
                    <section>
                        <SectionHeader icon={Library} label="Encyclopédie" hint="Catalogue local des objets Dofus : filtres complets, fiche détaillée, obtention et recettes." />
                        <ItemSearchPanel guildId={guildId} />
                    </section>
                }
                creatorsSection={
                    <section>
                        <SectionHeader icon={Tv} label="Créateurs suivis" hint="Chaînes et streams de la communauté Dofus." />
                        <CreatorsWidget guildId={guildId} />
                    </section>
                }
                linksSection={
                    <section data-tour="ressources-links">
                        <SectionHeader icon={Link2} label="Liens & outils" hint="Sites de référence, calculateurs, économie et outils communautaires." />
                        <UsefulLinksGrid guildId={guildId} />
                    </section>
                }
                guidesSection={
                    <section>
                        <SectionHeader icon={BookMarked} label="Guides Dofus" hint="Guides de guilde, raids, forgemagie et élevage." />
                        <GuidesGrid guides={publishedGuides} />
                    </section>
                }
            />
        </div>
    );
}
