import type { Metadata } from "next";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";
import { MiniGamesImmersive } from "@/components/games/mini-games-immersive";
import { MiniGamePageShell } from "@/components/games/shell/MiniGamePageShell";
import { isSpectateParam, sanitizeRoomParam } from "@/lib/mini-game-room-link";

export const metadata: Metadata = {
    title: "Le Chouque — Skull King à la sauce SigilOS",
};

type Props = {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ room?: string; spectate?: string }>;
};

export default async function SkullKingPage({ params, searchParams }: Props) {
    const session = await auth();
    if (!session?.user?.id) redirect("/");

    const { guildId } = await params;
    const { room, spectate } = await searchParams;
    const initialRoomId = sanitizeRoomParam(room) ?? undefined;
    const initialSpectate = isSpectateParam(spectate);

    const user = await getUserContext(guildId);
    if (!user.canViewMiniGames) return <AccessDenied />;

    const enabled = await isModuleEnabled(guildId, "minigames");
    if (!enabled && !user.isSuperAdmin) return <AccessDenied />;

    return (
        <MiniGamesImmersive>
            <MiniGamePageShell id="skull-king-page" block="emeraude" className="da-sk-page">
                <SkullKingGame
                    guildId={guildId}
                    userId={session.user.id}
                    initialRoomId={initialRoomId}
                    initialSpectate={initialSpectate}
                />
            </MiniGamePageShell>
        </MiniGamesImmersive>
    );
}
