"use client";

import Link from "next/link";
import type { PublicGuildShowcase } from "@/server/actions/presentation-actions";
import { GuildEmblem } from "@/components/guild/guild-emblem";
import { getGuildSlug } from "@/lib/presentation-constants";
import { useI18n } from "@/lib/i18n/client";

function formatCount(value: number, locale: string): string {
    return value.toLocaleString(locale === "en" ? "en-US" : "fr-FR");
}

/**
 * Preuve terrain — uniquement des données réelles de guildes publiques
 * (`getPublicGuildShowcase`), aucun chiffre codé en dur.
 */
export function LandingProof({ guilds = [] }: { guilds?: PublicGuildShowcase[] }) {
    const { t, locale } = useI18n();
    const ranked = [...guilds].sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
    const primary = ranked[0] ?? null;
    const totalMembers = ranked.reduce((sum, guild) => sum + (guild.memberCount || 0), 0);
    const activeServers = Array.from(
        new Set(guilds.map((guild) => guild.server).filter((server): server is string => Boolean(server)))
    );

    return (
        <section id="preuve" className="da-landing-section da-landing-rule" aria-labelledby="landing-proof-title">
            <div className="da-landing-shell grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-12">
                <div className="min-w-0">
                    <p className="da-landing-kicker">{t.landing.proofEyebrow}</p>
                    <h2 id="landing-proof-title" className="da-landing-h2">
                        {t.landing.proofTitle}
                    </h2>
                    <p className="da-landing-lead">{t.landing.proofSubtitle}</p>
                </div>

                <div className="min-w-0">
                    {primary ? (
                        <div className="da-landing-panel p-5 sm:p-6">
                            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
                                <div className="flex min-w-0 items-center gap-3">
                                    <GuildEmblem src={primary.iconUrl} name={primary.name} size={40} />
                                    <div className="min-w-0">
                                        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] da-landing-acc">
                                            {t.landing.proofActiveGuild}
                                        </p>
                                        <p className="truncate text-base font-bold text-foreground">{primary.name}</p>
                                        {primary.server ? (
                                            <p className="font-mono text-[11px] text-muted-foreground">{primary.server}</p>
                                        ) : null}
                                    </div>
                                </div>
                                <span className="da-landing-tag" data-tone="acc">
                                    {locale === "en" ? "Live" : "En ligne"}
                                </span>
                            </div>

                            <dl className="grid grid-cols-1 gap-4 pt-4 sm:grid-cols-3">
                                <div>
                                    <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                                        {t.landing.proofTotalMembers}
                                    </dt>
                                    <dd className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                                        {formatCount(primary.memberCount || 0, locale)}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                                        {locale === "en" ? "Registered guilds" : "Guildes enregistrées"}
                                    </dt>
                                    <dd className="mt-1 text-2xl font-bold tabular-nums da-landing-acc">
                                        {formatCount(ranked.length, locale)}
                                    </dd>
                                    <dd className="font-mono text-[10px] text-muted-foreground">
                                        {formatCount(totalMembers, locale)} {locale === "en" ? "members" : "membres"}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                                        {t.landing.proofServers}
                                    </dt>
                                    <dd className="mt-1 truncate text-sm font-semibold text-foreground">
                                        {activeServers.length > 0
                                            ? activeServers.join(", ")
                                            : locale === "en"
                                              ? "Official Unity servers"
                                              : "Serveurs officiels Unity"}
                                    </dd>
                                </div>
                            </dl>

                            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4 text-sm">
                                <Link
                                    href={`/guilds/${getGuildSlug(primary)}`}
                                    className="font-semibold text-foreground underline-offset-4 hover:underline"
                                >
                                    {t.landing.proofDiscoverGuild}
                                </Link>
                                <Link
                                    href="/guilds"
                                    className="text-sm font-semibold da-landing-acc underline-offset-4 hover:underline"
                                >
                                    {t.landing.proofBrowseDirectory}
                                </Link>
                            </div>
                        </div>
                    ) : (
                        <div className="da-landing-panel p-5 text-sm text-muted-foreground">
                            <Link href="/guilds" className="font-semibold da-landing-acc underline-offset-4 hover:underline">
                                {t.landing.proofBrowseDirectory}
                            </Link>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
