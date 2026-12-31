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
import { MiniGamePageShell } from "@/components/games/shell/MiniGamePageShell";
import { Trophy } from "lucide-react";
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
        <MiniGamePageShell id="mini-games-page" block="emeraude">
            <div className="worldmap-header flex-shrink-0 border-b border-border bg-surface px-3 py-2 md:px-5" data-tour="minijeu-header">
                <UnifiedModuleHeader
                    title="Mini-Jeux"
                    description="Sigil-Guesser, Sigil-Bomb, L'Atelier de Kerubim & Le Chouque (Skull King à la sauce SigilOS) : Défiez vos alliés !"
                    icon={Trophy}
                    backHref={`/dashboard/${guildId}`}
                    middleContent={<div id="sigil-geoguesser-header-hud" className="flex min-w-0 w-full justify-center" />}
                    actions={
                        <div id="sigil-geoguesser-header-actions" className="flex min-w-0 flex-wrap items-center gap-2">
                            <ModuleTourReplayButton phase="minijeu" />
                        </div>
                    }
                    compact={true}
                    gouache={true}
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
        </MiniGamePageShell>
        </MiniGamesImmersive>
    );
}
