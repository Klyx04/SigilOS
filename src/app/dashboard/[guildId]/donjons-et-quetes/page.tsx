import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Swords } from "lucide-react";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { getDjPosts, getDjChannelConfigured } from "@/server/actions/dungeon-finder-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import AccessDenied from "@/components/access-denied";
import { DungeonFinderClient } from "@/components/dungeon-finder/DungeonFinderClient";
import type { DjPostWithDetails } from "@/server/actions/dungeon-finder-actions";
import { ModuleTourReplayButton } from "@/components/tour/module-tour-replay-button";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export const metadata = {
    title: "Donjons & Quêtes | SigilOS",
    description: "Trouvez des compagnons pour vos donjons et quêtes.",
};

/** Tous les statuts chargés côté client : le filtre « Posts fermés » peut alors les révéler. */
const FINDER_POST_STATUSES = ["OPEN", "FULL", "CLOSED", "EXPIRED"];

export default async function FinderPage({
    params,
}: {
    params: Promise<{ guildId: string }>;
}) {
    const { guildId } = await params;

    // Module guard
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) {
        return <AccessDenied />;
    }

    if (!user.isSuperAdmin && !(await isModuleEnabled(guildId, "donjons"))) {
        redirect(`/dashboard/${guildId}`);
    }

    // Fetch initial posts + DJ settings (SSR)
    const [postsResult, isDiscordConfigured] = await Promise.all([
        getDjPosts(guildId, { status: FINDER_POST_STATUSES }),
        getDjChannelConfigured(guildId),
    ]);
    const initialPosts: DjPostWithDetails[] = postsResult.success ? (postsResult.data ?? []) : [];

    // Server Action bound to this guild (passed to client for refresh)
    async function refreshPosts(): Promise<DjPostWithDetails[]> {
        "use server";
        const res = await getDjPosts(guildId, { status: FINDER_POST_STATUSES });
        return res.success ? (res.data ?? []) : [];
    }

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-dj-page space-y-6 pb-12">
            <div data-tour="donjons-header">
                <UnifiedModuleHeader
                    title="Donjons & Quêtes"
                    description="Cherchez des coéquipiers pour vos donjons et quêtes, ou créez un post."
                    imageSrc="/assets/dofus/modules/dofus.png"
                    backHref={`/dashboard/${guildId}`}
                    actions={<ModuleTourReplayButton phase="donjons" />}
                    gouache
                    sceneSrc="/assets/landing/overlays-donjon.webp"
                    className="da-dj-header"
                />
            </div>

            <Suspense
                fallback={
                    <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                        Synchronisation Tactique…
                    </div>
                }
            >
                <div data-tour="donjons-board">
                    <DungeonFinderClient
                        guildId={guildId}
                        initialPosts={JSON.parse(JSON.stringify(initialPosts))}
                        currentProfileId={user.profileId ?? undefined}
                        isAdmin={user.isAdmin}
                        canCloseOthers={Boolean(user.canManageFinder)}
                        refreshPosts={refreshPosts}
                        isDiscordConfigured={isDiscordConfigured}
                    />
                </div>
            </Suspense>
        </div>
    );
}

