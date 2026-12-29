import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { MapViewer } from "@/components/worldmap/map-viewer";
import { WorldmapLanding } from "@/components/worldmap/worldmap-landing";

import { ModuleHelpActions } from "@/components/doc/module-help-actions";

type Props = {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ x?: string; y?: string; zoom?: string; world?: string; play?: string }>;
};

export default async function WorldMapPage({ params, searchParams }: Props) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId } = await params;
    const { x, y, zoom, world, play } = await searchParams;

    const user = await getUserContext(guildId);
    if (!user.canViewWorldmap) return <AccessDenied />;

    const enabled = await isModuleEnabled(guildId, "worldmap");
    if (!enabled && !user.isSuperAdmin) return <AccessDenied />;

    const xNum = x ? parseFloat(x) : undefined;
    const yNum = y ? parseFloat(y) : undefined;
    const zoomNum = zoom ? parseInt(zoom) : undefined;
    const worldIdNum = world ? parseInt(world) : undefined;

    // Mode carte : soit le bouton "Ouvrir en plein écran" de l'accueil (?play=1), soit un
    // accès direct avec des coordonnées (liens/partage). Sinon → page d'accueil / description.
    const showMap = play === '1' || Boolean(x || y || zoom || world);

    if (showMap) {
        return (
            // isolate + contain : la carte Leaflet est une énorme surface GPU qui se
            // repeint en continu (tuiles + canvas). Sans isolation, le compositeur
            // Chromium/Opera GX re-peint aussi la navbar voisine → clignotements.
            // Pas d'animate-in ici : animer l'entrée d'une telle surface force un
            // repaint plein écran à chaque frame de l'animation.
            <div
                id="worldmap-page"
                data-da="wakfu"
                data-block="emeraude"
                className="da-portal da-map-page da-map-root da-map-shell da-worldmap-landing fixed top-[64px] md:top-[88px] bottom-[76px] left-0 right-0 z-[40] mx-2 flex flex-col overflow-hidden isolate md:left-[280px]"
                style={{ contain: 'layout paint' }}
            >
                <div className="da-map-chrome worldmap-header flex-shrink-0 px-3 py-2 md:px-5">
                    <UnifiedModuleHeader
                        title="Carte du Monde"
                        description="Explorez le monde des Douze"
                        imageSrc="/assets/dofus/modules/map.png"
                        backHref={`/dashboard/${guildId}/worldmap`}
                        backLabel="Présentation"
                        compact={true}
                        className="mb-0"
                        actions={<ModuleHelpActions docSlug="worldmap" docTitle="Carte Interactive Dofus HD" />}
                    />
                </div>
                <div className="relative w-full flex-1">
                    <MapViewer
                        initialTab="map"
                        startFullscreen={play === '1'}
                        initialX={xNum}
                        initialY={yNum}
                        initialZoom={zoomNum}
                        initialWorldId={worldIdNum}
                    />
                </div>
            </div>
        );
    }

    return <WorldmapLanding guildId={guildId} />;
}
