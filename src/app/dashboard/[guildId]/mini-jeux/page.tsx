import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { MapViewer } from "@/components/worldmap/map-viewer";
import { getGeoguesserLadder } from "@/server/actions/geoguesser-actions";
import { getMiniGamesStatus } from "@/server/actions/god-mini-games-actions";
import { MiniGamesImmersive } from "@/components/games/mini-games-immersive";
import { Hammer, Trophy } from "lucide-react";
import Link from "next/link";
import { ModuleTourReplayButton } from "@/components/tour/module-tour-replay-button";
import { sanitizeRoomParam } from "@/lib/mini-game-room-link";

type Props = {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ room?: string }>;
};

export default async function MiniJeuxPage({ params, searchParams }: Props) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId } = await params;
    const { room } = await searchParams;
    const initialRoomId = sanitizeRoomParam(room);

    const user = await getUserContext(guildId);
    if (!user.canViewMiniGames) return <AccessDenied />;

    // Module « mini-jeux » — l'ancien contrôle lisait `worldmap` par erreur de
    // copie (un module voisin), donc un module mini-jeux coupé laissait la page
    // ouverte. Le God garde l'accès (`bypassModules = isGod`).
    const enabled = await isModuleEnabled(guildId, "minigames");
    if (!enabled && !user.isSuperAdmin) return <AccessDenied />;

    const [ladder, gameStatuses] = await Promise.all([
        getGeoguesserLadder(guildId),
        getMiniGamesStatus(guildId)
    ]);

    return (
        <MiniGamesImmersive>
        <div id="mini-games-page" className="w-full h-[calc(100vh-80px)] bg-background flex flex-col shadow-2xl overflow-hidden animate-in fade-in duration-300 rounded-xl border border-border">
            <div className="worldmap-header flex-shrink-0 px-3 md:px-5 py-2 border-b border-border bg-black/20 backdrop-blur-md" data-tour="minijeu-header">
                <UnifiedModuleHeader
                    title="Mini-Jeux"
                    description="Sigil-Guesser & Sigil-Bomb : Défiez vos alliés !"
                    icon={Trophy}
                    backHref={`/dashboard/${guildId}`}
                    middleContent={<div id="sigil-geoguesser-header-hud" className="w-full flex justify-center" />}
                    actions={
                        <div id="sigil-geoguesser-header-actions" className="flex flex-wrap items-center gap-3">
                            <Link
                                href={`/dashboard/${guildId}/mini-jeux/atelier-kerubim`}
                                className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-caption font-semibold text-foreground transition-colors hover:border-border-strong"
                            >
                                <Hammer className="h-4 w-4" aria-hidden="true" />
                                L&apos;Atelier de Kerubim
                            </Link>
                            <ModuleTourReplayButton phase="minijeu" />
                        </div>
                    }
                    compact={true}
                    className="mb-0"
                />
            </div>
            <div className="flex-1 w-full relative" data-tour="minijeu-board">
                <MapViewer 
                    initialLadder={JSON.parse(JSON.stringify(ladder))} 
                    initialTab="games" 
                    gameStatuses={JSON.parse(JSON.stringify(gameStatuses))}
                    userName={user.name!}
                    userAvatar={user.image!}
                    isAdmin={user.isAdmin}
                    initialRoomId={initialRoomId}
                />
            </div>
        </div>
        </MiniGamesImmersive>
    );
}
