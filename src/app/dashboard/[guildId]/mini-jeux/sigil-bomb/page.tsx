import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import BombGame from "@/components/bomb/BombGame";
import { MiniGamesImmersive } from "@/components/games/mini-games-immersive";
import { MiniGamePageShell } from "@/components/games/shell/MiniGamePageShell";
import { isSpectateParam, sanitizeRoomParam } from "@/lib/mini-game-room-link";

type Props = {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ room?: string; spectate?: string }>;
};

export default async function SigilBombPage({ params, searchParams }: Props) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId } = await params;
    const { room: roomParam, spectate } = await searchParams;
    const roomId = sanitizeRoomParam(roomParam) ?? undefined;
    const initialSpectate = isSpectateParam(spectate);

    const user = await getUserContext(guildId);
    if (!user.canViewMiniGames) return <AccessDenied />;

    const enabled = await isModuleEnabled(guildId, "minigames");
    if (!enabled && !user.isSuperAdmin) return <AccessDenied />;

    return (
        <MiniGamesImmersive>
            <MiniGamePageShell id="sigil-bomb-page" block="emeraude">
                <BombGame
                    roomId={roomId}
                    guildId={guildId}
                    userName={user.name}
                    userAvatar={user.image}
                    initialSpectate={initialSpectate}
                />
            </MiniGamePageShell>
        </MiniGamesImmersive>
    );
}
