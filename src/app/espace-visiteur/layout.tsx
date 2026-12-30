import type { ReactNode } from "react";
import { auth } from "@/auth";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { countUnreadAccountNotifications } from "@/server/account-notifications";
import { publicProfileExists, requirePublicSession } from "@/server/public-account";
import { TourOverlay } from "@/components/tour/tour-overlay";
import { TourProvider } from "@/components/tour/tour-provider";
import { VisitorNav } from "./_components/visitor-nav";

export const metadata = {
    title: "Espace visiteur | SigilOS",
    description:
        "Ton profil public de visiteur : identité Dofus, mules, présentation, succès de donjons et métiers.",
};

/**
 * Coque de l'espace visiteur (rang 57, D-V6 + D-V14).
 *
 * **Chrome public, pas chrome de guilde** : l'en-tête et le pied de page de la landing sont
 * rendus tels quels — aucun `guildId`, aucune sidebar, aucun module de guilde. La correction
 * du 06/11/2026 : la V1c n'avait **aucun** chrome, donc un visiteur ne pouvait plus revenir
 * aux guides, au rush ni aux outils autrement qu'en se déconnectant.
 *
 * `dashboardHref` reste dans l'espace : « Tableau de bord » ne doit pas repasser par
 * `/dashboard`, qui redirige ici (D-V13).
 *
 * La garde de session est aussi posée ici (défense en profondeur) ; chaque **page** appelle
 * la sienne, car un `layout` ne protège pas une route imbriquée rendue seule.
 */
export default async function VisitorLayout({ children }: { children: ReactNode }) {
    const { userId } = await requirePublicSession();
    const [session, unreadCount, hasProfile] = await Promise.all([
        auth(),
        countUnreadAccountNotifications(userId),
        // Une seule colonne : la nav n'affiche pas cinq onglets qui rebondissent
        // sur `general` tant que le profil public n'existe pas.
        publicProfileExists(userId),
    ]);

    return (
        <TourProvider scope="public" visitorConnected>
        <div className="registre flex min-h-dvh flex-col bg-background text-foreground">
            <PublicHeader user={session?.user} dashboardHref="/espace-visiteur/general" />

            <div className="border-b border-border bg-surface/50">
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 pt-5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:pt-6">
                    <div className="min-w-0">
                        <p className="reg-eyebrow">Espace perso</p>
                        <p className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                            Espace visiteur
                        </p>
                    </div>
                    <p className="max-w-[46ch] text-sm leading-relaxed text-muted-foreground">
                        Ton profil public Dofus, ta progression et tes consentements.
                    </p>
                </div>
                <VisitorNav unreadCount={unreadCount} hasProfile={hasProfile} />
                {!hasProfile && (
                    <p className="mx-auto w-full max-w-6xl px-4 pb-3 text-xs leading-relaxed text-muted-foreground">
                        Les onglets Mules, Présentation, Succès, Métiers et Réglages s&apos;ouvrent dès que ton espace
                        est créé.
                    </p>
                )}
            </div>

            <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-16">{children}</main>

            <TourOverlay />

            <GalacticFooter />
        </div>
        </TourProvider>
    );
}
