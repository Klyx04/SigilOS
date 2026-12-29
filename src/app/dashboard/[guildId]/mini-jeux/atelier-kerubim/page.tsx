import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import AtelierKerubimGame from "@/components/atelier/AtelierKerubimGame";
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
        <div
            id="atelier-kerubim-page"
            className="fixed top-[64px] md:top-[88px] bottom-[76px] left-0 md:left-[280px] right-0 z-[40] mx-2 flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-background"
        >
            <AtelierKerubimGame
                guildId={guildId}
                userId={session.user.id}
                userName={user.name ?? "Membre"}
                userAvatar={user.image ?? undefined}
                initialRoomId={initialRoomId ?? undefined}
            />
        </div>
    );
}
