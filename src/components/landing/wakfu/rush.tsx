"use client";

import Image from "next/image";
import Link from "next/link";
import { loginWithDiscord } from "@/server/actions/auth-actions";
import { DiscordIcon } from "@/components/shared/icons";
import { useI18n } from "@/lib/i18n/client";

/**
 * Section Rush Sylvestre — le guide phare, accessible **sans compte** (progression
 * locale dans le navigateur) puis en mode communautaire une fois connecté à Discord.
 */
export function LandingRush() {
    const { t } = useI18n();
    const r = t.landing.rushSection;

    return (
        <section id="rush" className="da-landing-section da-landing-band" aria-labelledby="landing-rush-title">
            <div className="da-landing-shell grid gap-9 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:items-center lg:gap-12">
                <div className="min-w-0">
                    <p className="da-landing-kicker">{r.eyebrow}</p>
                    <h2 id="landing-rush-title" className="da-landing-h2">
                        {r.title}
                    </h2>
                    <p className="da-landing-lead">{r.subtitle}</p>

                    <div className="mt-7 grid gap-3 sm:grid-cols-2">
                        <div className="da-landing-panel flex flex-col gap-2 p-4">
                            <span className="da-landing-tag" data-tone="acc">{r.standaloneBadge}</span>
                            <h3 className="da-landing-h3">{r.standaloneTitle}</h3>
                            <p className="text-sm leading-relaxed text-muted-foreground">{r.standaloneDesc}</p>
                            <div className="mt-auto pt-2">
                                <Link href="/guides/rush-sylvestre" className="da-btn" data-variant="main">
                                    {r.standaloneCta}
                                </Link>
                            </div>
                        </div>

                        <div className="da-landing-panel flex flex-col gap-2 p-4">
                            <span className="da-landing-tag">{r.communityTitle}</span>
                            <p className="text-sm leading-relaxed text-muted-foreground">{r.communityDesc}</p>
                            <div className="mt-auto pt-2">
                                <form action={loginWithDiscord}>
                                    <button type="submit" className="da-btn">
                                        <DiscordIcon className="h-4 w-4" aria-hidden="true" />
                                        {r.communityCta}
                                    </button>
                                </form>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="da-window da-landing-reveal min-w-0" data-host="page">
                    <div className="da-chrome flex-wrap">
                        <span className="font-mono text-[10px] uppercase tracking-[0.1em]">{r.mockupTitle}</span>
                        <span className="font-mono text-[10px]">{r.mockupProgress}</span>
                    </div>

                    <div className="space-y-3 p-3.5 sm:p-4">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="da-landing-kicker">{r.mockupChapter}</p>
                                <p className="mt-1 text-lg font-semibold text-foreground">{r.mockupQuest}</p>
                            </div>
                            <Image
                                src="/module-dofus/Dofus_Sylvestre.png"
                                alt=""
                                width={52}
                                height={52}
                                className="h-12 w-12 shrink-0 object-contain"
                                aria-hidden="true"
                            />
                        </div>

                        <div className="da-landing-bar">
                            <span style={{ width: "3%" }} />
                        </div>

                        <div className="da-landing-tile space-y-2">
                            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] da-landing-acc">
                                {r.mockupNow}
                            </p>
                            <p className="text-sm font-semibold text-foreground">{r.mockupQuest}</p>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground">
                                    {r.mockupTravel}
                                </span>
                                <span className="da-landing-tag">{r.mockupCopy}</span>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1.5">
                                <span className="da-landing-dot" aria-hidden="true" />
                                {r.mockupMembers}
                            </span>
                            <span className="font-mono">{r.mockupProgress}</span>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
