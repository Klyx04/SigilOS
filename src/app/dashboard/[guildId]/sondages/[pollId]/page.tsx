import { getUserContext } from "@/server/actions/user-actions";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { getPoll, checkUserCanCreatePoll, getPollSettings, getPollPublicConfig } from "@/server/actions/poll-actions";
import { PollDetail } from "@/components/sondages/poll-detail";
import { auth } from "@/auth";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export default async function PollDetailPage({
    params,
}: {
    params: Promise<{ guildId: string; pollId: string }>;
}) {
    const { guildId, pollId } = await params;

    const user = await getUserContext(guildId);
    if (!user.canViewPolls) {
        return <AccessDenied />;
    }

    if (!user.isSuperAdmin && !await isModuleEnabled(guildId, "polls")) {
        redirect(`/dashboard/${guildId}`);
    }

    const result = await getPoll(guildId, pollId);
    const session = await auth();
    const canCreatePoll = session?.user?.id ? await checkUserCanCreatePoll(guildId, session.user.id) : false;

    const settings = user.isAdmin
        ? await getPollSettings(guildId)
        : await getPollPublicConfig(guildId);
    const isDiscordConfigured = !!settings.success && !!settings.data?.pollsNotifyChannelId;
    const initialPollSettings = settings.success && settings.data ? settings.data : null;

    if (!result.success || !result.data) {
        redirect(`/dashboard/${guildId}/sondages`);
    }

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-sondages-page pb-12">
            <PollDetail
                poll={result.data as any}
                guildId={guildId}
                isAdmin={user.isAdmin}
                currentProfileId={user.profileId}
                canCreate={canCreatePoll}
                isDiscordConfigured={isDiscordConfigured}
                initialPollSettings={initialPollSettings}
            />
        </div>
    );
}
