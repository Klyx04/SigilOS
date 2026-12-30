import { getPublicGuilds } from "@/server/actions/presentation-actions";
import { getGuildSlug } from "@/lib/presentation-constants";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { PublicEncyclopedieHero } from "@/components/public/PublicEncyclopedieHero";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { GuildEmblem } from "@/components/guild/guild-emblem";
import { getDofusServerImage } from "@/lib/dofus-assets";
import { auth } from "@/auth";

import { getAppBaseUrl } from "@/lib/utils";
import { Metadata } from "next";
import { getServerI18n } from "@/lib/i18n/server";

/**
 * Annuaire public des guildes — DA publique Gouache Wakfu, navbar commune.
 */
export const metadata: Metadata = {
    title: { absolute: "Annuaire des Guildes Dofus 2026 | SigilOS" },
    description: "Trouvez votre guilde Dofus idéale. Annuaire complet des guildes avec profils, serveurs, recrutement ouvert et statistiques. Comparez les guildes Dofus Unity 2026.",
    alternates: {
        canonical: `${getAppBaseUrl()}/guilds`,
    },
    openGraph: {
        title: "Annuaire des Guildes Dofus | SigilOS",
        description: "Explorez les guildes d'élite Dofus. Profils détaillés, serveurs, statut de recrutement.",
    },
};

export default async function GuildsDirectoryPage() {
    const guilds = await getPublicGuilds();
    const session = await auth();

    const { getUserContext, getUserGuilds } = await import("@/server/actions/user-actions");
    const userContext = await getUserContext();
    const { t } = await getServerI18n();

    // #59 — guildes dont le visiteur est membre (badge « Votre guilde » + CTA Dashboard).
    const myGuilds = await getUserGuilds();
    const myGuildIds = new Set(myGuilds.map(g => g.id));

    const guildCountLabel = guilds.length > 1
        ? `${guilds.length} ${t.guildsPage.countMany}`
        : guilds.length === 1
            ? t.guildsPage.countOne
            : t.guildsPage.countZero;

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className="da-public da-grain relative min-h-screen w-full flex flex-col bg-background font-sans landing-theme text-foreground"
        >
            <DaWakfuFilters />
            <PublicHeader user={session?.user} activePage="annuaire" isMember={userContext.isMember} surface="wakfu" />

            <main className="flex-1">
                <div className="da-landing-shell py-8 lg:py-12">
                    <PublicEncyclopedieHero
                        eyebrow={t.nav.guilds}
                        title={t.guildsPage.title}
                        description={t.guildsPage.subtitle}
                        sceneSrc="/assets/landing/communaute-camp.webp"
                    >
                        <p className="text-xs font-semibold text-foreground/90">{guildCountLabel}</p>
                    </PublicEncyclopedieHero>

                    {guilds.length === 0 ? (
                        <div className="da-public-empty p-6 sm:p-8">
                            <h2 className="text-base font-semibold text-foreground">{t.guildsPage.emptyTitle}</h2>
                            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                                {t.guildsPage.emptyDesc}
                            </p>
                        </div>
                    ) : (
                        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            {guilds.map((guild) => {
                                const isMine = myGuildIds.has(guild.discordGuildId);
                                const href = isMine
                                    ? `/dashboard/${guild.discordGuildId}`
                                    : `/guilds/${getGuildSlug(guild)}`;
                                const serverImage = guild.server ? getDofusServerImage(guild.server) : null;

                                return (
                                    <li key={guild.id} className="min-w-0">
                                        <Link
                                            href={href}
                                            className="da-public-card group flex h-full min-w-0 flex-col gap-4 p-4 sm:p-5"
                                        >
                                            <div className="flex min-w-0 items-start gap-3">
                                                <GuildEmblem src={guild.iconUrl} name={guild.name} size={48} />
                                                <div className="min-w-0 flex-1">
                                                    <h2 className="break-words font-serif text-base font-bold leading-snug text-foreground group-hover:text-[var(--da-acc-ink)] sm:text-lg">
                                                        {guild.name}
                                                    </h2>
                                                    {isMine && (
                                                        <span className="da-landing-tag mt-2" data-tone="acc">
                                                            {t.guildsPage.myGuildBadge}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <dl className="mt-auto grid grid-cols-1 gap-2 border-t border-border pt-3 text-xs sm:grid-cols-2">
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <dt className="shrink-0 text-muted-foreground">{t.guildsPage.tableServer}</dt>
                                                    <dd className="flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
                                                        {guild.server ? (
                                                            <>
                                                                {serverImage && (
                                                                    // eslint-disable-next-line @next/next/no-img-element
                                                                    <img
                                                                        src={serverImage}
                                                                        alt=""
                                                                        loading="lazy"
                                                                        decoding="async"
                                                                        draggable={false}
                                                                        className="h-5 w-5 shrink-0 rounded-md border border-border object-cover"
                                                                    />
                                                                )}
                                                                <span className="truncate">{guild.server}</span>
                                                            </>
                                                        ) : (
                                                            "—"
                                                        )}
                                                    </dd>
                                                </div>
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <dt className="shrink-0 text-muted-foreground">
                                                        {t.guildsPage.tableRecruitment}
                                                    </dt>
                                                    <dd>
                                                        <span
                                                            className="da-landing-tag"
                                                            data-tone={guild.isRecruiting ? "acc" : undefined}
                                                        >
                                                            {guild.isRecruiting
                                                                ? t.guildsPage.recruitmentOpen
                                                                : t.guildsPage.recruitmentClosed}
                                                        </span>
                                                    </dd>
                                                </div>
                                            </dl>

                                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--da-acc-ink)]">
                                                {isMine ? t.guildsPage.dashboardCta : t.guildsPage.viewProfile}
                                                <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                            </span>
                                        </Link>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            </main>

            <GalacticFooter isMember={userContext.isMember} />
        </div>
    );
}
