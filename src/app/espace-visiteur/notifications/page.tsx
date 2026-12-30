import { requirePublicSession } from "@/server/public-account";
import { listAccountNotifications } from "@/server/account-notifications";
import { getMyVisitorFeedbackAction } from "@/server/actions/feedback-actions";
import { VisitorFeedbackHistory } from "../_components/visitor-feedback-history";
import { AccountNotificationsClient } from "./_components/account-notifications-client";

export const metadata = {
    title: "Notifications — espace visiteur | SigilOS",
    description: "Tes réponses aux signalements et les nouveautés du site.",
};

/**
 * Boîte de notifications du **compte** (rang 65, lot N3).
 *
 * Garde `requirePublicSession` : un visiteur connecté **sans profil public** doit
 * pouvoir lire ses notifications. La page ne dépend que de `User` (`userId`),
 * jamais d'un `guildId` ni d'un `UserProfile`.
 */
export default async function AccountNotificationsPage({
    searchParams,
}: {
    searchParams: Promise<{ focus?: string | string[] }>;
}) {
    const { userId } = await requirePublicSession();
    const params = await searchParams;
    const rawFocus = Array.isArray(params.focus) ? params.focus[0] : params.focus;
    const focusId = typeof rawFocus === "string" && rawFocus.length > 0 && rawFocus.length <= 64
        ? rawFocus
        : null;
    const [page, feedback] = await Promise.all([
        listAccountNotifications(userId),
        getMyVisitorFeedbackAction(),
    ]);

    return (
        <div className="space-y-6">
            <header className="space-y-1">
                <h1 className="text-xl font-semibold text-foreground">Notifications</h1>
                <p className="text-sm text-muted-foreground">
                    Tes réponses aux signalements et les nouveautés du site.
                </p>
            </header>

            <AccountNotificationsClient
                items={page.items}
                unread={page.unread}
                total={page.total}
                focusId={focusId}
            />

            <VisitorFeedbackHistory items={feedback.success ? feedback.data : []} />
        </div>
    );
}
