import Link from "next/link";
import { CalendarDays, Eye, EyeOff, Users } from "lucide-react";
import { GameIcon } from "@/components/shared/game-icon";
import { getClass } from "@/lib/dofus-assets";
import { visitorProfileHref } from "@/lib/public-directory";
import { ALL_DOFUS_SERVER_ENTRIES, resolveDofusServerName } from "@/lib/presentation-constants";
import { VISITOR_ONBOARDING_TOUR_STORAGE_KEY } from "@/lib/public-tour";
import { db } from "@/lib/prisma";
import { loadPublicProfileView, requirePublicSession } from "@/server/public-account";
import { CreateProfileForm } from "../_components/create-profile-form";
import { IdentityForm } from "../_components/identity-form";
import { MetamobForm } from "../_components/metamob-form";
import { VisitorOcreCard } from "../_components/visitor-ocre-card";
import { VisitorSection } from "../_components/visitor-section";
import { VisitorTourLauncher } from "../_components/visitor-tour-launcher";

export const metadata = {
    title: "Général — espace visiteur | SigilOS",
    description: "Ton serveur, ton pseudo, ta classe et ton nom de guilde déclaré.",
};

/** Onglet Général : la **seule** page qui accepte l'absence de profil (écran de création). */
export default async function GeneralPage() {
    const { userId, displayName } = await requirePublicSession();
    const profile = await loadPublicProfileView(userId);

    if (!profile) {
        return (
            <>
                {/* Visite de création : trois pas dont les ancres existent sur cet
                    écran (la visite complète attend le profil, cf. `public-tour.ts`). */}
                <VisitorTourLauncher
                    phase="visitorOnboarding"
                    storageKey={VISITOR_ONBOARDING_TOUR_STORAGE_KEY}
                />
                <CreateProfileForm displayName={displayName} />
            </>
        );
    }

    const classe = profile.classe ? getClass(profile.classe) : undefined;
    const server = ALL_DOFUS_SERVER_ENTRIES.find((entry) => entry.id === profile.dofusServerId);
    const className = classe?.name ?? "Classe non renseignée";
    const serverName = resolveDofusServerName(null, String(profile.dofusServerId));

    // Compteurs **tous personnages** : une réussite cochée sur le principal et sur une mule
    // ne doit pas compter deux fois dans le résumé.
    const [dungeonRows, bountyRows, professionCount] = await Promise.all([
        db.publicDungeonAchievement.findMany({
            where: { publicProfileId: profile.id },
            select: { dungeonAchievementId: true },
            distinct: ["dungeonAchievementId"],
            take: 2000,
        }),
        db.publicBountyCompletion.findMany({
            where: { publicProfileId: profile.id },
            select: { bountyId: true },
            distinct: ["bountyId"],
            take: 500,
        }),
        db.publicProfession.count({ where: { publicProfileId: profile.id } }),
    ]);

    const achievementsDone = dungeonRows.length;
    const bountiesDone = bountyRows.length;
    const updatedLabel = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(
        profile.updatedAt
    );

    // Seulement des compteurs **déclarés** : le ladder Ankama n'alimente plus l'espace public.
    const stats = [
        { label: "Succès cochés", value: achievementsDone },
        { label: "Avis faits", value: bountiesDone },
        { label: "Métiers", value: professionCount },
        { label: "Mules", value: profile.altPseudos.length },
    ];

    const visibility = [
        {
            label: "Annuaire",
            visible: profile.showOnDirectory,
            description: "Ton profil apparaît dans l'annuaire des joueurs.",
        },
        {
            label: "Présence en ligne",
            visible: profile.showPresence,
            description: "Les autres visiteurs peuvent voir que tu es en ligne.",
        },
        {
            label: "Progression de rush",
            visible: profile.showRushProgress,
            description: "Tes blocs et donjons de rush sont partagés.",
        },
    ];

    return (
        <div className="space-y-6">
            {/* Visite de première arrivée : une seule fois par navigateur, rejouable
                depuis Réglages. Aucun rendu, aucun déplacement de bloc. */}
            <VisitorTourLauncher />

            {/* Hero personnel : identité + quatre compteurs déclarés, sans doublon. */}
            <header className="overflow-hidden rounded-lg border border-border bg-surface">
                <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
                    <div className="flex min-w-0 items-start gap-4">
                        <span className="grid size-16 shrink-0 place-items-center rounded-lg border border-border bg-background p-2">
                            {classe?.icon ? (
                                <GameIcon src={classe.icon} className="size-12" />
                            ) : (
                                <Users className="size-8 text-muted-foreground" aria-hidden="true" />
                            )}
                        </span>
                        <div className="min-w-0">
                            <p className="reg-eyebrow">Profil public</p>
                            <h1 className="mt-1 truncate text-[clamp(1.5rem,3vw,2rem)] font-semibold tracking-tight text-foreground">
                                {profile.pseudoDofus ?? "Pseudo non renseigné"}
                            </h1>
                            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                                {classe?.icon ? (
                                    <span className="inline-flex items-center gap-1.5">
                                        <GameIcon src={classe.icon} className="size-4" />
                                        {className}
                                    </span>
                                ) : (
                                    <span>{className}</span>
                                )}
                                {server ? (
                                    <span className="inline-flex items-center gap-1.5">
                                        <GameIcon src={server.icon} className="size-4" />
                                        {server.name}
                                    </span>
                                ) : (
                                    <span>{serverName}</span>
                                )}
                                {profile.declaredGuildName ? (
                                    <span className="inline-flex items-center gap-1.5">
                                        <GameIcon src="/assets/dofus/modules/guild.png" className="size-4" />
                                        Guilde déclarée · {profile.declaredGuildName}
                                    </span>
                                ) : null}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        {profile.showOnDirectory ? (
                            <Link
                                href={visitorProfileHref({ id: profile.id, pseudo: profile.pseudoDofus })}
                                className="reg-btn reg-btn-secondary"
                            >
                                Voir ma fiche publique
                            </Link>
                        ) : null}
                        <Link href="/espace-visiteur/succes" className="reg-btn reg-btn-primary">
                            Succès & avis
                        </Link>
                        <Link href="/visiteurs" className="reg-link inline-flex min-h-11 items-center px-1 text-sm">
                            Voir les joueurs
                        </Link>
                    </div>
                </div>

                <dl className="grid grid-cols-2 gap-px border-t border-border bg-border sm:grid-cols-4">
                    {stats.map((stat) => (
                        <div key={stat.label} className="min-w-0 bg-surface px-4 py-3 sm:px-5">
                            <dt className="reg-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
                                {stat.label}
                            </dt>
                            <dd className="reg-mono mt-1 text-xl font-semibold text-foreground">
                                {stat.value}
                            </dd>
                        </div>
                    ))}
                </dl>
            </header>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)] lg:items-start">
                <div data-tour="visitor-identity">
                    <IdentityForm
                        serverId={profile.dofusServerId}
                        pseudoDofus={profile.pseudoDofus}
                        classe={profile.classe}
                        declaredGuildName={profile.declaredGuildName}
                    />
                </div>

                <VisitorSection
                    title="Ma visibilité"
                    description="Trois consentements distincts, modifiables à tout moment."
                >
                    <ul className="space-y-3">
                        {visibility.map((entry) => (
                            <li
                                key={entry.label}
                                className="flex items-start justify-between gap-3 border-b border-border pb-3 last:border-0 last:pb-0"
                            >
                                <div className="flex min-w-0 items-start gap-2.5">
                                    {entry.visible ? (
                                        <Eye className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden="true" />
                                    ) : (
                                        <EyeOff
                                            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                                            aria-hidden="true"
                                        />
                                    )}
                                    <div className="min-w-0">
                                        <p className="text-sm font-medium text-foreground">{entry.label}</p>
                                        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                                            {entry.description}
                                        </p>
                                    </div>
                                </div>
                                <span
                                    className={`reg-tag shrink-0 ${entry.visible ? "reg-tag-accent" : ""}`}
                                >
                                    {entry.visible ? "Visible" : "Masqué"}
                                </span>
                            </li>
                        ))}
                    </ul>
                    <Link
                        href="/espace-visiteur/reglages"
                        className="reg-btn reg-btn-secondary mt-4 w-full"
                    >
                        Gérer mes réglages
                    </Link>
                </VisitorSection>
            </div>

            {profile.hasMetamobApiKey ? (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                    <VisitorOcreCard />
                    <div data-tour="visitor-metamob">
                        <MetamobForm
                            metamobPseudo={profile.metamobPseudo}
                            hasKey={profile.hasMetamobApiKey}
                            verified={profile.metamobVerified}
                        />
                    </div>
                </div>
            ) : (
                <div data-tour="visitor-metamob">
                    <MetamobForm
                        metamobPseudo={profile.metamobPseudo}
                        hasKey={profile.hasMetamobApiKey}
                        verified={profile.metamobVerified}
                    />
                </div>
            )}

            <p className="reg-mono flex items-center gap-1.5 text-xs text-muted-foreground">
                <CalendarDays className="size-3.5" aria-hidden="true" />
                Profil mis à jour le {updatedLabel}
            </p>
        </div>
    );
}
