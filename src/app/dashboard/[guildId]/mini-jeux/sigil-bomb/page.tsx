import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import BombGame from "@/components/bomb/BombGame";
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
        <div id="sigil-bomb-page" className="fixed top-[64px] md:top-[88px] bottom-[76px] left-0 md:left-[280px] right-0 z-[40] bg-background flex flex-col shadow-2xl overflow-hidden animate-in fade-in duration-300 rounded-b-3xl border-b border-border mx-2">
            <BombGame
                roomId={roomId}
                guildId={guildId}
                userName={user.name}
                userAvatar={user.image}
                initialSpectate={initialSpectate}
            />
        </div>
    );
}
