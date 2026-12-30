import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import AtelierKerubimGame from "@/components/atelier/AtelierKerubimGame";
import { MiniGamesImmersive } from "@/components/games/mini-games-immersive";
import { MiniGamePageShell } from "@/components/games/shell/MiniGamePageShell";
import { sanitizeRoomParam } from "@/lib/mini-game-room-link";

type Props = {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ room?: string }>;
};

export default async function AtelierKerubimPage({ params, searchParams }: Props) {
    const session = await auth();
    if (!session?.user?.id) redirect("/");

    const { guildId } = await params;
    const { room } = await searchParams;
    const initialRoomId = sanitizeRoomParam(room);

    const user = await getUserContext(guildId);
    if (!user.canViewMiniGames) return <AccessDenied />;

    const enabled = await isModuleEnabled(guildId, "minigames");
    if (!enabled && !user.isSuperAdmin) return <AccessDenied />;

    return (
        <MiniGamesImmersive>
            <MiniGamePageShell id="atelier-kerubim-page" block="ocre">
                <AtelierKerubimGame
                    guildId={guildId}
                    userId={session.user.id}
                    userName={user.name ?? "Membre"}
                    userAvatar={user.image ?? undefined}
                    initialRoomId={initialRoomId ?? undefined}
                />
            </MiniGamePageShell>
        </MiniGamesImmersive>
    );
}
